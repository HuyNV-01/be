import { InjectQueue } from '@nestjs/bull';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import type { Queue } from 'bull';
import {
  BotFlowExecutionStatusEnum,
  BotFlowNodeTypeEnum,
} from 'src/common/enum/bot-automation.enum';
import { JOB_NAME, QUEUE_NAME } from 'src/constants/queue.constant';
import { UpsertBotFlowGraphDto } from 'src/dto/bot-automation/bot-automation.dto';
import { BotFlowExecutionLogEntity } from 'src/entity/bot-flow-execution-log.entity';
import { BotFlowGraphEntity, BotFlowNodeItem } from 'src/entity/bot-flow-graph.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { Repository } from 'typeorm';

@Injectable()
export class BotDagExecutorService {
  private readonly logger = new Logger(BotDagExecutorService.name);

  constructor(
    @InjectRepository(BotFlowGraphEntity)
    private readonly flowRepo: Repository<BotFlowGraphEntity>,
    @InjectRepository(BotFlowExecutionLogEntity)
    private readonly execLogRepo: Repository<BotFlowExecutionLogEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(CustomerProfileEntity)
    private readonly customerRepo: Repository<CustomerProfileEntity>,
    @InjectQueue(QUEUE_NAME.BOT_FLOW_EXECUTION)
    private readonly botFlowQueue: Queue,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Trộn biến thể câu chữ Spintax: `{Dạ|Vâng} {shop|em} đã {inbox|nhắn tin}`
   * giúp tránh bị Meta đánh dấu spam nội dung lặp lại.
   */
  public resolveSpintax(template: string): string {
    return template.replace(/\{([^{}]+)\}/g, (_match, group: string) => {
      const choices = group.split('|').filter((c) => c.length > 0);
      if (choices.length === 0) return '';
      return choices[Math.floor(Math.random() * choices.length)];
    });
  }

  public async listFlows(shopId: string): Promise<BotFlowGraphEntity[]> {
    return this.flowRepo.find({
      where: { shopId },
      order: { updatedAt: 'DESC' },
    });
  }

  public async upsertFlow(
    shopId: string,
    userId: string,
    dto: UpsertBotFlowGraphDto,
  ): Promise<BotFlowGraphEntity> {
    let flow: BotFlowGraphEntity | null = null;
    if (dto.flowId) {
      flow = await this.flowRepo.findOne({ where: { id: dto.flowId, shopId } });
      if (!flow) {
        throw new NotFoundException('Bot flow graph not found');
      }
      flow.updatedBy = userId;
    } else {
      flow = this.flowRepo.create({ shopId, createdBy: userId });
    }

    flow.name = dto.name.trim();
    flow.description = dto.description?.trim() || null;
    flow.triggerType = dto.triggerType;
    flow.targetChannelIdsJson = dto.targetChannelIdsJson ?? [];
    flow.targetPostIdsJson = dto.targetPostIdsJson ?? [];
    flow.targetAdIdsJson = dto.targetAdIdsJson ?? [];
    flow.nodesJson = dto.nodesJson;
    flow.edgesJson = dto.edgesJson;
    flow.isSequenceTemplate = Boolean(dto.isSequenceTemplate);
    flow.sequenceStepsJson = dto.sequenceStepsJson ?? null;
    flow.goalCancelTagIdsJson = dto.goalCancelTagIdsJson ?? null;
    flow.isActive = dto.isActive ?? false;

    return this.flowRepo.save(flow);
  }

  public async listExecutionLogs(
    shopId: string,
    flowId: string,
    limit = 100,
  ): Promise<BotFlowExecutionLogEntity[]> {
    return this.execLogRepo.find({
      where: { shopId, flowId },
      order: { createdAt: 'DESC' },
      take: Math.min(200, Math.max(1, limit)),
    });
  }

  /**
   * Khởi chạy thực thi đồ thị DAG từ TriggerNode hoặc tiếp tục từ một Node sau DelayTimerNode.
   */
  public async executeFlowFromNode(params: {
    shopId: string;
    flowId: string;
    conversationId: string;
    startNodeId?: string;
    inboundText?: string;
    commentId?: string;
  }): Promise<{ executedSteps: number; lastStatus: BotFlowExecutionStatusEnum }> {
    const [flow, conv] = await Promise.all([
      this.flowRepo.findOne({ where: { id: params.flowId, shopId: params.shopId } }),
      this.conversationRepo.findOne({
        where: { id: params.conversationId, shopId: params.shopId },
      }),
    ]);

    if (!flow || !conv) {
      throw new NotFoundException('Flow or conversation not found');
    }

    const nodeMap = new Map<string, BotFlowNodeItem>(flow.nodesJson.map((n) => [n.id, n]));
    let currentNode: BotFlowNodeItem | undefined = params.startNodeId
      ? nodeMap.get(params.startNodeId)
      : flow.nodesJson.find((n) => n.type === BotFlowNodeTypeEnum.TRIGGER);

    const visited = new Set<string>();
    let executedSteps = 0;
    let lastStatus = BotFlowExecutionStatusEnum.SUCCESS;

    if (!params.startNodeId) {
      flow.totalTriggeredCount += 1;
      await this.flowRepo.save(flow);
    }

    while (currentNode && executedSteps < 30 && !visited.has(currentNode.id)) {
      visited.add(currentNode.id);
      const startedAt = Date.now();
      let branchHandle: 'DEFAULT' | 'TRUE' | 'FALSE' = 'DEFAULT';
      let outputPayload: Record<string, unknown> = {};
      let stepStatus = BotFlowExecutionStatusEnum.SUCCESS;
      let shouldStopAfterStep = false;

      try {
        switch (currentNode.type) {
          case BotFlowNodeTypeEnum.TRIGGER: {
            const keywords = currentNode.config.keywords ?? [];
            const text = (params.inboundText ?? '').toLowerCase();
            const matched =
              keywords.length === 0 || keywords.some((kw) => text.includes(kw.toLowerCase()));
            if (!matched) {
              stepStatus = BotFlowExecutionStatusEnum.SKIPPED;
              shouldStopAfterStep = true;
            }
            outputPayload = { matched, inboundText: params.inboundText ?? '' };
            break;
          }

          case BotFlowNodeTypeEnum.COMMENT_ACTION: {
            const hasPhone = /(0|\+84)\d{8,10}/.test((params.inboundText ?? '').replace(/\D/g, ''));
            const shouldHide =
              currentNode.config.autoHideMode === 'ALWAYS' ||
              (currentNode.config.autoHideMode === 'ONLY_WITH_PHONE' && hasPhone);
            const publicReply = currentNode.config.publicReplySpintax
              ? this.resolveSpintax(currentNode.config.publicReplySpintax)
              : null;
            const privateReply =
              currentNode.config.sendPrivateReply && currentNode.config.privateReplySpintax
                ? this.resolveSpintax(currentNode.config.privateReplySpintax)
                : null;

            this.eventEmitter.emit('bot.comment_action.execute', {
              shopId: params.shopId,
              conversationId: conv.id,
              commentId: params.commentId,
              autoLike: Boolean(currentNode.config.autoLikeComment),
              shouldHide,
              publicReply,
              privateReply,
            });
            outputPayload = {
              autoLike: Boolean(currentNode.config.autoLikeComment),
              shouldHide,
              publicReply,
              privateReply,
            };
            break;
          }

          case BotFlowNodeTypeEnum.SEND_MESSAGE: {
            const renderedText = this.resolveSpintax(currentNode.config.messageSpintax ?? '');
            this.eventEmitter.emit('bot.send_message.execute', {
              shopId: params.shopId,
              conversationId: conv.id,
              text: renderedText,
              attachmentUrls: currentNode.config.attachmentUrls ?? [],
              quickReplies: currentNode.config.quickReplies ?? [],
            });
            outputPayload = { renderedText };
            break;
          }

          case BotFlowNodeTypeEnum.COLLECT_INPUT: {
            const promptText = this.resolveSpintax(currentNode.config.promptSpintax ?? '');
            this.eventEmitter.emit('bot.collect_input.prompt', {
              shopId: params.shopId,
              conversationId: conv.id,
              inputField: currentNode.config.inputField ?? 'PHONE',
              promptText,
            });
            outputPayload = { inputField: currentNode.config.inputField, promptText };
            break;
          }

          case BotFlowNodeTypeEnum.CONDITION_BRANCH: {
            const passed = await this.evaluateCondition(conv, currentNode);
            branchHandle = passed ? 'TRUE' : 'FALSE';
            outputPayload = { conditionType: currentNode.config.conditionType, passed };
            break;
          }

          case BotFlowNodeTypeEnum.DELAY_TIMER: {
            const delayMinutes = Math.max(1, Number(currentNode.config.delayMinutes ?? 5));
            const nextEdge = flow.edgesJson.find((e) => e.sourceNodeId === currentNode?.id);
            if (nextEdge) {
              await this.botFlowQueue.add(
                JOB_NAME.EXECUTE_BOT_FLOW_DELAYED_NODE,
                {
                  shopId: params.shopId,
                  flowId: flow.id,
                  conversationId: conv.id,
                  nextNodeId: nextEdge.targetNodeId,
                  abortIfCustomerReplied: Boolean(currentNode.config.abortIfCustomerReplied),
                  abortIfOrderCreated: Boolean(currentNode.config.abortIfOrderCreated),
                  scheduledAtIso: new Date().toISOString(),
                },
                {
                  delay: delayMinutes * 60 * 1000,
                  removeOnComplete: true,
                },
              );
            }
            stepStatus = BotFlowExecutionStatusEnum.WAITING_DELAY;
            outputPayload = { delayMinutes, nextNodeId: nextEdge?.targetNodeId ?? null };
            shouldStopAfterStep = true;
            break;
          }

          case BotFlowNodeTypeEnum.TAG_AND_CRM_ACTION: {
            const existingTags = new Set<string>(conv.activeTagIdsJson ?? []);
            for (const addId of currentNode.config.addTagIds ?? []) existingTags.add(addId);
            for (const remId of currentNode.config.removeTagIds ?? []) existingTags.delete(remId);
            conv.activeTagIdsJson = Array.from(existingTags);
            await this.conversationRepo.save(conv);
            outputPayload = { activeTagIds: conv.activeTagIdsJson };
            break;
          }

          case BotFlowNodeTypeEnum.POS_CART_ACTION: {
            this.eventEmitter.emit('bot.pos_cart.add_item', {
              shopId: params.shopId,
              conversationId: conv.id,
              variantId: currentNode.config.variantId,
              quantity: currentNode.config.quantity ?? 1,
            });
            outputPayload = {
              variantId: currentNode.config.variantId,
              quantity: currentNode.config.quantity ?? 1,
            };
            break;
          }

          case BotFlowNodeTypeEnum.HANDOFF: {
            this.eventEmitter.emit('bot.handoff.execute', {
              shopId: params.shopId,
              conversationId: conv.id,
              handoffTarget: currentNode.config.handoffTarget ?? 'LEAST_BUSY_SALE',
              targetAgentId: currentNode.config.targetAgentId ?? null,
            });
            outputPayload = { handoffTarget: currentNode.config.handoffTarget };
            shouldStopAfterStep = true;
            break;
          }
        }
      } catch (err) {
        stepStatus = BotFlowExecutionStatusEnum.FAILED;
        outputPayload = { error: err instanceof Error ? err.message : String(err) };
        shouldStopAfterStep = true;
        this.logger.error(`Node ${currentNode.id} failed: ${String(err)}`);
      }

      const logEntity = this.execLogRepo.create({
        shopId: params.shopId,
        flowId: flow.id,
        conversationId: conv.id,
        nodeId: currentNode.id,
        nodeType: currentNode.type,
        executionStatus: stepStatus,
        inputPayloadJson: {
          inboundText: params.inboundText ?? null,
          commentId: params.commentId ?? null,
        },
        outputPayloadJson: outputPayload,
        errorMessage:
          stepStatus === BotFlowExecutionStatusEnum.FAILED ? String(outputPayload.error) : null,
        durationMs: Date.now() - startedAt,
      });
      await this.execLogRepo.save(logEntity);

      executedSteps += 1;
      lastStatus = stepStatus;
      if (shouldStopAfterStep) break;

      const nextEdge =
        flow.edgesJson.find(
          (e) =>
            e.sourceNodeId === currentNode?.id && (e.sourceHandle ?? 'DEFAULT') === branchHandle,
        ) ?? flow.edgesJson.find((e) => e.sourceNodeId === currentNode?.id);

      currentNode = nextEdge ? nodeMap.get(nextEdge.targetNodeId) : undefined;
    }

    return { executedSteps, lastStatus };
  }

  private async evaluateCondition(
    conv: ConversationEntity,
    node: BotFlowNodeItem,
  ): Promise<boolean> {
    const customer = conv.customerId
      ? await this.customerRepo.findOne({ where: { id: conv.customerId } })
      : null;

    switch (node.config.conditionType) {
      case 'HAS_TAG':
        return (conv.activeTagIdsJson ?? []).includes(String(node.config.conditionValue ?? ''));
      case 'HAS_PHONE':
        return Boolean(conv.hasPhoneCollected);
      case 'CUSTOMER_TIER':
        return customer?.tier === String(node.config.conditionValue ?? '');
      case 'TRUST_SCORE_GTE':
        return (
          Number(customer?.deliveryTrustScore ?? 0) >= Number(node.config.conditionValue ?? 70)
        );
      case 'IN_SHIFT_HOURS': {
        const vnHour = (new Date().getUTCHours() + 7) % 24;
        return vnHour >= 8 && vnHour <= 22;
      }
      default:
        return true;
    }
  }
}

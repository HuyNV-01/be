import { InjectQueue } from '@nestjs/bull';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import type { Queue } from 'bull';
import { BotSequenceSubscriptionStatusEnum } from 'src/common/enum/bot-automation.enum';
import { JOB_NAME, QUEUE_NAME } from 'src/constants/queue.constant';
import { EnrollSequence24hDto } from 'src/dto/bot-automation/bot-automation.dto';
import { BotFlowGraphEntity } from 'src/entity/bot-flow-graph.entity';
import { BotSequenceSubscriptionEntity } from 'src/entity/bot-sequence-subscription.entity';
import { Repository } from 'typeorm';

import { BotDagExecutorService } from './bot-dag-executor.service';
import { ZaloZnsFallbackService } from './zalo-zns-fallback.service';

@Injectable()
export class BotSequence24hService {
  private readonly logger = new Logger(BotSequence24hService.name);

  constructor(
    @InjectRepository(BotFlowGraphEntity)
    private readonly flowRepo: Repository<BotFlowGraphEntity>,
    @InjectRepository(BotSequenceSubscriptionEntity)
    private readonly subRepo: Repository<BotSequenceSubscriptionEntity>,
    @InjectQueue(QUEUE_NAME.BOT_SEQUENCE_24H)
    private readonly sequenceQueue: Queue,
    private readonly dagExecutor: BotDagExecutorService,
    private readonly znsFallbackService: ZaloZnsFallbackService,
  ) {}

  public async listSubscriptions(
    shopId: string,
    status?: BotSequenceSubscriptionStatusEnum,
  ): Promise<BotSequenceSubscriptionEntity[]> {
    return this.subRepo.find({
      where: status ? { shopId, status } : { shopId },
      order: { updatedAt: 'DESC' },
      take: 150,
    });
  }

  public async enrollConversation(
    shopId: string,
    userId: string,
    dto: EnrollSequence24hDto,
  ): Promise<BotSequenceSubscriptionEntity> {
    const flow = await this.flowRepo.findOne({ where: { id: dto.flowId, shopId } });
    if (!flow || !flow.sequenceStepsJson || flow.sequenceStepsJson.length === 0) {
      throw new BadRequestException('Sequence template has no configured steps');
    }

    const firstStep = flow.sequenceStepsJson[0];
    const delayMs = Math.max(1, firstStep.delayMinutesFromPrevious) * 60 * 1000;
    const nextExecutionAt = new Date(Date.now() + delayMs);

    const sub = this.subRepo.create({
      shopId,
      flowId: flow.id,
      conversationId: dto.conversationId,
      customerId: dto.customerId ?? null,
      currentStepIndex: 0,
      totalSteps: flow.sequenceStepsJson.length,
      nextExecutionAt,
      status: BotSequenceSubscriptionStatusEnum.ACTIVE,
      createdBy: userId,
    });
    const saved = await this.subRepo.save(sub);

    const job = await this.sequenceQueue.add(
      JOB_NAME.EXECUTE_BOT_SEQUENCE_STEP,
      { subscriptionId: saved.id, shopId, stepIndex: 0 },
      { delay: delayMs, removeOnComplete: true },
    );
    saved.pendingBullJobId = String(job.id);
    return this.subRepo.save(saved);
  }

  public async executeScheduledStep(subscriptionId: string, stepIndex: number): Promise<void> {
    const sub = await this.subRepo.findOne({ where: { id: subscriptionId } });
    if (!sub || sub.status !== BotSequenceSubscriptionStatusEnum.ACTIVE) {
      return;
    }

    const flow = await this.flowRepo.findOne({ where: { id: sub.flowId } });
    const steps = flow?.sequenceStepsJson ?? [];
    const currentStep = steps[stepIndex];
    if (!flow || !currentStep) {
      sub.status = BotSequenceSubscriptionStatusEnum.COMPLETED;
      sub.completedOrCancelledAt = new Date();
      sub.pendingBullJobId = null;
      await this.subRepo.save(sub);
      return;
    }

    const renderedText = this.dagExecutor.resolveSpintax(currentStep.messageSpintax);
    await this.znsFallbackService.dispatchWith24hZaloZnsFallback({
      shopId: sub.shopId,
      conversationId: sub.conversationId,
      messageText: renderedText,
      zaloZnsTemplateId: currentStep.fallbackZaloZnsTemplateId ?? null,
    });

    const nextIndex = stepIndex + 1;
    if (nextIndex >= steps.length) {
      sub.currentStepIndex = nextIndex;
      sub.status = BotSequenceSubscriptionStatusEnum.COMPLETED;
      sub.nextExecutionAt = null;
      sub.pendingBullJobId = null;
      sub.completedOrCancelledAt = new Date();
      await this.subRepo.save(sub);
      return;
    }

    const nextStep = steps[nextIndex];
    const nextDelayMs = Math.max(1, nextStep.delayMinutesFromPrevious) * 60 * 1000;
    const nextJob = await this.sequenceQueue.add(
      JOB_NAME.EXECUTE_BOT_SEQUENCE_STEP,
      { subscriptionId: sub.id, shopId: sub.shopId, stepIndex: nextIndex },
      { delay: nextDelayMs, removeOnComplete: true },
    );

    sub.currentStepIndex = nextIndex;
    sub.nextExecutionAt = new Date(Date.now() + nextDelayMs);
    sub.pendingBullJobId = String(nextJob.id);
    await this.subRepo.save(sub);
  }

  /**
   * Smart Goal Cancellation (F13.2):
   * Lắng nghe sự kiện tạo đơn POS thành công => hủy 100% chuỗi bám đuổi đang chờ của khách.
   */
  @OnEvent('pos.order.created')
  public async handleOrderCreatedGoalCancellation(payload: {
    shopId: string;
    conversationId?: string | null;
    orderCode?: string;
  }): Promise<void> {
    if (!payload.conversationId) return;
    await this.cancelActiveSequencesForConversation({
      shopId: payload.shopId,
      conversationId: payload.conversationId,
      status: BotSequenceSubscriptionStatusEnum.CANCELLED_ON_ORDER_GOAL,
      reason: `Tự ngắt thông minh do khách đã chốt đơn ${payload.orderCode ?? ''}`.trim(),
    });
  }

  /**
   * Smart Goal Cancellation theo Tag mục tiêu (ví dụ: Đã chốt đơn / Không làm phiền).
   */
  @OnEvent('tag.assigned')
  public async handleTagAssignedGoalCancellation(payload: {
    shopId: string;
    conversationId: string;
    tagId: string;
    tagName?: string;
  }): Promise<void> {
    const activeSubs = await this.subRepo.find({
      where: {
        shopId: payload.shopId,
        conversationId: payload.conversationId,
        status: BotSequenceSubscriptionStatusEnum.ACTIVE,
      },
    });
    for (const sub of activeSubs) {
      const flow = await this.flowRepo.findOne({ where: { id: sub.flowId } });
      if (flow?.goalCancelTagIdsJson?.includes(payload.tagId)) {
        await this.cancelSingleSubscription(
          sub,
          BotSequenceSubscriptionStatusEnum.CANCELLED_ON_TAG_GOAL,
          `Tự ngắt do gắn Tag mục tiêu: ${payload.tagName ?? payload.tagId}`,
        );
      }
    }
  }

  public async cancelActiveSequencesForConversation(params: {
    shopId: string;
    conversationId: string;
    status: BotSequenceSubscriptionStatusEnum;
    reason: string;
  }): Promise<{ cancelledCount: number }> {
    const activeSubs = await this.subRepo.find({
      where: {
        shopId: params.shopId,
        conversationId: params.conversationId,
        status: BotSequenceSubscriptionStatusEnum.ACTIVE,
      },
    });

    for (const sub of activeSubs) {
      await this.cancelSingleSubscription(sub, params.status, params.reason);
      if (params.status === BotSequenceSubscriptionStatusEnum.CANCELLED_ON_ORDER_GOAL) {
        await this.flowRepo.increment({ id: sub.flowId }, 'totalGoalConvertedCount', 1);
      }
    }

    return { cancelledCount: activeSubs.length };
  }

  public async cancelById(
    shopId: string,
    subscriptionId: string,
  ): Promise<BotSequenceSubscriptionEntity> {
    const sub = await this.subRepo.findOne({ where: { id: subscriptionId, shopId } });
    if (!sub) {
      throw new NotFoundException('Sequence subscription not found');
    }
    return this.cancelSingleSubscription(
      sub,
      BotSequenceSubscriptionStatusEnum.CANCELLED_MANUAL,
      'Nhân viên hủy thủ công',
    );
  }

  private async cancelSingleSubscription(
    sub: BotSequenceSubscriptionEntity,
    status: BotSequenceSubscriptionStatusEnum,
    reason: string,
  ): Promise<BotSequenceSubscriptionEntity> {
    if (sub.pendingBullJobId) {
      try {
        const job = await this.sequenceQueue.getJob(sub.pendingBullJobId);
        if (job) {
          await job.remove();
        }
      } catch (err) {
        this.logger.warn(`Could not remove Bull job ${sub.pendingBullJobId}: ${String(err)}`);
      }
    }

    sub.status = status;
    sub.cancelledReason = reason;
    sub.pendingBullJobId = null;
    sub.nextExecutionAt = null;
    sub.completedOrCancelledAt = new Date();
    return this.subRepo.save(sub);
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import { InjectRedis } from '@nestjs-modules/ioredis';
import Redis from 'ioredis';
import {
  AiHandlingModeEnum,
  ChannelTypeEnum,
  DomainEventTopicEnum,
  MessageTypeEnum,
  PosOrderPaymentMethodEnum,
} from 'src/common/enum';
import { FallbackDispatchChannelEnum } from 'src/common/enum/bot-automation.enum';
import { RealtimeEmitterService } from 'src/common/websocket/realtime-emitter.service';
import { SOCKET_CONFIG } from 'src/config/websocket/socket.config';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { MessageEntity } from 'src/entity/message.entity';
import { ShopWorkspaceEntity } from 'src/entity/shop-workspace.entity';
import { AiAgentBridgeService } from 'src/modules/ai-agent-bridge/services/ai-agent-bridge.service';
import { ZaloZnsFallbackService } from 'src/modules/bot-automation/services/zalo-zns-fallback.service';
import { InChatPosAndOrderRouterService } from 'src/modules/catalog-pos/services/in-chat-pos-and-order-router.service';
import { ConversationRoutingEngine } from 'src/modules/channels/routing/conversation-routing.engine';
import { ChatService } from 'src/modules/chat/chat.service';
import { QuickReplyService } from 'src/modules/chat/services/quick-reply.service';
import { Repository } from 'typeorm';

/**
 * Cầu nối thực thi trung tâm (Pha A):
 * Đóng toàn bộ các sự kiện mồ côi giữa Botcake DAG, Local AI Agent và Tag Workflow
 * tới các dịch vụ thực thi thật (ChatService, QuickReplyService, InChatPos, ZaloZNS, RoutingEngine).
 * Mọi listener đều chạy bất đồng bộ và cô lập lỗi để không làm gián đoạn luồng chính.
 */
@Injectable()
export class AutomationExecutionBridgeListener {
  private readonly logger = new Logger(AutomationExecutionBridgeListener.name);

  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    @InjectRepository(ShopWorkspaceEntity)
    private readonly shopRepo: Repository<ShopWorkspaceEntity>,
    @InjectRedis()
    private readonly redis: Redis,
    private readonly chatService: ChatService,
    private readonly quickReplyService: QuickReplyService,
    private readonly inChatPosService: InChatPosAndOrderRouterService,
    private readonly zaloZnsFallbackService: ZaloZnsFallbackService,
    private readonly aiAgentBridgeService: AiAgentBridgeService,
    private readonly routingEngine: ConversationRoutingEngine,
    private readonly realtimeEmitter: RealtimeEmitterService,
  ) {}

  /**
   * Tìm người đại diện hợp lệ (Sale phụ trách hoặc Chủ shop) để ghi nhận senderId khi Bot/AI/Workflow gửi tin.
   */
  private async resolveSystemActorUserId(
    shopId: string,
    conversation: ConversationEntity,
    fallbackActorId?: string | null,
  ): Promise<string | null> {
    if (fallbackActorId && fallbackActorId !== 'SYSTEM_AUTO_TAG' && fallbackActorId !== 'SYSTEM') {
      return fallbackActorId;
    }
    if (conversation.assignedAgentId) {
      return conversation.assignedAgentId;
    }
    const shop = await this.shopRepo.findOne({
      where: { id: shopId },
      select: ['id', 'ownerId'],
    });
    return shop?.ownerId || null;
  }

  /**
   * Phát tin nhắn vừa gửi tới phòng hội thoại và danh sách người tham gia để giao diện cập nhật tức thì.
   */
  private broadcastSentMessage(
    conversationId: string,
    message: unknown,
    recipientIds: string[],
  ): void {
    this.realtimeEmitter.emitToConversation(
      SOCKET_CONFIG.namespaces.CHAT,
      conversationId,
      SOCKET_CONFIG.events.CHAT.NEW_MESSAGE,
      message,
    );
    for (const uid of new Set(recipientIds)) {
      this.realtimeEmitter.emitToUser(
        SOCKET_CONFIG.namespaces.CHAT,
        uid,
        SOCKET_CONFIG.events.CHAT.NEW_MESSAGE,
        message,
      );
    }
  }

  @OnEvent(DomainEventTopicEnum.BOT_SEND_MESSAGE_EXECUTE, { async: true })
  public async handleBotSendMessageExecute(payload: {
    shopId: string;
    conversationId: string;
    text: string;
    flowId?: string;
    attachmentUrls?: string[];
    zaloZnsTemplateId?: string | null;
    znsTemplateData?: Record<string, string | number>;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.text?.trim()) return;

    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      // Tự động kiểm tra cửa sổ 24h Meta để chuyển kênh Zalo ZNS nếu quá hạn và có cấu hình template
      if (
        (conv.channelType === ChannelTypeEnum.FACEBOOK_PAGE ||
          conv.channelType === ChannelTypeEnum.INSTAGRAM) &&
        payload.zaloZnsTemplateId
      ) {
        const znsCheck = await this.zaloZnsFallbackService.dispatchWith24hZaloZnsFallback({
          shopId: payload.shopId,
          conversationId: conv.id,
          messageText: payload.text.trim(),
          zaloZnsTemplateId: payload.zaloZnsTemplateId,
          znsTemplateData: payload.znsTemplateData,
        });
        if (
          !znsCheck.withinMeta24hWindow &&
          znsCheck.dispatchedChannel === FallbackDispatchChannelEnum.ZALO_ZNS_FALLBACK
        ) {
          return;
        }
      }

      const actorUserId = await this.resolveSystemActorUserId(payload.shopId, conv);
      if (!actorUserId) return;

      const sendRes = await this.chatService.sendMessage({
        senderId: actorUserId,
        dto: {
          conversationId: conv.id,
          content: payload.text.trim(),
          type: MessageTypeEnum.TEXT,
          metadata: {
            sentByBotFlowId: payload.flowId || 'BOT_DAG_FLOW',
          },
        },
      });

      if (!sendRes.isDuplicate) {
        this.broadcastSentMessage(conv.id, sendRes.message, sendRes.recipientIds);
      }
    } catch (err) {
      this.logger.warn(`Failed executing BOT_SEND_MESSAGE_EXECUTE: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.BOT_COLLECT_INPUT_PROMPT, { async: true })
  public async handleBotCollectInputPrompt(payload: {
    shopId: string;
    conversationId: string;
    inputField: string;
    promptText: string;
    flowId?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.promptText?.trim()) return;

    try {
      // Lưu trạng thái đang chờ khách nhập liệu vào Redis để luồng inbound tiếp theo bóc tách đúng trường
      await this.redis
        .set(
          `bot:awaiting_input:${payload.shopId}:${payload.conversationId}`,
          JSON.stringify({
            inputField: payload.inputField,
            flowId: payload.flowId || null,
            promptedAt: new Date().toISOString(),
          }),
          'EX',
          1800,
        )
        .catch(() => null);

      await this.handleBotSendMessageExecute({
        shopId: payload.shopId,
        conversationId: payload.conversationId,
        text: payload.promptText,
        flowId: payload.flowId || 'BOT_COLLECT_INPUT',
      });
    } catch (err) {
      this.logger.warn(`Failed executing BOT_COLLECT_INPUT_PROMPT: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.BOT_COMMENT_ACTION_EXECUTE, { async: true })
  public async handleBotCommentActionExecute(payload: {
    shopId: string;
    conversationId: string;
    commentId?: string | null;
    autoLike?: boolean;
    shouldHide?: boolean;
    publicReply?: string | null;
    privateReply?: string | null;
    flowId?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId) return;

    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const actorUserId = await this.resolveSystemActorUserId(payload.shopId, conv);
      if (!actorUserId) return;

      const targetCommentMsg = payload.commentId
        ? await this.messageRepo.findOne({
            where: {
              conversationId: conv.id,
              externalMessageId: payload.commentId,
            },
          })
        : await this.messageRepo.findOne({
            where: { conversationId: conv.id },
            order: { createdAt: 'DESC' },
          });

      if (targetCommentMsg) {
        if (payload.autoLike) {
          await this.chatService
            .toggleCommentLikeOnPlatform({
              userId: actorUserId,
              conversationId: conv.id,
              messageId: targetCommentMsg.id,
              isLiked: true,
            })
            .catch(() => null);
        }

        if (payload.shouldHide) {
          await this.chatService
            .toggleCommentVisibilityOnPlatform({
              userId: actorUserId,
              conversationId: conv.id,
              messageId: targetCommentMsg.id,
              isHidden: true,
            })
            .catch(() => null);
        }

        if (payload.privateReply?.trim()) {
          await this.chatService
            .sendPrivateReplyFromComment({
              senderId: actorUserId,
              conversationId: conv.id,
              commentMessageId: targetCommentMsg.id,
              content: payload.privateReply.trim(),
              autoHideComment: Boolean(payload.shouldHide),
              autoLikeComment: Boolean(payload.autoLike),
            })
            .catch(() => null);
        }
      }

      if (payload.publicReply?.trim()) {
        const replyRes = await this.chatService.sendMessage({
          senderId: actorUserId,
          dto: {
            conversationId: conv.id,
            content: payload.publicReply.trim(),
            type: MessageTypeEnum.TEXT,
            replyToMessageId: targetCommentMsg?.id,
            metadata: {
              sentByBotFlowId: payload.flowId || 'BOT_COMMENT_ACTION',
              commentReplyMode: 'REPLY_COMMENT_ONLY',
              autoHideCommentOnReply: Boolean(payload.shouldHide),
            },
          },
        });
        if (!replyRes.isDuplicate) {
          this.broadcastSentMessage(conv.id, replyRes.message, replyRes.recipientIds);
        }
      }
    } catch (err) {
      this.logger.warn(`Failed executing BOT_COMMENT_ACTION_EXECUTE: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.BOT_POS_CART_ADD_ITEM, { async: true })
  public async handleBotPosCartAddItem(payload: {
    shopId: string;
    conversationId: string;
    variantId?: string;
    quantity?: number;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.variantId) return;

    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const actorUserId = await this.resolveSystemActorUserId(payload.shopId, conv);
      if (!actorUserId) return;

      await this.inChatPosService.createPosOrderWithSmartRouting({
        shopId: payload.shopId,
        actorUserId,
        dto: {
          conversationId: conv.id,
          customerId: conv.customerId || undefined,
          customerName: conv.name || 'Khách hàng từ Botcake',
          paymentMethod: PosOrderPaymentMethodEnum.COD,
          note: '[BOT_DRAFT] Tự động khởi tạo giỏ nháp từ Botcake DAG Flow',
          items: [
            {
              variantId: payload.variantId,
              quantity: Math.max(1, Number(payload.quantity || 1)),
            },
          ],
        },
      });
    } catch (err) {
      this.logger.warn(`Failed executing BOT_POS_CART_ADD_ITEM: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.BOT_HANDOFF_EXECUTE, { async: true })
  public async handleBotHandoffExecute(payload: {
    shopId: string;
    conversationId: string;
    handoffTarget: 'LOCAL_AI_AGENT' | 'LEAST_BUSY_SALE' | 'SPECIFIC_AGENT';
    targetAgentId?: string | null;
    customerMessage?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId) return;

    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      if (payload.handoffTarget === 'LOCAL_AI_AGENT') {
        await this.aiAgentBridgeService.updateConversationAiMode(
          payload.shopId,
          conv.id,
          AiHandlingModeEnum.AUTOPILOT,
        );
        await this.aiAgentBridgeService.dispatchCopilotDraftRequest(payload.shopId, {
          conversationId: conv.id,
          customerMessageText: payload.customerMessage || 'Tiếp nhận tư vấn từ kịch bản Botcake',
          customerId: conv.customerId || undefined,
        });
        return;
      }

      await this.aiAgentBridgeService.updateConversationAiMode(
        payload.shopId,
        conv.id,
        AiHandlingModeEnum.HUMAN_ONLY,
      );

      if (payload.handoffTarget === 'SPECIFIC_AGENT' && payload.targetAgentId) {
        await this.conversationRepo.update(
          { id: conv.id, shopId: payload.shopId },
          { assignedAgentId: payload.targetAgentId },
        );
        this.realtimeEmitter.emitToConversation(
          SOCKET_CONFIG.namespaces.CHAT,
          conv.id,
          SOCKET_CONFIG.events.OMNICHANNEL_INBOX.CONVERSATION_ASSIGNED,
          {
            conversationId: conv.id,
            shopId: payload.shopId,
            assignedAgentId: payload.targetAgentId,
            source: 'BOT_HANDOFF',
          },
        );
      } else if (conv.channelIntegrationId) {
        await this.routingEngine.routeInboundConversation({
          shopId: payload.shopId,
          conversation: conv,
          channelIntegrationId: conv.channelIntegrationId,
        });
      }
    } catch (err) {
      this.logger.warn(`Failed executing BOT_HANDOFF_EXECUTE: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.AI_AUTOPILOT_SEND_REPLY, { async: true })
  public async handleAiAutopilotSendReply(payload: {
    shopId: string;
    conversationId: string;
    connectionId: string;
    content: string;
    confidence?: number;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.content?.trim()) return;

    try {
      // Bảo vệ lớp cuối: nếu nhân viên Sale đang trong cửa sổ Human-Override thì tuyệt đối không gửi đè
      const humanOverrideKey = `automation:human_override:${payload.shopId}:${payload.conversationId}`;
      const isHumanOverriding = await this.redis.exists(humanOverrideKey).catch(() => 0);
      if (isHumanOverriding) {
        this.logger.debug(
          `Skipped AI_AUTOPILOT_SEND_REPLY on conv ${payload.conversationId} due to active Human-Override cooldown`,
        );
        return;
      }

      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv || conv.aiHandlingMode !== AiHandlingModeEnum.AUTOPILOT) return;

      const actorUserId = await this.resolveSystemActorUserId(payload.shopId, conv);
      if (!actorUserId) return;

      const sendRes = await this.chatService.sendMessage({
        senderId: actorUserId,
        dto: {
          conversationId: conv.id,
          content: payload.content.trim(),
          type: MessageTypeEnum.TEXT,
          metadata: {
            sentByAiAgentId: payload.connectionId,
          },
        },
      });

      if (!sendRes.isDuplicate) {
        this.broadcastSentMessage(conv.id, sendRes.message, sendRes.recipientIds);
      }
    } catch (err) {
      this.logger.warn(`Failed executing AI_AUTOPILOT_SEND_REPLY: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.AI_POS_DRAFT_CART_PREPARED, { async: true })
  public async handleAiPosDraftCartPrepared(payload: {
    shopId: string;
    conversationId: string;
    items: Array<{ variantId?: string; quantity?: number }>;
    note?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !Array.isArray(payload.items)) return;

    try {
      const validItems = payload.items
        .filter((it) => typeof it?.variantId === 'string' && it.variantId.trim().length > 0)
        .map((it) => ({
          variantId: String(it.variantId).trim(),
          quantity: Math.max(1, Number(it.quantity || 1)),
        }));

      if (validItems.length === 0) return;

      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const actorUserId = await this.resolveSystemActorUserId(payload.shopId, conv);
      if (!actorUserId) return;

      await this.inChatPosService.createPosOrderWithSmartRouting({
        shopId: payload.shopId,
        actorUserId,
        dto: {
          conversationId: conv.id,
          customerId: conv.customerId || undefined,
          customerName: conv.name || 'Khách hàng từ AI Agent',
          paymentMethod: PosOrderPaymentMethodEnum.COD,
          note: payload.note || '[AI_DRAFT] Khởi tạo giỏ nháp bởi Local AI Agent',
          items: validItems,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed executing AI_POS_DRAFT_CART_PREPARED: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.TAG_WORKFLOW_SEND_QUICK_REPLY, { async: true })
  public async handleTagWorkflowSendQuickReply(payload: {
    shopId: string;
    conversationId: string;
    quickReplyTemplateId: string;
    actorUserId?: string;
    tagName?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.quickReplyTemplateId) return;

    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const actorUserId = await this.resolveSystemActorUserId(
        payload.shopId,
        conv,
        payload.actorUserId,
      );
      if (!actorUserId) return;

      const interpolated = await this.quickReplyService.interpolateTemplate({
        shopId: payload.shopId,
        templateId: payload.quickReplyTemplateId,
        conversationId: conv.id,
        customerName: conv.name || undefined,
      });

      const contentToSend = interpolated.interpolatedContent?.trim();
      if (!contentToSend) return;

      const sendRes = await this.chatService.sendMessage({
        senderId: actorUserId,
        dto: {
          conversationId: conv.id,
          content: contentToSend,
          type: MessageTypeEnum.TEXT,
          metadata: {
            quickReplyShortcutUsed: interpolated.template.shortcut,
            sentByTagWorkflow: payload.tagName || payload.quickReplyTemplateId,
          },
        },
      });

      if (!sendRes.isDuplicate) {
        this.broadcastSentMessage(conv.id, sendRes.message, sendRes.recipientIds);
      }
    } catch (err) {
      this.logger.warn(`Failed executing TAG_WORKFLOW_SEND_QUICK_REPLY: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.TAG_WORKFLOW_ADD_INTERNAL_NOTE, { async: true })
  public async handleTagWorkflowAddInternalNote(payload: {
    shopId: string;
    conversationId: string;
    noteText: string;
    actorUserId?: string;
    tagName?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.noteText?.trim()) return;

    try {
      const conv = await this.conversationRepo.findOne({
        where: { id: payload.conversationId, shopId: payload.shopId },
      });
      if (!conv) return;

      const actorUserId = await this.resolveSystemActorUserId(
        payload.shopId,
        conv,
        payload.actorUserId,
      );
      if (!actorUserId) return;

      const noteRes = await this.chatService.createInternalNote({
        senderId: actorUserId,
        conversationId: conv.id,
        content: payload.noteText.trim(),
      });

      if (!noteRes.isDuplicate) {
        this.broadcastSentMessage(conv.id, noteRes.message, noteRes.recipientIds);
      }
    } catch (err) {
      this.logger.warn(`Failed executing TAG_WORKFLOW_ADD_INTERNAL_NOTE: ${String(err)}`);
    }
  }
}

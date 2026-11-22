import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import { DomainEventTopicEnum, PosOrderStatusEnum } from 'src/common/enum';
import { CustomTagEntity } from 'src/entity/custom-tag.entity';
import { Repository } from 'typeorm';

import { ConversationTaggingService } from './conversation-tagging.service';
import { TagEventOrchestratorService } from './tag-event-orchestrator.service';

export interface AutoTagEventPayload {
  shopId: string;
  conversationId?: string | null;
  messageContent?: string;
  actorUserId?: string;
  isHistoricalBackfill?: boolean;
  payload?: Record<string, unknown>;
}

@Injectable()
export class AutoTagRuleEngine {
  private readonly logger = new Logger(AutoTagRuleEngine.name);

  constructor(
    @InjectRepository(CustomTagEntity)
    private readonly customTagRepo: Repository<CustomTagEntity>,
    private readonly conversationTaggingService: ConversationTaggingService,
    private readonly tagEventOrchestrator: TagEventOrchestratorService,
  ) {}

  private async evaluateAndApplyTrigger(
    triggerEvent:
      | 'NER_PHONE_EXTRACTED'
      | 'NER_ADDRESS_EXTRACTED'
      | 'POS_DRAFT_CREATED'
      | 'POS_ORDER_CONFIRMED'
      | 'VIETQR_PAID'
      | 'CARRIER_DELIVERY_FAILED'
      | 'KEYWORD_MATCH',
    systemEventTopic: string,
    payload: AutoTagEventPayload,
  ): Promise<void> {
    // Bỏ qua sự kiện đồng bộ lịch sử 3 tháng để không gắn nhầm Tag hoặc kích hoạt workflow lên tin nhắn cũ
    if (!payload.shopId || !payload.conversationId || payload.isHistoricalBackfill) return;

    try {
      await this.tagEventOrchestrator.dispatchEvent({
        shopId: payload.shopId,
        systemEventTopic,
        conversationId: payload.conversationId,
        messageContent: payload.messageContent,
        actorUserId: payload.actorUserId || 'SYSTEM_AUTO_TAG',
        payload: payload.payload,
        source: `SYSTEM_TOPIC:${systemEventTopic}`,
        recursionDepth: 0,
      });

      const activeTags = await this.customTagRepo.find({
        where: { shopId: payload.shopId, isActive: true },
      });

      const matchedTags = activeTags.filter((tag) => {
        const rule = tag.autoRuleConfigJson;
        if (!rule) {
          if (triggerEvent === 'NER_PHONE_EXTRACTED' && tag.slug === 'HAS_PHONE') return true;
          if (triggerEvent === 'NER_ADDRESS_EXTRACTED' && tag.slug === 'HAS_ADDRESS') return true;
          if (triggerEvent === 'VIETQR_PAID' && tag.slug === 'PAYMENT_RECEIVED') return true;
          if (triggerEvent === 'POS_ORDER_CONFIRMED' && tag.slug === 'ORDER_CREATED') return true;
          if (triggerEvent === 'CARRIER_DELIVERY_FAILED' && tag.slug === 'DELIVERY_RESCUE_URGENT') {
            return true;
          }
          return false;
        }

        if (rule.triggerEvent !== triggerEvent) return false;

        if (triggerEvent === 'KEYWORD_MATCH' && rule.keywords?.length) {
          const text = (payload.messageContent || '').toLowerCase();
          return rule.keywords.some((kw) => text.includes(kw.toLowerCase()));
        }

        return true;
      });

      for (const tag of matchedTags) {
        await this.conversationTaggingService.toggleConversationTag({
          shopId: payload.shopId,
          conversationId: payload.conversationId,
          tagId: tag.id,
          actorUserId: payload.actorUserId || 'SYSTEM_AUTO_TAG',
          forceState: 'ADD',
        });
      }
    } catch (err) {
      this.logger.warn(`AutoTagRuleEngine warning on ${triggerEvent}: ${String(err)}`);
    }
  }

  @OnEvent(DomainEventTopicEnum.CHAT_MESSAGE_INBOUND, { async: true })
  async handleInboundMessageKeywords(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'KEYWORD_MATCH',
      DomainEventTopicEnum.CHAT_MESSAGE_INBOUND,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.NER_PHONE_EXTRACTED, { async: true })
  async handlePhoneExtracted(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'NER_PHONE_EXTRACTED',
      DomainEventTopicEnum.NER_PHONE_EXTRACTED,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.NER_ADDRESS_EXTRACTED, { async: true })
  async handleAddressExtracted(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'NER_ADDRESS_EXTRACTED',
      DomainEventTopicEnum.NER_ADDRESS_EXTRACTED,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.POS_DRAFT_CREATED, { async: true })
  async handlePosDraftCreated(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'POS_DRAFT_CREATED',
      DomainEventTopicEnum.POS_DRAFT_CREATED,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.POS_ORDER_CREATED, { async: true })
  async handlePosOrderCreated(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'POS_ORDER_CONFIRMED',
      DomainEventTopicEnum.POS_ORDER_CREATED,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.POS_VIETQR_PAID, { async: true })
  async handleVietQrPaid(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'VIETQR_PAID',
      DomainEventTopicEnum.POS_VIETQR_PAID,
      payload,
    );
  }

  // Duy trì tương thích ngược nếu một dịch vụ tích hợp cũ phát topic payment.vietqr.confirmed
  @OnEvent('payment.vietqr.confirmed', { async: true })
  async handleLegacyVietQrConfirmed(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'VIETQR_PAID',
      DomainEventTopicEnum.POS_VIETQR_PAID,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.CARRIER_DELIVERY_FAILED, { async: true })
  async handleCarrierDeliveryFailed(payload: AutoTagEventPayload): Promise<void> {
    await this.evaluateAndApplyTrigger(
      'CARRIER_DELIVERY_FAILED',
      DomainEventTopicEnum.CARRIER_DELIVERY_FAILED,
      payload,
    );
  }

  @OnEvent(DomainEventTopicEnum.OMS_ORDER_STATUS_CHANGED, { async: true })
  async handleOmsOrderStatusChanged(payload: {
    shopId: string;
    conversationId?: string | null;
    orderId?: string;
    orderCode?: string;
    fromStatus?: PosOrderStatusEnum;
    toStatus?: PosOrderStatusEnum;
    actorUserId?: string;
  }): Promise<void> {
    if (!payload.shopId || !payload.conversationId || !payload.toStatus) return;

    try {
      await this.tagEventOrchestrator.dispatchEvent({
        shopId: payload.shopId,
        systemEventTopic: DomainEventTopicEnum.OMS_ORDER_STATUS_CHANGED,
        conversationId: payload.conversationId,
        actorUserId: payload.actorUserId || 'SYSTEM_OMS_SYNC',
        payload: {
          orderId: payload.orderId,
          orderCode: payload.orderCode,
          fromStatus: payload.fromStatus,
          toStatus: payload.toStatus,
        },
        source: `SYSTEM_TOPIC:${DomainEventTopicEnum.OMS_ORDER_STATUS_CHANGED}`,
        recursionDepth: 0,
      });

      if (payload.toStatus === PosOrderStatusEnum.DELIVERY_FAILED_RESCUE) {
        await this.evaluateAndApplyTrigger(
          'CARRIER_DELIVERY_FAILED',
          DomainEventTopicEnum.CARRIER_DELIVERY_FAILED,
          {
            shopId: payload.shopId,
            conversationId: payload.conversationId,
            actorUserId: payload.actorUserId,
          },
        );
      } else if (payload.toStatus === PosOrderStatusEnum.CONFIRMED) {
        await this.evaluateAndApplyTrigger(
          'POS_ORDER_CONFIRMED',
          DomainEventTopicEnum.POS_ORDER_CREATED,
          {
            shopId: payload.shopId,
            conversationId: payload.conversationId,
            actorUserId: payload.actorUserId,
          },
        );
      }
    } catch (err) {
      this.logger.warn(`AutoTagRuleEngine OMS status sync warning: ${String(err)}`);
    }
  }
}

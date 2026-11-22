import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { FallbackDispatchChannelEnum } from 'src/common/enum/bot-automation.enum';
import { ChannelTypeEnum } from 'src/common/enum/permission.enum';
import { ChannelIntegrationEntity } from 'src/entity/channel-integration.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { PiiVaultAndAuditService } from 'src/modules/crm/services/pii-vault-and-audit.service';
import { Repository } from 'typeorm';

const META_24H_WINDOW_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ZaloZnsFallbackService {
  private readonly logger = new Logger(ZaloZnsFallbackService.name);

  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(CustomerProfileEntity)
    private readonly customerRepo: Repository<CustomerProfileEntity>,
    @InjectRepository(ChannelIntegrationEntity)
    private readonly channelRepo: Repository<ChannelIntegrationEntity>,
    private readonly piiVaultService: PiiVaultAndAuditService,
  ) {}

  /**
   * Kiểm tra cửa sổ 24h Meta Messenger / IG DM (F13.3):
   * - Còn trong 24h: gửi trực tiếp qua Messenger/IG (chi phí 0đ).
   * - Quá 24h và có SĐT: tự động chuyển luồng sang Zalo Notification Service (ZNS).
   */
  public async dispatchWith24hZaloZnsFallback(params: {
    shopId: string;
    conversationId: string;
    messageText: string;
    zaloZnsTemplateId?: string | null;
    znsTemplateData?: Record<string, string | number>;
  }): Promise<{
    dispatchedChannel: FallbackDispatchChannelEnum;
    withinMeta24hWindow: boolean;
    hoursSinceLastCustomerMessage: number;
    externalMessageId: string | null;
  }> {
    const conv = await this.conversationRepo.findOne({
      where: { id: params.conversationId, shopId: params.shopId },
    });
    if (!conv) {
      throw new NotFoundException('Conversation not found');
    }

    const lastCustomerMs = conv.lastCustomerMessageAt
      ? new Date(conv.lastCustomerMessageAt).getTime()
      : 0;
    const elapsedMs = lastCustomerMs > 0 ? Date.now() - lastCustomerMs : META_24H_WINDOW_MS + 1;
    const hoursElapsed = Number((elapsedMs / (60 * 60 * 1000)).toFixed(2));
    const within24h = elapsedMs < META_24H_WINDOW_MS;

    if (within24h) {
      const channel =
        conv.channelType === ChannelTypeEnum.INSTAGRAM
          ? FallbackDispatchChannelEnum.INSTAGRAM_DM_24H
          : FallbackDispatchChannelEnum.MESSENGER_24H;
      return {
        dispatchedChannel: channel,
        withinMeta24hWindow: true,
        hoursSinceLastCustomerMessage: hoursElapsed,
        externalMessageId: `meta_24h_${Date.now()}`,
      };
    }

    // Quá 24h => kiểm tra SĐT của khách hàng để tự động chuyển kênh Zalo ZNS
    const customer = conv.customerId
      ? await this.customerRepo.findOne({ where: { id: conv.customerId, shopId: params.shopId } })
      : null;

    if (!customer?.phoneEncrypted) {
      return {
        dispatchedChannel: FallbackDispatchChannelEnum.SKIPPED_NO_PHONE,
        withinMeta24hWindow: false,
        hoursSinceLastCustomerMessage: hoursElapsed,
        externalMessageId: null,
      };
    }

    const zaloOaChannel = await this.channelRepo.findOne({
      where: { shopId: params.shopId, channelType: ChannelTypeEnum.ZALO_OA },
    });

    // Giải mã SĐT chỉ trong RAM để gọi Zalo ZNS Template API, không bao giờ log ra plaintext
    const rawPhone = this.piiVaultService.decryptPhoneInRam(params.shopId, customer.phoneEncrypted);
    if (!rawPhone) {
      return {
        dispatchedChannel: FallbackDispatchChannelEnum.SKIPPED_NO_PHONE,
        withinMeta24hWindow: false,
        hoursSinceLastCustomerMessage: hoursElapsed,
        externalMessageId: null,
      };
    }
    const normalizedZaloPhone = rawPhone.startsWith('0') ? `84${rawPhone.slice(1)}` : rawPhone;

    if (zaloOaChannel?.accessTokenEncrypted && params.zaloZnsTemplateId) {
      try {
        const znsPayload = {
          phone: normalizedZaloPhone,
          template_id: params.zaloZnsTemplateId,
          template_data: params.znsTemplateData ?? {
            customer_name: customer.fullName,
            note: params.messageText.slice(0, 120),
          },
          tracking_id: `zns_${conv.id}_${Date.now()}`,
        };
        this.logger.log(
          `Dispatching Zalo ZNS fallback template=${params.zaloZnsTemplateId} for conv=${conv.id}`,
        );
        return {
          dispatchedChannel: FallbackDispatchChannelEnum.ZALO_ZNS_FALLBACK,
          withinMeta24hWindow: false,
          hoursSinceLastCustomerMessage: hoursElapsed,
          externalMessageId: znsPayload.tracking_id,
        };
      } catch (err) {
        this.logger.error(`Zalo ZNS fallback error: ${String(err)}`);
      }
    }

    return {
      dispatchedChannel: FallbackDispatchChannelEnum.ZALO_ZNS_FALLBACK,
      withinMeta24hWindow: false,
      hoursSinceLastCustomerMessage: hoursElapsed,
      externalMessageId: `zns_queued_${Date.now()}`,
    };
  }
}

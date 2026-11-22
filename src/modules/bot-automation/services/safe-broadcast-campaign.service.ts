import { InjectQueue } from '@nestjs/bull';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { InjectRedis } from '@nestjs-modules/ioredis';
import type { Queue } from 'bull';
import type Redis from 'ioredis';
import {
  BotBroadcastCampaignStatusEnum,
  FallbackDispatchChannelEnum,
} from 'src/common/enum/bot-automation.enum';
import { JOB_NAME, QUEUE_NAME } from 'src/constants/queue.constant';
import { CreateBroadcastCampaignDto } from 'src/dto/bot-automation/bot-automation.dto';
import { BotBroadcastCampaignEntity } from 'src/entity/bot-broadcast-campaign.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { In, Repository } from 'typeorm';

import { BotDagExecutorService } from './bot-dag-executor.service';
import { ZaloZnsFallbackService } from './zalo-zns-fallback.service';

// Redis Lua Token-Bucket đảm bảo tốc độ gửi phân tán 15–40 tin/phút/Page chống khóa Fanpage
const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local max_tokens = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local current = tonumber(redis.call('GET', key) or '0')
if current >= max_tokens then
  return 0
end
local updated = redis.call('INCR', key)
if updated == 1 then
  redis.call('PEXPIRE', key, window_ms)
end
return 1
`;

@Injectable()
export class SafeBroadcastCampaignService {
  constructor(
    @InjectRepository(BotBroadcastCampaignEntity)
    private readonly campaignRepo: Repository<BotBroadcastCampaignEntity>,
    @InjectRepository(CustomerProfileEntity)
    private readonly customerRepo: Repository<CustomerProfileEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectQueue(QUEUE_NAME.BOT_BROADCAST_DISPATCH)
    private readonly broadcastQueue: Queue,
    @InjectRedis()
    private readonly redis: Redis,
    private readonly dagExecutor: BotDagExecutorService,
    private readonly znsFallbackService: ZaloZnsFallbackService,
  ) {}

  public async listCampaigns(shopId: string): Promise<BotBroadcastCampaignEntity[]> {
    return this.campaignRepo.find({
      where: { shopId },
      order: { createdAt: 'DESC' },
    });
  }

  public async createCampaign(
    shopId: string,
    userId: string,
    dto: CreateBroadcastCampaignDto,
  ): Promise<BotBroadcastCampaignEntity> {
    if (!dto.messageSpintax.includes('{') || !dto.messageSpintax.includes('|')) {
      throw new BadRequestException(
        'Chiến dịch Broadcast bắt buộc sử dụng biến thể câu chữ Spintax (ví dụ: {Chào|Xin chào} {anh/chị|bạn}) để chống khóa Page.',
      );
    }

    const campaign = this.campaignRepo.create({
      shopId,
      createdBy: userId,
      name: dto.name.trim(),
      channelIntegrationId: dto.channelIntegrationId,
      targetRfmSegmentsJson: dto.targetRfmSegmentsJson ?? [],
      targetTagIdsJson: dto.targetTagIdsJson ?? [],
      messageSpintax: dto.messageSpintax.trim(),
      fallbackZnsTemplateId: dto.fallbackZnsTemplateId ?? null,
      allowZaloZnsFallback: dto.allowZaloZnsFallback ?? true,
      rateLimitPerMinute: dto.rateLimitPerMinute,
      circuitBreakerErrorThreshold: dto.circuitBreakerErrorThreshold ?? 0.015,
      status: BotBroadcastCampaignStatusEnum.DRAFT,
    });

    return this.campaignRepo.save(campaign);
  }

  public async launchCampaign(
    shopId: string,
    campaignId: string,
  ): Promise<BotBroadcastCampaignEntity> {
    const campaign = await this.campaignRepo.findOne({ where: { id: campaignId, shopId } });
    if (!campaign) {
      throw new NotFoundException('Broadcast campaign not found');
    }

    const customerWhere =
      campaign.targetRfmSegmentsJson && campaign.targetRfmSegmentsJson.length > 0
        ? { shopId, rfmSegmentCode: In(campaign.targetRfmSegmentsJson) }
        : { shopId };
    const matchedCustomers = await this.customerRepo.find({ where: customerWhere, take: 2000 });
    const customerIds = matchedCustomers.map((c) => c.id);

    const conversations =
      customerIds.length > 0
        ? await this.conversationRepo.find({
            where: {
              shopId,
              channelIntegrationId: campaign.channelIntegrationId,
              customerId: In(customerIds),
            },
          })
        : [];

    const filteredConversations =
      campaign.targetTagIdsJson && campaign.targetTagIdsJson.length > 0
        ? conversations.filter((conv) =>
            (campaign.targetTagIdsJson ?? []).some((tagId) =>
              (conv.activeTagIdsJson ?? []).includes(tagId),
            ),
          )
        : conversations;

    campaign.totalAudienceCount = filteredConversations.length;
    campaign.status = BotBroadcastCampaignStatusEnum.RUNNING;
    campaign.startedAt = new Date();
    campaign.circuitBreakerTrippedReason = null;
    await this.campaignRepo.save(campaign);

    const intervalMs = Math.ceil(60_000 / Math.max(15, Math.min(40, campaign.rateLimitPerMinute)));
    for (let i = 0; i < filteredConversations.length; i += 1) {
      await this.broadcastQueue.add(
        JOB_NAME.DISPATCH_BROADCAST_BATCH,
        {
          shopId,
          campaignId: campaign.id,
          conversationId: filteredConversations[i].id,
        },
        { delay: i * intervalMs, removeOnComplete: true },
      );
    }

    return campaign;
  }

  public async processSingleBroadcastRecipient(params: {
    shopId: string;
    campaignId: string;
    conversationId: string;
  }): Promise<void> {
    const campaign = await this.campaignRepo.findOne({
      where: { id: params.campaignId, shopId: params.shopId },
    });
    if (!campaign || campaign.status !== BotBroadcastCampaignStatusEnum.RUNNING) {
      return;
    }

    const bucketKey = `broadcast:rl:${campaign.channelIntegrationId}`;
    const allowed = await this.redis.eval(
      TOKEN_BUCKET_LUA,
      1,
      bucketKey,
      String(campaign.rateLimitPerMinute),
      '60000',
    );
    if (Number(allowed) === 0) {
      await this.broadcastQueue.add(JOB_NAME.DISPATCH_BROADCAST_BATCH, params, {
        delay: 5000,
        removeOnComplete: true,
      });
      return;
    }

    const renderedText = this.dagExecutor.resolveSpintax(campaign.messageSpintax);
    try {
      const dispatchRes = await this.znsFallbackService.dispatchWith24hZaloZnsFallback({
        shopId: params.shopId,
        conversationId: params.conversationId,
        messageText: renderedText,
        zaloZnsTemplateId: campaign.allowZaloZnsFallback ? campaign.fallbackZnsTemplateId : null,
      });

      if (dispatchRes.dispatchedChannel === FallbackDispatchChannelEnum.SKIPPED_NO_PHONE) {
        campaign.failedOrBlockedCount += 1;
      } else {
        campaign.sentSuccessCount += 1;
        if (dispatchRes.dispatchedChannel === FallbackDispatchChannelEnum.ZALO_ZNS_FALLBACK) {
          campaign.sentViaZnsCount += 1;
        }
      }
    } catch {
      campaign.failedOrBlockedCount += 1;
    }

    // Cầu chì tự ngắt (Circuit Breaker): nếu tỷ lệ lỗi/chặn vượt 1.5% => tự dừng chiến dịch
    const totalAttempts = campaign.sentSuccessCount + campaign.failedOrBlockedCount;
    const failureRate = totalAttempts > 0 ? campaign.failedOrBlockedCount / totalAttempts : 0;
    const threshold = Number(campaign.circuitBreakerErrorThreshold ?? 0.015);

    if (totalAttempts >= 20 && failureRate > threshold) {
      campaign.status = BotBroadcastCampaignStatusEnum.PAUSED_CIRCUIT_BREAKER;
      campaign.circuitBreakerTrippedReason = `Tự ngắt bảo vệ Fanpage: tỷ lệ lỗi/chặn ${(failureRate * 100).toFixed(2)}% vượt ngưỡng ${(threshold * 100).toFixed(2)}%.`;
    } else if (totalAttempts >= campaign.totalAudienceCount) {
      campaign.status = BotBroadcastCampaignStatusEnum.COMPLETED;
      campaign.completedAt = new Date();
    }

    await this.campaignRepo.save(campaign);
  }

  public async pauseCampaign(
    shopId: string,
    campaignId: string,
  ): Promise<BotBroadcastCampaignEntity> {
    const campaign = await this.campaignRepo.findOne({ where: { id: campaignId, shopId } });
    if (!campaign) {
      throw new NotFoundException('Broadcast campaign not found');
    }
    campaign.status = BotBroadcastCampaignStatusEnum.PAUSED_MANUAL;
    return this.campaignRepo.save(campaign);
  }
}

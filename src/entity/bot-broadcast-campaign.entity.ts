import { RfmSegmentCodeEnum } from 'src/common/enum';
import { BotBroadcastCampaignStatusEnum } from 'src/common/enum/bot-automation.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

@Entity('bot_broadcast_campaigns')
@Index('idx_bot_broadcast_shop_status', ['shopId', 'status'])
export class BotBroadcastCampaignEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'name', type: 'varchar', length: 200 })
  name: string;

  @Column({ name: 'channel_integration_id', type: 'varchar', length: 36 })
  channelIntegrationId: string;

  @Column({ name: 'target_rfm_segments_json', type: 'json', nullable: true, default: null })
  targetRfmSegmentsJson: RfmSegmentCodeEnum[] | null;

  @Column({ name: 'target_tag_ids_json', type: 'json', nullable: true, default: null })
  targetTagIdsJson: string[] | null;

  @Column({ name: 'message_spintax', type: 'text' })
  messageSpintax: string;

  @Column({
    name: 'fallback_zns_template_id',
    type: 'varchar',
    length: 64,
    nullable: true,
    default: null,
  })
  fallbackZnsTemplateId: string | null;

  @Column({ name: 'allow_zalo_zns_fallback', type: 'boolean', default: true })
  allowZaloZnsFallback: boolean;

  @Column({ name: 'rate_limit_per_minute', type: 'int', default: 25 })
  rateLimitPerMinute: number;

  @Column({
    name: 'circuit_breaker_error_threshold',
    type: 'decimal',
    precision: 5,
    scale: 4,
    default: 0.015,
  })
  circuitBreakerErrorThreshold: number;

  @Column({
    name: 'status',
    type: 'enum',
    enum: BotBroadcastCampaignStatusEnum,
    default: BotBroadcastCampaignStatusEnum.DRAFT,
  })
  status: BotBroadcastCampaignStatusEnum;

  @Column({ name: 'total_audience_count', type: 'int', default: 0 })
  totalAudienceCount: number;

  @Column({ name: 'sent_success_count', type: 'int', default: 0 })
  sentSuccessCount: number;

  @Column({ name: 'sent_via_zns_count', type: 'int', default: 0 })
  sentViaZnsCount: number;

  @Column({ name: 'failed_or_blocked_count', type: 'int', default: 0 })
  failedOrBlockedCount: number;

  @Column({ name: 'circuit_breaker_tripped_reason', type: 'text', nullable: true, default: null })
  circuitBreakerTrippedReason: string | null;

  @Column({ name: 'started_at', type: 'timestamp', nullable: true, default: null })
  startedAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamp', nullable: true, default: null })
  completedAt: Date | null;
}

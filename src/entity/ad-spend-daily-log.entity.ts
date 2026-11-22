import { AdSpendPlatformEnum } from 'src/common/enum/procurement-finance.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

@Entity('ad_spend_daily_logs')
@Index('uq_ad_spend_shop_platform_ad_date', ['shopId', 'platform', 'adId', 'spendDate'], {
  unique: true,
})
@Index('idx_ad_spend_shop_date', ['shopId', 'spendDate'])
export class AdSpendDailyLogEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({
    name: 'platform',
    type: 'enum',
    enum: AdSpendPlatformEnum,
    default: AdSpendPlatformEnum.META_ADS,
  })
  platform: AdSpendPlatformEnum;

  @Column({
    name: 'channel_integration_id',
    type: 'varchar',
    length: 36,
    nullable: true,
    default: null,
  })
  channelIntegrationId: string | null;

  @Column({ name: 'campaign_id', type: 'varchar', length: 128 })
  campaignId: string;

  @Column({ name: 'campaign_name', type: 'varchar', length: 255 })
  campaignName: string;

  @Column({ name: 'ad_id', type: 'varchar', length: 128 })
  adId: string;

  @Column({ name: 'spend_date', type: 'varchar', length: 10 })
  spendDate: string;

  @Column({ name: 'spend_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  spendAmount: number;

  @Column({ name: 'impressions', type: 'int', default: 0 })
  impressions: number;

  @Column({ name: 'clicks', type: 'int', default: 0 })
  clicks: number;

  @Column({ name: 'messaging_conversations_started', type: 'int', default: 0 })
  messagingConversationsStarted: number;
}

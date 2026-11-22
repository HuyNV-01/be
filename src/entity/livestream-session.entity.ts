import { LivestreamSessionStatusEnum } from 'src/common/enum/livestream.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

export interface LivestreamPinnedSyntaxRule {
  syntaxCode: string;
  variantId: string;
  skuCode: string;
  productName: string;
  retailPrice: number;
  warehouseId: string;
  maxQtyPerComment: number;
  isPinnedActive: boolean;
}

export interface LivestreamLuckyWheelWinnerRecord {
  wonAt: string;
  externalUserId: string;
  customerName: string;
  commentText: string;
  giftVariantId: string | null;
  giftName: string;
}

@Entity('livestream_sessions')
@Index('idx_live_session_shop_status', ['shopId', 'status'])
@Index('idx_live_session_channel_video', ['channelIntegrationId', 'externalLiveVideoId'])
export class LivestreamSessionEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'channel_integration_id', type: 'varchar', length: 36 })
  channelIntegrationId: string;

  @Column({ name: 'external_live_video_id', type: 'varchar', length: 128 })
  externalLiveVideoId: string;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title: string;

  @Column({ name: 'default_warehouse_id', type: 'varchar', length: 36 })
  defaultWarehouseId: string;

  @Column({
    name: 'status',
    type: 'enum',
    enum: LivestreamSessionStatusEnum,
    default: LivestreamSessionStatusEnum.LIVE,
  })
  status: LivestreamSessionStatusEnum;

  @Column({ name: 'auto_hide_phone_comments', type: 'boolean', default: true })
  autoHidePhoneComments: boolean;

  @Column({ name: 'auto_print_k80_on_syntax_match', type: 'boolean', default: true })
  autoPrintK80OnSyntaxMatch: boolean;

  @Column({ name: 'auto_send_private_confirm_inbox', type: 'boolean', default: true })
  autoSendPrivateConfirmInbox: boolean;

  @Column({ name: 'pinned_syntax_rules_json', type: 'json' })
  pinnedSyntaxRulesJson: LivestreamPinnedSyntaxRule[];

  @Column({ name: 'next_print_sequence_no', type: 'int', default: 1 })
  nextPrintSequenceNo: number;

  @Column({ name: 'total_comments_harvested', type: 'int', default: 0 })
  totalCommentsHarvested: number;

  @Column({ name: 'total_hidden_phone_comments', type: 'int', default: 0 })
  totalHiddenPhoneComments: number;

  @Column({ name: 'total_carts_created', type: 'int', default: 0 })
  totalCartsCreated: number;

  @Column({ name: 'lucky_wheel_winners_json', type: 'json', nullable: true, default: null })
  luckyWheelWinnersJson: LivestreamLuckyWheelWinnerRecord[] | null;

  @Column({ name: 'started_at', type: 'timestamp', nullable: true, default: null })
  startedAt: Date | null;

  @Column({ name: 'ended_at', type: 'timestamp', nullable: true, default: null })
  endedAt: Date | null;
}

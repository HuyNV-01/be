import { LiveSessionCartStatusEnum } from 'src/common/enum/livestream.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

export interface LiveSessionCartLineItem {
  variantId: string;
  skuCode: string;
  syntaxCode: string;
  variantName: string;
  unitPrice: number;
  quantity: number;
  isLuckyWheelGift: boolean;
  commentId: string;
  commentText: string;
  printSequenceNo: number;
  addedAt: string;
}

@Entity('livestream_session_carts')
@Index('uq_live_cart_session_user', ['sessionId', 'externalUserId'], { unique: true })
@Index('idx_live_cart_shop_session_status', ['shopId', 'sessionId', 'status'])
export class LivestreamSessionCartEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'session_id', type: 'varchar', length: 36 })
  sessionId: string;

  @Column({ name: 'external_user_id', type: 'varchar', length: 128 })
  externalUserId: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36, nullable: true, default: null })
  customerId: string | null;

  @Column({ name: 'customer_name', type: 'varchar', length: 200 })
  customerName: string;

  @Column({ name: 'customer_phone_masked', type: 'varchar', length: 32, default: '' })
  customerPhoneMasked: string;

  @Column({ name: 'customer_phone_encrypted', type: 'text', nullable: true, default: null })
  customerPhoneEncrypted: string | null;

  @Column({ name: 'items_json', type: 'json' })
  itemsJson: LiveSessionCartLineItem[];

  @Column({ name: 'subtotal_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  subtotalAmount: number;

  @Column({
    name: 'status',
    type: 'enum',
    enum: LiveSessionCartStatusEnum,
    default: LiveSessionCartStatusEnum.OPEN,
  })
  status: LiveSessionCartStatusEnum;

  @Column({
    name: 'converted_order_id',
    type: 'varchar',
    length: 36,
    nullable: true,
    default: null,
  })
  convertedOrderId: string | null;

  @Column({ name: 'last_comment_at', type: 'timestamp', nullable: true, default: null })
  lastCommentAt: Date | null;
}

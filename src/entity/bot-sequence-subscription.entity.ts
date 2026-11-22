import { BotSequenceSubscriptionStatusEnum } from 'src/common/enum/bot-automation.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

@Entity('bot_sequence_subscriptions')
@Index('idx_bot_seq_shop_status', ['shopId', 'status', 'nextExecutionAt'])
@Index('idx_bot_seq_conv_status', ['conversationId', 'status'])
export class BotSequenceSubscriptionEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'flow_id', type: 'varchar', length: 36 })
  flowId: string;

  @Column({ name: 'conversation_id', type: 'varchar', length: 36 })
  conversationId: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36, nullable: true, default: null })
  customerId: string | null;

  @Column({ name: 'current_step_index', type: 'int', default: 0 })
  currentStepIndex: number;

  @Column({ name: 'total_steps', type: 'int', default: 0 })
  totalSteps: number;

  @Column({ name: 'next_execution_at', type: 'timestamp', nullable: true, default: null })
  nextExecutionAt: Date | null;

  @Column({
    name: 'pending_bull_job_id',
    type: 'varchar',
    length: 128,
    nullable: true,
    default: null,
  })
  pendingBullJobId: string | null;

  @Column({
    name: 'status',
    type: 'enum',
    enum: BotSequenceSubscriptionStatusEnum,
    default: BotSequenceSubscriptionStatusEnum.ACTIVE,
  })
  status: BotSequenceSubscriptionStatusEnum;

  @Column({ name: 'cancelled_reason', type: 'varchar', length: 255, nullable: true, default: null })
  cancelledReason: string | null;

  @Column({ name: 'completed_or_cancelled_at', type: 'timestamp', nullable: true, default: null })
  completedOrCancelledAt: Date | null;
}

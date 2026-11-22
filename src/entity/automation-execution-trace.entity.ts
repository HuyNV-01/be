import { AutomationDecisionStatusEnum, AutomationTraceSourceTypeEnum } from 'src/common/enum';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

export interface AutomationTraceActionResultItem {
  actionId: string;
  actionType: string;
  status: 'EXECUTED' | 'SKIPPED' | 'FAILED';
  detail?: string;
}

/**
 * Bảng nhật ký truy vết nhân quả tự động hóa được phân vùng theo tháng (created_at)
 * trong TablePartitionManagerService để đáp ứng lưu lượng hàng triệu sự kiện/tháng.
 */
@Entity('automation_execution_traces')
@Index('idx_auto_trace_shop_created', ['shopId', 'createdAt'])
@Index('idx_auto_trace_shop_corr', ['shopId', 'correlationId'])
@Index('idx_auto_trace_shop_conv', ['shopId', 'conversationId', 'createdAt'])
export class AutomationExecutionTraceEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @PrimaryColumn({ name: 'created_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'correlation_id', type: 'varchar', length: 64 })
  correlationId: string;

  @Column({ name: 'trigger_topic', type: 'varchar', length: 120 })
  triggerTopic: string;

  @Column({
    name: 'source_type',
    type: 'enum',
    enum: AutomationTraceSourceTypeEnum,
  })
  sourceType: AutomationTraceSourceTypeEnum;

  @Column({ name: 'source_id', type: 'varchar', length: 64 })
  sourceId: string;

  @Column({ name: 'source_name', type: 'varchar', length: 200 })
  sourceName: string;

  @Column({ name: 'conversation_id', type: 'varchar', length: 36, nullable: true, default: null })
  conversationId: string | null;

  @Column({ name: 'order_id', type: 'varchar', length: 36, nullable: true, default: null })
  orderId: string | null;

  @Column({ name: 'customer_id', type: 'varchar', length: 36, nullable: true, default: null })
  customerId: string | null;

  @Column({
    name: 'decision_status',
    type: 'enum',
    enum: AutomationDecisionStatusEnum,
    default: AutomationDecisionStatusEnum.EXECUTED,
  })
  decisionStatus: AutomationDecisionStatusEnum;

  @Column({ name: 'recursion_depth', type: 'int', default: 0 })
  recursionDepth: number;

  @Column({ name: 'duration_ms', type: 'int', default: 0 })
  durationMs: number;

  // Dữ liệu đã được sanitizer loại bỏ hoàn toàn SĐT plaintext và costPrice trước khi ghi DB
  @Column({ name: 'input_snapshot_json', type: 'json', nullable: true, default: null })
  inputSnapshotJson: Record<string, unknown> | null;

  @Column({ name: 'action_results_json', type: 'json', nullable: true, default: null })
  actionResultsJson: AutomationTraceActionResultItem[] | null;

  @Column({ name: 'error_message', type: 'text', nullable: true, default: null })
  errorMessage: string | null;
}

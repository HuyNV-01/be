import {
  BotFlowExecutionStatusEnum,
  BotFlowNodeTypeEnum,
} from 'src/common/enum/bot-automation.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

@Entity('bot_flow_execution_logs')
@Index('idx_bot_exec_shop_flow_created', ['shopId', 'flowId', 'createdAt'])
@Index('idx_bot_exec_conv_created', ['conversationId', 'createdAt'])
export class BotFlowExecutionLogEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'flow_id', type: 'varchar', length: 36 })
  flowId: string;

  @Column({ name: 'conversation_id', type: 'varchar', length: 36 })
  conversationId: string;

  @Column({ name: 'node_id', type: 'varchar', length: 64 })
  nodeId: string;

  @Column({ name: 'node_type', type: 'enum', enum: BotFlowNodeTypeEnum })
  nodeType: BotFlowNodeTypeEnum;

  @Column({
    name: 'execution_status',
    type: 'enum',
    enum: BotFlowExecutionStatusEnum,
    default: BotFlowExecutionStatusEnum.SUCCESS,
  })
  executionStatus: BotFlowExecutionStatusEnum;

  @Column({ name: 'input_payload_json', type: 'json', nullable: true, default: null })
  inputPayloadJson: Record<string, unknown> | null;

  @Column({ name: 'output_payload_json', type: 'json', nullable: true, default: null })
  outputPayloadJson: Record<string, unknown> | null;

  @Column({ name: 'error_message', type: 'text', nullable: true, default: null })
  errorMessage: string | null;

  @Column({ name: 'duration_ms', type: 'int', default: 0 })
  durationMs: number;
}

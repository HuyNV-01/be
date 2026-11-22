import {
  AiAgentConnectionStatusEnum,
  AiAgentTransportTypeEnum,
  AiSandboxToolNameEnum,
} from 'src/common/enum/ai-agent-bridge.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

export interface AiAgentRuntimeTelemetry {
  lastPingLatencyMs: number | null;
  activeSocketId: string | null;
  totalDraftsGenerated: number;
  totalAutopilotRepliesSent: number;
  totalToolCallsExecuted: number;
  lastErrorMessage: string | null;
}

export interface AiAgentRoutingPolicy {
  allowedChannelIds?: string[];
  allowedTagIds?: string[];
  blockedTagIds?: string[];
  activeHoursSchedule?: {
    timezone?: string;
    startHour?: number;
    endHour?: number;
    daysOfWeek?: number[];
  } | null;
  escalationTagId?: string | null;
  maxConsecutiveAutopilotTurns?: number;
}

@Entity('ai_agent_connections')
@Index('idx_ai_agent_shop_status', ['shopId', 'status'])
@Index('uq_ai_agent_key_hash', ['agentKeyHash'], { unique: true })
export class AiAgentConnectionEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'name', type: 'varchar', length: 160 })
  name: string;

  @Column({
    name: 'transport_type',
    type: 'enum',
    enum: AiAgentTransportTypeEnum,
    default: AiAgentTransportTypeEnum.REVERSE_WS,
  })
  transportType: AiAgentTransportTypeEnum;

  @Column({ name: 'endpoint_url', type: 'text', nullable: true, default: null })
  endpointUrl: string | null;

  // Lưu SHA-256 hash của khóa kết nối để xác thực /agent-bridge không lưu plaintext
  @Column({ name: 'agent_key_hash', type: 'varchar', length: 128 })
  agentKeyHash: string;

  @Column({ name: 'agent_key_prefix', type: 'varchar', length: 16 })
  agentKeyPrefix: string;

  @Column({ name: 'model_name', type: 'varchar', length: 120, default: 'qwen2.5:14b-instruct' })
  modelName: string;

  @Column({ name: 'system_prompt', type: 'text', nullable: true, default: null })
  systemPrompt: string | null;

  @Column({ name: 'allowed_tools_json', type: 'json' })
  allowedToolsJson: AiSandboxToolNameEnum[];

  @Column({
    name: 'confidence_threshold',
    type: 'decimal',
    precision: 4,
    scale: 3,
    default: 0.88,
  })
  confidenceThreshold: number;

  @Column({ name: 'is_default_for_shop', type: 'boolean', default: false })
  isDefaultForShop: boolean;

  @Column({
    name: 'status',
    type: 'enum',
    enum: AiAgentConnectionStatusEnum,
    default: AiAgentConnectionStatusEnum.OFFLINE,
  })
  status: AiAgentConnectionStatusEnum;

  @Column({ name: 'last_heartbeat_at', type: 'timestamp', nullable: true, default: null })
  lastHeartbeatAt: Date | null;

  @Column({ name: 'telemetry_json', type: 'json', nullable: true, default: null })
  telemetryJson: AiAgentRuntimeTelemetry | null;

  @Column({ name: 'routing_policy_json', type: 'json', nullable: true, default: null })
  routingPolicyJson: AiAgentRoutingPolicy | null;
}

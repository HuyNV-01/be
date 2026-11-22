import { BotFlowNodeTypeEnum, BotFlowTriggerTypeEnum } from 'src/common/enum/bot-automation.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

export interface BotFlowNodePosition {
  x: number;
  y: number;
}

export interface BotFlowNodeConfig {
  keywords?: string[];
  matchMode?: 'CONTAINS' | 'EXACT' | 'REGEX';
  autoLikeComment?: boolean;
  autoHideMode?: 'NEVER' | 'ALWAYS' | 'ONLY_WITH_PHONE';
  publicReplySpintax?: string;
  sendPrivateReply?: boolean;
  privateReplySpintax?: string;
  messageSpintax?: string;
  attachmentUrls?: string[];
  productVariantIds?: string[];
  quickReplies?: Array<{ title: string; payload: string; nextNodeId?: string }>;
  inputField?: 'PHONE' | 'ADDRESS' | 'HEIGHT_WEIGHT' | 'NOTE';
  promptSpintax?: string;
  validationErrorSpintax?: string;
  conditionType?: 'HAS_TAG' | 'CUSTOMER_TIER' | 'TRUST_SCORE_GTE' | 'HAS_PHONE' | 'IN_SHIFT_HOURS';
  conditionValue?: string | number | boolean;
  delayMinutes?: number;
  abortIfCustomerReplied?: boolean;
  abortIfOrderCreated?: boolean;
  addTagIds?: string[];
  removeTagIds?: string[];
  loyaltyPointsDelta?: number;
  variantId?: string;
  quantity?: number;
  handoffTarget?: 'LOCAL_AI_AGENT' | 'LEAST_BUSY_SALE' | 'SPECIFIC_AGENT';
  targetAgentId?: string;
}

export interface BotFlowNodeItem {
  id: string;
  type: BotFlowNodeTypeEnum;
  label: string;
  position: BotFlowNodePosition;
  config: BotFlowNodeConfig;
}

export interface BotFlowEdgeItem {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle?: 'DEFAULT' | 'TRUE' | 'FALSE';
  label?: string;
}

export interface BotSequenceStepDefinition {
  stepIndex: number;
  delayMinutesFromPrevious: number;
  messageSpintax: string;
  attachmentUrls?: string[];
  fallbackZaloZnsTemplateId?: string | null;
  includeDraftCartSummary?: boolean;
}

@Entity('bot_flow_graphs')
@Index('idx_bot_flow_shop_active', ['shopId', 'isActive', 'triggerType'])
export class BotFlowGraphEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'name', type: 'varchar', length: 200 })
  name: string;

  @Column({ name: 'description', type: 'text', nullable: true, default: null })
  description: string | null;

  @Column({
    name: 'trigger_type',
    type: 'enum',
    enum: BotFlowTriggerTypeEnum,
    default: BotFlowTriggerTypeEnum.POST_COMMENT,
  })
  triggerType: BotFlowTriggerTypeEnum;

  @Column({ name: 'target_channel_ids_json', type: 'json', nullable: true, default: null })
  targetChannelIdsJson: string[] | null;

  @Column({ name: 'target_post_ids_json', type: 'json', nullable: true, default: null })
  targetPostIdsJson: string[] | null;

  @Column({ name: 'target_ad_ids_json', type: 'json', nullable: true, default: null })
  targetAdIdsJson: string[] | null;

  @Column({ name: 'nodes_json', type: 'json' })
  nodesJson: BotFlowNodeItem[];

  @Column({ name: 'edges_json', type: 'json' })
  edgesJson: BotFlowEdgeItem[];

  @Column({ name: 'is_sequence_template', type: 'boolean', default: false })
  isSequenceTemplate: boolean;

  @Column({ name: 'sequence_steps_json', type: 'json', nullable: true, default: null })
  sequenceStepsJson: BotSequenceStepDefinition[] | null;

  @Column({ name: 'goal_cancel_tag_ids_json', type: 'json', nullable: true, default: null })
  goalCancelTagIdsJson: string[] | null;

  @Column({ name: 'total_triggered_count', type: 'int', default: 0 })
  totalTriggeredCount: number;

  @Column({ name: 'total_goal_converted_count', type: 'int', default: 0 })
  totalGoalConvertedCount: number;

  @Column({ name: 'is_active', type: 'boolean', default: false })
  isActive: boolean;
}

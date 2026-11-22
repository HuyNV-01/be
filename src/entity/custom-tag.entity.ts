import { AiHandlingModeEnum, PosOrderStatusEnum } from 'src/common/enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

export enum TagCategoryEnum {
  CONSULTATION_STATUS = 'CONSULTATION_STATUS',
  CUSTOMER_TIER = 'CUSTOMER_TIER',
  MESSAGE_BOOKMARK = 'MESSAGE_BOOKMARK',
  DELIVERY_ISSUE = 'DELIVERY_ISSUE',
  MARKETING_SOURCE = 'MARKETING_SOURCE',
}

export type TagApplicableScope = 'CONVERSATION' | 'MESSAGE' | 'CUSTOMER' | 'ORDER';

export type TagWorkflowActionType =
  | 'SEND_QUICK_REPLY'
  | 'ASSIGN_AGENT_OR_TEAM'
  | 'SET_SNOOZE'
  | 'UPDATE_CUSTOMER_TIER'
  | 'ADD_LOYALTY_POINTS'
  | 'ADD_INTERNAL_NOTE'
  | 'AUTO_ADD_OR_REMOVE_TAGS'
  | 'CALL_WEBHOOK'
  | 'TRIGGER_CUSTOM_EVENT'
  | 'EMIT_SOCKET_ALERT'
  | 'TRIGGER_BOT_FLOW'
  | 'ENROLL_BOT_SEQUENCE'
  | 'CANCEL_BOT_SEQUENCE'
  | 'SET_AI_AGENT_MODE'
  | 'DISPATCH_AI_AGENT_TASK'
  | 'SYNC_ORDER_TAG_AND_STATUS'
  | 'SEND_ZALO_ZNS_FALLBACK';

export interface TagWorkflowActionItem {
  id: string;
  actionType: TagWorkflowActionType;
  isEnabled: boolean;
  delaySeconds?: number;
  quickReplyTemplateId?: string;
  targetAgentUserId?: string;
  targetTeamCode?: string;
  snoozeMinutes?: number;
  snoozeNote?: string;
  customerTier?: 'NEW' | 'SILVER' | 'GOLD' | 'VIP' | 'BLACKLIST';
  loyaltyPointsDelta?: number;
  internalNoteText?: string;
  addTagIds?: string[];
  removeTagIds?: string[];
  webhookUrl?: string;
  webhookSecret?: string;
  customEventKey?: string;
  customEventPayload?: Record<string, unknown>;
  alertMessage?: string;
  // Các trường tùy chọn phục vụ 7 hành động liên kết Botcake, AI Agent, POS/OMS và Zalo ZNS
  targetFlowId?: string;
  startNodeId?: string;
  targetSequenceFlowId?: string;
  cancelSequenceReason?: string;
  aiHandlingMode?: AiHandlingModeEnum;
  targetAiAgentConnectionId?: string;
  aiTaskPrompt?: string;
  orderTagLabels?: string[];
  targetOrderStatus?: PosOrderStatusEnum;
  znsTemplateId?: string;
  znsTemplateParams?: Record<string, string | number>;
}

export interface TagWorkflowExecutionCondition {
  channelTypes?: string[];
  interactionTypes?: Array<'INBOX' | 'COMMENT' | 'LIVESTREAM' | 'MARKETPLACE'>;
  onlyWhenCustomerHasPhone?: boolean;
  cooldownMinutesPerConversation?: number;
}

export interface AutoTagRuleConfig {
  triggerEvent:
    | 'NER_PHONE_EXTRACTED'
    | 'NER_ADDRESS_EXTRACTED'
    | 'POS_DRAFT_CREATED'
    | 'POS_ORDER_CONFIRMED'
    | 'VIETQR_PAID'
    | 'CARRIER_DELIVERY_FAILED'
    | 'KEYWORD_MATCH'
    | 'CUSTOM_EVENT';
  customEventKey?: string;
  keywords?: string[];
  removeTagIdsOnApply?: string[];
}

@Entity('custom_tags')
@Index('uq_custom_tag_shop_slug', ['shopId', 'slug'], { unique: true })
@Index('idx_custom_tag_shop_cat_sort', ['shopId', 'category', 'sortOrder'])
export class CustomTagEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'name', type: 'varchar', length: 80 })
  name: string;

  @Column({ name: 'slug', type: 'varchar', length: 100 })
  slug: string;

  @Column({ name: 'description', type: 'varchar', length: 255, nullable: true, default: null })
  description: string | null;

  @Column({ name: 'color_hex', type: 'varchar', length: 16, default: '#3B82F6' })
  colorHex: string;

  @Column({ name: 'color_oklch', type: 'varchar', length: 64, default: 'oklch(0.62 0.19 259)' })
  colorOklch: string;

  @Column({
    name: 'category',
    type: 'enum',
    enum: TagCategoryEnum,
    default: TagCategoryEnum.CONSULTATION_STATUS,
  })
  category: TagCategoryEnum;

  @Column({ name: 'is_mutually_exclusive_group', type: 'boolean', default: false })
  isMutuallyExclusiveGroup: boolean;

  @Column({ name: 'applicable_scopes_json', type: 'json' })
  applicableScopesJson: TagApplicableScope[];

  @Column({ name: 'shortcut_key', type: 'varchar', length: 8, nullable: true, default: null })
  shortcutKey: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'auto_rule_config_json', type: 'json', nullable: true, default: null })
  autoRuleConfigJson: AutoTagRuleConfig | null;

  @Column({ name: 'linked_event_keys_json', type: 'json', nullable: true, default: null })
  linkedEventKeysJson: string[] | null;

  @Column({ name: 'on_apply_actions_json', type: 'json', nullable: true, default: null })
  onApplyActionsJson: TagWorkflowActionItem[] | null;

  @Column({ name: 'on_remove_actions_json', type: 'json', nullable: true, default: null })
  onRemoveActionsJson: TagWorkflowActionItem[] | null;

  @Column({ name: 'execution_condition_json', type: 'json', nullable: true, default: null })
  executionConditionJson: TagWorkflowExecutionCondition | null;

  @Column({ name: 'automation_execution_count', type: 'int', default: 0 })
  automationExecutionCount: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;
}

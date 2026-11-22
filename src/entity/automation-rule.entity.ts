import {
  AutomationDomainGroupEnum,
  ContentFilterOperatorEnum,
  DomainEventTopicEnum,
  PosOrderStatusEnum,
} from 'src/common/enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';
import { type TagWorkflowActionItem } from './custom-tag.entity';

export interface AutomationRuleTriggerFilter {
  channelIds?: string[];
  interactionTypes?: Array<'INBOX' | 'COMMENT' | 'LIVESTREAM' | 'MARKETPLACE'>;
  tagIds?: string[];
  fromOrderStatuses?: PosOrderStatusEnum[];
  toOrderStatuses?: PosOrderStatusEnum[];
  keywords?: string[];
  minOrderAmount?: number | null;
  customerTiers?: string[];
  onlyWhenCustomerHasPhone?: boolean;
}

export interface AutomationConditionLeaf {
  field: string;
  operator: ContentFilterOperatorEnum;
  value?: string | number | boolean | string[];
  accentInsensitive?: boolean;
}

export interface AutomationConditionGroup {
  logic: 'AND' | 'OR';
  negate?: boolean;
  conditions: AutomationConditionLeaf[];
  groups?: AutomationConditionGroup[];
}

@Entity('automation_rules')
@Index('uq_automation_rule_shop_code', ['shopId', 'code'], { unique: true })
@Index('idx_automation_rule_dispatch', ['shopId', 'triggerTopic', 'isActive', 'priority'])
export class AutomationRuleEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'code', type: 'varchar', length: 80 })
  code: string;

  @Column({ name: 'name', type: 'varchar', length: 160 })
  name: string;

  @Column({ name: 'description', type: 'varchar', length: 350, nullable: true, default: null })
  description: string | null;

  @Column({
    name: 'domain_group',
    type: 'enum',
    enum: AutomationDomainGroupEnum,
    default: AutomationDomainGroupEnum.INBOX_TAG,
  })
  domainGroup: AutomationDomainGroupEnum;

  @Column({ name: 'trigger_topic', type: 'varchar', length: 120 })
  triggerTopic: DomainEventTopicEnum;

  @Column({ name: 'trigger_filter_json', type: 'json', nullable: true, default: null })
  triggerFilterJson: AutomationRuleTriggerFilter | null;

  @Column({ name: 'conditions_json', type: 'json', nullable: true, default: null })
  conditionsJson: AutomationConditionGroup | null;

  @Column({ name: 'actions_json', type: 'json' })
  actionsJson: TagWorkflowActionItem[];

  @Column({ name: 'priority', type: 'int', default: 100 })
  priority: number;

  @Column({ name: 'cooldown_seconds', type: 'int', default: 0 })
  cooldownSeconds: number;

  // Bật true cho các thông báo giao vận bắt buộc (OMS) để vẫn gửi cho khách kể cả khi Sale vừa chat
  @Column({ name: 'bypass_human_override', type: 'boolean', default: false })
  bypassHumanOverride: boolean;

  @Column({
    name: 'source_filter_view_id',
    type: 'varchar',
    length: 36,
    nullable: true,
    default: null,
  })
  sourceFilterViewId: string | null;

  @Column({ name: 'execution_count', type: 'int', default: 0 })
  executionCount: number;

  @Column({ name: 'last_executed_at', type: 'timestamp', nullable: true, default: null })
  lastExecutedAt: Date | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;
}

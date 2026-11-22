import {
  ContentSentimentBandEnum,
  SavedFilterTargetScopeEnum,
  SavedFilterVisibilityScopeEnum,
} from 'src/common/enum';
import { Column, Entity, Index } from 'typeorm';

import { type AutomationConditionGroup } from './automation-rule.entity';
import { BaseModel } from './base-model';

export interface ContentMatcherRuleConfig {
  keywords?: string[];
  excludeKeywords?: string[];
  matchMode?: 'CONTAINS_ANY' | 'CONTAINS_ALL' | 'EXACT_PHRASE';
  accentInsensitive?: boolean;
  safeRegexPattern?: string | null;
  messageScope?: 'LAST_MESSAGE_ONLY' | 'LAST_5_MESSAGES' | 'ANY_MESSAGE';
  directionScope?: 'INBOUND_ONLY' | 'COMMENT_ONLY' | 'ALL';
  requiredIntents?: string[];
  sentimentBands?: ContentSentimentBandEnum[];
  requireImageAttachment?: boolean;
  requireExternalLink?: boolean;
  requirePhonePattern?: boolean;
  requireAddressPattern?: boolean;
  requireSkuMention?: boolean;
  minMessageLength?: number | null;
  maxMessageLength?: number | null;
}

@Entity('saved_filter_views')
@Index('idx_saved_filter_shop_scope', ['shopId', 'targetScope', 'visibilityScope', 'isActive'])
export class SavedFilterViewEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'name', type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'description', type: 'varchar', length: 300, nullable: true, default: null })
  description: string | null;

  @Column({
    name: 'target_scope',
    type: 'enum',
    enum: SavedFilterTargetScopeEnum,
    default: SavedFilterTargetScopeEnum.INBOX,
  })
  targetScope: SavedFilterTargetScopeEnum;

  @Column({
    name: 'visibility_scope',
    type: 'enum',
    enum: SavedFilterVisibilityScopeEnum,
    default: SavedFilterVisibilityScopeEnum.PERSONAL,
  })
  visibilityScope: SavedFilterVisibilityScopeEnum;

  @Column({ name: 'owner_user_id', type: 'varchar', length: 36 })
  ownerUserId: string;

  @Column({ name: 'target_team_code', type: 'varchar', length: 64, nullable: true, default: null })
  targetTeamCode: string | null;

  @Column({ name: 'icon_name', type: 'varchar', length: 48, default: 'Filter' })
  iconName: string;

  @Column({ name: 'color_oklch', type: 'varchar', length: 64, default: 'oklch(0.62 0.19 259)' })
  colorOklch: string;

  @Column({ name: 'is_pinned_to_tab_bar', type: 'boolean', default: false })
  isPinnedToTabBar: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'filter_ast_json', type: 'json' })
  filterAstJson: AutomationConditionGroup;

  @Column({ name: 'content_matcher_config_json', type: 'json', nullable: true, default: null })
  contentMatcherConfigJson: ContentMatcherRuleConfig | null;

  @Column({
    name: 'linked_automation_rule_id',
    type: 'varchar',
    length: 36,
    nullable: true,
    default: null,
  })
  linkedAutomationRuleId: string | null;

  @Column({ name: 'usage_count', type: 'int', default: 0 })
  usageCount: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;
}

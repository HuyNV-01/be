import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  AutomationDecisionStatusEnum,
  AutomationDomainGroupEnum,
  AutomationTraceSourceTypeEnum,
  DomainEventTopicEnum,
  PosOrderStatusEnum,
  SavedFilterTargetScopeEnum,
  SavedFilterVisibilityScopeEnum,
} from 'src/common/enum';
import {
  type AutomationConditionGroup,
  type AutomationRuleTriggerFilter,
} from 'src/entity/automation-rule.entity';
import { type TagWorkflowActionItem } from 'src/entity/custom-tag.entity';
import { type ContentMatcherRuleConfig } from 'src/entity/saved-filter-view.entity';

export class CreateAutomationRuleDto {
  @ApiProperty({ example: 'AUTO_HIDE_COMPETITOR_LINK' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  code: string;

  @ApiProperty({ example: 'Khiếu nại -> Tắt AI Autopilot & Bàn giao Quản lý' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(350)
  description?: string;

  @ApiProperty({ enum: AutomationDomainGroupEnum })
  @IsEnum(AutomationDomainGroupEnum)
  domainGroup: AutomationDomainGroupEnum;

  @ApiProperty({ enum: DomainEventTopicEnum })
  @IsEnum(DomainEventTopicEnum)
  triggerTopic: DomainEventTopicEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  triggerFilterJson?: AutomationRuleTriggerFilter;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  conditionsJson?: AutomationConditionGroup;

  @ApiProperty({ type: [Object] })
  @IsArray()
  actionsJson: TagWorkflowActionItem[];

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  priority?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  cooldownSeconds?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  bypassHumanOverride?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAutomationRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(350)
  description?: string;

  @ApiPropertyOptional({ enum: AutomationDomainGroupEnum })
  @IsOptional()
  @IsEnum(AutomationDomainGroupEnum)
  domainGroup?: AutomationDomainGroupEnum;

  @ApiPropertyOptional({ enum: DomainEventTopicEnum })
  @IsOptional()
  @IsEnum(DomainEventTopicEnum)
  triggerTopic?: DomainEventTopicEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  triggerFilterJson?: AutomationRuleTriggerFilter | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  conditionsJson?: AutomationConditionGroup | null;

  @ApiPropertyOptional({ type: [Object] })
  @IsOptional()
  @IsArray()
  actionsJson?: TagWorkflowActionItem[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  priority?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  cooldownSeconds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  bypassHumanOverride?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class DryRunAutomationRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sampleMessageText?: string;

  @ApiPropertyOptional({ enum: PosOrderStatusEnum })
  @IsOptional()
  @IsEnum(PosOrderStatusEnum)
  sampleOrderStatus?: PosOrderStatusEnum;
}

export class UpdateAutomationGovernanceConfigDto {
  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  humanOverrideCooldownMinutes?: number;

  @ApiPropertyOptional({ default: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  maxAutomationRecursionDepth?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  pauseBotTagIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  pauseAiTagIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  orderStatusToTagMappingJson?: Record<
    string,
    {
      addTagIds?: string[];
      removeTagIds?: string[];
      orderTagLabels?: string[];
      triggerBotFlowId?: string | null;
      zaloZnsTemplateId?: string | null;
      isEnabled?: boolean;
    }
  >;
}

export class QueryAutomationTracesDto {
  @ApiPropertyOptional({ enum: AutomationTraceSourceTypeEnum })
  @IsOptional()
  @IsEnum(AutomationTraceSourceTypeEnum)
  sourceType?: AutomationTraceSourceTypeEnum;

  @ApiPropertyOptional({ enum: AutomationDecisionStatusEnum })
  @IsOptional()
  @IsEnum(AutomationDecisionStatusEnum)
  decisionStatus?: AutomationDecisionStatusEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  correlationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  conversationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  orderId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  page?: number;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  limit?: number;
}

export class CreateSavedFilterViewDto {
  @ApiProperty({ example: 'Khách hỏi sỉ chưa có đơn' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiProperty({ enum: SavedFilterTargetScopeEnum })
  @IsEnum(SavedFilterTargetScopeEnum)
  targetScope: SavedFilterTargetScopeEnum;

  @ApiProperty({ enum: SavedFilterVisibilityScopeEnum })
  @IsEnum(SavedFilterVisibilityScopeEnum)
  visibilityScope: SavedFilterVisibilityScopeEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetTeamCode?: string;

  @ApiPropertyOptional({ default: 'Filter' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  iconName?: string;

  @ApiPropertyOptional({ default: 'oklch(0.62 0.19 259)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  colorOklch?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPinnedToTabBar?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @ApiProperty()
  @IsObject()
  filterAstJson: AutomationConditionGroup;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  contentMatcherConfigJson?: ContentMatcherRuleConfig;
}

export class UpdateSavedFilterViewDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ enum: SavedFilterVisibilityScopeEnum })
  @IsOptional()
  @IsEnum(SavedFilterVisibilityScopeEnum)
  visibilityScope?: SavedFilterVisibilityScopeEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  targetTeamCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  iconName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  colorOklch?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPinnedToTabBar?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  filterAstJson?: AutomationConditionGroup;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  contentMatcherConfigJson?: ContentMatcherRuleConfig | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PreviewSavedFilterViewDto {
  @ApiProperty({ enum: SavedFilterTargetScopeEnum })
  @IsEnum(SavedFilterTargetScopeEnum)
  targetScope: SavedFilterTargetScopeEnum;

  @ApiProperty()
  @IsObject()
  filterAstJson: AutomationConditionGroup;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  contentMatcherConfigJson?: ContentMatcherRuleConfig;
}

export class PromoteFilterViewToRuleDto {
  @ApiProperty({ example: 'RULE_FROM_WHOLESALE_FILTER' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  code: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @ApiProperty({ enum: DomainEventTopicEnum, default: DomainEventTopicEnum.CHAT_MESSAGE_INBOUND })
  @IsEnum(DomainEventTopicEnum)
  triggerTopic: DomainEventTopicEnum;

  @ApiProperty({ type: [Object] })
  @IsArray()
  actionsJson: TagWorkflowActionItem[];
}

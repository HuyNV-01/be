import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { RfmSegmentCodeEnum } from 'src/common/enum';
import { BotFlowTriggerTypeEnum } from 'src/common/enum/bot-automation.enum';
import {
  BotFlowEdgeItem,
  BotFlowNodeItem,
  BotSequenceStepDefinition,
} from 'src/entity/bot-flow-graph.entity';

export class UpsertBotFlowGraphDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  flowId?: string;

  @ApiProperty()
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ enum: BotFlowTriggerTypeEnum })
  @IsEnum(BotFlowTriggerTypeEnum)
  triggerType: BotFlowTriggerTypeEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetChannelIdsJson?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetPostIdsJson?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetAdIdsJson?: string[];

  @ApiProperty()
  @IsArray()
  nodesJson: BotFlowNodeItem[];

  @ApiProperty()
  @IsArray()
  edgesJson: BotFlowEdgeItem[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSequenceTemplate?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  sequenceStepsJson?: BotSequenceStepDefinition[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  goalCancelTagIdsJson?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SimulateBotFlowRunDto {
  @ApiProperty()
  @IsString()
  conversationId: string;

  @ApiProperty()
  @IsString()
  inboundText: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  commentId?: string;
}

export class EnrollSequence24hDto {
  @ApiProperty()
  @IsString()
  flowId: string;

  @ApiProperty()
  @IsString()
  conversationId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerId?: string;
}

export class DispatchTransactionalFallbackDto {
  @ApiProperty()
  @IsString()
  conversationId: string;

  @ApiProperty()
  @IsString()
  messageText: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  zaloZnsTemplateId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  znsTemplateData?: Record<string, string | number>;
}

export class CreateBroadcastCampaignDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty()
  @IsString()
  channelIntegrationId: string;

  @ApiPropertyOptional({ enum: RfmSegmentCodeEnum, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(RfmSegmentCodeEnum, { each: true })
  targetRfmSegmentsJson?: RfmSegmentCodeEnum[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetTagIdsJson?: string[];

  @ApiProperty()
  @IsString()
  messageSpintax: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  fallbackZnsTemplateId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowZaloZnsFallback?: boolean;

  @ApiProperty({ minimum: 15, maximum: 40 })
  @IsInt()
  @Min(15)
  @Max(40)
  rateLimitPerMinute: number;

  @ApiPropertyOptional({ minimum: 0.005, maximum: 0.05 })
  @IsOptional()
  @IsNumber()
  @Min(0.005)
  @Max(0.05)
  circuitBreakerErrorThreshold?: number;
}

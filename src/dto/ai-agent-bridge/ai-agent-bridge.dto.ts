import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  AiAgentTransportTypeEnum,
  AiSandboxToolNameEnum,
} from 'src/common/enum/ai-agent-bridge.enum';
import { AiHandlingModeEnum } from 'src/common/enum/permission.enum';

export class UpsertAiAgentConnectionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  connectionId?: string;

  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty({ enum: AiAgentTransportTypeEnum })
  @IsEnum(AiAgentTransportTypeEnum)
  transportType: AiAgentTransportTypeEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  endpointUrl?: string;

  @ApiProperty()
  @IsString()
  modelName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  systemPrompt?: string;

  @ApiProperty({ enum: AiSandboxToolNameEnum, isArray: true })
  @IsArray()
  @IsEnum(AiSandboxToolNameEnum, { each: true })
  allowedToolsJson: AiSandboxToolNameEnum[];

  @ApiProperty({ minimum: 0.5, maximum: 0.99 })
  @IsNumber()
  @Min(0.5)
  @Max(0.99)
  confidenceThreshold: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefaultForShop?: boolean;
}

export class UpsertAiKnowledgeDocDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  documentId?: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty()
  @IsString()
  category: string;

  @ApiProperty()
  @IsString()
  contentMarkdown: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keywordsJson?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ExecuteSandboxToolDto {
  @ApiProperty()
  @IsString()
  connectionId: string;

  @ApiProperty({ enum: AiSandboxToolNameEnum })
  @IsEnum(AiSandboxToolNameEnum)
  toolName: AiSandboxToolNameEnum;

  @ApiProperty()
  @IsObject()
  argumentsPayload: Record<string, unknown>;
}

export class UpdateConversationAiModeDto {
  @ApiProperty({ enum: AiHandlingModeEnum })
  @IsEnum(AiHandlingModeEnum)
  aiHandlingMode: AiHandlingModeEnum;
}

export class RequestAiCopilotDraftDto {
  @ApiProperty()
  @IsString()
  conversationId: string;

  @ApiProperty()
  @IsString()
  customerMessageText: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerId?: string;
}

export class SubmitLocalAgentDraftCallbackDto {
  @ApiProperty()
  @IsString()
  conversationId: string;

  @ApiProperty()
  @IsString()
  draftText: string;

  @ApiProperty({ minimum: 0, maximum: 1 })
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  usedTools?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  citedKnowledgeTitles?: string[];
}

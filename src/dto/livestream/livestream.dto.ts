import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { LivestreamSessionStatusEnum } from 'src/common/enum/livestream.enum';
import { LivestreamPinnedSyntaxRule } from 'src/entity/livestream-session.entity';

export class CreateLivestreamSessionDto {
  @ApiProperty()
  @IsString()
  channelIntegrationId: string;

  @ApiProperty()
  @IsString()
  externalLiveVideoId: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty()
  @IsString()
  defaultWarehouseId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoHidePhoneComments?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoPrintK80OnSyntaxMatch?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoSendPrivateConfirmInbox?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  pinnedSyntaxRulesJson?: LivestreamPinnedSyntaxRule[];
}

export class UpdateLivestreamSyntaxRulesDto {
  @ApiProperty()
  @IsArray()
  pinnedSyntaxRulesJson: LivestreamPinnedSyntaxRule[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoHidePhoneComments?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoPrintK80OnSyntaxMatch?: boolean;

  @ApiPropertyOptional({ enum: LivestreamSessionStatusEnum })
  @IsOptional()
  @IsEnum(LivestreamSessionStatusEnum)
  status?: LivestreamSessionStatusEnum;
}

export class IngestLiveCommentDto {
  @ApiProperty()
  @IsString()
  commentId: string;

  @ApiProperty()
  @IsString()
  externalUserId: string;

  @ApiProperty()
  @IsString()
  customerName: string;

  @ApiProperty()
  @IsString()
  commentText: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  hasSharedLivestream?: boolean;
}

export class SpinLuckyWheelDto {
  @ApiProperty()
  @IsString()
  keywordFilter: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireSharedLivestream?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  giftVariantId?: string;

  @ApiProperty()
  @IsString()
  giftName: string;

  @ApiProperty()
  @IsArray()
  eligibleCandidates: Array<{
    externalUserId: string;
    customerName: string;
    commentText: string;
    hasSharedLivestream?: boolean;
  }>;
}

export class ConvertLiveCartToOrderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  shippingFeeAmount?: number;
}

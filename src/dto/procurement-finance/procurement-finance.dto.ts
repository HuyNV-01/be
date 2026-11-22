import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import {
  AdSpendPlatformEnum,
  CashbookCategoryEnum,
  CashbookPaymentMethodEnum,
  CashbookTransactionTypeEnum,
  LandedCostAllocationMethodEnum,
} from 'src/common/enum/procurement-finance.enum';

export class UpsertSupplierDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  supplierId?: string;

  @ApiProperty()
  @IsString()
  supplierCode: string;

  @ApiProperty()
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contactName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  bankAccountInfo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreatePurchaseOrderDto {
  @ApiProperty()
  @IsString()
  supplierId: string;

  @ApiProperty()
  @IsString()
  warehouseId: string;

  @ApiProperty({ enum: LandedCostAllocationMethodEnum })
  @IsEnum(LandedCostAllocationMethodEnum)
  landedCostAllocationMethod: LandedCostAllocationMethodEnum;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  shippingLandedCostAmount: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  otherLandedCostAmount: number;

  @ApiProperty()
  @IsArray()
  items: Array<{
    variantId: string;
    orderedQty: number;
    supplierUnitPrice: number;
  }>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedDeliveryAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ReceivePurchaseOrderDto {
  @ApiProperty()
  @IsArray()
  receivedItems: Array<{
    variantId: string;
    receivedQty: number;
  }>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateCashbookTransactionDto {
  @ApiProperty({ enum: CashbookTransactionTypeEnum })
  @IsEnum(CashbookTransactionTypeEnum)
  transactionType: CashbookTransactionTypeEnum;

  @ApiProperty({ enum: CashbookCategoryEnum })
  @IsEnum(CashbookCategoryEnum)
  category: CashbookCategoryEnum;

  @ApiProperty({ enum: CashbookPaymentMethodEnum })
  @IsEnum(CashbookPaymentMethodEnum)
  paymentMethod: CashbookPaymentMethodEnum;

  @ApiProperty()
  @IsNumber()
  @Min(1)
  amount: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  counterpartyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  referenceType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  referenceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class RecordAdSpendDailyLogDto {
  @ApiProperty({ enum: AdSpendPlatformEnum })
  @IsEnum(AdSpendPlatformEnum)
  platform: AdSpendPlatformEnum;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  channelIntegrationId?: string;

  @ApiProperty()
  @IsString()
  campaignId: string;

  @ApiProperty()
  @IsString()
  campaignName: string;

  @ApiProperty()
  @IsString()
  adId: string;

  @ApiProperty({ example: '2026-11-21' })
  @IsString()
  spendDate: string;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  spendAmount: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  impressions?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  clicks?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  messagingConversationsStarted?: number;
}

export class DateRangeFinanceQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsString()
  fromDate?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsString()
  toDate?: string;
}

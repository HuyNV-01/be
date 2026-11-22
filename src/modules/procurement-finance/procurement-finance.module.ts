import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AdSpendDailyLogEntity } from 'src/entity/ad-spend-daily-log.entity';
import { CashbookTransactionEntity } from 'src/entity/cashbook-transaction.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { ProductVariantEntity } from 'src/entity/product-variant.entity';
import { PurchaseOrderEntity } from 'src/entity/purchase-order.entity';
import { ShopMemberEntity } from 'src/entity/shop-member.entity';
import { ShopWorkspaceEntity } from 'src/entity/shop-workspace.entity';
import { SupplierEntity } from 'src/entity/supplier.entity';
import { WarehouseStockItemEntity } from 'src/entity/warehouse-stock-item.entity';
import { WarehouseEntity } from 'src/entity/warehouse.entity';
import { CatalogPosModule } from 'src/modules/catalog-pos/catalog-pos.module';
import { IamModule } from 'src/modules/iam/iam.module';

import { ProcurementFinanceController } from './procurement-finance.controller';
import { CashbookAndDebtService } from './services/cashbook-and-debt.service';
import { FinancePnlAndWorkforceService } from './services/finance-pnl-and-workforce.service';
import { ProcurementPoMacService } from './services/procurement-po-mac.service';

@Module({
  imports: [
    IamModule,
    CatalogPosModule,
    TypeOrmModule.forFeature([
      SupplierEntity,
      PurchaseOrderEntity,
      ProductVariantEntity,
      WarehouseEntity,
      WarehouseStockItemEntity,
      CashbookTransactionEntity,
      AdSpendDailyLogEntity,
      PosOrderEntity,
      ShopWorkspaceEntity,
      ShopMemberEntity,
      ConversationEntity,
    ]),
  ],
  controllers: [ProcurementFinanceController],
  providers: [ProcurementPoMacService, CashbookAndDebtService, FinancePnlAndWorkforceService],
  exports: [ProcurementPoMacService, CashbookAndDebtService, FinancePnlAndWorkforceService],
})
export class ProcurementFinanceModule {}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { Request } from 'express';
import { PermissionCodeEnum } from 'src/common/enum/permission.enum';
import { CashbookTransactionTypeEnum } from 'src/common/enum/procurement-finance.enum';
import { DBaseRes } from 'src/dto/base-res.dto';
import {
  CreateCashbookTransactionDto,
  CreatePurchaseOrderDto,
  DateRangeFinanceQueryDto,
  ReceivePurchaseOrderDto,
  RecordAdSpendDailyLogDto,
  UpsertSupplierDto,
} from 'src/dto/procurement-finance/procurement-finance.dto';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import {
  RequireShopPermissions,
  ShopPermissionGuard,
} from 'src/modules/iam/guards/shop-permission.guard';
import { FieldLevelSecurityInterceptor } from 'src/modules/iam/interceptors/field-level-security.interceptor';

import { CashbookAndDebtService } from './services/cashbook-and-debt.service';
import { FinancePnlAndWorkforceService } from './services/finance-pnl-and-workforce.service';
import { ProcurementPoMacService } from './services/procurement-po-mac.service';

type AuthedReq = Request & { user: { id: string } };

@ApiTags('M14/M10 Procurement PO + MAC, Cashbook, AR/AP, Workforce & 5-Pillar P&L (T12)')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ShopPermissionGuard)
@UseInterceptors(FieldLevelSecurityInterceptor)
@Controller('procurement-finance')
export class ProcurementFinanceController {
  constructor(
    private readonly procurementService: ProcurementPoMacService,
    private readonly cashbookService: CashbookAndDebtService,
    private readonly financeService: FinancePnlAndWorkforceService,
  ) {}

  @Get(':shopId/suppliers')
  @RequireShopPermissions(PermissionCodeEnum.PROCUREMENT_SUPPLIER_MANAGE)
  @ApiOperation({ summary: 'F14.1: Danh sách Nhà cung cấp & số dư công nợ phải trả (AP)' })
  async listSuppliers(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.procurementService.listSuppliers(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched suppliers successfully',
      data,
    };
  }

  @Post(':shopId/suppliers')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.PROCUREMENT_SUPPLIER_MANAGE)
  @ApiOperation({ summary: 'F14.1: Thêm mới hoặc cập nhật Nhà cung cấp' })
  async upsertSupplier(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: UpsertSupplierDto,
  ): Promise<DBaseRes> {
    const data = await this.procurementService.upsertSupplier(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Upserted supplier successfully',
      data,
    };
  }

  @Get(':shopId/purchase-orders')
  @RequireShopPermissions(PermissionCodeEnum.PROCUREMENT_PO_VIEW_COST)
  @ApiOperation({ summary: 'F14.2: Danh sách Đơn đặt hàng nhập kho (PO)' })
  async listPurchaseOrders(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.procurementService.listPurchaseOrders(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched purchase orders successfully',
      data,
    };
  }

  @Post(':shopId/purchase-orders')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.PROCUREMENT_PO_CREATE)
  @ApiOperation({ summary: 'F14.2: Tạo Đơn đặt hàng NCC (PO) kèm phân bổ Landed Cost' })
  async createPurchaseOrder(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: CreatePurchaseOrderDto,
  ): Promise<DBaseRes> {
    const data = await this.procurementService.createPurchaseOrder(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Created purchase order with landed cost allocation successfully',
      data,
    };
  }

  @Post(':shopId/purchase-orders/:poId/receive')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.PROCUREMENT_PO_CREATE)
  @ApiOperation({
    summary: 'F14.2: Xác nhận nhập kho PO & tự động tính lại Giá vốn Bình quân Gia quyền (MAC)',
  })
  async receivePurchaseOrder(
    @Param('shopId') shopId: string,
    @Param('poId') poId: string,
    @Req() req: AuthedReq,
    @Body() dto: ReceivePurchaseOrderDto,
  ): Promise<DBaseRes> {
    const data = await this.procurementService.receivePurchaseOrderAndRecalculateMac(
      shopId,
      poId,
      req.user.id,
      dto,
    );
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Received purchase order and recalculated moving average cost successfully',
      data,
    };
  }

  @Get(':shopId/cashbook')
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_CASHBOOK_MANAGE)
  @ApiOperation({ summary: 'F14.3: Sổ quỹ Thu / Chi tiền mặt & ngân hàng' })
  async listCashbook(
    @Param('shopId') shopId: string,
    @Query('transactionType') transactionType?: CashbookTransactionTypeEnum,
  ): Promise<DBaseRes> {
    const data = await this.cashbookService.listTransactions(shopId, transactionType);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched cashbook transactions successfully',
      data,
    };
  }

  @Post(':shopId/cashbook')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_CASHBOOK_MANAGE)
  @ApiOperation({ summary: 'F14.3: Lập Phiếu Thu / Phiếu Chi Sổ quỹ' })
  async createCashbookTx(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: CreateCashbookTransactionDto,
  ): Promise<DBaseRes> {
    const data = await this.cashbookService.recordTransaction(shopId, req.user.id, dto, false);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Recorded cashbook transaction successfully',
      data,
    };
  }

  @Get(':shopId/debt-ledger')
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_DEBT_LEDGER_VIEW)
  @ApiOperation({ summary: 'F14.4: Sổ công nợ 2 đầu (Phải thu ĐVVC AR & Phải trả NCC AP)' })
  async getDebtLedger(@Param('shopId') shopId: string): Promise<DBaseRes> {
    const data = await this.cashbookService.getArApDebtLedger(shopId);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched AR/AP debt ledger successfully',
      data,
    };
  }

  @Get(':shopId/ad-spend')
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_PNL_STATEMENT_VIEW)
  @ApiOperation({ summary: 'F14.5: Nhật ký chi phí quảng cáo Meta/TikTok Ads theo ngày' })
  async listAdSpend(
    @Param('shopId') shopId: string,
    @Query() query: DateRangeFinanceQueryDto,
  ): Promise<DBaseRes> {
    const data = await this.financeService.listAdSpendLogs(shopId, query);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched daily ad spend logs successfully',
      data,
    };
  }

  @Post(':shopId/ad-spend')
  @HttpCode(HttpStatus.OK)
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_PNL_STATEMENT_VIEW)
  @ApiOperation({ summary: 'F14.5: Đồng bộ / Ghi nhận chi phí quảng cáo ngày' })
  async upsertAdSpend(
    @Param('shopId') shopId: string,
    @Req() req: AuthedReq,
    @Body() dto: RecordAdSpendDailyLogDto,
  ): Promise<DBaseRes> {
    const data = await this.financeService.upsertAdSpendDailyLog(shopId, req.user.id, dto);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Recorded daily ad spend log successfully',
      data,
    };
  }

  @Get(':shopId/pnl-statement')
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_PNL_STATEMENT_VIEW)
  @ApiOperation({ summary: 'F10.1/F10.2/F14.6: Báo cáo Lãi Lỗ Ròng Thực Nhận 5 Trụ cột & CIR' })
  async getPnlStatement(
    @Param('shopId') shopId: string,
    @Query() query: DateRangeFinanceQueryDto,
  ): Promise<DBaseRes> {
    const data = await this.financeService.getFivePillarPnlStatement(shopId, query);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched five-pillar P&L statement successfully',
      data,
    };
  }

  @Get(':shopId/workforce/commissions')
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_COMMISSION_REPORT_VIEW)
  @ApiOperation({ summary: 'F10.3: Báo cáo Chia hoa hồng đa điểm chạm (Estimated vs Realized)' })
  async getCommissions(
    @Param('shopId') shopId: string,
    @Query() query: DateRangeFinanceQueryDto,
  ): Promise<DBaseRes> {
    const data = await this.financeService.getMultiTouchCommissionReport(shopId, query);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched multi-touch commission report successfully',
      data,
    };
  }

  @Get(':shopId/workforce/performance')
  @RequireShopPermissions(PermissionCodeEnum.FINANCE_COMMISSION_REPORT_VIEW)
  @ApiOperation({ summary: 'F10.4: Bảng điểm hiệu suất trực ca & SLA nhân sự' })
  async getWorkforcePerformance(
    @Param('shopId') shopId: string,
    @Query() query: DateRangeFinanceQueryDto,
  ): Promise<DBaseRes> {
    const data = await this.financeService.getWorkforceSlaPerformance(shopId, query);
    return {
      status: HttpStatus.OK,
      code: HttpStatus.OK,
      message: 'Fetched workforce SLA performance report successfully',
      data,
    };
  }
}

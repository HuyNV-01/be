import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { PosOrderStatusEnum } from 'src/common/enum';
import {
  CashbookCategoryEnum,
  CashbookTransactionTypeEnum,
} from 'src/common/enum/procurement-finance.enum';
import {
  DateRangeFinanceQueryDto,
  RecordAdSpendDailyLogDto,
} from 'src/dto/procurement-finance/procurement-finance.dto';
import { AdSpendDailyLogEntity } from 'src/entity/ad-spend-daily-log.entity';
import { CashbookTransactionEntity } from 'src/entity/cashbook-transaction.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { ShopMemberEntity } from 'src/entity/shop-member.entity';
import { ShopWorkspaceEntity } from 'src/entity/shop-workspace.entity';
import { Between, Repository } from 'typeorm';

@Injectable()
export class FinancePnlAndWorkforceService {
  constructor(
    @InjectRepository(AdSpendDailyLogEntity)
    private readonly adSpendRepo: Repository<AdSpendDailyLogEntity>,
    @InjectRepository(PosOrderEntity)
    private readonly orderRepo: Repository<PosOrderEntity>,
    @InjectRepository(CashbookTransactionEntity)
    private readonly cashbookRepo: Repository<CashbookTransactionEntity>,
    @InjectRepository(ShopWorkspaceEntity)
    private readonly shopRepo: Repository<ShopWorkspaceEntity>,
    @InjectRepository(ShopMemberEntity)
    private readonly memberRepo: Repository<ShopMemberEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
  ) {}

  private resolveDateBounds(query: DateRangeFinanceQueryDto): {
    startDate: Date;
    endDate: Date;
    fromStr: string;
    toStr: string;
  } {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const startDate = query.fromDate ? new Date(`${query.fromDate}T00:00:00.000Z`) : firstDay;
    const endDate = query.toDate ? new Date(`${query.toDate}T23:59:59.999Z`) : now;
    return {
      startDate,
      endDate,
      fromStr: startDate.toISOString().slice(0, 10),
      toStr: endDate.toISOString().slice(0, 10),
    };
  }

  public async upsertAdSpendDailyLog(
    shopId: string,
    userId: string,
    dto: RecordAdSpendDailyLogDto,
  ): Promise<AdSpendDailyLogEntity> {
    let log = await this.adSpendRepo.findOne({
      where: {
        shopId,
        platform: dto.platform,
        adId: dto.adId,
        spendDate: dto.spendDate,
      },
    });
    if (!log) {
      log = this.adSpendRepo.create({
        shopId,
        platform: dto.platform,
        adId: dto.adId,
        spendDate: dto.spendDate,
        createdBy: userId,
      });
    } else {
      log.updatedBy = userId;
    }

    log.channelIntegrationId = dto.channelIntegrationId ?? null;
    log.campaignId = dto.campaignId;
    log.campaignName = dto.campaignName;
    log.spendAmount = Number(dto.spendAmount);
    log.impressions = dto.impressions ?? 0;
    log.clicks = dto.clicks ?? 0;
    log.messagingConversationsStarted = dto.messagingConversationsStarted ?? 0;
    return this.adSpendRepo.save(log);
  }

  public async listAdSpendLogs(
    shopId: string,
    query: DateRangeFinanceQueryDto,
  ): Promise<AdSpendDailyLogEntity[]> {
    const { fromStr, toStr } = this.resolveDateBounds(query);
    return this.adSpendRepo.find({
      where: { shopId, spendDate: Between(fromStr, toStr) },
      order: { spendDate: 'DESC' },
    });
  }

  /**
   * Chia Hoa Hồng Nhân Sự Đa Điểm Chạm (F10.3):
   * Tách bạch Estimated Commission (đơn đã chốt) vs Realized Commission (đơn DELIVERED_RECONCILED)
   * và tự động khấu trừ nếu đơn bị hoàn (RETURNED).
   */
  public async getMultiTouchCommissionReport(
    shopId: string,
    query: DateRangeFinanceQueryDto,
  ): Promise<{
    splitConfig: {
      leadCollectorWeight: number;
      orderCloserWeight: number;
      deductOnReturnedOrder: boolean;
    };
    commissionRatePercent: number;
    agents: Array<{
      agentId: string;
      attributedOrderCount: number;
      reconciledOrderCount: number;
      returnedOrderCount: number;
      estimatedRevenue: number;
      realizedRevenue: number;
      estimatedCommission: number;
      realizedCommission: number;
      returnedDeductionAmount: number;
    }>;
  }> {
    const { startDate, endDate } = this.resolveDateBounds(query);
    const [shop, orders] = await Promise.all([
      this.shopRepo.findOne({ where: { id: shopId } }),
      this.orderRepo.find({
        where: { shopId, createdAt: Between(startDate, endDate) },
      }),
    ]);

    const splitConfig = shop?.commissionSplitConfigJson ?? {
      leadCollectorWeight: 0.4,
      orderCloserWeight: 0.6,
      deductOnReturnedOrder: true,
    };
    const commissionRatePercent = 3; // 3% doanh thu thuần mặc định
    const rate = commissionRatePercent / 100;

    const agentMap = new Map<
      string,
      {
        agentId: string;
        attributedOrderCount: number;
        reconciledOrderCount: number;
        returnedOrderCount: number;
        estimatedRevenue: number;
        realizedRevenue: number;
        estimatedCommission: number;
        realizedCommission: number;
        returnedDeductionAmount: number;
      }
    >();

    const ensureAgent = (agentId: string) => {
      let row = agentMap.get(agentId);
      if (!row) {
        row = {
          agentId,
          attributedOrderCount: 0,
          reconciledOrderCount: 0,
          returnedOrderCount: 0,
          estimatedRevenue: 0,
          realizedRevenue: 0,
          estimatedCommission: 0,
          realizedCommission: 0,
          returnedDeductionAmount: 0,
        };
        agentMap.set(agentId, row);
      }
      return row;
    };

    for (const order of orders) {
      if (order.status === PosOrderStatusEnum.CANCELLED) continue;
      const revenue = Number(order.subtotalAmount || 0) - Number(order.discountAmount || 0);
      const collectorId = order.leadCollectorAgentId || order.closerAgentId || order.createdBy;
      const closerId = order.closerAgentId || order.createdBy;
      if (!collectorId && !closerId) continue;

      const shares: Array<{ agentId: string; weight: number }> =
        collectorId && closerId && collectorId !== closerId
          ? [
              { agentId: collectorId, weight: splitConfig.leadCollectorWeight },
              { agentId: closerId, weight: splitConfig.orderCloserWeight },
            ]
          : [{ agentId: (closerId || collectorId) as string, weight: 1 }];

      const isReconciled = order.status === PosOrderStatusEnum.DELIVERED_RECONCILED;
      const isReturned =
        order.status === PosOrderStatusEnum.RETURNED_RESTOCKED ||
        order.status === PosOrderStatusEnum.RETURNING;

      for (const share of shares) {
        const row = ensureAgent(share.agentId);
        const revShare = revenue * share.weight;
        const commShare = revShare * rate;

        row.attributedOrderCount += 1;
        row.estimatedRevenue += revShare;
        row.estimatedCommission += commShare;

        if (isReconciled) {
          row.reconciledOrderCount += 1;
          row.realizedRevenue += revShare;
          row.realizedCommission += commShare;
        } else if (isReturned && splitConfig.deductOnReturnedOrder) {
          row.returnedOrderCount += 1;
          row.returnedDeductionAmount += commShare;
        }
      }
    }

    const agents = Array.from(agentMap.values()).map((r) => ({
      ...r,
      estimatedRevenue: Number(r.estimatedRevenue.toFixed(2)),
      realizedRevenue: Number(r.realizedRevenue.toFixed(2)),
      estimatedCommission: Number(r.estimatedCommission.toFixed(2)),
      realizedCommission: Number(
        Math.max(0, r.realizedCommission - r.returnedDeductionAmount).toFixed(2),
      ),
      returnedDeductionAmount: Number(r.returnedDeductionAmount.toFixed(2)),
    }));

    return { splitConfig, commissionRatePercent, agents };
  }

  /**
   * Bảng điểm hiệu suất & SLA nhân sự trực ca (F10.4).
   */
  public async getWorkforceSlaPerformance(
    shopId: string,
    query: DateRangeFinanceQueryDto,
  ): Promise<
    Array<{
      userId: string;
      role: string;
      handledConversations: number;
      slaBreachedCount: number;
      ghostedCount: number;
      phoneCollectedCount: number;
      orderCreatedCount: number;
      conversionRatePercent: number;
      slaCompliancePercent: number;
    }>
  > {
    const { startDate, endDate } = this.resolveDateBounds(query);
    const [members, conversations] = await Promise.all([
      this.memberRepo.find({ where: { shopId } }),
      this.conversationRepo.find({
        where: { shopId, createdAt: Between(startDate, endDate) },
      }),
    ]);

    return members.map((m) => {
      const assigned = conversations.filter((c) => c.assignedAgentId === m.userId);
      const handled = assigned.length;
      const breached = assigned.filter((c) => c.isSlaBreached).length;
      const ghosted = assigned.filter((c) => c.isGhostedByAgent).length;
      const phones = assigned.filter((c) => c.hasPhoneCollected).length;
      const orders = assigned.filter((c) => c.hasOrderCreated).length;

      return {
        userId: m.userId,
        role: m.role,
        handledConversations: handled,
        slaBreachedCount: breached,
        ghostedCount: ghosted,
        phoneCollectedCount: phones,
        orderCreatedCount: orders,
        conversionRatePercent: handled > 0 ? Number(((orders / handled) * 100).toFixed(2)) : 0,
        slaCompliancePercent:
          handled > 0 ? Number((((handled - breached) / handled) * 100).toFixed(2)) : 100,
      };
    });
  }

  /**
   * Báo Cáo Lãi Lỗ Ròng Thực Nhận 5 Trụ Cột (F10.1, F10.2, F14.5, F14.6):
   * Realized Net Profit = Realized Revenue - COGS - Shipping & Return Loss - Ad Spend - Staff Commission - Operating Expenses
   */
  public async getFivePillarPnlStatement(
    shopId: string,
    query: DateRangeFinanceQueryDto,
  ): Promise<{
    period: { fromDate: string; toDate: string };
    pillar1BookedGmv: number;
    pillar2InTransitAndPendingCod: number;
    pillar3RealizedRevenue: number;
    pillar4CostBreakdown: {
      cogsAmount: number;
      shippingAndReturnLossAmount: number;
      adSpendAmount: number;
      staffCommissionAmount: number;
      operatingExpensesAmount: number;
      totalCostsAmount: number;
    };
    pillar5RealizedNetProfit: number;
    metrics: {
      netProfitMarginPercent: number;
      cirPercent: number;
      returnRatePercent: number;
      totalOrdersCount: number;
      reconciledOrdersCount: number;
      returnedOrdersCount: number;
    };
  }> {
    const { startDate, endDate, fromStr, toStr } = this.resolveDateBounds(query);

    const [orders, adLogs, cashbookPayments, commissionReport] = await Promise.all([
      this.orderRepo.find({ where: { shopId, createdAt: Between(startDate, endDate) } }),
      this.adSpendRepo.find({ where: { shopId, spendDate: Between(fromStr, toStr) } }),
      this.cashbookRepo.find({
        where: {
          shopId,
          transactionType: CashbookTransactionTypeEnum.PAYMENT_OUT,
          transactionDate: Between(startDate, endDate),
        },
      }),
      this.getMultiTouchCommissionReport(shopId, query),
    ]);

    let bookedGmv = 0;
    let inTransitAndPendingCod = 0;
    let realizedRevenue = 0;
    let cogsAmount = 0;
    let shippingAndReturnLossAmount = 0;
    let reconciledOrdersCount = 0;
    let returnedOrdersCount = 0;

    for (const order of orders) {
      if (order.status === PosOrderStatusEnum.CANCELLED) continue;
      const totalOrderVal = Number(order.totalPayableAmount || 0);
      bookedGmv += totalOrderVal;

      if (
        order.status === PosOrderStatusEnum.HANDED_TO_CARRIER ||
        order.status === PosOrderStatusEnum.IN_TRANSIT ||
        order.status === PosOrderStatusEnum.DELIVERY_FAILED_RESCUE ||
        order.status === PosOrderStatusEnum.DELIVERED
      ) {
        inTransitAndPendingCod += Number(order.codCollectAmount || 0);
      }

      if (order.status === PosOrderStatusEnum.DELIVERED_RECONCILED) {
        reconciledOrdersCount += 1;
        realizedRevenue += totalOrderVal;
        cogsAmount += Number(order.cogsSnapshotAmount || 0);
        const carrierActual = Number(
          order.shippingFeeCarrierActual ?? order.shippingFeeCarrierEstimated ?? 0,
        );
        const customerPaidShip = Number(order.shippingFeeAmount || 0);
        if (carrierActual > customerPaidShip) {
          shippingAndReturnLossAmount += carrierActual - customerPaidShip;
        }
      }

      if (
        order.status === PosOrderStatusEnum.RETURNED_RESTOCKED ||
        order.status === PosOrderStatusEnum.RETURNING
      ) {
        returnedOrdersCount += 1;
        shippingAndReturnLossAmount +=
          Number(order.shippingFeeCarrierActual ?? order.shippingFeeCarrierEstimated ?? 0) +
          Number(order.returnShippingFeeAmount || 0);
      }
    }

    const adSpendAmount = adLogs.reduce((sum, l) => sum + Number(l.spendAmount || 0), 0);
    const staffCommissionAmount = commissionReport.agents.reduce(
      (sum, a) => sum + Number(a.realizedCommission || 0),
      0,
    );
    const operatingExpensesAmount = cashbookPayments
      .filter((tx) =>
        [
          CashbookCategoryEnum.PACKAGING_COST,
          CashbookCategoryEnum.OPERATING_EXPENSE,
          CashbookCategoryEnum.OTHER_EXPENSE,
        ].includes(tx.category),
      )
      .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

    const totalCostsAmount =
      cogsAmount +
      shippingAndReturnLossAmount +
      adSpendAmount +
      staffCommissionAmount +
      operatingExpensesAmount;
    const realizedNetProfit = realizedRevenue - totalCostsAmount;

    const validOrdersCount = orders.filter((o) => o.status !== PosOrderStatusEnum.CANCELLED).length;
    const cirPercent = bookedGmv > 0 ? Number(((adSpendAmount / bookedGmv) * 100).toFixed(2)) : 0;
    const netProfitMarginPercent =
      realizedRevenue > 0 ? Number(((realizedNetProfit / realizedRevenue) * 100).toFixed(2)) : 0;
    const returnRatePercent =
      validOrdersCount > 0
        ? Number(((returnedOrdersCount / validOrdersCount) * 100).toFixed(2))
        : 0;

    return {
      period: { fromDate: fromStr, toDate: toStr },
      pillar1BookedGmv: Number(bookedGmv.toFixed(2)),
      pillar2InTransitAndPendingCod: Number(inTransitAndPendingCod.toFixed(2)),
      pillar3RealizedRevenue: Number(realizedRevenue.toFixed(2)),
      pillar4CostBreakdown: {
        cogsAmount: Number(cogsAmount.toFixed(2)),
        shippingAndReturnLossAmount: Number(shippingAndReturnLossAmount.toFixed(2)),
        adSpendAmount: Number(adSpendAmount.toFixed(2)),
        staffCommissionAmount: Number(staffCommissionAmount.toFixed(2)),
        operatingExpensesAmount: Number(operatingExpensesAmount.toFixed(2)),
        totalCostsAmount: Number(totalCostsAmount.toFixed(2)),
      },
      pillar5RealizedNetProfit: Number(realizedNetProfit.toFixed(2)),
      metrics: {
        netProfitMarginPercent,
        cirPercent,
        returnRatePercent,
        totalOrdersCount: validOrdersCount,
        reconciledOrdersCount,
        returnedOrdersCount,
      },
    };
  }
}

import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';

import { DomainEventTopicEnum } from 'src/common/enum';
import { AiSandboxToolNameEnum } from 'src/common/enum/ai-agent-bridge.enum';
import { AiAgentConnectionEntity } from 'src/entity/ai-agent-connection.entity';
import { ConversationEntity } from 'src/entity/conversation.entity';
import { CustomTagEntity } from 'src/entity/custom-tag.entity';
import { CustomerProfileEntity } from 'src/entity/customer-profile.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { ProductVariantEntity } from 'src/entity/product-variant.entity';
import { WarehouseStockItemEntity } from 'src/entity/warehouse-stock-item.entity';
import { ConversationTaggingService } from 'src/modules/tags/services/conversation-tagging.service';
import { ILike, In, Repository } from 'typeorm';

@Injectable()
export class AgentToolSandboxService {
  constructor(
    @InjectRepository(AiAgentConnectionEntity)
    private readonly connectionRepo: Repository<AiAgentConnectionEntity>,
    @InjectRepository(ProductVariantEntity)
    private readonly variantRepo: Repository<ProductVariantEntity>,
    @InjectRepository(WarehouseStockItemEntity)
    private readonly stockRepo: Repository<WarehouseStockItemEntity>,
    @InjectRepository(CustomerProfileEntity)
    private readonly customerRepo: Repository<CustomerProfileEntity>,
    @InjectRepository(PosOrderEntity)
    private readonly orderRepo: Repository<PosOrderEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(CustomTagEntity)
    private readonly tagRepo: Repository<CustomTagEntity>,
    private readonly eventEmitter: EventEmitter2,
    private readonly conversationTaggingService: ConversationTaggingService,
  ) {}

  /**
   * Thực thi 1 trong 8 công cụ nghiệp vụ an toàn bên trong Hộp cát (F08.2).
   * Bắt buộc kiểm tra whitelist của connection và tuyệt đối loại bỏ costPrice / PII mã hóa.
   */
  public async executeTool(params: {
    shopId: string;
    connectionId: string;
    toolName: AiSandboxToolNameEnum;
    args: Record<string, unknown>;
  }): Promise<{ toolName: AiSandboxToolNameEnum; shopId: string; result: unknown }> {
    const connection = await this.connectionRepo.findOne({
      where: { id: params.connectionId, shopId: params.shopId },
    });
    if (!connection) {
      throw new NotFoundException('AI agent connection not found in this shop');
    }

    const allowed = Array.isArray(connection.allowedToolsJson) ? connection.allowedToolsJson : [];
    if (!allowed.includes(params.toolName)) {
      throw new ForbiddenException(
        `Tool "${params.toolName}" is not permitted for AI agent "${connection.name}"`,
      );
    }

    let result: unknown;
    switch (params.toolName) {
      case AiSandboxToolNameEnum.SEARCH_CATALOG_SKU:
        result = await this.toolSearchCatalogSku(params.shopId, params.args);
        break;
      case AiSandboxToolNameEnum.CHECK_REALTIME_WAREHOUSE_STOCK:
        result = await this.toolCheckRealtimeWarehouseStock(params.shopId, params.args);
        break;
      case AiSandboxToolNameEnum.RECOMMEND_SIZE_BY_HEIGHT_WEIGHT:
        result = await this.toolRecommendSizeByHeightWeight(params.shopId, params.args);
        break;
      case AiSandboxToolNameEnum.LOOKUP_CUSTOMER_TRUST_SCORE:
        result = await this.toolLookupCustomerTrustScore(params.shopId, params.args);
        break;
      case AiSandboxToolNameEnum.CALCULATE_SHIPPING_FEE_QUOTE:
        result = this.toolCalculateShippingFeeQuote(params.args);
        break;
      case AiSandboxToolNameEnum.PREPARE_POS_DRAFT_CART:
        result = await this.toolPreparePosDraftCart(params.shopId, params.args);
        break;
      case AiSandboxToolNameEnum.ASSIGN_CONVERSATION_TAG:
        result = await this.toolAssignConversationTag(params.shopId, params.args);
        break;
      case AiSandboxToolNameEnum.LOOKUP_ORDER_TRACKING_STATUS:
        result = await this.toolLookupOrderTrackingStatus(params.shopId, params.args);
        break;
      default:
        throw new ForbiddenException('Unsupported sandbox tool');
    }

    const telemetry = connection.telemetryJson ?? {
      lastPingLatencyMs: null,
      activeSocketId: null,
      totalDraftsGenerated: 0,
      totalAutopilotRepliesSent: 0,
      totalToolCallsExecuted: 0,
      lastErrorMessage: null,
    };
    connection.telemetryJson = {
      ...telemetry,
      totalToolCallsExecuted: telemetry.totalToolCallsExecuted + 1,
    };
    await this.connectionRepo.save(connection);

    return {
      toolName: params.toolName,
      shopId: params.shopId,
      result,
    };
  }

  private async toolSearchCatalogSku(shopId: string, args: Record<string, unknown>) {
    const keyword = String(args.keyword ?? '').trim();
    const limit = Math.min(20, Math.max(1, Number(args.limit ?? 8)));
    const variants = await this.variantRepo.find({
      where: keyword
        ? [
            { shopId, isActive: true, variantName: ILike(`%${keyword}%`) },
            { shopId, isActive: true, skuCode: ILike(`%${keyword}%`) },
            { shopId, isActive: true, colorName: ILike(`%${keyword}%`) },
          ]
        : { shopId, isActive: true },
      take: limit,
      order: { updatedAt: 'DESC' },
    });

    // Tuyệt đối chỉ trả về thông tin bán lẻ công khai, chặn hoàn toàn costPrice & wholesalePrice
    return variants.map((v) => ({
      variantId: v.id,
      skuCode: v.skuCode,
      variantName: v.variantName,
      colorName: v.colorName,
      sizeCode: v.sizeCode,
      retailPrice: Number(v.retailPrice),
      weightGrams: v.weightGrams,
      imageUrl: v.imageUrl,
      isBundleBom: v.isBundleBom,
      sizeChart: v.sizeChartMetadataJson ?? [],
    }));
  }

  private async toolCheckRealtimeWarehouseStock(shopId: string, args: Record<string, unknown>) {
    const variantIds = Array.isArray(args.variantIds)
      ? args.variantIds.map(String)
      : args.variantId
        ? [String(args.variantId)]
        : [];
    if (variantIds.length === 0) {
      return { items: [], message: 'Missing variantId or variantIds' };
    }

    const stocks = await this.stockRepo.find({
      where: { shopId, variantId: In(variantIds) },
    });

    return {
      items: stocks.map((s) => ({
        warehouseId: s.warehouseId,
        variantId: s.variantId,
        onHandQty: s.onHandQty,
        reservedQty: s.reservedQty,
        availableQty: Math.max(0, s.onHandQty - s.reservedQty),
      })),
    };
  }

  private async toolRecommendSizeByHeightWeight(shopId: string, args: Record<string, unknown>) {
    const variantId = args.variantId ? String(args.variantId) : undefined;
    const heightCm = Number(args.heightCm ?? 0);
    const weightKg = Number(args.weightKg ?? 0);

    if (variantId) {
      const variant = await this.variantRepo.findOne({ where: { id: variantId, shopId } });
      const chart = variant?.sizeChartMetadataJson ?? [];
      const matched = chart.find((row) => {
        const minH = Number(row.minHeightCm ?? 0);
        const maxH = Number(row.maxHeightCm ?? 999);
        const minW = Number(row.minWeightKg ?? 0);
        const maxW = Number(row.maxWeightKg ?? 999);
        return heightCm >= minH && heightCm <= maxH && weightKg >= minW && weightKg <= maxW;
      });
      if (matched) {
        return {
          recommendedSize: matched.sizeCode,
          source: 'PRODUCT_SIZE_CHART',
          fitNote:
            matched.fitNote ||
            `Phù hợp chiều cao ${heightCm}cm, cân nặng ${weightKg}kg theo bảng size chuẩn của mẫu ${variant?.skuCode}.`,
        };
      }
    }

    let fallbackSize = 'M';
    if (weightKg < 48) fallbackSize = 'S';
    else if (weightKg <= 55) fallbackSize = 'M';
    else if (weightKg <= 63) fallbackSize = 'L';
    else if (weightKg <= 72) fallbackSize = 'XL';
    else fallbackSize = '2XL';

    return {
      recommendedSize: fallbackSize,
      source: 'STANDARD_VN_CHART',
      fitNote: `Gợi ý size ${fallbackSize} cho ${heightCm}cm / ${weightKg}kg (nếu khách thích mặc rộng có thể tăng 1 size).`,
    };
  }

  private async toolLookupCustomerTrustScore(shopId: string, args: Record<string, unknown>) {
    const customerId = String(args.customerId ?? '');
    if (!customerId) {
      return { found: false };
    }

    const customer = await this.customerRepo.findOne({ where: { id: customerId, shopId } });
    if (!customer) {
      return { found: false };
    }

    const trustScore = Number(customer.deliveryTrustScore ?? 80);
    const trustBand =
      customer.isBlacklisted || trustScore < 50
        ? 'HIGH_RISK'
        : trustScore < 75
          ? 'MEDIUM_RISK'
          : 'TRUSTED';

    return {
      found: true,
      customerId: customer.id,
      displayName: customer.fullName,
      phoneMasked: customer.phoneMasked,
      tier: customer.tier,
      trustScore,
      trustBand,
      isBlacklisted: customer.isBlacklisted,
      successfulDeliveriesCount: customer.successfulDeliveriesCount,
      lifetimeValueAmount: Number(customer.lifetimeValueAmount ?? 0),
    };
  }

  private toolCalculateShippingFeeQuote(args: Record<string, unknown>) {
    const provinceName = String(args.provinceName ?? '').toLowerCase();
    const totalWeightGrams = Math.max(100, Number(args.totalWeightGrams ?? 500));
    const isMetro =
      provinceName.includes('hà nội') ||
      provinceName.includes('ha noi') ||
      provinceName.includes('hồ chí minh') ||
      provinceName.includes('ho chi minh');

    const extraWeightSteps = Math.max(0, Math.ceil((totalWeightGrams - 500) / 500));
    const baseGhn = isMetro ? 22000 : 32000;
    const baseGhtk = isMetro ? 20000 : 30000;

    return {
      provinceName: String(args.provinceName ?? 'Toàn quốc'),
      totalWeightGrams,
      quotes: [
        {
          carrierCode: 'GHTK',
          estimatedFee: baseGhtk + extraWeightSteps * 5000,
          etaDays: isMetro ? '1-2 ngày' : '2-4 ngày',
        },
        {
          carrierCode: 'GHN',
          estimatedFee: baseGhn + extraWeightSteps * 5500,
          etaDays: isMetro ? '1-2 ngày' : '2-3 ngày',
        },
      ],
    };
  }

  private async toolPreparePosDraftCart(shopId: string, args: Record<string, unknown>) {
    const conversationId = String(args.conversationId ?? '');
    const items = Array.isArray(args.items) ? args.items : [];
    const note = String(args.note ?? 'Khởi tạo nháp bởi Local AI Agent');

    this.eventEmitter.emit(DomainEventTopicEnum.AI_POS_DRAFT_CART_PREPARED, {
      shopId,
      conversationId,
      items,
      note,
      preparedAt: new Date().toISOString(),
    });

    return {
      status: 'DRAFT_CART_PREPARED',
      conversationId,
      itemCount: items.length,
      note,
    };
  }

  private async toolAssignConversationTag(shopId: string, args: Record<string, unknown>) {
    const conversationId = String(args.conversationId ?? '');
    const tagName = String(args.tagName ?? '').trim();
    const conv = await this.conversationRepo.findOne({ where: { id: conversationId, shopId } });
    if (!conv) {
      return { assigned: false, reason: 'Conversation not found' };
    }

    const tag = await this.tagRepo.findOne({
      where: { shopId, name: ILike(tagName) },
    });
    if (!tag) {
      return { assigned: false, reason: `Tag "${tagName}" not found` };
    }

    // Ủy quyền qua ConversationTaggingService để đảm bảo nhóm loại trừ và kích hoạt đủ TagActionWorkflowExecutor
    await this.conversationTaggingService.toggleConversationTag({
      shopId,
      conversationId: conv.id,
      tagId: tag.id,
      actorUserId: 'LOCAL_AI_AGENT',
      forceState: 'ADD',
    });

    return { assigned: true, tagId: tag.id, tagName: tag.name };
  }

  private async toolLookupOrderTrackingStatus(shopId: string, args: Record<string, unknown>) {
    const orderCode = args.orderCode ? String(args.orderCode).trim() : undefined;
    const customerId = args.customerId ? String(args.customerId).trim() : undefined;

    const orders = await this.orderRepo.find({
      where: orderCode ? { shopId, orderCode } : customerId ? { shopId, customerId } : { shopId },
      order: { createdAt: 'DESC' },
      take: 3,
    });

    return {
      orders: orders.map((o) => ({
        orderCode: o.orderCode,
        status: o.status,
        carrierCode: o.carrierCode,
        trackingNumber: o.trackingNumber,
        codCollectAmount: Number(o.codCollectAmount),
        createdAt: o.createdAt,
        deliveredAt: o.deliveredAt,
      })),
    };
  }
}

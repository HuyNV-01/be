import { InjectQueue } from '@nestjs/bull';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import type { Queue } from 'bull';
import { PosOrderStatusEnum } from 'src/common/enum';
import {
  LiveSessionCartStatusEnum,
  LivestreamSessionStatusEnum,
} from 'src/common/enum/livestream.enum';
import { RealtimeEmitterService } from 'src/common/websocket/realtime-emitter.service';
import { JOB_NAME, QUEUE_NAME } from 'src/constants/queue.constant';
import {
  ConvertLiveCartToOrderDto,
  CreateLivestreamSessionDto,
  IngestLiveCommentDto,
  SpinLuckyWheelDto,
  UpdateLivestreamSyntaxRulesDto,
} from 'src/dto/livestream/livestream.dto';
import { LivestreamSessionCartEntity } from 'src/entity/livestream-session-cart.entity';
import { LivestreamSessionEntity } from 'src/entity/livestream-session.entity';
import { PosOrderEntity } from 'src/entity/pos-order.entity';
import { AtomicInventoryAndTransferService } from 'src/modules/catalog-pos/services/atomic-inventory-and-transfer.service';
import { PiiVaultAndAuditService } from 'src/modules/crm/services/pii-vault-and-audit.service';
import { VietnameseCommerceNerService } from 'src/modules/crm/services/vietnamese-commerce-ner.service';
import { Repository } from 'typeorm';

@Injectable()
export class LivestreamConsoleService {
  constructor(
    @InjectRepository(LivestreamSessionEntity)
    private readonly sessionRepo: Repository<LivestreamSessionEntity>,
    @InjectRepository(LivestreamSessionCartEntity)
    private readonly cartRepo: Repository<LivestreamSessionCartEntity>,
    @InjectRepository(PosOrderEntity)
    private readonly orderRepo: Repository<PosOrderEntity>,
    @InjectQueue(QUEUE_NAME.WEBHOOK_INBOUND_HIGH_PRIORITY)
    private readonly highPriorityQueue: Queue,
    private readonly nerService: VietnameseCommerceNerService,
    private readonly piiVaultService: PiiVaultAndAuditService,
    private readonly inventoryService: AtomicInventoryAndTransferService,
    private readonly realtimeEmitter: RealtimeEmitterService,
  ) {}

  public async listSessions(shopId: string): Promise<LivestreamSessionEntity[]> {
    return this.sessionRepo.find({
      where: { shopId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  public async createSession(
    shopId: string,
    userId: string,
    dto: CreateLivestreamSessionDto,
  ): Promise<LivestreamSessionEntity> {
    const session = this.sessionRepo.create({
      shopId,
      createdBy: userId,
      channelIntegrationId: dto.channelIntegrationId,
      externalLiveVideoId: dto.externalLiveVideoId.trim(),
      title: dto.title.trim(),
      defaultWarehouseId: dto.defaultWarehouseId,
      status: LivestreamSessionStatusEnum.LIVE,
      autoHidePhoneComments: dto.autoHidePhoneComments ?? true,
      autoPrintK80OnSyntaxMatch: dto.autoPrintK80OnSyntaxMatch ?? true,
      autoSendPrivateConfirmInbox: dto.autoSendPrivateConfirmInbox ?? true,
      pinnedSyntaxRulesJson: dto.pinnedSyntaxRulesJson ?? [],
      startedAt: new Date(),
    });
    return this.sessionRepo.save(session);
  }

  public async updateSyntaxRules(
    shopId: string,
    sessionId: string,
    userId: string,
    dto: UpdateLivestreamSyntaxRulesDto,
  ): Promise<LivestreamSessionEntity> {
    const session = await this.sessionRepo.findOne({ where: { id: sessionId, shopId } });
    if (!session) {
      throw new NotFoundException('Livestream session not found');
    }
    session.pinnedSyntaxRulesJson = dto.pinnedSyntaxRulesJson;
    if (typeof dto.autoHidePhoneComments === 'boolean') {
      session.autoHidePhoneComments = dto.autoHidePhoneComments;
    }
    if (typeof dto.autoPrintK80OnSyntaxMatch === 'boolean') {
      session.autoPrintK80OnSyntaxMatch = dto.autoPrintK80OnSyntaxMatch;
    }
    if (dto.status) {
      session.status = dto.status;
      if (dto.status === LivestreamSessionStatusEnum.ENDED) {
        session.endedAt = new Date();
      }
    }
    session.updatedBy = userId;
    return this.sessionRepo.save(session);
  }

  public async listSessionCarts(
    shopId: string,
    sessionId: string,
  ): Promise<LivestreamSessionCartEntity[]> {
    return this.cartRepo.find({
      where: { shopId, sessionId },
      order: { lastCommentAt: 'DESC' },
    });
  }

  /**
   * Luồng xử lý bình luận Livestream tốc độ cao (F09.1, F09.2, F13.6):
   * 1. Phát hiện SĐT => đẩy ngay vào WEBHOOK_INBOUND_HIGH_PRIORITY_QUEUE ẩn comment < 500ms.
   * 2. Bắt cú pháp chốt đơn (VD: "A05 Đen M x2 0988123456") => giữ chỗ Redis Lua & gộp vào LiveSessionCart.
   * 3. Bắn socket `live:instant_thermal_print_job` kèm HTML khổ K80 để nhả phiếu in < 1 giây.
   */
  public async ingestLiveComment(
    shopId: string,
    sessionId: string,
    dto: IngestLiveCommentDto,
  ): Promise<{
    hiddenPhoneQueued: boolean;
    matchedSyntaxCode: string | null;
    printSequenceNo: number | null;
    cart: LivestreamSessionCartEntity | null;
    thermalK80Html: string | null;
  }> {
    const session = await this.sessionRepo.findOne({ where: { id: sessionId, shopId } });
    if (!session) {
      throw new NotFoundException('Livestream session not found');
    }

    session.totalCommentsHarvested += 1;

    const ner = this.nerService.extractCommerceEntities(dto.commentText);
    const detectedPhone = ner.phones?.[0] ?? null;
    let hiddenPhoneQueued = false;

    if (detectedPhone && session.autoHidePhoneComments) {
      await this.highPriorityQueue.add(
        JOB_NAME.HIDE_PHONE_COMMENT_FAST,
        {
          shopId,
          channelIntegrationId: session.channelIntegrationId,
          commentId: dto.commentId,
          detectedAtMs: Date.now(),
        },
        { priority: 1, removeOnComplete: true },
      );
      session.totalHiddenPhoneComments += 1;
      hiddenPhoneQueued = true;
    }

    // Bước 2: So khớp cú pháp mã ghim đang bật trên sóng Livestream
    const upperText = dto.commentText.toUpperCase();
    const matchedRule = (session.pinnedSyntaxRulesJson ?? []).find((rule) => {
      if (!rule.isPinnedActive) return false;
      const escaped = rule.syntaxCode.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|\\s)${escaped}(\\s|$|[.,;:/-])`, 'i').test(upperText);
    });

    this.realtimeEmitter.emitToRoom('chat', `shop:${shopId}`, 'live:comment_harvested', {
      sessionId: session.id,
      commentId: dto.commentId,
      externalUserId: dto.externalUserId,
      customerName: dto.customerName,
      commentText: detectedPhone
        ? dto.commentText.replace(/\d{7,11}/g, (m) => `${m.slice(0, 3)}***${m.slice(-3)}`)
        : dto.commentText,
      hiddenPhoneQueued,
      matchedSyntaxCode: matchedRule?.syntaxCode ?? null,
      receivedAt: new Date().toISOString(),
    });

    if (!matchedRule) {
      await this.sessionRepo.save(session);
      return {
        hiddenPhoneQueued,
        matchedSyntaxCode: null,
        printSequenceNo: null,
        cart: null,
        thermalK80Html: null,
      };
    }

    // Trích xuất số lượng (VD: "x2", "2 cái", mặc định 1, giới hạn maxQtyPerComment)
    const qtyMatch = dto.commentText.match(/(?:x|sl|số lượng|\*)\s*(\d+)/i);
    const quantity = Math.min(
      Math.max(1, matchedRule.maxQtyPerComment || 5),
      Math.max(1, qtyMatch ? Number(qtyMatch[1]) : 1),
    );

    // Giữ chỗ tồn kho nguyên tử trên Redis Lua chống overselling
    await this.inventoryService.reserveStockAtomicWithRedisLua({
      shopId,
      actorUserId: 'SYSTEM',
      dto: {
        draftCartId: `LIVE-${session.id.slice(0, 8)}-${dto.externalUserId}`,
        warehouseId: matchedRule.warehouseId || session.defaultWarehouseId,
        variantId: matchedRule.variantId,
        quantity,
      },
    });

    const printSequenceNo = session.nextPrintSequenceNo;
    session.nextPrintSequenceNo += 1;

    const encryptedPhonePayload = detectedPhone
      ? this.piiVaultService.encryptRawPhoneForShop(shopId, detectedPhone)
      : null;

    let cart = await this.cartRepo.findOne({
      where: { shopId, sessionId: session.id, externalUserId: dto.externalUserId },
    });
    if (!cart) {
      cart = this.cartRepo.create({
        shopId,
        sessionId: session.id,
        externalUserId: dto.externalUserId,
        customerName: dto.customerName,
        customerPhoneMasked: encryptedPhonePayload?.phoneMasked ?? '',
        customerPhoneEncrypted: encryptedPhonePayload?.phoneEncrypted ?? null,
        itemsJson: [],
        subtotalAmount: 0,
        status: LiveSessionCartStatusEnum.OPEN,
      });
      session.totalCartsCreated += 1;
    } else if (encryptedPhonePayload && !cart.customerPhoneEncrypted) {
      cart.customerPhoneMasked = encryptedPhonePayload.phoneMasked;
      cart.customerPhoneEncrypted = encryptedPhonePayload.phoneEncrypted;
    }

    const addedAt = new Date().toISOString();
    cart.itemsJson = [
      ...(cart.itemsJson ?? []),
      {
        variantId: matchedRule.variantId,
        skuCode: matchedRule.skuCode,
        syntaxCode: matchedRule.syntaxCode,
        variantName: matchedRule.productName,
        unitPrice: Number(matchedRule.retailPrice),
        quantity,
        isLuckyWheelGift: false,
        commentId: dto.commentId,
        commentText: dto.commentText,
        printSequenceNo,
        addedAt,
      },
    ];
    cart.subtotalAmount = cart.itemsJson.reduce(
      (sum, item) => sum + Number(item.unitPrice) * Number(item.quantity),
      0,
    );
    cart.lastCommentAt = new Date();

    const [savedCart] = await Promise.all([
      this.cartRepo.save(cart),
      this.sessionRepo.save(session),
    ]);

    this.realtimeEmitter.emitToRoom('chat', `shop:${shopId}`, 'live:auto_cart_updated', {
      sessionId: session.id,
      cart: savedCart,
    });

    const thermalK80Html = this.buildInstantThermalK80Html({
      sessionTitle: session.title,
      printSequenceNo,
      customerName: savedCart.customerName,
      customerPhoneMasked: savedCart.customerPhoneMasked || 'Chưa có SĐT',
      syntaxCode: matchedRule.syntaxCode,
      productName: matchedRule.productName,
      quantity,
      unitPrice: Number(matchedRule.retailPrice),
      commentText: dto.commentText,
      timestamp: addedAt,
    });

    if (session.autoPrintK80OnSyntaxMatch) {
      this.realtimeEmitter.emitToRoom('chat', `shop:${shopId}`, 'live:instant_thermal_print_job', {
        sessionId: session.id,
        printSequenceNo,
        customerName: savedCart.customerName,
        customerPhoneMasked: savedCart.customerPhoneMasked,
        syntaxCode: matchedRule.syntaxCode,
        productName: matchedRule.productName,
        quantity,
        htmlTemplate: thermalK80Html,
        emittedAt: new Date().toISOString(),
      });
    }

    return {
      hiddenPhoneQueued,
      matchedSyntaxCode: matchedRule.syntaxCode,
      printSequenceNo,
      cart: savedCart,
      thermalK80Html,
    };
  }

  /**
   * Vòng quay may mắn trên sóng Livestream (F13.5):
   * Lọc người xem comment đúng từ khóa (+ đã chia sẻ nếu yêu cầu), chọn ngẫu nhiên và tự cộng quà 0đ vào giỏ Live.
   */
  public async spinLuckyWheel(
    shopId: string,
    sessionId: string,
    dto: SpinLuckyWheelDto,
  ): Promise<{
    winner: { externalUserId: string; customerName: string; commentText: string };
    eligibleCount: number;
    giftName: string;
  }> {
    const session = await this.sessionRepo.findOne({ where: { id: sessionId, shopId } });
    if (!session) {
      throw new NotFoundException('Livestream session not found');
    }

    const kw = dto.keywordFilter.trim().toLowerCase();
    const eligible = dto.eligibleCandidates.filter((c) => {
      const matchesKw = !kw || c.commentText.toLowerCase().includes(kw);
      const matchesShare = !dto.requireSharedLivestream || Boolean(c.hasSharedLivestream);
      return matchesKw && matchesShare;
    });

    if (eligible.length === 0) {
      throw new BadRequestException('Không có người xem nào thỏa mãn điều kiện quay thưởng');
    }

    const winner = eligible[Math.floor(Math.random() * eligible.length)];
    const wonAt = new Date().toISOString();

    session.luckyWheelWinnersJson = [
      ...(session.luckyWheelWinnersJson ?? []),
      {
        wonAt,
        externalUserId: winner.externalUserId,
        customerName: winner.customerName,
        commentText: winner.commentText,
        giftVariantId: dto.giftVariantId ?? null,
        giftName: dto.giftName,
      },
    ];
    await this.sessionRepo.save(session);

    // Tự động cộng quà tặng 0đ vào giỏ hàng phiên Live của người trúng giải
    let cart = await this.cartRepo.findOne({
      where: { shopId, sessionId: session.id, externalUserId: winner.externalUserId },
    });
    if (!cart) {
      cart = this.cartRepo.create({
        shopId,
        sessionId: session.id,
        externalUserId: winner.externalUserId,
        customerName: winner.customerName,
        customerPhoneMasked: '',
        itemsJson: [],
        subtotalAmount: 0,
        status: LiveSessionCartStatusEnum.OPEN,
      });
    }
    cart.itemsJson = [
      ...(cart.itemsJson ?? []),
      {
        variantId: dto.giftVariantId ?? 'GIFT-0D',
        skuCode: 'LUCKY-GIFT',
        syntaxCode: 'MINIGAME',
        variantName: `[Quà Mini-game] ${dto.giftName}`,
        unitPrice: 0,
        quantity: 1,
        isLuckyWheelGift: true,
        commentId: `wheel_${Date.now()}`,
        commentText: winner.commentText,
        printSequenceNo: session.nextPrintSequenceNo,
        addedAt: wonAt,
      },
    ];
    await this.cartRepo.save(cart);

    this.realtimeEmitter.emitToRoom('chat', `shop:${shopId}`, 'live:lucky_wheel_winner', {
      sessionId: session.id,
      winner,
      giftName: dto.giftName,
      eligibleCount: eligible.length,
      wonAt,
    });

    return { winner, eligibleCount: eligible.length, giftName: dto.giftName };
  }

  public async convertLiveCartToPosOrder(
    shopId: string,
    cartId: string,
    userId: string,
    dto: ConvertLiveCartToOrderDto,
  ): Promise<PosOrderEntity> {
    const cart = await this.cartRepo.findOne({ where: { id: cartId, shopId } });
    if (!cart || cart.status !== LiveSessionCartStatusEnum.OPEN) {
      throw new BadRequestException('Giỏ hàng phiên Live không tồn tại hoặc đã lên đơn');
    }

    const session = await this.sessionRepo.findOne({ where: { id: cart.sessionId, shopId } });
    const shippingFee = Number(dto.shippingFeeAmount ?? 0);
    const subtotal = Number(cart.subtotalAmount);
    const totalPayable = subtotal + shippingFee;

    const order = this.orderRepo.create({
      shopId,
      orderCode: `LV-${Date.now().toString().slice(-8)}`,
      status: PosOrderStatusEnum.CONFIRMED,
      customerId: cart.customerId,
      customerName: cart.customerName,
      customerPhoneMasked: cart.customerPhoneMasked,
      customerPhoneEncrypted: cart.customerPhoneEncrypted,
      warehouseId: session?.defaultWarehouseId ?? 'DEFAULT_WAREHOUSE',
      warehouseName: 'Kho Livestream',
      itemsJson: cart.itemsJson.map((item) => ({
        variantId: item.variantId,
        skuCode: item.skuCode,
        variantName: item.variantName,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        lineTotal: item.unitPrice * item.quantity,
        isFreeGift: item.isLuckyWheelGift,
      })) as any,
      shippingFeeAmount: shippingFee,
      subtotalAmount: subtotal,
      totalPayableAmount: totalPayable,
      codCollectAmount: totalPayable,
      closerAgentId: userId,
      note: dto.note ?? `Chốt từ phiên Livestream: ${session?.title ?? cart.sessionId}`,
      createdBy: userId,
    });
    const savedOrder = await this.orderRepo.save(order);

    cart.status = LiveSessionCartStatusEnum.CONVERTED_TO_ORDER;
    cart.convertedOrderId = savedOrder.id;
    await this.cartRepo.save(cart);

    return savedOrder;
  }

  private buildInstantThermalK80Html(params: {
    sessionTitle: string;
    printSequenceNo: number;
    customerName: string;
    customerPhoneMasked: string;
    syntaxCode: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    commentText: string;
    timestamp: string;
  }): string {
    const formattedPrice = new Intl.NumberFormat('vi-VN').format(
      params.unitPrice * params.quantity,
    );
    const timeStr = new Date(params.timestamp).toLocaleTimeString('vi-VN', { hour12: false });
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    body { font-family: Arial, sans-serif; width: 76mm; margin: 0; padding: 4px; color: #000; font-size: 12px; }
    .seq { font-size: 28px; font-weight: 900; text-align: center; border: 2px solid #000; padding: 4px; margin-bottom: 6px; }
    .title { font-weight: 700; font-size: 13px; text-align: center; margin-bottom: 4px; }
    .row { display: flex; justify-content: space-between; margin: 3px 0; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .sku { font-size: 16px; font-weight: 800; }
    .cmt { font-size: 11px; font-style: italic; margin-top: 4px; }
  </style>
</head>
<body>
  <div class="seq">#${params.printSequenceNo} — ${params.syntaxCode}</div>
  <div class="title">${params.sessionTitle}</div>
  <div class="divider"></div>
  <div class="row"><span>Khách hàng:</span><strong>${params.customerName}</strong></div>
  <div class="row"><span>SĐT:</span><strong>${params.customerPhoneMasked}</strong></div>
  <div class="row"><span>Giờ chốt:</span><span>${timeStr}</span></div>
  <div class="divider"></div>
  <div class="sku">${params.productName} x${params.quantity}</div>
  <div class="row"><span>Tạm tính:</span><strong>${formattedPrice}đ</strong></div>
  <div class="cmt">Bình luận: "${params.commentText}"</div>
</body>
</html>`;
  }
}

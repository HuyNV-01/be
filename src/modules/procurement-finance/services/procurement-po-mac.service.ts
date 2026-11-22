import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { InventoryMovementTypeEnum } from 'src/common/enum';
import {
  LandedCostAllocationMethodEnum,
  PurchaseOrderStatusEnum,
} from 'src/common/enum/procurement-finance.enum';
import {
  CreatePurchaseOrderDto,
  ReceivePurchaseOrderDto,
  UpsertSupplierDto,
} from 'src/dto/procurement-finance/procurement-finance.dto';
import { ProductVariantEntity } from 'src/entity/product-variant.entity';
import { PurchaseOrderEntity, PurchaseOrderLineItem } from 'src/entity/purchase-order.entity';
import { SupplierEntity } from 'src/entity/supplier.entity';
import { WarehouseStockItemEntity } from 'src/entity/warehouse-stock-item.entity';
import { WarehouseEntity } from 'src/entity/warehouse.entity';
import { AtomicInventoryAndTransferService } from 'src/modules/catalog-pos/services/atomic-inventory-and-transfer.service';
import { DataSource, In, Repository } from 'typeorm';

@Injectable()
export class ProcurementPoMacService {
  constructor(
    @InjectRepository(SupplierEntity)
    private readonly supplierRepo: Repository<SupplierEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly poRepo: Repository<PurchaseOrderEntity>,
    @InjectRepository(ProductVariantEntity)
    private readonly variantRepo: Repository<ProductVariantEntity>,
    @InjectRepository(WarehouseEntity)
    private readonly warehouseRepo: Repository<WarehouseEntity>,
    @InjectRepository(WarehouseStockItemEntity)
    private readonly stockRepo: Repository<WarehouseStockItemEntity>,
    private readonly inventoryService: AtomicInventoryAndTransferService,
    private readonly dataSource: DataSource,
  ) {}

  public async listSuppliers(shopId: string): Promise<SupplierEntity[]> {
    return this.supplierRepo.find({
      where: { shopId },
      order: { payableBalanceAmount: 'DESC', name: 'ASC' },
    });
  }

  public async upsertSupplier(
    shopId: string,
    userId: string,
    dto: UpsertSupplierDto,
  ): Promise<SupplierEntity> {
    let supplier: SupplierEntity | null = null;
    if (dto.supplierId) {
      supplier = await this.supplierRepo.findOne({ where: { id: dto.supplierId, shopId } });
      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }
      supplier.updatedBy = userId;
    } else {
      supplier = this.supplierRepo.create({ shopId, createdBy: userId });
    }

    supplier.supplierCode = dto.supplierCode.trim().toUpperCase();
    supplier.name = dto.name.trim();
    supplier.contactName = dto.contactName?.trim() || null;
    supplier.phone = dto.phone?.trim() || null;
    supplier.email = dto.email?.trim() || null;
    supplier.address = dto.address?.trim() || null;
    supplier.taxCode = dto.taxCode?.trim() || null;
    supplier.bankAccountInfo = dto.bankAccountInfo?.trim() || null;
    supplier.note = dto.note?.trim() || null;

    return this.supplierRepo.save(supplier);
  }

  public async listPurchaseOrders(shopId: string): Promise<PurchaseOrderEntity[]> {
    return this.poRepo.find({
      where: { shopId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  /**
   * Tạo đơn đặt hàng Nhà cung cấp (PO) và tự động phân bổ Chi phí nhập hàng (Landed Cost)
   * theo tỷ trọng giá trị tiền hàng (BY_VALUE) hoặc khối lượng (BY_WEIGHT).
   */
  public async createPurchaseOrder(
    shopId: string,
    userId: string,
    dto: CreatePurchaseOrderDto,
  ): Promise<PurchaseOrderEntity> {
    const [supplier, warehouse] = await Promise.all([
      this.supplierRepo.findOne({ where: { id: dto.supplierId, shopId } }),
      this.warehouseRepo.findOne({ where: { id: dto.warehouseId, shopId } }),
    ]);
    if (!supplier) throw new NotFoundException('Supplier not found');
    if (!warehouse) throw new NotFoundException('Warehouse not found');
    if (!dto.items.length) throw new BadRequestException('PO must contain at least 1 item');

    const variantIds = dto.items.map((i) => i.variantId);
    const variants = await this.variantRepo.find({ where: { shopId, id: In(variantIds) } });
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    const totalLandedCost =
      Number(dto.shippingLandedCostAmount || 0) + Number(dto.otherLandedCostAmount || 0);

    let subtotalAmount = 0;
    let totalWeightGrams = 0;

    const draftLines = dto.items.map((item) => {
      const v = variantMap.get(item.variantId);
      if (!v) throw new NotFoundException(`Variant ${item.variantId} not found`);
      const lineValue = Number(item.orderedQty) * Number(item.supplierUnitPrice);
      const lineWeight = Number(item.orderedQty) * Math.max(1, Number(v.weightGrams || 300));
      subtotalAmount += lineValue;
      totalWeightGrams += lineWeight;
      return { item, variant: v, lineValue, lineWeight };
    });

    const lines: PurchaseOrderLineItem[] = draftLines.map(
      ({ item, variant, lineValue, lineWeight }) => {
        const shareRatio =
          dto.landedCostAllocationMethod === LandedCostAllocationMethodEnum.BY_WEIGHT
            ? totalWeightGrams > 0
              ? lineWeight / totalWeightGrams
              : 0
            : subtotalAmount > 0
              ? lineValue / subtotalAmount
              : 0;

        const allocatedTotalForLine = totalLandedCost * shareRatio;
        const allocatedPerUnit =
          item.orderedQty > 0 ? Number((allocatedTotalForLine / item.orderedQty).toFixed(2)) : 0;
        const landedUnitCost = Number(
          (Number(item.supplierUnitPrice) + allocatedPerUnit).toFixed(2),
        );

        return {
          variantId: variant.id,
          skuCode: variant.skuCode,
          variantName: variant.variantName,
          orderedQty: item.orderedQty,
          receivedQty: 0,
          supplierUnitPrice: Number(item.supplierUnitPrice),
          weightGramsPerUnit: Math.max(1, Number(variant.weightGrams || 300)),
          allocatedLandedCostPerUnit: allocatedPerUnit,
          landedUnitCost,
        };
      },
    );

    const po = this.poRepo.create({
      shopId,
      poCode: `PO-${Date.now().toString().slice(-8)}`,
      supplierId: supplier.id,
      supplierName: supplier.name,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      status: PurchaseOrderStatusEnum.ORDERED,
      landedCostAllocationMethod: dto.landedCostAllocationMethod,
      subtotalAmount: Number(subtotalAmount.toFixed(2)),
      shippingLandedCostAmount: Number(dto.shippingLandedCostAmount || 0),
      otherLandedCostAmount: Number(dto.otherLandedCostAmount || 0),
      totalAmount: Number((subtotalAmount + totalLandedCost).toFixed(2)),
      paidAmount: 0,
      itemsJson: lines,
      expectedDeliveryAt: dto.expectedDeliveryAt ? new Date(dto.expectedDeliveryAt) : null,
      note: dto.note?.trim() || null,
      createdBy: userId,
    });

    return this.poRepo.save(po);
  }

  /**
   * Nhập kho thực tế từ Đơn PO (`PO_RECEIVE`) và tự động tính lại Giá vốn Bình quân Gia quyền (MAC):
   * NewCostPrice = ((CurrentTotalOnHandQty * OldCostPrice) + (ReceivedQty * LandedUnitCost)) / (CurrentTotalOnHandQty + ReceivedQty)
   */
  public async receivePurchaseOrderAndRecalculateMac(
    shopId: string,
    poId: string,
    userId: string,
    dto: ReceivePurchaseOrderDto,
  ): Promise<{
    purchaseOrder: PurchaseOrderEntity;
    macUpdates: Array<{
      variantId: string;
      skuCode: string;
      oldCostPrice: number;
      landedUnitCost: number;
      newMovingAverageCost: number;
      receivedQty: number;
    }>;
  }> {
    const po = await this.poRepo.findOne({ where: { id: poId, shopId } });
    if (!po) throw new NotFoundException('Purchase order not found');
    if (
      po.status === PurchaseOrderStatusEnum.COMPLETED ||
      po.status === PurchaseOrderStatusEnum.CANCELLED
    ) {
      throw new BadRequestException('Purchase order is already closed');
    }

    const receiveMap = new Map(dto.receivedItems.map((r) => [r.variantId, Number(r.receivedQty)]));
    const macUpdates: Array<{
      variantId: string;
      skuCode: string;
      oldCostPrice: number;
      landedUnitCost: number;
      newMovingAverageCost: number;
      receivedQty: number;
    }> = [];

    let newlyReceivedPayableDelta = 0;

    await this.dataSource.transaction(async (manager) => {
      const updatedItems: PurchaseOrderLineItem[] = [];

      for (const line of po.itemsJson) {
        const incomingQty = Math.max(0, receiveMap.get(line.variantId) ?? 0);
        if (incomingQty === 0) {
          updatedItems.push(line);
          continue;
        }

        const variant = await manager.findOne(ProductVariantEntity, {
          where: { id: line.variantId, shopId },
        });
        if (!variant) throw new NotFoundException(`Variant ${line.variantId} not found`);

        const allStocks = await manager.find(WarehouseStockItemEntity, {
          where: { shopId, variantId: variant.id },
        });
        const currentTotalOnHandQty = allStocks.reduce(
          (acc, s) => acc + Math.max(0, s.onHandQty),
          0,
        );
        const oldCostPrice = Number(variant.costPrice || 0);
        const landedUnitCost = Number(line.landedUnitCost);

        // Công thức Giá vốn Bình quân Gia quyền (MAC) chuẩn kế toán kho
        const denominator = currentTotalOnHandQty + incomingQty;
        const newCostPrice =
          denominator > 0
            ? Number(
                (
                  (currentTotalOnHandQty * oldCostPrice + incomingQty * landedUnitCost) /
                  denominator
                ).toFixed(2),
              )
            : landedUnitCost;

        variant.costPrice = newCostPrice;
        variant.updatedBy = userId;
        await manager.save(ProductVariantEntity, variant);

        let whStock = allStocks.find((s) => s.warehouseId === po.warehouseId);
        if (!whStock) {
          whStock = manager.create(WarehouseStockItemEntity, {
            shopId,
            warehouseId: po.warehouseId,
            variantId: variant.id,
            skuCode: variant.skuCode,
            onHandQty: 0,
            reservedQty: 0,
            availableQty: 0,
            inTransitQty: 0,
            defectiveHoldQty: 0,
            createdBy: userId,
          });
        }
        const beforeOnHandQty = whStock.onHandQty;
        const beforeReservedQty = whStock.reservedQty;
        const beforeAvailableQty = whStock.availableQty;

        whStock.onHandQty += incomingQty;
        whStock.availableQty = Math.max(0, whStock.onHandQty - whStock.reservedQty);
        whStock.updatedBy = userId;
        await manager.save(WarehouseStockItemEntity, whStock);

        await this.inventoryService.appendInventoryLedger({
          shopId,
          warehouseId: po.warehouseId,
          variantId: variant.id,
          skuCode: variant.skuCode,
          movementType: InventoryMovementTypeEnum.PO_RECEIVE,
          deltaQty: incomingQty,
          beforeOnHandQty,
          afterOnHandQty: whStock.onHandQty,
          beforeReservedQty,
          afterReservedQty: whStock.reservedQty,
          beforeAvailableQty,
          afterAvailableQty: whStock.availableQty,
          costPrice: newCostPrice,
          referenceType: 'PURCHASE_ORDER',
          referenceId: po.id,
          note: `Nhập kho ${po.poCode} (MAC: ${oldCostPrice} -> ${newCostPrice})`,
          actorUserId: userId,
        });

        newlyReceivedPayableDelta += incomingQty * Number(line.supplierUnitPrice);

        macUpdates.push({
          variantId: variant.id,
          skuCode: variant.skuCode,
          oldCostPrice,
          landedUnitCost,
          newMovingAverageCost: newCostPrice,
          receivedQty: incomingQty,
        });

        updatedItems.push({
          ...line,
          receivedQty: line.receivedQty + incomingQty,
          previousCostPriceSnapshot: oldCostPrice,
          newMovingAverageCostSnapshot: newCostPrice,
        });
      }

      const allCompleted = updatedItems.every((l) => l.receivedQty >= l.orderedQty);
      po.itemsJson = updatedItems;
      po.status = allCompleted
        ? PurchaseOrderStatusEnum.COMPLETED
        : PurchaseOrderStatusEnum.PARTIALLY_RECEIVED;
      if (allCompleted) {
        po.completedAt = new Date();
      }
      po.updatedBy = userId;
      await manager.save(PurchaseOrderEntity, po);

      // Ghi nhận công nợ phải trả Nhà cung cấp (AP) tương ứng lượng hàng đã nhập
      if (newlyReceivedPayableDelta > 0) {
        const supplier = await manager.findOne(SupplierEntity, {
          where: { id: po.supplierId, shopId },
        });
        if (supplier) {
          supplier.payableBalanceAmount = Number(
            (Number(supplier.payableBalanceAmount || 0) + newlyReceivedPayableDelta).toFixed(2),
          );
          supplier.totalPurchasedAmount = Number(
            (Number(supplier.totalPurchasedAmount || 0) + newlyReceivedPayableDelta).toFixed(2),
          );
          await manager.save(SupplierEntity, supplier);
        }
      }
    });

    return { purchaseOrder: po, macUpdates };
  }
}

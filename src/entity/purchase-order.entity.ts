import {
  LandedCostAllocationMethodEnum,
  PurchaseOrderStatusEnum,
} from 'src/common/enum/procurement-finance.enum';
import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

export interface PurchaseOrderLineItem {
  variantId: string;
  skuCode: string;
  variantName: string;
  orderedQty: number;
  receivedQty: number;
  supplierUnitPrice: number;
  weightGramsPerUnit: number;
  allocatedLandedCostPerUnit: number;
  landedUnitCost: number;
  previousCostPriceSnapshot?: number;
  newMovingAverageCostSnapshot?: number;
}

@Entity('purchase_orders')
@Index('uq_po_shop_code', ['shopId', 'poCode'], { unique: true })
@Index('idx_po_shop_status', ['shopId', 'status', 'createdAt'])
@Index('idx_po_shop_supplier', ['shopId', 'supplierId'])
export class PurchaseOrderEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'po_code', type: 'varchar', length: 48 })
  poCode: string;

  @Column({ name: 'supplier_id', type: 'varchar', length: 36 })
  supplierId: string;

  @Column({ name: 'supplier_name', type: 'varchar', length: 255 })
  supplierName: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId: string;

  @Column({ name: 'warehouse_name', type: 'varchar', length: 160 })
  warehouseName: string;

  @Column({
    name: 'status',
    type: 'enum',
    enum: PurchaseOrderStatusEnum,
    default: PurchaseOrderStatusEnum.DRAFT,
  })
  status: PurchaseOrderStatusEnum;

  @Column({
    name: 'landed_cost_allocation_method',
    type: 'enum',
    enum: LandedCostAllocationMethodEnum,
    default: LandedCostAllocationMethodEnum.BY_VALUE,
  })
  landedCostAllocationMethod: LandedCostAllocationMethodEnum;

  @Column({ name: 'subtotal_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  subtotalAmount: number;

  @Column({
    name: 'shipping_landed_cost_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
  })
  shippingLandedCostAmount: number;

  @Column({
    name: 'other_landed_cost_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
  })
  otherLandedCostAmount: number;

  @Column({ name: 'total_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  totalAmount: number;

  @Column({ name: 'paid_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  paidAmount: number;

  @Column({ name: 'items_json', type: 'json' })
  itemsJson: PurchaseOrderLineItem[];

  @Column({ name: 'expected_delivery_at', type: 'timestamp', nullable: true, default: null })
  expectedDeliveryAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamp', nullable: true, default: null })
  completedAt: Date | null;

  @Column({ name: 'note', type: 'text', nullable: true, default: null })
  note: string | null;
}

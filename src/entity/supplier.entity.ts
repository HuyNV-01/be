import { Column, Entity, Index } from 'typeorm';

import { BaseModel } from './base-model';

@Entity('suppliers')
@Index('uq_supplier_shop_code', ['shopId', 'supplierCode'], { unique: true })
@Index('idx_supplier_shop_active', ['shopId', 'isActive'])
export class SupplierEntity extends BaseModel {
  @Column({ name: 'shop_id', type: 'varchar', length: 36 })
  shopId: string;

  @Column({ name: 'supplier_code', type: 'varchar', length: 48 })
  supplierCode: string;

  @Column({ name: 'name', type: 'varchar', length: 255 })
  name: string;

  @Column({ name: 'contact_name', type: 'varchar', length: 160, nullable: true, default: null })
  contactName: string | null;

  @Column({ name: 'phone', type: 'varchar', length: 32, nullable: true, default: null })
  phone: string | null;

  @Column({ name: 'email', type: 'varchar', length: 160, nullable: true, default: null })
  email: string | null;

  @Column({ name: 'address', type: 'text', nullable: true, default: null })
  address: string | null;

  @Column({ name: 'tax_code', type: 'varchar', length: 32, nullable: true, default: null })
  taxCode: string | null;

  @Column({ name: 'bank_account_info', type: 'text', nullable: true, default: null })
  bankAccountInfo: string | null;

  @Column({ name: 'payable_balance_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  payableBalanceAmount: number;

  @Column({ name: 'total_purchased_amount', type: 'decimal', precision: 15, scale: 2, default: 0 })
  totalPurchasedAmount: number;

  @Column({ name: 'note', type: 'text', nullable: true, default: null })
  note: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;
}

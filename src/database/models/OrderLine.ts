import { Model } from '@nozbe/watermelondb';
import { field, relation } from '@nozbe/watermelondb/decorators';
import Order from './Order';

export default class OrderLine extends Model {
  static table = 'order_lines';
  static associations = {
    orders: { type: 'belongs_to' as const, key: 'order_id' },
  };

  @relation('orders', 'order_id') order!: Order;
  @field('order_id') orderId!: string;
  @field('odoo_id') odooId!: number | null;
  @field('product_id') productId!: number;
  @field('product_name') productName!: string;
  @field('product_uom_id') productUomId!: number | null;
  @field('qty') qty!: number;
  @field('price_unit') priceUnit!: number;
  @field('price_subtotal') priceSubtotal!: number;
  @field('price_subtotal_incl') priceSubtotalIncl!: number;
  @field('discount') discount!: number;
  @field('full_product_name') fullProductName!: string;
  @field('tax_ids') taxIds!: string; // JSON string of tax IDs
  @field('pack_lot_ids') packLotIds!: string | null; // JSON string
}

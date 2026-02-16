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
  @field('tax_ids') taxIds!: string;
  @field('pack_lot_ids') packLotIds!: string | null;
  @field('lot_id') lotId!: number | null;
  @field('lot_name') lotName!: string | null;
  @field('lot_qty_available') lotQtyAvailable!: number | null;
  @field('has_lot') hasLot!: boolean;
  @field('tracking') tracking!: string | null;
  @field('is_free_item') isFreeItem!: boolean | null; // 🆕 Add free item flag
  @field('rule_id') ruleId!: number | null; // 🆕 Add rule ID for free items
  @field('rule_description') ruleDescription!: string | null; // 🆕 Add rule description
  @field('refund_reason') refundReason!: string | null; // 🔄 Add refund reason
  @field('line_discount_percentage') lineDiscountPercentage!: number | null; // 💰 Add line discount percentage
  @field('original_price') originalPrice!: number | null; // 💰 Add original price before discount
  @field('refunded_orderline_id') refundedOrderlineId!: number | null; // 🔄 Link to original order line being refunded
  @field('refunded_qty') refundedQty!: number | null; // 🔄 Track quantity already refunded
}

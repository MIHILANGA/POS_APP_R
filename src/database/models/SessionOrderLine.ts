import {Model} from '@nozbe/watermelondb';
import {field, relation} from '@nozbe/watermelondb/decorators';
import SessionOrder from './SessionOrder';

export default class SessionOrderLine extends Model {
  static table = 'session_order_lines';
  static associations = {
    session_orders: {type: 'belongs_to' as const, key: 'session_order_id'},
  };

  @relation('session_orders', 'session_order_id') sessionOrder!: SessionOrder;
  @field('session_order_id') sessionOrderId!: string;
  @field('odoo_id') odooId!: number;
  @field('product_id') productId!: number;
  @field('product_name') productName!: string;
  @field('qty') qty!: number;
  @field('price_unit') priceUnit!: number;
  @field('price_subtotal') priceSubtotal!: number;
  @field('price_subtotal_incl') priceSubtotalIncl!: number;
  @field('discount') discount!: number;
  @field('full_product_name') fullProductName!: string;
}

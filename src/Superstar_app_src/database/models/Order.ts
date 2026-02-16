import {Model} from '@nozbe/watermelondb';
import {field, date, json, children} from '@nozbe/watermelondb/decorators';
import OrderLine from './OrderLine';
import PaymentLine from './PaymentLine';

export default class Order extends Model {
  static table = 'orders';
  static associations = {
    order_lines: {type: 'has_many' as const, foreignKey: 'order_id'},
    payment_lines: {type: 'has_many' as const, foreignKey: 'order_id'},
  };

  @children('order_lines') orderLinesRelation!: OrderLine[];
  @children('payment_lines') paymentLinesRelation!: PaymentLine[];

  @field('odoo_id') odooId!: number | null;
  @field('pos_reference') posReference!: string;
  @field('partner_id') partnerId!: number | null;
  @field('session_id') sessionId!: number;
  @field('config_id') configId!: number;
  @field('user_id') userId!: number;
  @field('cashier_name') cashierName!: string;
  @field('amount_total') amountTotal!: number;
  @field('amount_tax') amountTax!: number;
  @field('amount_paid') amountPaid!: number;
  @field('amount_return') amountReturn!: number;
  @field('state') state!: string;
  @field('fiscal_position_id') fiscalPositionId!: number | null;
  @field('pricelist_id') pricelistId!: number | null;
  @field('company_id') companyId!: number;
  @date('date_order') dateOrder!: Date;
  @field('sequence_number') sequenceNumber!: number;
  @field('note') note!: string | null;
  @field('day_outstanding') dayOutstanding!: number | null;
  @field('is_synced') isSynced!: boolean;
  @field('needs_sync') needsSync!: boolean;
  // 🆔 App Order ID for duplicate prevention in Odoo backend
  @field('app_order_id') appOrderId!: string | null;
  // 🔄 Refunded order ID for linking refund orders to original orders
  @field('refunded_order_id') refundedOrderId!: number | null;
  @date('created_at') createdAt!: Date;
  @date('updated_at') updatedAt!: Date;

  // 💰 Manual discount fields (for pos_order_discount addon)
  @field('discount_type') discountType!: string | null;
  @field('discount_percentage') discountPercentage!: number;
  @field('discount_amount') discountAmount!: number;
  @field('subtotal_before_discount') subtotalBeforeDiscount!: number;

  @json('order_lines', value => value) orderLines!: any[];
  @json('payment_lines', value => value) paymentLines!: any[];
  @json('statement_ids', value => value) statementIds!: any[];
}

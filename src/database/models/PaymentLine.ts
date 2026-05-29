import { Model } from '@nozbe/watermelondb';
import { field, relation } from '@nozbe/watermelondb/decorators';
import Order from './Order';

export default class PaymentLine extends Model {
  static table = 'payment_lines';
  static associations = {
    orders: { type: 'belongs_to' as const, key: 'order_id' },
  };

  @relation('orders', 'order_id') order!: Order;
  @field('order_id') orderId!: string;
  @field('odoo_id') odooId!: number | null;
  @field('payment_method_id') paymentMethodId!: number;
  @field('payment_method_name') paymentMethodName!: string;
  @field('payment_method_type') paymentMethodType!: string;
  @field('amount') amount!: number;
  @field('payment_date') paymentDate!: string;
  @field('card_type') cardType!: string | null;
  @field('cardholder_name') cardholderName!: string | null;
  @field('transaction_id') transactionId!: string | null;
  @field('payment_status') paymentStatus!: string;
  @field('journal_id') journalId!: number;
  @field('cheque_number') chequeNumber!: string | null;
  @field('cheque_date') chequeDate!: string | null;
  @field('cheque_image') chequeImage!: string | null;
}

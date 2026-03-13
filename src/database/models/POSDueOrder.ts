import {Model} from '@nozbe/watermelondb';
import {field, date, readonly} from '@nozbe/watermelondb/decorators';

export default class POSDueOrder extends Model {
  static table = 'pos_due_orders';

  @field('odoo_id') odooId!: number;
  @field('customer_id') customerId!: number;
  @field('pos_reference') posReference!: string;
  @field('date_order') dateOrder!: string;
  @field('amount_total') amountTotal!: number;
  @field('invoice_amount_residual') invoiceAmountResidual!: number;
  @field('account_move_id') accountMoveId!: number;
  @field('invoice_payment_state') invoicePaymentState!: string;
  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;
}

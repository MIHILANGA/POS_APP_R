import {Model} from '@nozbe/watermelondb';
import {field, date, children} from '@nozbe/watermelondb/decorators';
import SessionOrderLine from './SessionOrderLine';

export default class SessionOrder extends Model {
  static table = 'session_orders';
  static associations = {
    session_order_lines: {
      type: 'has_many' as const,
      foreignKey: 'session_order_id',
    },
  };

  @children('session_order_lines') orderLinesRelation!: SessionOrderLine[];

  @field('odoo_id') odooId!: number;
  @field('pos_reference') posReference!: string;
  @field('partner_id') partnerId!: number | null;
  @field('partner_name') partnerName!: string | null;
  @field('session_id') sessionId!: number;
  @field('config_id') configId!: number;
  @field('user_id') userId!: number;
  @field('cashier_name') cashierName!: string;
  @field('amount_total') amountTotal!: number;
  @field('amount_tax') amountTax!: number;
  @field('amount_paid') amountPaid!: number;
  @field('amount_return') amountReturn!: number;
  @field('state') state!: string;
  @date('date_order') dateOrder!: Date;
  @field('sequence_number') sequenceNumber!: number;
  @field('note') note!: string | null;
  @date('created_at') createdAt!: Date;
  @date('updated_at') updatedAt!: Date;
}

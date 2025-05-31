import {Model} from '@nozbe/watermelondb';
import {field, readonly, date} from '@nozbe/watermelondb/decorators';

export default class PaymentMethod extends Model {
  static table = 'payment_methods';

  @field('odoo_id') odooId!: number;
  @field('name') name!: string;
  @field('type') type!: string;
  @field('use_payment_terminal') usePaymentTerminal!: boolean;
  @field('is_cash_count') isCashCount!: boolean;
  @field('split_transactions') splitTransactions!: boolean;
  @field('outstanding_account_id') outstandingAccountId!: number | null;
  @field('session_id') sessionId!: number;
  @field('is_active') isActive!: boolean;
  @field('journal_id') journalId!: number;

  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;
}

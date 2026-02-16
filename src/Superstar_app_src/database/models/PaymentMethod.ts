import {Model} from '@nozbe/watermelondb';
import {field, readonly, date, relation} from '@nozbe/watermelondb/decorators';
import Journal from './Journal';

export default class PaymentMethod extends Model {
  static table = 'payment_methods';

  static associations = {
    journals: {type: 'belongs_to' as const, key: 'journal_id'},
  };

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
  @field('payment_direction') paymentDirection?: string; // 🚀 New field: 'inbound', 'outbound', 'both' (optional for migration)

  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;

  // Relationships
  journal = relation('journals', 'journal_id');
}

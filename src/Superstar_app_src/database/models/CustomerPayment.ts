import {Model} from '@nozbe/watermelondb';
import {field, readonly, date, relation} from '@nozbe/watermelondb/decorators';
import Customer from './Customer';
import PaymentMethod from './PaymentMethod';

export default class CustomerPayment extends Model {
  static table = 'customer_payments';

  static associations = {
    customers: {type: 'belongs_to' as const, key: 'customer_id'},
    payment_methods: {type: 'belongs_to' as const, key: 'payment_method_id'},
  };

  @field('odoo_id') odooId?: number;
  @field('reference') reference!: string;
  @field('customer_id') customerId!: number;
  @field('customer_name') customerName!: string;
  @field('amount') amount!: number;
  @field('payment_method_id') paymentMethodId!: number;
  @field('payment_method_name') paymentMethodName!: string;
  @field('payment_date') paymentDate!: number;
  @field('description') description?: string;
  @field('check_image') checkImage?: string; // Base64 encoded image
  @field('check_date') checkDate?: string; // Check date in YYYY-MM-DD format
  @field('check_no') checkNo?: string; // Check number
  @field('status') status!: string; // 'draft', 'validated', 'cancelled'
  @field('user_id') userId!: number;
  @field('user_name') userName!: string;
  @field('session_id') sessionId!: number;
  @field('company_id') companyId!: number;
  @field('is_synced') isSynced!: boolean;
  @field('needs_sync') needsSync!: boolean;
  // 🆔 App Payment ID for duplicate prevention in Odoo backend
  @field('app_payment_id') appPaymentId?: string;

  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;

  @relation('customers', 'customer_id') customer!: Customer;
  @relation('payment_methods', 'payment_method_id') paymentMethod!: PaymentMethod;
}

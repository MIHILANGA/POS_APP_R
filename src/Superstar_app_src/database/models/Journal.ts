import {Model} from '@nozbe/watermelondb';
import {field, readonly, date} from '@nozbe/watermelondb/decorators';

export default class Journal extends Model {
  static table = 'journals';

  static associations = {
    payment_methods: {type: 'has_many' as const, foreignKey: 'journal_id'},
  };

  @field('odoo_id') odooId!: number;
  @field('name') name!: string;
  @field('code') code!: string;
  @field('type') type!: string;
  @field('sequence') sequence?: number;
  @field('is_pos_journal') isPosJournal!: boolean;
  @field('currency_id') currencyId?: number;
  @field('currency_name') currencyName?: string;
  @field('currency_symbol') currencySymbol?: string;
  @field('company_id') companyId!: number;
  @field('is_active') isActive!: boolean;
  @field('is_allow_for_app') isAllowForApp?: boolean;

  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;
}

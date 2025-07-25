import { Model } from '@nozbe/watermelondb';
import { field, readonly, date } from '@nozbe/watermelondb/decorators';

export default class Pricelist extends Model {
  static table = 'pricelists';

  @field('odoo_id') odooId!: number;
  @field('name') name!: string;
  @field('currency_id') currencyId?: number;

  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;
}

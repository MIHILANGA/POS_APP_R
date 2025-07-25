import {Model} from '@nozbe/watermelondb';
import {field, readonly, date, relation} from '@nozbe/watermelondb/decorators';
import Pricelist from './Pricelist';

export default class PricelistItem extends Model {
  static table = 'pricelist_items';

  @field('odoo_id') odooId!: number;
  @field('pricelist_id') pricelistId!: number;
  @field('display_applied_on') displayAppliedOn!: string;
  @field('product_tmpl_id') productTmplId?: number;
  @field('product_id') productId?: number; // Resolved from product_tmpl_id
  @field('min_quantity') minQuantity?: number;
  @field('compute_price') computePrice!: string;
  @field('fixed_price') fixedPrice?: number;

  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;

  // Relations
  @relation('pricelists', 'pricelist_id') pricelist!: Pricelist;
}

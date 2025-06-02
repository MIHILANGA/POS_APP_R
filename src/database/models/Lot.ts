import { Model } from '@nozbe/watermelondb';
import { field, text } from '@nozbe/watermelondb/decorators';

export default class ProductLot extends Model {
  static table = 'product_lots';

  @field('odoo_id') odoo_id!: number;
  @text('name') name!: string;
  @field('product_id') product_id!: number;
  @text('product_name') product_name?: string;
  @field('quantity') quantity!: number;
  @field('location_id') location_id!: number;
  @text('location_name') location_name?: string;
  @text('expiration_date') expiration_date?: string;
  @text('use_date') use_date?: string;
  @text('removal_date') removal_date?: string;
  @text('alert_date') alert_date?: string;
}

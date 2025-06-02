import {Model} from '@nozbe/watermelondb';
import {field, relation} from '@nozbe/watermelondb/decorators';

export default class ProductLot extends Model {
  static table = 'product_lots';

  @field('odoo_id') odoo_id?: number;
  @field('name') name?: string;
  @field('quantity') quantity?: number;
  @field('expiration_date') expiration_date?: string;
  @field('location_id') location_id?: number;

  @relation('products', 'product_id') product: any;
}

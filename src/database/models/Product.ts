import {Model} from '@nozbe/watermelondb';
import {field, children} from '@nozbe/watermelondb/decorators';

export default class Product extends Model {
  static table = 'products';

  @field('odoo_id') odoo_id?: number;
  @field('name') name?: string;
  @field('barcode') barcode?: string;
  @field('default_code') default_code?: string;
  @field('list_price') list_price?: number;
  @field('qty_available') qty_available?: number;
  @field('tracking') tracking?: string;
  @field('pos_categ_id') pos_categ_id?: number;
  @field('uom_id') uom_id?: number;
  @field('active') active?: boolean;
  @field('image_128') image_128?: string;
  @field('type') type?: string;

  @children('product_lots') lots: any;
}

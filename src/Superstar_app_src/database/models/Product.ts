import {Model} from '@nozbe/watermelondb';
import {field, children} from '@nozbe/watermelondb/decorators';

export default class Product extends Model {
  static table = 'products';

  @field('odoo_id') odoo_id?: number;
  @field('name') name?: string;
  @field('display_name') display_name?: string;
  @field('barcode') barcode?: string;
  @field('default_code') default_code?: string;
  @field('lst_price') lst_price?: number; // Changed from list_price
  @field('standard_price') standard_price?: number; // Added
  @field('qty_available') qty_available?: number;
  @field('tracking') tracking?: string;
  @field('pos_categ_ids') pos_categ_ids?: string; // Store as JSON string
  @field('categ_id') categ_id?: string; // Store as JSON string for [id, name]
  @field('taxes_id') taxes_id?: string; // Store as JSON string
  @field('uom_id') uom_id?: string; // Store as JSON string for [id, name]
  @field('product_tmpl_id') product_tmpl_id?: string; // Store as JSON string
  @field('to_weight') to_weight?: boolean;
  @field('available_in_pos') available_in_pos?: boolean;
  @field('active') active?: boolean;
  @field('image_128') image_128?: string;
  @field('type') type?: string;
  @field('description_sale') description_sale?: string;
  @field('description') description?: string;
  @field('write_date') write_date?: string;

  @children('product_lots') lots: any;
}

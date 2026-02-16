import {Model} from '@nozbe/watermelondb';
import {field} from '@nozbe/watermelondb/decorators';

export default class FreeIssueProduct extends Model {
  static table = 'free_issue_products';

  @field('odoo_id') odoo_id!: number;
  @field('name') name!: string;
  @field('image_128') image_128?: string;
  @field('categ_id') categ_id!: string;
  @field('tracking') tracking?: string;
  @field('is_active') is_active!: boolean;
  @field('created_at') created_at!: number;
  @field('updated_at') updated_at!: number;

  // Helper methods
  get categoryId(): [number, string] | null {
    try {
      const parsed = JSON.parse(this.categ_id);
      return Array.isArray(parsed) && parsed.length >= 2
        ? [parsed[0], parsed[1]]
        : null;
    } catch {
      return null;
    }
  }

  set categoryId(categ: [number, string] | null) {
    this.categ_id = JSON.stringify(categ || []);
  }
}

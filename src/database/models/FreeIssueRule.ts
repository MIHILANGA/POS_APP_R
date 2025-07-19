import {Model} from '@nozbe/watermelondb';
import {field, relation} from '@nozbe/watermelondb/decorators';

export default class FreeIssueRule extends Model {
  static table = 'free_issue_rules';
  static associations = {
    free_issue_lists: {type: 'belongs_to' as const, key: 'pos_free_issue_id'},
  };

  @field('odoo_id') odoo_id!: number;
  @field('name') name!: string;
  @field('pos_free_issue_id') pos_free_issue_id!: number;
  @field('product_ids') product_ids!: string;
  @field('qualify_product_ids') qualify_product_ids!: string;
  @field('quantity') quantity!: number;
  @field('free_quantity') free_quantity!: number;
  @field('is_active') is_active!: boolean;
  @field('created_at') created_at!: number;
  @field('updated_at') updated_at!: number;

  @relation('free_issue_lists', 'pos_free_issue_id') freeIssueList: any;

  // Helper methods
  get productIds(): number[] {
    try {
      return JSON.parse(this.product_ids) || [];
    } catch {
      return [];
    }
  }

  set productIds(ids: number[]) {
    this.product_ids = JSON.stringify(ids);
  }

  get qualifyProductIds(): number[] {
    try {
      return JSON.parse(this.qualify_product_ids) || [];
    } catch {
      return [];
    }
  }

  set qualifyProductIds(ids: number[]) {
    this.qualify_product_ids = JSON.stringify(ids);
  }
}

import {Model} from '@nozbe/watermelondb';
import {field, children} from '@nozbe/watermelondb/decorators';

export default class FreeIssueList extends Model {
  static table = 'free_issue_lists';

  @field('odoo_id') odoo_id!: number;
  @field('name') name!: string;
  @field('line_ids') line_ids!: string;
  @field('is_active') is_active!: boolean;
  @field('created_at') created_at!: number;
  @field('updated_at') updated_at!: number;

  @children('free_issue_rules') rules: any;

  get lineIds(): number[] {
    try {
      return JSON.parse(this.line_ids) || [];
    } catch {
      return [];
    }
  }

  set lineIds(ids: number[]) {
    this.line_ids = JSON.stringify(ids);
  }
}

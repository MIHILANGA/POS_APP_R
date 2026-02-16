import {Model} from '@nozbe/watermelondb';
import {field, date} from '@nozbe/watermelondb/decorators';

export default class CashMove extends Model {
  static table = 'cash_moves';

  @field('session_id') sessionId!: number;
  @field('move_type') moveType!: 'in' | 'out' | 'expenses';
  @field('amount') amount!: number;
  @field('reason') reason!: string;
  @field('is_synced') isSynced!: boolean;
  @date('created_at') createdAt!: Date;
}

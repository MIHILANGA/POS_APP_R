import { Model } from '@nozbe/watermelondb';
import { field } from '@nozbe/watermelondb/decorators';

export default class OfflineCustomer extends Model {
  static table = 'offline_customers';

  @field('name') name!: string;
  @field('street') street?: string;
  @field('street2') street2?: string;
  @field('city') city?: string;
  @field('phone') phone?: string;
  @field('email') email?: string;
  @field('credit') credit?: number;
  @field('route_id') route_id!: number;
  @field('synced') synced!: boolean;
}

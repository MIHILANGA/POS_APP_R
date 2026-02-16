import {Model} from '@nozbe/watermelondb';
import {field} from '@nozbe/watermelondb/decorators';

export default class Company extends Model {
  static table = 'companies';

  @field('odoo_id') odooId!: number;
  @field('name') name!: string;
  @field('street') street!: string | null;
  @field('street2') street2!: string | null;
  @field('city') city!: string | null;
  @field('state_id') stateId!: number | null;
  @field('zip') zip!: string | null;
  @field('country_id') countryId!: number | null;
  @field('phone') phone!: string | null;
  @field('mobile') mobile!: string | null;
  @field('email') email!: string | null;
  @field('website') website!: string | null;
  @field('vat') vat!: string | null;
  @field('company_registry') companyRegistry!: string | null;
  @field('logo') logo!: string | null;
  @field('currency_id') currencyId!: number | null;
  @field('currency_name') currencyName!: string | null;
  @field('currency_symbol') currencySymbol!: string | null;
  @field('is_active') isActive!: boolean;
}

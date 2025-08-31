import { Model } from '@nozbe/watermelondb';
import { field } from '@nozbe/watermelondb/decorators';

export default class Customer extends Model {
    static table = 'customers';

    @field('odoo_id') odoo_id? : number;
    @field('name') name?: string;
    @field('street') street?: string;
    @field('street2') street2?: string;
    @field('city') city?: string;
    @field('phone') phone?: string;
    @field('email') email?: string;
    @field('credit') credit?: number;
    @field('total_due') total_due?: number;
    @field('route_id') route_id?: number;
    @field('discount_limit') discount_limit? : number;
    @field('discount_precentage') discount_precentage? : number;
    @field('property_product_pricelist') propertyProductPricelist?: number;
    @field('pricelist_name') pricelistName?: string;
}

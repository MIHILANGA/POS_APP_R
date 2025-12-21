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
    @field('mobile') mobile?: string;
    @field('email') email?: string;
    @field('credit') credit?: number;
    @field('total_due') total_due?: number;
    @field('unpaid_invoices_count') unpaid_invoices_count?: number;
    @field('route_id') route_id?: number;
    @field('is_company') is_company?: boolean;
    @field('discount_limit') discount_limit? : number;
    @field('discount_precentage') discount_precentage? : number;
    @field('property_product_pricelist') propertyProductPricelist?: number;
    @field('pricelist_name') pricelistName?: string;
    
    // Custom fields from pos_app_config addon
    @field('customer_code') customer_code?: string;
    @field('address_code') address_code?: string;
    @field('street_custom') street_custom?: string;
    @field('village_name') village_name?: string;
    @field('city_custom') city_custom?: string;
    @field('google_location') google_location?: string;
    @field('shop_front_photo') shop_front_photo?: string;
    @field('shop_front_photo_filename') shop_front_photo_filename?: string;
}

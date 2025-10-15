import database from '../index';
import Customer from '../models/Customer';

const customersCollection = database.collections.get<Customer>('customers');

export const createCustomer = async (data: {
  odoo_id: number;
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  credit?: number;
  route_id?: number;
  is_company?: boolean;
  discount_limit?: number;
  discount_precentage?: number;
  property_product_pricelist?: number;
  pricelist_name?: string;
  // Custom fields from pos_app_config addon
  customer_code?: string;
  address_code?: string;
  street_custom?: string;
  village_name?: string;
  city_custom?: string;
  google_location?: string;
  shop_front_photo?: string;
  shop_front_photo_filename?: string;
}) => {
  return database.action(async () => {
    return customersCollection.create(customer => {
      customer.odoo_id = data.odoo_id;
      customer.name = data.name;
      customer.street = data.street;
      customer.street2 = data.street2;
      customer.city = data.city;
      customer.phone = data.phone;
      customer.mobile = data.mobile;
      customer.email = data.email;
      customer.credit = data.credit;
      customer.route_id = data.route_id;
      customer.is_company = data.is_company;
      customer.discount_limit = data.discount_limit;
      customer.discount_precentage = data.discount_precentage;
      customer.propertyProductPricelist = data.property_product_pricelist;
      customer.pricelistName = data.pricelist_name;
      // Set custom fields from pos_app_config addon
      customer.customer_code = data.customer_code;
      customer.address_code = data.address_code;
      customer.street_custom = data.street_custom;
      customer.village_name = data.village_name;
      customer.city_custom = data.city_custom;
      customer.google_location = data.google_location;
      customer.shop_front_photo = data.shop_front_photo;
      customer.shop_front_photo_filename = data.shop_front_photo_filename;
    });
  });
};

export const replaceAllCustomers = async (customers: any[]) => {
  await database.write(async () => {
    // Batch delete all existing customers
    const allCustomers = await customersCollection.query().fetch();
    const deleteOperations = allCustomers.map(customer => customer.prepareDestroyPermanently());

    // Batch create new customers
    const newCustomers = customers.map(data =>
      customersCollection.prepareCreate(cust => {
        cust.odoo_id = data.id;
        cust.name = data.name;
        cust.street = data.street || '';
        cust.street2 = data.street2 || '';
        cust.city = data.city || '';
        cust.phone = data.phone || '';
        cust.mobile = data.mobile || '';
        cust.email = data.email || '';
        cust.credit = data.credit || 0;
        cust.route_id = data.route_id || 0;
        cust.is_company = data.is_company || false;
        cust.discount_limit = data.discount_limit || 0;
        cust.discount_precentage = data.discount_precentage || 0;
        cust.propertyProductPricelist = data.property_product_pricelist || null;
        cust.pricelistName = data.pricelist_name || null;
        // Set custom fields from pos_app_config addon
        cust.customer_code = data.customer_code || '';
        cust.address_code = data.address_code || '';
        cust.street_custom = data.street_custom || '';
        cust.village_name = data.village_name || '';
        cust.city_custom = data.city_custom || '';
        cust.google_location = data.google_location || '';
        cust.shop_front_photo = data.shop_front_photo || '';
        cust.shop_front_photo_filename = data.shop_front_photo_filename || '';
      })
    );

    // Execute all operations in a single batch
    await database.batch(...deleteOperations, ...newCustomers);
  });
};

export const getAllCustomers = async (): Promise<Customer[]> => {
  return customersCollection.query().fetch();
};

export const updateCustomer = async (
  id: string,
  updates: Partial<Omit<Customer, 'id'>>,
) => {
  const customer = await customersCollection.find(id);
  return database.action(async () => {
    await customer.update(c => {
      Object.assign(c, updates);
    });
  });
};

export const deleteCustomer = async (id: string) => {
  const customer = await customersCollection.find(id);
  return database.action(async () => {
    await customer.markAsDeleted();
  });
};

export const deleteCustomers = async (ids: string[]) => {
  return database.action(async () => {
    for (const id of ids) {
      const customer = await customersCollection.find(id);
      await customer.markAsDeleted();
    }
  });
};

export const deleteAllCustomers = async () => {
  const allCustomers = await customersCollection.query().fetch();
  return database.action(async () => {
    for (const customer of allCustomers) {
      await customer.markAsDeleted();
    }
  });
};

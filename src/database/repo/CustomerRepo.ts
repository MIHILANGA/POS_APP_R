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
  email?: string;
  credit?: number;
  route_id?: number;
  discount_limit?: number;
  discount_precentage?: number;
  property_product_pricelist?: number;
  pricelist_name?: string;
}) => {
  return database.action(async () => {
    return customersCollection.create(customer => {
      customer.odoo_id = data.odoo_id;
      customer.name = data.name;
      customer.street = data.street;
      customer.street2 = data.street2;
      customer.city = data.city;
      customer.phone = data.phone;
      customer.email = data.email;
      customer.credit = data.credit;
      customer.route_id = data.route_id;
      customer.discount_limit = data.discount_limit;
      customer.discount_precentage = data.discount_precentage;
      customer.propertyProductPricelist = data.property_product_pricelist;
      customer.pricelistName = data.pricelist_name;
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
        cust.email = data.email || '';
        cust.credit = data.credit || 0;
        cust.route_id = data.route_id || 0;
        cust.discount_limit = data.discount_limit || 0;
        cust.discount_precentage = data.discount_precentage || 0;
        cust.propertyProductPricelist = data.property_product_pricelist || null;
        cust.pricelistName = data.pricelist_name || null;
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

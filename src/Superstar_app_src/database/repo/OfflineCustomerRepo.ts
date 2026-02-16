import database from '../index';
import OfflineCustomer from '../models/OfflineCustomer';

const offlineCustomersCollection = database.collections.get<OfflineCustomer>('offline_customers');

export const createOfflineCustomer = async (data: {
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  credit?: number;
  route_id: number;
  is_company?: boolean;
  synced: boolean;
  // Custom fields from pos_app_config addon
  customer_code?: string;
  address_code?: string;
  street_custom?: string;
  village_name?: string;
  city_custom?: string;
  google_location?: string;
  shop_front_photo?: string;
  shop_front_photo_filename?: string;
  discount_precentage?: number;
}) => {
  return database.action(async () => {
    return offlineCustomersCollection.create(customer => {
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
      customer.synced = data.synced;
      // Set custom fields from pos_app_config addon
      customer.customer_code = data.customer_code;
      customer.address_code = data.address_code;
      customer.street_custom = data.street_custom;
      customer.village_name = data.village_name;
      customer.city_custom = data.city_custom;
      customer.google_location = data.google_location;
      customer.shop_front_photo = data.shop_front_photo;
      customer.shop_front_photo_filename = data.shop_front_photo_filename;
      customer.discount_precentage = data.discount_precentage;
    });
  });
};

export const getAllOfflineCustomers = async (): Promise<OfflineCustomer[]> => {
  return offlineCustomersCollection.query().fetch();
};

export const updateOfflineCustomer = async (id: string, updates: Partial<Omit<OfflineCustomer, 'id'>>) => {
  const customer = await offlineCustomersCollection.find(id);
  return database.action(async () => {
    await customer.update(c => {
      Object.assign(c, updates);
    });
  });
};

export const deleteOfflineCustomer = async (id: string) => {
  const customer = await offlineCustomersCollection.find(id);
  return database.action(async () => {
    await customer.markAsDeleted();
  });
};

export const deleteAllOfflineCustomers = async () => {
  const allCustomers = await offlineCustomersCollection.query().fetch();
  return database.action(async () => {
    for (const customer of allCustomers) {
      await customer.markAsDeleted();
    }
  });
};

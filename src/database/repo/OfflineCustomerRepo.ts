import database from '../index';
import OfflineCustomer from '../models/OfflineCustomer';

const offlineCustomersCollection = database.collections.get<OfflineCustomer>('offline_customers');

export const createOfflineCustomer = async (data: {
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  email?: string;
  credit?: number;
  route_id: number;
  synced: boolean;
}) => {
  return database.action(async () => {
    return offlineCustomersCollection.create(customer => {
      customer.name = data.name;
      customer.street = data.street;
      customer.street2 = data.street2;
      customer.city = data.city;
      customer.phone = data.phone;
      customer.email = data.email;
      customer.credit = data.credit;
      customer.route_id = data.route_id;
      customer.synced = data.synced;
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

import database from '../index';
import ProductLot from '../models/Lot';

const lotsCollection = database.collections.get<ProductLot>('product_lots');

export const createProductLot = async (data: any) => {
  return database.action(async () => {
    return lotsCollection.create(lot => {
      lot.odoo_id = data.odoo_id;
      lot.name = data.name;
      lot.quantity = data.quantity;
      lot.expiration_date = data.expiration_date;
      lot.location_id = data.location_id;
      lot.product.set(data.product);
    });
  });
};

export const replaceAllProductLots = async (lots: any[]) => {
  await database.write(async () => {
    const allLots = await lotsCollection.query().fetch();
    for (const lot of allLots) {
      await lot.destroyPermanently();
    }
    for (const data of lots) {
      await lotsCollection.create(lot => {
        lot.odoo_id = data.odoo_id || data.id;
        lot.name = data.name;
        lot.quantity = data.quantity || 0;
        lot.expiration_date = data.expiration_date || '';
        lot.location_id = data.location_id || 0;
        lot.product.set(data.product);
      });
    }
  });
};

export const getAllProductLots = async (): Promise<ProductLot[]> => {
  return lotsCollection.query().fetch();
};

export const updateProductLot = async (
  id: string,
  updates: Partial<Omit<ProductLot, 'id'>>,
) => {
  const lot = await lotsCollection.find(id);
  return database.action(async () => {
    await lot.update(l => {
      Object.assign(l, updates);
    });
  });
};

export const deleteProductLot = async (id: string) => {
  const lot = await lotsCollection.find(id);
  return database.action(async () => {
    await lot.markAsDeleted();
  });
};

export const deleteAllProductLots = async () => {
  const allLots = await lotsCollection.query().fetch();
  return database.action(async () => {
    for (const lot of allLots) {
      await lot.markAsDeleted();
    }
  });
};

import database from '../index';
import ProductLot from '../models/Lot';

export const createProductLot = async (data: any) => {
  return database.action(async () => {
    const lotsCollection = database.collections.get<ProductLot>('product_lots');
    return lotsCollection.create(lot => {
      lot.odoo_id = data.odoo_id;
      lot.name = data.name;
      lot.quantity = data.quantity;
      lot.expiration_date = data.expiration_date;
      lot.location_id = data.location_id;
      lot.product_id = data.product_id;
    });
  });
};

export const replaceAllProductLots = async (lots: any[]) => {
  console.log('Replacing all product lots with:', lots);

  await database.write(async () => {
    const collection = database.collections.get<ProductLot>('product_lots');
    const existingLots = await collection.query().fetch();
    console.log('Deleting existing lots:', existingLots.length);

    for (const lot of existingLots) {
      await lot.destroyPermanently();
    }
    console.log('Creating new lots:', lots.length);
    for (const lotData of lots) {
      try {
        await collection.create((lot: ProductLot) => {
          lot.odoo_id = lotData.odoo_id;
          lot.name = lotData.name;
          lot.product_id = lotData.product_id;
          lot.product_name = lotData.product_name || '';
          lot.quantity = lotData.quantity || 0;
          lot.location_id = lotData.location_id;
          lot.location_name = lotData.location_name || '';
          lot.expiration_date = lotData.expiration_date || '';
          lot.use_date = lotData.use_date || '';
          lot.removal_date = lotData.removal_date || '';
          lot.alert_date = lotData.alert_date || '';
        });
        console.log(
          '✅ Created lot:',
          lotData.name,
          'for product:',
          lotData.product_id,
        );
      } catch (error) {
        console.error('❌ Error creating lot:', lotData, error);
      }
    }

    console.log(`Successfully stored ${lots.length} lots in WatermelonDB`);
  });
};

export const getAllProductLots = async (): Promise<ProductLot[]> => {
  const collection = database.collections.get<ProductLot>('product_lots');
  return collection.query().fetch();
};

import { Q } from '@nozbe/watermelondb';

export const getProductLotsByProductId = async (
  productId: number,
): Promise<ProductLot[]> => {
  const collection = database.collections.get<ProductLot>('product_lots');
  return collection
    .query(Q.where('product_id', productId))
    .fetch();
};

export const updateProductLot = async (
  id: string,
  updates: Partial<Omit<ProductLot, 'id'>>,
) => {
  const lotsCollection = database.collections.get<ProductLot>('product_lots');
  const lot = await lotsCollection.find(id);
  return database.action(async () => {
    await lot.update(l => {
      Object.assign(l, updates);
    });
  });
};

export const deleteProductLot = async (id: string) => {
  const lotsCollection = database.collections.get<ProductLot>('product_lots');
  const lot = await lotsCollection.find(id);
  return database.action(async () => {
    await lot.markAsDeleted();
  });
};

export const deleteAllProductLots = async () => {
  const lotsCollection = database.collections.get<ProductLot>('product_lots');
  const allLots = await lotsCollection.query().fetch();
  return database.action(async () => {
    for (const lot of allLots) {
      await lot.markAsDeleted();
    }
  });
};

export const updateLotQuantityByName = async (
  productId: number,
  lotName: string,
  quantityToAdd: number,
  productNewQty?: number,
): Promise<ProductLot | null> => {
  try {
    console.log('🔄 Updating lot quantity:', { productId, lotName, quantityToAdd, productNewQty });
    
    const lotsCollection = database.collections.get<ProductLot>('product_lots');
    
    const lots = await lotsCollection
      .query(
        Q.where('product_id', productId),
        Q.where('name', lotName)
      )
      .fetch();
    
    if (lots.length === 0) {
      console.warn('⚠️ Lot not found:', { productId, lotName });
      console.log('Creating new lot entry for refunded item...');
    
      const allLots = await lotsCollection
        .query(Q.where('product_id', productId))
        .fetch();
      
      const existingLotsTotal = allLots.reduce((sum, lot) => sum + (lot.quantity || 0), 0);
      console.log('📊 Existing lots total for product:', { productId, existingLotsTotal, lotsCount: allLots.length });
      
      let newLotQuantity = quantityToAdd;
      if (productNewQty !== undefined) {
        newLotQuantity = productNewQty - existingLotsTotal;
        console.log('📊 Calculated new lot quantity:', {
          productNewQty,
          existingLotsTotal,
          newLotQuantity,
          reason: 'Ensuring lot total matches product quantity',
        });
      }
      
      const newLot = await database.write(async () => {
        return await lotsCollection.create((lot: ProductLot) => {
          lot.odoo_id = Date.now();
          lot.name = lotName;
          lot.product_id = productId;
          lot.product_name = '';
          lot.quantity = newLotQuantity;
          lot.location_id = 0;
          lot.location_name = '';
          lot.expiration_date = '';
          lot.use_date = '';
          lot.removal_date = '';
          lot.alert_date = '';
        });
      });
      
      console.log('✅ Created new lot entry:', {
        lotName,
        quantity: newLotQuantity,
        totalLotsAfter: existingLotsTotal + newLotQuantity,
        shouldMatchProductQty: productNewQty,
      });
      
      return newLot;
    }
    
    const lot = lots[0];
    const currentQty = lot.quantity || 0;
    const newQty = currentQty + quantityToAdd;
    
    console.log('📊 Lot quantity update:', {
      lotId: lot.id,
      lotName: lot.name,
      productId: lot.product_id,
      currentQty,
      quantityToAdd,
      newQty,
    });
    
    await database.write(async () => {
      await lot.update(l => {
        l.quantity = newQty;
      });
    });
    
    console.log('✅ Lot quantity updated successfully');
    return lot;
  } catch (error) {
    console.error('❌ Error updating lot quantity:', error);
    throw error;
  }
};

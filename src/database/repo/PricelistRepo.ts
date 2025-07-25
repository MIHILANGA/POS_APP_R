import database from '../index';
import Pricelist from '../models/Pricelist';
import PricelistItem from '../models/PricelistItem';
import {Q} from '@nozbe/watermelondb';

// Get all active pricelists
export const getAllPricelists = async (): Promise<Pricelist[]> => {
  const pricelistsCollection =
    database.collections.get<Pricelist>('pricelists');
  return await pricelistsCollection.query().fetch();
};

// Get active pricelists only
export const getActivePricelists = async (): Promise<Pricelist[]> => {
  const pricelistsCollection =
    database.collections.get<Pricelist>('pricelists');
  return await pricelistsCollection.query().fetch();
};

// Get pricelist by ID
export const getPricelistById = async (
  id: string,
): Promise<Pricelist | null> => {
  try {
    return await database.collections.get<Pricelist>('pricelists').find(id);
  } catch (error) {
    return null;
  }
};

// Get pricelist by Odoo ID
export const getPricelistByOdooId = async (
  odooId: number,
): Promise<Pricelist | null> => {
  const pricelistsCollection =
    database.collections.get<Pricelist>('pricelists');
  const pricelists = await pricelistsCollection
    .query(Q.where('odoo_id', odooId))
    .fetch();
  return pricelists.length > 0 ? pricelists[0] : null;
};

// Get pricelist items for a specific pricelist
export const getPricelistItems = async (
  pricelistId: number,
): Promise<PricelistItem[]> => {
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');
  return await pricelistItemsCollection
    .query(Q.where('pricelist_id', pricelistId))
    .fetch();
};

// Get all pricelist items
export const getAllPricelistItems = async (): Promise<PricelistItem[]> => {
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');
  return await pricelistItemsCollection.query().fetch();
};

// Get pricelist items for a specific product
export const getPricelistItemsForProduct = async (
  productId: number,
): Promise<PricelistItem[]> => {
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');
  return await pricelistItemsCollection
    .query(Q.where('product_id', productId))
    .fetch();
};

// Replace all pricelists
export const replaceAllPricelists = async (
  pricelists: any[],
): Promise<void> => {
  await database.write(async () => {
    const pricelistsCollection =
      database.collections.get<Pricelist>('pricelists');

    // Delete all existing pricelists
    const existingPricelists = await pricelistsCollection.query().fetch();
    for (const pricelist of existingPricelists) {
      await pricelist.markAsDeleted();
    }

    // Create new pricelists
    for (const pricelistData of pricelists) {
      await pricelistsCollection.create((pricelist: any) => {
        pricelist.odooId = pricelistData.odoo_id || pricelistData.id;
        pricelist.name = pricelistData.name;
        pricelist.currencyId = pricelistData.currency_id
          ? pricelistData.currency_id[0]
          : null;
      });
    }
  });
};

// Replace all pricelist items
export const replaceAllPricelistItems = async (
  pricelistItems: any[],
): Promise<void> => {
  // First, resolve all product IDs outside of the write transaction
  const productsCollection = database.collections.get('products');
  const resolvedItems: any[] = [];

  for (const itemData of pricelistItems) {
    let resolvedProductId = null;

    if (itemData.product_tmpl_id) {
      const templateId = Array.isArray(itemData.product_tmpl_id)
        ? itemData.product_tmpl_id[0]
        : itemData.product_tmpl_id;

      try {
        // Find product with this template ID
        const products = await productsCollection
          .query(Q.where('product_tmpl_id', Q.like(`%"${templateId}"%`)))
          .fetch();

        if (products.length > 0) {
          // Use the first product found for this template
          resolvedProductId = (products[0] as any).odoo_id;
        }
      } catch (error) {
        console.log(
          'Error resolving product for template ID:',
          templateId,
          error,
        );
      }
    }

    resolvedItems.push({
      ...itemData,
      resolvedProductId,
    });
  }

  // Now perform the write transaction
  await database.write(async () => {
    const pricelistItemsCollection =
      database.collections.get<PricelistItem>('pricelist_items');

    // Delete all existing pricelist items
    const existingItems = await pricelistItemsCollection.query().fetch();
    for (const item of existingItems) {
      await item.markAsDeleted();
    }

    // Create new pricelist items using pre-resolved data
    for (const itemData of resolvedItems) {
      await pricelistItemsCollection.create((item: any) => {
        item.odooId = itemData.odoo_id || itemData.id;
        item.pricelistId = itemData.pricelist_id
          ? itemData.pricelist_id[0]
          : itemData.pricelist_id;
        item.displayAppliedOn = itemData.display_applied_on || '';
        item.productTmplId = itemData.product_tmpl_id
          ? itemData.product_tmpl_id[0]
          : null;
        item.productId = itemData.resolvedProductId;
        item.minQuantity = itemData.min_quantity || 1;
        item.computePrice = itemData.compute_price || 'fixed';
        item.fixedPrice = itemData.fixed_price || 0;
      });
    }
  });
};

// Get pricelist stats
export const getPricelistStats = async () => {
  const pricelistsCollection =
    database.collections.get<Pricelist>('pricelists');
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');

  const totalPricelists = await pricelistsCollection.query().fetchCount();
  const totalItems = await pricelistItemsCollection.query().fetchCount();

  return {
    totalPricelists,
    totalItems,
  };
};

// Get customers using a specific pricelist
export const getCustomersByPricelist = async (pricelistId: number) => {
  const customersCollection = database.collections.get('customers');
  return await customersCollection
    .query(Q.where('property_product_pricelist', pricelistId))
    .fetch();
};

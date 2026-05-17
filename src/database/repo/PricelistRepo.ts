import database from '../index';
import Pricelist from '../models/Pricelist';
import PricelistItem from '../models/PricelistItem';
import {Q} from '@nozbe/watermelondb';

export const getAllPricelists = async (): Promise<Pricelist[]> => {
  const pricelistsCollection =
    database.collections.get<Pricelist>('pricelists');
  return await pricelistsCollection.query().fetch();
};

export const getActivePricelists = async (): Promise<Pricelist[]> => {
  const pricelistsCollection =
    database.collections.get<Pricelist>('pricelists');
  return await pricelistsCollection.query().fetch();
};

export const getPricelistById = async (
  id: string,
): Promise<Pricelist | null> => {
  try {
    return await database.collections.get<Pricelist>('pricelists').find(id);
  } catch (error) {
    return null;
  }
};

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

export const getPricelistItems = async (
  pricelistId: number,
): Promise<PricelistItem[]> => {
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');
  return await pricelistItemsCollection
    .query(Q.where('pricelist_id', pricelistId))
    .fetch();
};

export const getAllPricelistItems = async (): Promise<PricelistItem[]> => {
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');
  return await pricelistItemsCollection.query().fetch();
};

export const getPricelistItemsForProduct = async (
  productId: number,
): Promise<PricelistItem[]> => {
  const pricelistItemsCollection =
    database.collections.get<PricelistItem>('pricelist_items');
  return await pricelistItemsCollection
    .query(Q.where('product_id', productId))
    .fetch();
};

export const replaceAllPricelists = async (
  pricelists: any[],
): Promise<void> => {
  await database.write(async () => {
    const pricelistsCollection =
      database.collections.get<Pricelist>('pricelists');

    const existingPricelists = await pricelistsCollection.query().fetch();
    const deleteOperations = existingPricelists.map(pricelist => pricelist.prepareMarkAsDeleted());
    const createOperations = pricelists.map(pricelistData =>
      pricelistsCollection.prepareCreate((pricelist: any) => {
        pricelist.odooId = pricelistData.odoo_id || pricelistData.id;
        pricelist.name = pricelistData.name;
        pricelist.currencyId = pricelistData.currency_id
          ? pricelistData.currency_id[0]
          : null;
      })
    );

    await database.batch(...deleteOperations, ...createOperations);
  });
};

export const replaceAllPricelistItems = async (
  pricelistItems: any[],
): Promise<void> => {
  console.log('💾 Starting optimized pricelist items storage:', {
    totalItems: pricelistItems.length,
  });

  try {
    const deduplicatedItems = new Map();
    pricelistItems.forEach(item => {
      const odooId = item.odoo_id || item.id;
      if (!deduplicatedItems.has(odooId)) {
        deduplicatedItems.set(odooId, item);
      }
    });

    const uniqueItems = Array.from(deduplicatedItems.values());
    console.log('🧹 Deduplicated items:', {
      original: pricelistItems.length,
      unique: uniqueItems.length,
      duplicatesRemoved: pricelistItems.length - uniqueItems.length,
    });

    const productsCollection = database.collections.get('products');
    const allProducts = await productsCollection.query().fetch();
    
    const templateToProductMap = new Map();
    for (const product of allProducts) {
      const productData = product as any;
      let productTemplateId = null;
      
      try {
        if (productData.product_tmpl_id) {
          const parsed = JSON.parse(productData.product_tmpl_id);
          productTemplateId = Array.isArray(parsed) ? parsed[0] : parsed;
        }
      } catch (parseError) {
        productTemplateId = productData.product_tmpl_id;
      }
      
      if (productTemplateId) {
        templateToProductMap.set(productTemplateId, productData.odoo_id);
      }
    }

    console.log('📋 Built template mapping:', {
      totalProducts: allProducts.length,
      mappedTemplates: templateToProductMap.size,
    });

    const BATCH_SIZE = 50;
    const batches = [];
    
    for (let i = 0; i < uniqueItems.length; i += BATCH_SIZE) {
      batches.push(uniqueItems.slice(i, i + BATCH_SIZE));
    }

    console.log(`📦 Processing ${uniqueItems.length} items in ${batches.length} batches`);
    const resolvedItems: any[] = [];
    
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      const batchResolved = batch.map(itemData => {
        let resolvedProductId = null;

        if (itemData.product_id) {
          resolvedProductId = Array.isArray(itemData.product_id)
            ? itemData.product_id[0]
            : itemData.product_id;
        } else if (itemData.product_tmpl_id) {
          const templateId = Array.isArray(itemData.product_tmpl_id)
            ? itemData.product_tmpl_id[0]
            : itemData.product_tmpl_id;

          resolvedProductId = templateToProductMap.get(templateId) || null;
        }

        return {
          odooId: itemData.odoo_id || itemData.id,
          pricelistId: Array.isArray(itemData.pricelist_id) 
            ? itemData.pricelist_id[0] 
            : itemData.pricelist_id,
          displayAppliedOn: itemData.display_applied_on || '',
          productTmplId: Array.isArray(itemData.product_tmpl_id)
            ? itemData.product_tmpl_id[0]
            : itemData.product_tmpl_id,
          productId: resolvedProductId,
          minQuantity: itemData.min_quantity || 1,
          computePrice: itemData.compute_price || 'fixed',
          fixedPrice: itemData.fixed_price || 0,
        };
      });

      resolvedItems.push(...batchResolved);
      if (batchIndex % 10 === 0 || batchIndex === batches.length - 1) {
        console.log(`📈 Processed batch ${batchIndex + 1}/${batches.length}`);
      }

      if (batch.length >= 25 && batchIndex < batches.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    }

    await database.write(async () => {
      const pricelistItemsCollection =
        database.collections.get<PricelistItem>('pricelist_items');

      const existingItems = await pricelistItemsCollection.query().fetch();
      console.log('🗑️ Clearing existing items:', existingItems.length);
      
      const deleteOperations = existingItems.map(item => item.prepareMarkAsDeleted());

      const createOperations = resolvedItems.map(itemData => 
        pricelistItemsCollection.prepareCreate((item: any) => {
          item.odooId = itemData.odooId;
          item.pricelistId = itemData.pricelistId;
          item.displayAppliedOn = itemData.displayAppliedOn;
          item.productTmplId = itemData.productTmplId;
          item.productId = itemData.productId;
          item.minQuantity = itemData.minQuantity;
          item.computePrice = itemData.computePrice;
          item.fixedPrice = itemData.fixedPrice;
        })
      );

      const ALL_OPERATIONS = [...deleteOperations, ...createOperations];
      const BATCH_EXECUTION_SIZE = 100;
      
      for (let i = 0; i < ALL_OPERATIONS.length; i += BATCH_EXECUTION_SIZE) {
        const chunk = ALL_OPERATIONS.slice(i, i + BATCH_EXECUTION_SIZE);
        await database.batch(chunk);
        
        if (ALL_OPERATIONS.length > 500 && i + BATCH_EXECUTION_SIZE < ALL_OPERATIONS.length) {
          await new Promise(resolve => setTimeout(resolve, 5));
        }
      }
    });

    console.log('✅ Optimized pricelist items storage completed:', {
      originalItems: pricelistItems.length,
      uniqueItems: uniqueItems.length,
      resolvedItems: resolvedItems.length,
      templatesMatched: resolvedItems.filter(item => item.productId).length,
    });

  } catch (error) {
    console.error('❌ Error in replaceAllPricelistItems:', error);
    throw error;
  }
};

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

export const getCustomersByPricelist = async (pricelistId: number) => {
  const customersCollection = database.collections.get('customers');
  return await customersCollection
    .query(Q.where('property_product_pricelist', pricelistId))
    .fetch();
};

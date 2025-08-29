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
    const deleteOperations = existingPricelists.map(pricelist => pricelist.prepareMarkAsDeleted());

    // Create new pricelists
    const createOperations = pricelists.map(pricelistData =>
      pricelistsCollection.prepareCreate((pricelist: any) => {
        pricelist.odooId = pricelistData.odoo_id || pricelistData.id;
        pricelist.name = pricelistData.name;
        pricelist.currencyId = pricelistData.currency_id
          ? pricelistData.currency_id[0]
          : null;
      })
    );

    // Execute all operations in a single batch
    await database.batch(...deleteOperations, ...createOperations);
  });
};

// 🚀 OPTIMIZED: Replace all pricelist items with memory efficiency and deduplication
export const replaceAllPricelistItems = async (
  pricelistItems: any[],
): Promise<void> => {
  console.log('💾 Starting optimized pricelist items storage:', {
    totalItems: pricelistItems.length,
  });

  try {
    // 🚀 DEDUPLICATION: Remove duplicate items based on odoo_id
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

    // 🚀 MEMORY OPTIMIZATION: Get products once and cache template mapping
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

    // 🚀 BATCH PROCESSING: Process items in smaller batches
    const BATCH_SIZE = 50; // Smaller batches for memory efficiency
    const batches = [];
    
    for (let i = 0; i < uniqueItems.length; i += BATCH_SIZE) {
      batches.push(uniqueItems.slice(i, i + BATCH_SIZE));
    }

    console.log(`📦 Processing ${uniqueItems.length} items in ${batches.length} batches`);

    // 🚀 MEMORY-EFFICIENT: Process batches with cleanup between
    const resolvedItems: any[] = [];
    
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      
      // Process batch
      const batchResolved = batch.map(itemData => {
        let resolvedProductId = null;

        if (itemData.product_tmpl_id) {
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

      // Progress logging (reduced frequency)
      if (batchIndex % 10 === 0 || batchIndex === batches.length - 1) {
        console.log(`📈 Processed batch ${batchIndex + 1}/${batches.length}`);
      }

      // 🚀 MEMORY PRESSURE: Add small delay for large batches
      if (batch.length >= 25 && batchIndex < batches.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    }

    // 🚀 DATABASE WRITE: Single optimized transaction
    await database.write(async () => {
      const pricelistItemsCollection =
        database.collections.get<PricelistItem>('pricelist_items');

      // Delete existing items
      const existingItems = await pricelistItemsCollection.query().fetch();
      console.log('🗑️ Clearing existing items:', existingItems.length);
      
      const deleteOperations = existingItems.map(item => item.prepareMarkAsDeleted());

      // Create new items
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

      // 🚀 BATCH EXECUTION: Execute in smaller chunks to prevent memory issues
      const ALL_OPERATIONS = [...deleteOperations, ...createOperations];
      const BATCH_EXECUTION_SIZE = 100;
      
      for (let i = 0; i < ALL_OPERATIONS.length; i += BATCH_EXECUTION_SIZE) {
        const chunk = ALL_OPERATIONS.slice(i, i + BATCH_EXECUTION_SIZE);
        await database.batch(chunk);
        
        // Small delay between chunks for very large datasets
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

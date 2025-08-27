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

// Replace all pricelist items
export const replaceAllPricelistItems = async (
  pricelistItems: any[],
): Promise<void> => {
  console.log('💾 Starting to store pricelist items in WatermelonDB:', {
    totalItems: pricelistItems.length,
    sampleItems: pricelistItems.slice(0, 5).map(item => ({
      odoo_id: item.odoo_id || item.id,
      pricelist_id: item.pricelist_id,
      product_tmpl_id: item.product_tmpl_id,
      product_id: item.product_id,
      min_quantity: item.min_quantity,
      fixed_price: item.fixed_price,
      compute_price: item.compute_price,
      display_applied_on: item.display_applied_on,
    })),
  });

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
        // Get all products and filter by template ID in memory
        // This is more reliable than JSON string matching in SQL
        const allProducts = await productsCollection.query().fetch();
        
        let matchedProduct = null;
        
        for (const product of allProducts) {
          const productData = product as any;
          let productTemplateId = null;
          
          try {
            // Parse the product_tmpl_id JSON field
            if (productData.product_tmpl_id) {
              const parsed = JSON.parse(productData.product_tmpl_id);
              productTemplateId = Array.isArray(parsed) ? parsed[0] : parsed;
            }
          } catch (parseError) {
            // If JSON parsing fails, try direct comparison
            productTemplateId = productData.product_tmpl_id;
          }
          
          // Check if this product matches the template ID
          if (productTemplateId === templateId) {
            matchedProduct = productData;
            break;
          }
        }

        if (matchedProduct) {
          resolvedProductId = matchedProduct.odoo_id;
          
          console.log('✅ Resolved product for template:', {
            templateId,
            resolvedProductId,
            productName: matchedProduct.name,
            productTemplateIdStored: matchedProduct.product_tmpl_id,
          });
        } else {
          console.log('⚠️ No product found for template ID:', {
            templateId,
            totalProductsChecked: allProducts.length,
            sampleProductTemplateIds: allProducts.slice(0, 5).map(p => ({
              odooId: (p as any).odoo_id,
              name: (p as any).name,
              productTmplId: (p as any).product_tmpl_id,
            })),
          });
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
    console.log('🗑️ Deleting existing pricelist items:', existingItems.length);
    
    const deleteOperations = existingItems.map(item => item.prepareMarkAsDeleted());

    console.log('💾 Creating new pricelist items:', resolvedItems.length);

    // Create new pricelist items using pre-resolved data
    const createOperations = resolvedItems.map(itemData => {
      const newItemData = {
        odooId: itemData.odoo_id || itemData.id,
        pricelistId: itemData.pricelist_id
          ? itemData.pricelist_id[0]
          : itemData.pricelist_id,
        displayAppliedOn: itemData.display_applied_on || '',
        productTmplId: itemData.product_tmpl_id
          ? itemData.product_tmpl_id[0]
          : null,
        productId: itemData.resolvedProductId,
        minQuantity: itemData.min_quantity || 1,
        computePrice: itemData.compute_price || 'fixed',
        fixedPrice: itemData.fixed_price || 0,
      };

      // Log specific items for debugging (especially those related to product 397 or pricelist 27)
      if (newItemData.productId === 397 || newItemData.pricelistId === 27 || itemData.product_tmpl_id === 397) {
        console.log('🎯 Creating pricelist item for product 397 or pricelist 27:', {
          original: {
            odoo_id: itemData.odoo_id,
            pricelist_id: itemData.pricelist_id,
            product_tmpl_id: itemData.product_tmpl_id,
            product_id: itemData.product_id,
            min_quantity: itemData.min_quantity,
            fixed_price: itemData.fixed_price,
            compute_price: itemData.compute_price,
            display_applied_on: itemData.display_applied_on,
          },
          stored: newItemData,
          resolvedProductId: itemData.resolvedProductId,
        });
      }

      return pricelistItemsCollection.prepareCreate((item: any) => {
        item.odooId = newItemData.odooId;
        item.pricelistId = newItemData.pricelistId;
        item.displayAppliedOn = newItemData.displayAppliedOn;
        item.productTmplId = newItemData.productTmplId;
        item.productId = newItemData.productId;
        item.minQuantity = newItemData.minQuantity;
        item.computePrice = newItemData.computePrice;
        item.fixedPrice = newItemData.fixedPrice;
      });
    });
    
    // Execute all operations in a single batch
    // 🚀 Fix: Combine arrays first to avoid "Maximum call stack exceeded" with large datasets
    const allOperations = [...deleteOperations, ...createOperations];
    await database.batch(allOperations);
    
    console.log('✅ Finished storing pricelist items in WatermelonDB');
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

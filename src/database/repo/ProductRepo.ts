import database from '../index';
import Product from '../models/Product';
import { Q } from '@nozbe/watermelondb';

const productsCollection = database.collections.get<Product>('products');

export const createProduct = async (data: any) => {
  return database.action(async () => {
    return productsCollection.create(product => {
      product.odoo_id = data.id || data.odoo_id;
      product.name = data.name;
      product.display_name = data.display_name;
      product.barcode = data.barcode || '';
      product.default_code = data.default_code || '';
      product.lst_price = data.lst_price || 0;
      product.standard_price = data.standard_price || 0;
      product.qty_available = data.qty_available || 0;
      product.tracking = data.tracking || '';
      product.pos_categ_ids = JSON.stringify(data.pos_categ_ids || []);
      product.categ_id = JSON.stringify(data.categ_id || []);
      product.taxes_id = JSON.stringify(data.taxes_id || []);
      product.uom_id = JSON.stringify(data.uom_id || []);
      product.product_tmpl_id = JSON.stringify(data.product_tmpl_id || []);
      product.to_weight = data.to_weight || false;
      product.available_in_pos = data.available_in_pos ?? true;
      product.active = data.active ?? true;
      product.image_128 = data.image_128 || '';
      product.type = data.type || '';
      product.description_sale = data.description_sale || '';
      product.description = data.description || '';
      product.write_date = data.write_date || '';
    });
  });
};

export const replaceAllProducts = async (products: any[]) => {
  console.log('💾 Starting to store products in WatermelonDB:', {
    totalProducts: products.length,
  });

  await database.write(async () => {
    const allProducts = await productsCollection.query().fetch();
    console.log('🗑️ Deleting existing products:', allProducts.length);
    
    // Prepare delete operations
    const deleteOperations = allProducts.map(product => product.prepareDestroyPermanently());
    
    console.log('💾 Creating new products:', products.length);
    
    // Prepare create operations
    const createOperations = products.map(data => {
      // Log specific data for product 397
      if (data.id === 397 || data.odoo_id === 397) {
        console.log('🎯 Storing product 397 data:', {
          id: data.id,
          odoo_id: data.odoo_id,
          name: data.name,
          lst_price: data.lst_price,
          product_tmpl_id: data.product_tmpl_id,
          product_tmpl_id_raw: JSON.stringify(data.product_tmpl_id),
          template_id_extracted: Array.isArray(data.product_tmpl_id) ? data.product_tmpl_id[0] : data.product_tmpl_id,
        });
      }

      return productsCollection.prepareCreate(prod => {
        prod.odoo_id = data.id || data.odoo_id;
        prod.name = data.name;
        prod.display_name = data.display_name;
        prod.barcode = data.barcode || '';
        prod.default_code = data.default_code || '';
        prod.lst_price = data.lst_price || 0;
        prod.standard_price = data.standard_price || 0;
        prod.qty_available = data.qty_available || 0;
        prod.tracking = data.tracking || '';
        prod.pos_categ_ids = JSON.stringify(data.pos_categ_ids || []);
        prod.categ_id = JSON.stringify(data.categ_id || []);
        prod.taxes_id = JSON.stringify(data.taxes_id || []);
        prod.uom_id = JSON.stringify(data.uom_id || []);
        prod.product_tmpl_id = JSON.stringify(data.product_tmpl_id || []);
        prod.to_weight = data.to_weight || false;
        prod.available_in_pos = data.available_in_pos ?? true;
        prod.active = data.active ?? true;
        prod.image_128 = data.image_128 || '';
        prod.type = data.type || '';
        prod.description_sale = data.description_sale || '';
        prod.description = data.description || '';
        prod.write_date = data.write_date || '';
      });
    });
    
    // Execute all operations in a single batch
    await database.batch(...deleteOperations, ...createOperations);
    
    console.log('✅ Finished storing products in WatermelonDB');
  });
};

export const getAllProducts = async (): Promise<Product[]> => {
  return productsCollection.query().fetch();
};

export const updateProduct = async (
  id: string,
  updates: Partial<Omit<Product, 'id'>>,
) => {
  const product = await productsCollection.find(id);
  return database.action(async () => {
    await product.update(p => {
      Object.assign(p, updates);
    });
  });
};

export const deleteProduct = async (id: string) => {
  const product = await productsCollection.find(id);
  return database.action(async () => {
    await product.markAsDeleted();
  });
};

export const deleteAllProducts = async () => {
  const allProducts = await productsCollection.query().fetch();
  return database.action(async () => {
    for (const product of allProducts) {
      await product.markAsDeleted();
    }
  });
};

/**
 * 🔄 Update product quantity by Odoo ID
 * This is used when refunds with 'finished_good' reason return items to inventory
 * @param odooId - The Odoo product ID
 * @param quantityToAdd - The quantity to add (can be positive or negative)
 * @param lotName - Optional lot name if the product uses lot tracking
 * @returns Updated product or null if not found
 */
export const updateProductQuantityByOdooId = async (
  odooId: number,
  quantityToAdd: number,
  lotName?: string | null,
): Promise<Product | null> => {
  try {
    console.log('🔄 Updating product quantity:', { odooId, quantityToAdd, lotName });
    
    // Find product by odoo_id
    const products = await productsCollection
      .query(Q.where('odoo_id', odooId))
      .fetch();
    
    if (products.length === 0) {
      console.warn('⚠️ Product not found with odoo_id:', odooId);
      return null;
    }
    
    const product = products[0];
    const currentQty = product.qty_available || 0;
    const newQty = currentQty + quantityToAdd;
    
    console.log('📊 Product quantity update:', {
      productId: product.id,
      odooId: product.odoo_id,
      productName: product.name,
      currentQty,
      quantityToAdd,
      newQty,
      hasLot: !!lotName,
    });
    
    // Update the product quantity
    await database.write(async () => {
      await product.update(p => {
        p.qty_available = newQty;
      });
    });
    
    console.log('✅ Product quantity updated successfully');
    
    // 🔄 If lot name is provided, also update the lot quantity
    if (lotName) {
      console.log('🔄 Product has lot tracking, updating lot quantity as well...');
      try {
        // Import here to avoid circular dependency
        const { updateLotQuantityByName } = require('./ProductLotRepo');
        // Pass the new product quantity so lot creation can ensure consistency
        await updateLotQuantityByName(odooId, lotName, quantityToAdd, newQty);
      } catch (lotError) {
        console.error('❌ Error updating lot quantity:', lotError);
        // Don't fail the whole operation if lot update fails
      }
    }
    
    return product;
  } catch (error) {
    console.error('❌ Error updating product quantity:', error);
    throw error;
  }
};

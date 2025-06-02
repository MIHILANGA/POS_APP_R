import database from '../index';
import Product from '../models/Product';

const productsCollection = database.collections.get<Product>('products');

export const createProduct = async (data: any) => {
  return database.action(async () => {
    return productsCollection.create(product => {
      product.odoo_id = data.odoo_id;
      product.name = data.name;
      product.barcode = data.barcode;
      product.default_code = data.default_code;
      product.list_price = data.list_price;
      product.qty_available = data.qty_available;
      product.tracking = data.tracking;
      product.pos_categ_id = data.pos_categ_id;
      product.uom_id = data.uom_id;
      product.active = data.active;
      product.image_128 = data.image_128;
      product.type = data.type;
    });
  });
};

export const replaceAllProducts = async (products: any[]) => {
  await database.write(async () => {
    const allProducts = await productsCollection.query().fetch();
    for (const product of allProducts) {
      await product.destroyPermanently();
    }
    for (const data of products) {
      await productsCollection.create(prod => {
        prod.odoo_id = data.odoo_id || data.id;
        prod.name = data.name;
        prod.barcode = data.barcode || '';
        prod.default_code = data.default_code || '';
        prod.list_price = data.list_price || 0;
        prod.qty_available = data.qty_available || 0;
        prod.tracking = data.tracking || '';
        prod.pos_categ_id = data.pos_categ_id || 0;
        prod.uom_id = data.uom_id || 0;
        prod.active = data.active ?? true;
        prod.image_128 = data.image_128 || '';
        prod.type = data.type || '';
      });
    }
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

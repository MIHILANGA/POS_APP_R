import database from '../index';
import Product from '../models/Product';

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
  await database.write(async () => {
    const allProducts = await productsCollection.query().fetch();
    for (const product of allProducts) {
      await product.destroyPermanently();
    }
    for (const data of products) {
      await productsCollection.create(prod => {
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

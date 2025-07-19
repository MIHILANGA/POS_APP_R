import database from '../index';
import FreeIssueList from '../models/FreeIssueList';
import FreeIssueRule from '../models/FreeIssueRule';
import FreeIssueProduct from '../models/FreeIssueProduct';
import {Q} from '@nozbe/watermelondb';

export class FreeIssueRepository {
  // Free Issue Lists
  static async getAllFreeIssueLists(): Promise<FreeIssueList[]> {
    const collection = database.get<FreeIssueList>('free_issue_lists');
    return await collection.query().fetch();
  }

  static async getFreeIssueListById(id: number): Promise<FreeIssueList | null> {
    const collection = database.get<FreeIssueList>('free_issue_lists');
    const results = await collection.query(Q.where('odoo_id', id)).fetch();
    return results.length > 0 ? results[0] : null;
  }

  static async createOrUpdateFreeIssueList(data: {
    odoo_id: number;
    name: string;
    line_ids: number[];
  }): Promise<FreeIssueList> {
    const collection = database.get<FreeIssueList>('free_issue_lists');
    const existing = await collection.query(Q.where('odoo_id', data.odoo_id)).fetch();

    if (existing.length > 0) {
      // Update existing
      return await existing[0].update(record => {
        record.name = data.name;
        record.line_ids = JSON.stringify(data.line_ids);
        record.updated_at = Date.now();
      });
    } else {
      // Create new
      return await collection.create(record => {
        record.odoo_id = data.odoo_id;
        record.name = data.name;
        record.line_ids = JSON.stringify(data.line_ids);
        record.is_active = true;
        record.created_at = Date.now();
        record.updated_at = Date.now();
      });
    }
  }

  // Free Issue Rules
  static async getAllFreeIssueRules(): Promise<FreeIssueRule[]> {
    const collection = database.get<FreeIssueRule>('free_issue_rules');
    return await collection.query().fetch();
  }

  static async getFreeIssueRulesByListId(listId: number): Promise<FreeIssueRule[]> {
    const collection = database.get<FreeIssueRule>('free_issue_rules');
    return await collection.query(Q.where('pos_free_issue_id', listId)).fetch();
  }

  static async createOrUpdateFreeIssueRule(data: {
    odoo_id: number;
    name: string;
    pos_free_issue_id: number;
    product_ids: number[];
    qualify_product_ids: number[];
    quantity: number;
    free_quantity: number;
  }): Promise<FreeIssueRule> {
    const collection = database.get<FreeIssueRule>('free_issue_rules');
    const existing = await collection.query(Q.where('odoo_id', data.odoo_id)).fetch();

    if (existing.length > 0) {
      // Update existing
      return await existing[0].update(record => {
        record.name = data.name;
        record.pos_free_issue_id = data.pos_free_issue_id;
        record.product_ids = JSON.stringify(data.product_ids);
        record.qualify_product_ids = JSON.stringify(data.qualify_product_ids);
        record.quantity = data.quantity;
        record.free_quantity = data.free_quantity;
        record.updated_at = Date.now();
      });
    } else {
      // Create new
      return await collection.create(record => {
        record.odoo_id = data.odoo_id;
        record.name = data.name;
        record.pos_free_issue_id = data.pos_free_issue_id;
        record.product_ids = JSON.stringify(data.product_ids);
        record.qualify_product_ids = JSON.stringify(data.qualify_product_ids);
        record.quantity = data.quantity;
        record.free_quantity = data.free_quantity;
        record.is_active = true;
        record.created_at = Date.now();
        record.updated_at = Date.now();
      });
    }
  }

  // Free Issue Products
  static async getAllFreeIssueProducts(): Promise<FreeIssueProduct[]> {
    const collection = database.get<FreeIssueProduct>('free_issue_products');
    return await collection.query().fetch();
  }

  static async getFreeIssueProductsByIds(ids: number[]): Promise<FreeIssueProduct[]> {
    if (ids.length === 0) {
      return [];
    }
    const collection = database.get<FreeIssueProduct>('free_issue_products');
    return await collection.query(Q.where('odoo_id', Q.oneOf(ids))).fetch();
  }

  static async createOrUpdateFreeIssueProduct(data: {
    odoo_id: number;
    name: string;
    image_128?: string;
    categ_id: [number, string];
    tracking?: string;
  }): Promise<FreeIssueProduct> {
    const collection = database.get<FreeIssueProduct>('free_issue_products');
    const existing = await collection.query(Q.where('odoo_id', data.odoo_id)).fetch();

    if (existing.length > 0) {
      // Update existing
      return await existing[0].update(record => {
        record.name = data.name;
        record.image_128 = data.image_128 || '';
        record.categ_id = JSON.stringify(data.categ_id);
        record.tracking = data.tracking || '';
        record.updated_at = Date.now();
      });
    } else {
      // Create new
      return await collection.create(record => {
        record.odoo_id = data.odoo_id;
        record.name = data.name;
        record.image_128 = data.image_128 || '';
        record.categ_id = JSON.stringify(data.categ_id);
        record.tracking = data.tracking || '';
        record.is_active = true;
        record.created_at = Date.now();
        record.updated_at = Date.now();
      });
    }
  }

  // Bulk operations
  static async bulkCreateOrUpdateFreeIssueLists(lists: any[]): Promise<void> {
    if (lists.length === 0) {
      return;
    }

    await database.write(async () => {
      const collection = database.get<FreeIssueList>('free_issue_lists');

      for (const list of lists) {
        const existing = await collection.query(Q.where('odoo_id', list.id)).fetch();

        if (existing.length > 0) {
          // Update existing
          await existing[0].update(record => {
            record.name = list.name;
            record.line_ids = JSON.stringify(list.line_ids || []);
            record.updated_at = Date.now();
          });
        } else {
          // Create new
          await collection.create(record => {
            record.odoo_id = list.id;
            record.name = list.name;
            record.line_ids = JSON.stringify(list.line_ids || []);
            record.is_active = true;
            record.created_at = Date.now();
            record.updated_at = Date.now();
          });
        }
      }
    });
  }

  static async bulkCreateOrUpdateFreeIssueRules(rules: any[]): Promise<void> {
    if (rules.length === 0) {
      return;
    }

    await database.write(async () => {
      const collection = database.get<FreeIssueRule>('free_issue_rules');

      for (const rule of rules) {
        const existing = await collection.query(Q.where('odoo_id', rule.id)).fetch();

        if (existing.length > 0) {
          // Update existing
          await existing[0].update(record => {
            record.name = rule.name;
            record.pos_free_issue_id = Array.isArray(rule.pos_free_issue_id)
              ? rule.pos_free_issue_id[0]
              : rule.pos_free_issue_id;
            record.product_ids = JSON.stringify(rule.product_ids || []);
            record.qualify_product_ids = JSON.stringify(rule.qualify_product_ids || []);
            record.quantity = rule.quantity;
            record.free_quantity = rule.free_quantity;
            record.updated_at = Date.now();
          });
        } else {
          // Create new
          await collection.create(record => {
            record.odoo_id = rule.id;
            record.name = rule.name;
            record.pos_free_issue_id = Array.isArray(rule.pos_free_issue_id)
              ? rule.pos_free_issue_id[0]
              : rule.pos_free_issue_id;
            record.product_ids = JSON.stringify(rule.product_ids || []);
            record.qualify_product_ids = JSON.stringify(rule.qualify_product_ids || []);
            record.quantity = rule.quantity;
            record.free_quantity = rule.free_quantity;
            record.is_active = true;
            record.created_at = Date.now();
            record.updated_at = Date.now();
          });
        }
      }
    });
  }

  static async bulkCreateOrUpdateFreeIssueProducts(products: any[]): Promise<void> {
    if (products.length === 0) {
      return;
    }

    await database.write(async () => {
      const collection = database.get<FreeIssueProduct>('free_issue_products');

      for (const product of products) {
        const existing = await collection.query(Q.where('odoo_id', product.id)).fetch();

        if (existing.length > 0) {
          // Update existing
          await existing[0].update(record => {
            record.name = product.name;
            record.image_128 = product.image_128 || '';
            record.categ_id = JSON.stringify(product.categ_id);
            record.tracking = product.tracking || '';
            record.updated_at = Date.now();
          });
        } else {
          // Create new
          await collection.create(record => {
            record.odoo_id = product.id;
            record.name = product.name;
            record.image_128 = product.image_128 || '';
            record.categ_id = JSON.stringify(product.categ_id);
            record.tracking = product.tracking || '';
            record.is_active = true;
            record.created_at = Date.now();
            record.updated_at = Date.now();
          });
        }
      }
    });
  }

  // Clear all free issue data
  static async clearAllFreeIssueData(): Promise<void> {
    await database.write(async () => {
      const listsCollection = database.get<FreeIssueList>('free_issue_lists');
      const rulesCollection = database.get<FreeIssueRule>('free_issue_rules');
      const productsCollection = database.get<FreeIssueProduct>('free_issue_products');

      const allLists = await listsCollection.query().fetch();
      const allRules = await rulesCollection.query().fetch();
      const allProducts = await productsCollection.query().fetch();

      await Promise.all([
        ...allLists.map(item => item.destroyPermanently()),
        ...allRules.map(item => item.destroyPermanently()),
        ...allProducts.map(item => item.destroyPermanently()),
      ]);
    });
  }

  // Get complete free issue data structure (for backward compatibility)
  static async getFreeIssueDataStructure(): Promise<{
    lists: any[];
    rules: any[];
    products: any[];
  }> {
    const lists = await this.getAllFreeIssueLists();
    const rules = await this.getAllFreeIssueRules();
    const products = await this.getAllFreeIssueProducts();

    return {
      lists: lists.map(list => ({
        id: list.odoo_id,
        name: list.name,
        line_ids: list.lineIds,
      })),
      rules: rules.map(rule => ({
        id: rule.odoo_id,
        name: rule.name,
        pos_free_issue_id: rule.pos_free_issue_id,
        product_ids: rule.productIds,
        qualify_product_ids: rule.qualifyProductIds,
        quantity: rule.quantity,
        free_quantity: rule.free_quantity,
      })),
      products: products.map(product => ({
        id: product.odoo_id,
        name: product.name,
        image_128: product.image_128,
        categ_id: product.categoryId,
        tracking: product.tracking,
      })),
    };
  }
}

export default FreeIssueRepository;

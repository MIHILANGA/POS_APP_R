import database from '../database';
import Product from '../database/models/Product';
import ProductLot from '../database/models/Lot';
import Customer from '../database/models/Customer';

export class ProductUpdateService {
  /**
   * Update product quantity (add or subtract)
   */
  static async updateProductQuantity(
    productId: number,
    quantityChange: number,
  ): Promise<Product | null> {
    try {
      const productsCollection = database.get<Product>('products');

      // 🔧 FIX: Use .where() instead of .filter()
      const products = await productsCollection
        .query()
        .where('odoo_id', productId)
        .fetch();

      if (products.length > 0) {
        const product = products[0];

        await database.write(async () => {
          await product.update((productRecord: Product) => {
            const newQuantity: number =
              (productRecord.qty_available || 0) + quantityChange;
            productRecord.qty_available = Math.max(0, newQuantity);
          });
        });

        console.log(
          `✅ Updated product ${product.name} (Odoo ID: ${productId}) quantity by ${quantityChange}. New qty: ${product.qty_available}`,
        );
        return product;
      }

      console.log(
        `⚠️ Product with Odoo ID ${productId} not found in local database`,
      );
      return null;
    } catch (error) {
      console.error(`❌ Error updating product ${productId}:`, error);
      throw error;
    }
  }

  /**
   * Update lot quantity (add or subtract)
   */
  static async updateLotQuantity(
    lotId: number,
    quantityChange: number,
  ): Promise<ProductLot | null> {
    try {
      const lotsCollection = database.get<ProductLot>('product_lots');

      // 🔧 FIX: Use .where() instead of .filter()
      const lots = await lotsCollection.query().where('odoo_id', lotId).fetch();

      if (lots.length > 0) {
        const lot = lots[0];

        await database.write(async () => {
          await lot.update(lotRecord => {
            const currentQty =
              lotRecord.qty_available || lotRecord.quantity || 0;
            const newQuantity = currentQty + quantityChange;

            // Update both quantity fields
            lotRecord.quantity = Math.max(0, newQuantity);
            lotRecord.qty_available = Math.max(0, newQuantity);
            lotRecord.updated_at = Date.now();
          });
        });

        console.log(
          `✅ Updated lot ${lot.name} (Odoo ID: ${lotId}) quantity by ${quantityChange}. New qty: ${lot.qty_available}`,
        );
        return lot;
      }

      console.log(`⚠️ Lot with Odoo ID ${lotId} not found in local database`);
      return null;
    } catch (error) {
      console.error(`❌ Error updating lot ${lotId}:`, error);
      throw error;
    }
  }

  /**
   * Update customer outstanding balance (add or subtract)
   */
  static async updateCustomerOutstanding(
    customerId: number,
    outstandingChange: number,
  ): Promise<Customer | null> {
    try {
      const customersCollection = database.get<Customer>('customers');

      // 🔧 FIX: Use .where() instead of .filter()
      const customers = await customersCollection
        .query()
        .where('odoo_id', customerId)
        .fetch();

      if (customers.length > 0) {
        const customer = customers[0];

        await database.write(async () => {
          await customer.update(customerRecord => {
            const currentOutstanding = customerRecord.outstanding || 0;
            const newOutstanding = currentOutstanding + outstandingChange;
            customerRecord.outstanding = Math.max(0, newOutstanding);
          });
        });

        console.log(
          `✅ Updated customer ${customer.name} (Odoo ID: ${customerId}) outstanding by ${outstandingChange}. New balance: ${customer.outstanding}`,
        );
        return customer;
      }

      console.log(
        `⚠️ Customer with Odoo ID ${customerId} not found in local database`,
      );
      return null;
    } catch (error) {
      console.error(`❌ Error updating customer ${customerId}:`, error);
      throw error;
    }
  }

  /**
   * Batch update inventory for multiple items
   */
  static async updateInventoryBatch(
    items: Array<{
      productId: number;
      quantity: number;
      lot_id?: number;
      lot_name?: string;
      has_lot?: boolean;
    }>,
  ): Promise<void> {
    try {
      console.log('📦 Starting batch inventory updates...');

      for (const item of items) {
        console.log(
          `📦 Processing item: Product Odoo ID ${item.productId}, Quantity: -${item.quantity}`,
        );

        // Update product quantity
        try {
          await this.updateProductQuantity(item.productId, -item.quantity);
        } catch (productError) {
          console.error(
            `❌ Error updating product ${item.productId}:`,
            productError,
          );
          // Continue with other items even if one fails
        }

        // Update lot quantity if applicable
        if (item.has_lot && item.lot_id) {
          try {
            await this.updateLotQuantity(item.lot_id, -item.quantity);
          } catch (lotError) {
            console.error(`❌ Error updating lot ${item.lot_id}:`, lotError);
            // Continue with other items even if one fails
          }
        }
      }

      console.log('✅ Batch inventory updates completed');
    } catch (error) {
      console.error('❌ Error during batch inventory updates:', error);
      throw error;
    }
  }

  /**
   * 🆕 Helper method to check if a product exists by Odoo ID
   */
  static async checkProductExists(productId: number): Promise<boolean> {
    try {
      const productsCollection = database.get<Product>('products');
      const products = await productsCollection
        .query()
        .where('odoo_id', productId)
        .fetch();

      return products.length > 0;
    } catch (error) {
      console.error(`❌ Error checking product ${productId}:`, error);
      return false;
    }
  }

  /**
   * 🆕 Helper method to get current product quantity
   */
  static async getProductQuantity(productId: number): Promise<number | null> {
    try {
      const productsCollection = database.get<Product>('products');
      const products = await productsCollection
        .query()
        .where('odoo_id', productId)
        .fetch();

      if (products.length > 0) {
        return products[0].qty_available || 0;
      }

      return null;
    } catch (error) {
      console.error(`❌ Error getting product ${productId} quantity:`, error);
      return null;
    }
  }
}

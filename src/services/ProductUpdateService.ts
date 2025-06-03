import database from '../database';
import Product from '../database/models/Product';
import Customer from '../database/models/Customer';
import {Q} from '@nozbe/watermelondb';

export class ProductUpdateService {
  // Update inventory quantities for multiple products
  static async updateInventoryBatch(
    inventoryItems: Array<{
      productId: number;
      quantity: number;
      lot_id?: number | null;
      lot_name?: string | null;
      has_lot?: boolean;
    }>,
  ): Promise<void> {
    try {
      console.log(
        '📦 Starting batch inventory update for',
        inventoryItems.length,
        'items',
      );

      await database.write(async () => {
        for (const item of inventoryItems) {
          try {
            console.log(
              `📦 Updating inventory for product ${item.productId}, quantity: ${item.quantity}`,
            );

            // Find the product by odoo_id
            const product = await database
              .get<Product>('products')
              .query(Q.where('odoo_id', item.productId))
              .fetch();

            if (product.length > 0) {
              const productToUpdate = product[0];

              await productToUpdate.update(record => {
                const newQuantity = Math.max(
                  0,
                  record.qtyAvailable - item.quantity,
                );
                record.qtyAvailable = newQuantity;

                console.log(
                  `📦 Product ${item.productId}: ${
                    record.qtyAvailable + item.quantity
                  } → ${newQuantity}`,
                );
              });

              console.log(
                `✅ Updated inventory for product: ${productToUpdate.name}`,
              );
            } else {
              console.warn(
                `⚠️ Product with odoo_id ${item.productId} not found in local database`,
              );
            }
          } catch (error) {
            console.error(
              `❌ Error updating product ${item.productId}:`,
              error,
            );
          }
        }
      });

      console.log('✅ Batch inventory update completed');
    } catch (error) {
      console.error('❌ Error in batch inventory update:', error);
      throw error;
    }
  }

  // Update customer outstanding balance
  static async updateCustomerOutstanding(
    customerId: number,
    creditAmount: number,
  ): Promise<void> {
    try {
      console.log(
        `👤 Updating customer ${customerId} outstanding by +${creditAmount}`,
      );

      await database.write(async () => {
        // Find the customer by odoo_id using Q.where
        const customers = await database
          .get<Customer>('customers')
          .query(Q.where('odoo_id', customerId))
          .fetch();

        if (customers.length > 0) {
          const customer = customers[0];

          await customer.update(record => {
            const newOutstanding = (record.outstanding || 0) + creditAmount;
            record.outstanding = newOutstanding;

            console.log(
              `👤 Customer ${customerId}: ${
                (record.outstanding || 0) - creditAmount
              } → ${newOutstanding}`,
            );
          });

          console.log(`✅ Updated customer outstanding: ${customer.name}`);
        } else {
          console.warn(
            `⚠️ Customer with odoo_id ${customerId} not found in local database`,
          );
        }
      });

      console.log('✅ Customer outstanding update completed');
    } catch (error) {
      console.error('❌ Error updating customer outstanding:', error);
      throw error;
    }
  }

  // Update single product inventory
  static async updateProductInventory(
    productId: number,
    quantityUsed: number,
  ): Promise<void> {
    try {
      console.log(
        `📦 Updating single product ${productId} inventory by -${quantityUsed}`,
      );

      await database.write(async () => {
        // Find the product by odoo_id
        const products = await database
          .get<Product>('products')
          .query(Q.where('odoo_id', productId))
          .fetch();

        if (products.length > 0) {
          const product = products[0];

          await product.update(record => {
            const newQuantity = Math.max(0, record.qtyAvailable - quantityUsed);
            record.qtyAvailable = newQuantity;

            console.log(
              `📦 Product ${productId}: ${
                record.qtyAvailable + quantityUsed
              } → ${newQuantity}`,
            );
          });

          console.log(`✅ Updated product inventory: ${product.name}`);
        } else {
          console.warn(`⚠️ Product with odoo_id ${productId} not found`);
        }
      });
    } catch (error) {
      console.error(`❌ Error updating product ${productId} inventory:`, error);
      throw error;
    }
  }

  // Get customer current outstanding
  static async getCustomerOutstanding(customerId: number): Promise<number> {
    try {
      const customers = await database
        .get<Customer>('customers')
        .query(Q.where('odoo_id', customerId))
        .fetch();

      if (customers.length > 0) {
        return customers[0].outstanding || 0;
      }

      return 0;
    } catch (error) {
      console.error('❌ Error getting customer outstanding:', error);
      return 0;
    }
  }
}

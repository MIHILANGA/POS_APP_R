import database from '../database';
import Product from '../database/models/Product';
import Customer from '../database/models/Customer';
import ProductLot from '../database/models/Lot';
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
                  (record.qty_available || 0) - item.quantity,
                );
                record.qty_available = newQuantity;

                console.log(
                  `📦 Product ${item.productId}: ${
                    ((record.qty_available || 0) + item.quantity)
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
            const newOutstanding = (record.credit || 0) + creditAmount;
            record.credit = newOutstanding;

            console.log(
              `👤 Customer ${customerId}: ${
                (record.credit || 0) - creditAmount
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
            const newQuantity = Math.max(0, (record.qty_available || 0) - quantityUsed);
            record.qty_available = newQuantity;

            console.log(
              `📦 Product ${productId}: ${
                ((record.qty_available || 0) + quantityUsed)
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
        return customers[0].credit || 0;
      }

      return 0;
    } catch (error) {
      console.error('❌ Error getting customer outstanding:', error);
      return 0;
    }
  }

  // Update lot quantities for products with lot tracking
  static async updateLotQuantities(
    lotUpdates: Array<{
      lotId: number;
      productId: number;
      quantity: number;
    }>,
  ): Promise<void> {
    try {
      console.log(
        '📦 Starting lot quantities update for',
        lotUpdates.length,
        'lots',
      );
      console.log('📦 Lot updates input data:', JSON.stringify(lotUpdates, null, 2));

      await database.write(async () => {
        for (const lotUpdate of lotUpdates) {
          try {
            console.log(
              `📦 Updating lot ${lotUpdate.lotId} for product ${lotUpdate.productId}, quantity: ${lotUpdate.quantity}`,
            );

            // First, let's check if the lot exists by searching with different approaches
            console.log(`🔍 Searching for lot with odoo_id: ${lotUpdate.lotId}`);
            
            // Find the lot by odoo_id
            const lots = await database
              .get<ProductLot>('product_lots')
              .query(Q.where('odoo_id', lotUpdate.lotId))
              .fetch();

            console.log(`🔍 Found ${lots.length} lots with odoo_id ${lotUpdate.lotId}`);

            if (lots.length > 0) {
              const lot = lots[0];
              console.log(`🔍 Found lot: ID=${lot.id}, Name=${lot.name}, Current Quantity=${lot.quantity}, Odoo ID=${lot.odoo_id}`);

              const oldQuantity = lot.quantity || 0;
              const newQuantity = Math.max(0, oldQuantity - lotUpdate.quantity);

              console.log(`📦 Lot ${lotUpdate.lotId} quantity calculation: ${oldQuantity} - ${lotUpdate.quantity} = ${newQuantity} (clamped to 0)`);

              await lot.update(record => {
                record.quantity = newQuantity;
                console.log(`📦 Updated lot ${lotUpdate.lotId} record quantity to: ${newQuantity}`);
              });

              console.log(`✅ Updated lot quantity: ${lot.name} from ${oldQuantity} to ${newQuantity}`);
            } else {
              console.warn(
                `⚠️ Lot with odoo_id ${lotUpdate.lotId} not found in local database`,
              );
              
              // Let's also try to search by other fields to debug
              console.log('🔍 Attempting to find lot by other criteria...');
              
              // Try to find by product_id
              const productLots = await database
                .get<ProductLot>('product_lots')
                .query(Q.where('product_id', lotUpdate.productId))
                .fetch();
              
              console.log(`🔍 Found ${productLots.length} lots for product ${lotUpdate.productId}:`);
              productLots.forEach(lot => {
                console.log(`  - Lot: ID=${lot.id}, Name=${lot.name}, Odoo ID=${lot.odoo_id}, Quantity=${lot.quantity}`);
              });

              // Try to get all lots to see what's available
              const allLots = await database
                .get<ProductLot>('product_lots')
                .query()
                .fetch();
              
              console.log(`🔍 Total lots in database: ${allLots.length}`);
              if (allLots.length > 0) {
                console.log('🔍 Sample lots:');
                allLots.slice(0, 5).forEach(lot => {
                  console.log(`  - Lot: ID=${lot.id}, Name=${lot.name}, Odoo ID=${lot.odoo_id}, Product ID=${lot.product_id}, Quantity=${lot.quantity}`);
                });
              }
            }
          } catch (error) {
            console.error(
              `❌ Error updating lot ${lotUpdate.lotId}:`,
              error,
            );
          }
        }
      });

      console.log('✅ Lot quantities update completed');
    } catch (error) {
      console.error('❌ Error in lot quantities update:', error);
      throw error;
    }
  }
}

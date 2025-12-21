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

      // Debug database content first
      await this.debugDatabaseContent();

      await database.write(async () => {
        for (const item of inventoryItems) {
          try {
            console.log(
              `📦 Updating inventory for product ${item.productId}, quantity: ${item.quantity}`,
            );

            // Use the enhanced findProductById method
            const product = await this.findProductById(item.productId);

            if (product) {
              const oldQuantity = product.qty_available || 0;
              const newQuantity = Math.max(0, oldQuantity - item.quantity);

              await product.update(record => {
                record.qty_available = newQuantity;
                console.log(
                  `📦 Product ${item.productId}: ${oldQuantity} → ${newQuantity}`,
                );
              });

              console.log(
                `✅ Updated inventory for product: ${product.name}`,
              );
            } else {
              console.error(
                `❌ Product with ID ${item.productId} not found in local database`,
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
            
            // 📊 Increment unpaid invoices count when adding credit (new unpaid order)
            if (creditAmount > 0) {
              const currentUnpaidCount = record.unpaid_invoices_count || 0;
              record.unpaid_invoices_count = currentUnpaidCount + 1;
              console.log(
                `📋 Customer ${customerId} unpaid orders: ${currentUnpaidCount} → ${currentUnpaidCount + 1}`,
              );
            }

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

  // Helper method to find product by ID (supporting both Odoo ID and WatermelonDB ID)
  static async findProductById(productId: number): Promise<Product | null> {
    try {
      // First try by odoo_id
      let products = await database
        .get<Product>('products')
        .query(Q.where('odoo_id', productId))
        .fetch();

      if (products.length > 0) {
        console.log(`✅ Found product by odoo_id: ${productId}`);
        return products[0];
      }

      // If not found, try by WatermelonDB id (in case the productId is actually a WatermelonDB ID)
      try {
        const product = await database.get<Product>('products').find(productId.toString());
        console.log(`✅ Found product by WatermelonDB id: ${productId}`);
        return product;
      } catch {
        // Product not found by WatermelonDB ID either
      }

      console.warn(`⚠️ Product with ID ${productId} not found`);
      return null;
    } catch (error) {
      console.error(`❌ Error finding product ${productId}:`, error);
      return null;
    }
  }

  // Helper method to find lot by ID (supporting both Odoo ID and WatermelonDB ID)
  static async findLotById(lotId: number): Promise<ProductLot | null> {
    try {
      // First try by odoo_id
      let lots = await database
        .get<ProductLot>('product_lots')
        .query(Q.where('odoo_id', lotId))
        .fetch();

      if (lots.length > 0) {
        console.log(`✅ Found lot by odoo_id: ${lotId}`);
        return lots[0];
      }

      // If not found, try by WatermelonDB id (in case the lotId is actually a WatermelonDB ID)
      try {
        const lot = await database.get<ProductLot>('product_lots').find(lotId.toString());
        console.log(`✅ Found lot by WatermelonDB id: ${lotId}`);
        return lot;
      } catch {
        // Lot not found by WatermelonDB ID either
      }

      console.warn(`⚠️ Lot with ID ${lotId} not found`);
      return null;
    } catch (error) {
      console.error(`❌ Error finding lot ${lotId}:`, error);
      return null;
    }
  }

  // Debug method to check database content
  static async debugDatabaseContent(): Promise<void> {
    try {
      const products = await database.get<Product>('products').query().fetch();
      const lots = await database.get<ProductLot>('product_lots').query().fetch();

      console.log(`🔍 Database Debug Info:`);
      console.log(`📦 Total products: ${products.length}`);
      console.log(`📦 Total lots: ${lots.length}`);

      if (products.length > 0) {
        console.log(`📦 Sample products:`);
        products.slice(0, 3).forEach(product => {
          console.log(`  - Product: ID=${product.id}, OdooID=${product.odoo_id}, Name=${product.name}, Qty=${product.qty_available}`);
        });
      }

      if (lots.length > 0) {
        console.log(`� Sample lots:`);
        lots.slice(0, 3).forEach(lot => {
          console.log(`  - Lot: ID=${lot.id}, OdooID=${lot.odoo_id}, Name=${lot.name}, ProductID=${lot.product_id}, Qty=${lot.quantity}`);
        });
      }
    } catch (error) {
      console.error('❌ Error debugging database content:', error);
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

      // Debug database content first
      await this.debugDatabaseContent();

      await database.write(async () => {
        for (const lotUpdate of lotUpdates) {
          try {
            console.log(
              `� Processing lot update: lotId=${lotUpdate.lotId}, productId=${lotUpdate.productId}, quantity=${lotUpdate.quantity}`,
            );

            // Enhanced lot searching with multiple approaches and detailed logging
            let lot: ProductLot | null = null;

            // Method 1: Try by odoo_id first (most likely)
            console.log(`🔍 Method 1: Searching by odoo_id = ${lotUpdate.lotId}`);
            const lotsByOdooId = await database
              .get<ProductLot>('product_lots')
              .query(Q.where('odoo_id', lotUpdate.lotId))
              .fetch();

            if (lotsByOdooId.length > 0) {
              lot = lotsByOdooId[0];
              console.log(`✅ Found lot by odoo_id: ${lot.name} (ID: ${lot.id}, OdooID: ${lot.odoo_id})`);
            } else {
              console.log(`❌ No lot found by odoo_id = ${lotUpdate.lotId}`);

              // Method 2: Try by WatermelonDB id as fallback
              console.log(`🔍 Method 2: Searching by WatermelonDB id = ${lotUpdate.lotId}`);
              try {
                lot = await database.get<ProductLot>('product_lots').find(lotUpdate.lotId.toString());
                console.log(`✅ Found lot by WatermelonDB id: ${lot.name} (ID: ${lot.id}, OdooID: ${lot.odoo_id})`);
              } catch {
                console.log(`❌ No lot found by WatermelonDB id = ${lotUpdate.lotId}`);

                // Method 3: Search all lots for this product and log them
                console.log(`🔍 Method 3: Searching all lots for product ${lotUpdate.productId}`);
                const productLots = await database
                  .get<ProductLot>('product_lots')
                  .query(Q.where('product_id', lotUpdate.productId))
                  .fetch();

                console.log(`🔍 Found ${productLots.length} lots for product ${lotUpdate.productId}:`);
                productLots.forEach((productLot, index) => {
                  console.log(`  ${index + 1}. Lot: Name="${productLot.name}", WatermelonID="${productLot.id}", OdooID="${productLot.odoo_id}", Qty=${productLot.quantity}, ProductID=${productLot.product_id}`);
                });

                // Try to find a match by checking if any lot's odoo_id matches our lotId
                const matchingLot = productLots.find(pl => pl.odoo_id === lotUpdate.lotId);
                if (matchingLot) {
                  lot = matchingLot;
                  console.log(`✅ Found matching lot by searching all product lots: ${lot.name}`);
                } else {
                  console.log(`❌ No matching lot found even after checking all lots for product ${lotUpdate.productId}`);
                  
                  // Method 4: Show all lots in database for debugging
                  const allLots = await database
                    .get<ProductLot>('product_lots')
                    .query()
                    .fetch();
                  
                  console.log(`🔍 DEBUGGING: Total lots in entire database: ${allLots.length}`);
                  if (allLots.length > 0) {
                    console.log('🔍 All lots in database:');
                    allLots.forEach((dbLot, index) => {
                      console.log(`  ${index + 1}. Name="${dbLot.name}", WatermelonID="${dbLot.id}", OdooID="${dbLot.odoo_id}", ProductID=${dbLot.product_id}, Qty=${dbLot.quantity}`);
                    });
                  }
                }
              }
            }

            if (lot) {
              console.log(`🔍 Processing lot: Name="${lot.name}", WatermelonID="${lot.id}", OdooID="${lot.odoo_id}", CurrentQty=${lot.quantity}, ProductID=${lot.product_id}`);

              const oldQuantity = lot.quantity || 0;
              const newQuantity = Math.max(0, oldQuantity - lotUpdate.quantity);

              console.log(`📦 Lot ${lotUpdate.lotId} quantity calculation: ${oldQuantity} - ${lotUpdate.quantity} = ${newQuantity} (clamped to 0)`);

              await lot.update(record => {
                record.quantity = newQuantity;
                console.log(`📦 ✅ SUCCESSFULLY updated lot "${lot.name}" quantity from ${oldQuantity} to ${newQuantity}`);
              });

              console.log(`✅ COMPLETED lot quantity update: ${lot.name} from ${oldQuantity} to ${newQuantity}`);
            } else {
              console.error(
                `❌ FAILED: Lot with ID ${lotUpdate.lotId} not found in database for product ${lotUpdate.productId}`,
              );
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

import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import {PosOrderService} from './PosOrderService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Q} from '@nozbe/watermelondb';

export class OdooSyncService {
  private static isSyncing = false; // Global sync lock
  private static readonly SYNC_LOCK_KEY = 'odoo_sync_in_progress';
  private static readonly SYNC_LOCK_TIMEOUT = 30 * 60 * 1000; // 30 minutes timeout

  static async syncUnsyncedOrders() {
    // Check if sync is already in progress using both memory and persistent storage
    if (this.isSyncing) {
      console.log('🔄 Sync already in progress (memory lock), skipping duplicate request...');
      return {success: 0, failed: 0, errors: ['Sync already in progress']};
    }

    // Check persistent sync lock
    const persistentLock = await this.checkPersistentSyncLock();
    if (persistentLock) {
      console.log('🔄 Sync already in progress (persistent lock), skipping duplicate request...');
      return {success: 0, failed: 0, errors: ['Sync already in progress']};
    }

    // Set both memory and persistent sync locks
    this.isSyncing = true;
    await this.setPersistentSyncLock();
    console.log('🔒 Starting sync operation with both memory and persistent locks...');

    try {
      console.log('🔄 Starting sync of unsynced orders with Odoo 18...');

      // 🆕 Clean up any expired sync flags first
      await this.cleanupExpiredSyncFlags();

      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();

      if (unsyncedOrders.length === 0) {
        console.log('✅ No orders to sync');
        return {success: 0, failed: 0, errors: []};
      }

      console.log(`📊 Found ${unsyncedOrders.length} orders to sync`);

      const results = {
        success: 0,
        failed: 0,
        errors: [] as string[],
      };

      // Get session info for API calls
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !sessionId) {
        throw new Error('Missing server or session information');
      }

      // 🚀 OPTIMIZATION: Batch process orders instead of sequential processing
      const batchSize = 3; // Process 3 orders at a time to avoid overwhelming the server
      const orderBatches = [];
      
      for (let i = 0; i < unsyncedOrders.length; i += batchSize) {
        orderBatches.push(unsyncedOrders.slice(i, i + batchSize));
      }

      console.log(`📦 Processing ${unsyncedOrders.length} orders in ${orderBatches.length} batches of ${batchSize}`);

      for (const [batchIndex, orderBatch] of orderBatches.entries()) {
        console.log(`🔄 Processing batch ${batchIndex + 1}/${orderBatches.length}`);
        
        // Process orders in current batch concurrently with controlled concurrency
        const batchPromises = orderBatch.map(async (order) => {
          try {
            console.log(`🔄 Syncing order: ${order.posReference}`);

            // 🆕 Check if this specific order is already being synced
            if (await this.isOrderBeingSynced(order.id)) {
              console.log(`⚠️ Order ${order.posReference} is already being synced, skipping...`);
              return { success: false, skipped: true, error: 'Already being synced' };
            }

            // 🆕 Mark this order as being synced to prevent concurrent processing
            await this.markOrderSyncInProgress(order.id, true);

            // Step 0: Validate and handle customer ID before order sync
            const validatedOrder = await this.validateAndHandleCustomer(
              order,
              serverAddress,
              sessionId,
            );

            // 🚀 OPTIMIZATION: Batch fetch order details
            const orderDetails = await PosOrderService.getOrderWithDetails(order.id);

            // Step 1: Create the POS order
            const odooOrderData = await this.prepareOrderDataForOdoo(
              validatedOrder,
              orderDetails,
            );
            const createdOrderId = await this.createPosOrder(
              serverAddress,
              sessionId,
              odooOrderData,
            );

            if (!createdOrderId) {
              throw new Error('Failed to create POS order in Odoo');
            }

            console.log(`✅ Order ${order.posReference} created with Odoo ID: ${createdOrderId}`);

            // 🚀 OPTIMIZATION: Process payments, invoice, and stock picking in parallel where possible
            await Promise.all([
              // Step 2: Create the payments for the order
              this.createPosPayments(
                serverAddress,
                sessionId,
                createdOrderId,
                orderDetails.paymentLines,
                order,
              ),
              // Step 3: Create invoice for the order (can run in parallel with payments)
              this.createInvoiceForOrder(
                serverAddress,
                sessionId,
                createdOrderId,
                order,
              ).catch(error => {
                console.warn(`⚠️ Invoice creation failed for ${order.posReference}:`, error);
                // Don't fail entire sync for invoice errors
              }),
            ]);

            // Step 4: Create stock picking (must happen after payments)
            await this.createStockPicking(
              serverAddress,
              sessionId,
              createdOrderId,
              order,
              orderDetails,
            );

            console.log(`✅ All operations completed for order ${order.posReference}`);

            // Mark order as synced
            await PosOrderService.markOrderAsSynced(order.id, createdOrderId);
            
            // 🆕 Clear the sync-in-progress flag
            await this.markOrderSyncInProgress(order.id, false);
            
            return { success: true, orderId: order.id, orderReference: order.posReference };
          } catch (error) {
            console.error(`❌ Error syncing order ${order.posReference}:`, error);
            
            // 🆕 Clear the sync-in-progress flag on error
            try {
              await this.markOrderSyncInProgress(order.id, false);
            } catch (clearError) {
              console.error(`❌ Error clearing sync flag for order ${order.posReference}:`, clearError);
            }
            
            return {
              success: false,
              error: error instanceof Error ? error.message : 'Unknown error',
              orderReference: order.posReference,
            };
          }
        });

        // Wait for current batch to complete before processing next batch
        const batchResults = await Promise.allSettled(batchPromises);
        
        // Process batch results
        batchResults.forEach((result, index) => {
          if (result.status === 'fulfilled') {
            const orderResult = result.value;
            if (orderResult.success) {
              results.success++;
            } else if (!orderResult.skipped) {
              results.failed++;
              results.errors.push(`${orderResult.orderReference}: ${orderResult.error}`);
            }
          } else {
            results.failed++;
            const order = orderBatch[index];
            results.errors.push(`${order.posReference}: ${result.reason}`);
          }
        });

        // 🚀 OPTIMIZATION: Add small delay between batches to prevent server overload
        if (batchIndex < orderBatches.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000)); // 1 second delay
        }
      }

      console.log('🏁 Sync completed:', results);
      return results;
    } catch (error) {
      console.error('❌ Error in sync process:', error);
      throw error;
    } finally {
      // Always release both memory and persistent sync locks
      this.isSyncing = false;
      await this.clearPersistentSyncLock();
      console.log('🔓 Both memory and persistent sync locks released');
    }
  }

  // Method to validate and handle customer IDs before order sync
  private static async validateAndHandleCustomer(
    order: Order,
    serverAddress: string,
    sessionId: string,
  ): Promise<Order> {
    // Check if partnerId is a temporary ID (greater than 1000000000)
    if (order.partnerId && order.partnerId > 1000000000) {
      console.log(`⚠️ Order ${order.posReference} has temporary customer ID: ${order.partnerId}`);
      console.log('🔄 Attempting to sync offline customer to Odoo first...');
      
      try {
        // Try to sync the offline customer to Odoo
        const realCustomerId = await this.syncOfflineCustomerToOdoo(
          order.partnerId,
          serverAddress,
          sessionId,
        );
        
        if (realCustomerId) {
          console.log(`✅ Customer synced successfully! New Odoo ID: ${realCustomerId}`);
          
          // Update the order with the real customer ID
          await database.write(async () => {
            await order.update((orderRecord) => {
              orderRecord.partnerId = realCustomerId;
            });
          });
          
          console.log(`✅ Order ${order.posReference} updated with real customer ID: ${realCustomerId}`);
          return order;
        } else {
          throw new Error('Failed to sync customer to Odoo');
        }
      } catch (customerSyncError) {
        console.warn('⚠️ Failed to sync customer to Odoo:', customerSyncError);
        console.log('🔄 Converting to anonymous customer as fallback...');
        
        // Fallback: Update the order's partnerId to null (anonymous customer) in place
        await database.write(async () => {
          await order.update((orderRecord) => {
            orderRecord.partnerId = null;
          });
        });
        
        console.log(`✅ Order ${order.posReference} updated with anonymous customer (fallback)`);
        return order;
      }
    }
    
    // Additional validation: Check for any extremely large numbers that might cause overflow
    if (order.partnerId && order.partnerId > 2147483647) {
      console.log(`⚠️ Order ${order.posReference} has partner ID exceeding PostgreSQL integer limit: ${order.partnerId}`);
      console.log('🔄 Converting to anonymous customer to prevent integer overflow...');
      
      await database.write(async () => {
        await order.update((orderRecord) => {
          orderRecord.partnerId = null;
        });
      });
      
      console.log(`✅ Order ${order.posReference} converted to anonymous customer`);
      return order;
    }
    
    // If partnerId is valid (less than 1000000000) or null, return as is
    console.log(`✅ Order ${order.posReference} has valid customer ID: ${order.partnerId || 'anonymous'}`);
    return order;
  }

  // Method to sync an offline customer to Odoo and return the real customer ID
  private static async syncOfflineCustomerToOdoo(
    tempCustomerId: number,
    serverAddress: string,
    sessionId: string,
  ): Promise<number | null> {
    try {
      console.log(`🔄 Syncing offline customer with temp ID: ${tempCustomerId}`);
      
      // Load offline customers from AsyncStorage (they're stored as 'pendingCustomers')
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      console.log('📱 Raw pending customers JSON:', pendingCustomersJson);
      
      if (!pendingCustomersJson) {
        console.log('❌ No pending customers found in storage');
        return null;
      }
      
      const pendingCustomers = JSON.parse(pendingCustomersJson);
      console.log('📱 Parsed pending customers:', pendingCustomers);
      console.log('📱 Looking for customer with temp ID:', tempCustomerId);
      
      // Find customer by tempId (need to extract numeric part from temp_ prefix)
      const customer = pendingCustomers.find((c: any) => {
        const tempIdNumber = c.tempId ? parseInt(c.tempId.replace('temp_', ''), 10) : null;
        console.log(`📱 Checking customer ${c.name}: tempId="${c.tempId}", extracted=${tempIdNumber}, looking for=${tempCustomerId}`);
        return tempIdNumber === tempCustomerId;
      });
      console.log('📱 Found customer match:', customer);
      
      if (!customer) {
        console.log(`❌ Customer with temp ID ${tempCustomerId} not found in offline storage`);
        return null;
      }
      
      console.log('📋 Found offline customer:', {
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
      });
      
      // Prepare customer data for Odoo
      const customerData = {
        name: customer.name,
        phone: customer.phone || false,
        email: customer.email || false,
        is_company: false,
        customer_rank: 1, // Mark as customer
        supplier_rank: 0, // Not a supplier
      };
      
      console.log('🔄 Creating customer in Odoo:', customerData);
      
      // Create customer in Odoo
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/res.partner/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'res.partner',
              method: 'create',
              args: [customerData],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );
      
      console.log('📡 Customer creation API response status:', response.status);
      const result = await response.json();
      console.log('📡 Customer creation API response:', result);
      
      if (result.error) {
        console.error('❌ Error creating customer in Odoo:', result.error);
        throw new Error(
          result.error.message || result.error.data?.message || 'Unknown error',
        );
      }
      
      const realCustomerId = result.result;
      console.log(`✅ Customer created in Odoo with ID: ${realCustomerId}`);
      console.log(`🔄 Mapping temp ID ${tempCustomerId} -> real ID ${realCustomerId}`);
      
      // Update the pending customer record with the real ID and mark as synced
      const updatedCustomers = pendingCustomers.map((c: any) =>
        c.tempId && parseInt(c.tempId.replace('temp_', ''), 10) === tempCustomerId
          ? {...c, odooId: realCustomerId, status: 'synced', synced_at: new Date().toISOString()}
          : c,
      );
      await AsyncStorage.setItem('pendingCustomers', JSON.stringify(updatedCustomers));
      
      return realCustomerId;
    } catch (error) {
      console.error('❌ Error syncing offline customer to Odoo:', error);
      throw error;
    }
  }

  private static async createPosOrder(
    serverAddress: string,
    sessionId: string,
    orderData: any,
  ): Promise<number | null> {
    try {
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'create',
              args: [orderData],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error creating POS order:', result.error);
        throw new Error(
          result.error.message || result.error.data?.message || 'Unknown error',
        );
      }

      return result.result; // This should be the ID of the created order
    } catch (error) {
      console.error('❌ Error in createPosOrder:', error);
      throw error;
    }
  }

  private static async createPosPayments(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    paymentLines: PaymentLine[],
    order: Order,
  ): Promise<void> {
    try {
      for (const payment of paymentLines) {
        const paymentData = {
          pos_order_id: orderId,
          amount: payment.amount,
          payment_method_id: payment.paymentMethodId,
          payment_date: new Date().toISOString().replace('T', ' ').slice(0, 19),
          session_id: order.sessionId,
          partner_id: this.validatePartnerId(order.partnerId),
        };

        const response = await fetch(
          `${serverAddress}/web/dataset/call_kw/pos.payment/create`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'pos.payment',
                method: 'create',
                args: [paymentData],
                kwargs: {},
              },
              id: Date.now().toString(),
            }),
          },
        );

        const result = await response.json();

        if (result.error) {
          console.error('❌ Error creating payment:', result.error);
          throw new Error(
            `Payment creation failed: ${
              result.error.message || 'Unknown error'
            }`,
          );
        }

        console.log(`✅ Payment created with ID: ${result.result}`);
      }
    } catch (error) {
      console.error('❌ Error creating payments:', error);
      throw error;
    }
  }

  private static async prepareOrderDataForOdoo(
    order: Order,
    orderDetails: any,
  ) {
    console.log('📦 Preparing order data for Odoo...');

    // ✅ ENHANCED: Prepare order lines with proper lot data formatting
    const lines = orderDetails.orderLines.map(
      (line: OrderLine, _index: number) => {
        const lineData = {
          product_id: line.productId,
          name: line.productName || 'Product',
          qty: line.qty,
          price_unit: line.priceUnit,
          price_subtotal: line.priceSubtotal,
          price_subtotal_incl: line.priceSubtotalIncl,
          discount: line.discount || 0,
          tax_ids: [[6, false, line.taxIds ? JSON.parse(line.taxIds) : []]],
          full_product_name: line.fullProductName || line.productName,
          uuid: `line_${Date.now()}_${Math.random()}`, // ✅ Generate UUID for tracking
          // ✅ CRITICAL FIX: Use enhanced lot data preparation
          pack_lot_ids:
            line.hasLot && line.packLotIds && line.packLotIds !== '[]'
              ? this.prepareLotDataForOrder(line.packLotIds)
              : [],
        };

        console.log(`📋 Prepared line for product ${line.productId}:`, {
          qty: lineData.qty,
          price_unit: lineData.price_unit,
          hasLots: line.hasLot,
          lotCount: lineData.pack_lot_ids.length,
          uuid: lineData.uuid,
        });

        return [0, 0, lineData]; // [operation, id, data] format for Odoo
      },
    );

    // Return the order data with all required fields
    const orderData = {
      pos_reference: order.posReference,
      partner_id: this.validatePartnerId(order.partnerId),
      session_id: order.sessionId,
      config_id: order.configId,
      cashier: order.cashierName,
      amount_tax: order.amountTax,
      amount_total: order.amountTotal,
      amount_paid: order.amountPaid,
      amount_return: order.amountReturn || 0.0,
      date_order: order.dateOrder.toISOString().replace('T', ' ').slice(0, 19),
      state: 'paid', // ✅ This triggers proper POS order processing including lot/picking handling
      lines: lines,
      fiscal_position_id: order.fiscalPositionId || false,
      // Fix: Only include pricelist_id if it's valid, otherwise let Odoo use default
      ...(order.pricelistId && order.pricelistId > 1
        ? {pricelist_id: order.pricelistId}
        : {}),
      user_id: order.userId,
      company_id: order.companyId,
      nb_print: 0,
      sequence_number: Math.floor(Math.random() * 999999) + 1,
      uuid: `order_${Date.now()}_${Math.random()}`, // ✅ Generate UUID for order tracking
    };

    console.log('📋 Prepared order data structure:', {
      posReference: orderData.pos_reference,
      linesCount: orderData.lines.length,
      sessionId: orderData.session_id,
      configId: orderData.config_id,
      partnerId: orderData.partner_id,
      amountTotal: orderData.amount_total,
      amountPaid: orderData.amount_paid,
      amountReturn: orderData.amount_return,
      amountTax: orderData.amount_tax,
      pricelistId: orderData.pricelist_id || 'default', // Log pricelist status
      uuid: orderData.uuid,
    });

    return orderData;
  }

  // Helper method to validate partner ID for Odoo sync
  private static validatePartnerId(partnerId: number | null): number | false {
    // If no partner ID, return false for anonymous customer
    if (!partnerId) {
      return false;
    }
    
    // If partner ID is too large (temp ID or exceeds PostgreSQL integer limit), return false
    if (partnerId > 1000000000 || partnerId > 2147483647) {
      console.log(`⚠️ Partner ID ${partnerId} is too large, using anonymous customer`);
      return false;
    }
    
    // If partner ID is valid, return it
    return partnerId;
  }

  // ✅ ENHANCED: Helper method to parse pack lot IDs in proper Odoo POS format
  private static prepareLotData(packLotIdsStr: string) {
    try {
      const packLotIds = JSON.parse(packLotIdsStr);
      return packLotIds.map((lot: any) => [
        0,
        0,
        {
          lot_name: lot.lot_name,
          // ✅ CRITICAL FIX: Include pos_order_line_id for proper linking
          // This will be set by Odoo when the order line is created
        },
      ]);
    } catch (error) {
      console.error('❌ Error parsing lot data:', error);
      return [];
    }
  }

  // ✅ NEW: Enhanced lot data preparation for order lines
  private static prepareLotDataForOrder(packLotIdsStr: string) {
    try {
      const packLotIds = JSON.parse(packLotIdsStr);
      console.log(`📦 Processing ${packLotIds.length} lots for order line`);
      
      return packLotIds.map((lot: any, index: number) => {
        const lotData = {
          lot_name: lot.lot_name,
          qty: lot.quantity || 1, // ✅ FIXED: Use 'qty' not 'quantity' for Odoo POS lots
        };
        
        console.log(`📦 Lot ${index + 1}: ${lotData.lot_name} (qty: ${lotData.qty})`);
        return [0, 0, lotData];
      });
    } catch (error) {
      console.error('❌ Error parsing lot data for order:', error);
      return [];
    }
  }

  static async getSyncStatus() {
    try {
      const totalOrders = await database
        .get<Order>('orders')
        .query()
        .fetchCount();
      const syncedOrders = await database
        .get<Order>('orders')
        .query(Q.where('is_synced', true))
        .fetchCount();
      const unsyncedOrders = await database
        .get<Order>('orders')
        .query(Q.where('needs_sync', true), Q.where('is_synced', false))
        .fetchCount();

      return {
        totalOrders,
        syncedOrders,
        unsyncedOrders,
      };
    } catch (error) {
      console.error('❌ Error getting sync status:', error);
      return {
        totalOrders: 0,
        syncedOrders: 0,
        unsyncedOrders: 0,
      };
    }
  }

  static async performManualSync() {
    try {
      const result = await this.syncUnsyncedOrders();

      if (result.success > 0 && result.failed === 0) {
        return {
          success: true,
          message: `Successfully synced ${result.success} orders to Odoo`,
          details: result,
        };
      } else if (result.success > 0 && result.failed > 0) {
        return {
          success: false,
          message: `Partially synced: ${result.success} successful, ${result.failed} failed`,
          details: result,
        };
      } else {
        return {
          success: false,
          message: `Sync failed: ${result.failed} orders failed to sync`,
          details: result,
        };
      }
    } catch (error) {
      console.error('❌ Manual sync error:', error);
      return {
        success: false,
        message:
          'Sync failed with error: ' +
          (error instanceof Error ? error.message : 'Unknown error'),
        details: {
          success: 0,
          failed: 1,
          errors: [error instanceof Error ? error.message : 'Unknown error'],
        },
      };
    }
  }

  // New method to create invoice for POS order
  private static async createInvoiceForOrder(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`📄 Creating invoice for order ID: ${orderId} (Customer: ${order.partnerId || 'anonymous'})`);

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/action_pos_order_invoice`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: 'action_pos_order_invoice',
              args: [[orderId]], // Pass the order ID as a list
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.error('❌ Error creating invoice:', result.error);
        
        // For anonymous customers, invoice creation might fail due to Odoo configuration
        // Log the error but don't fail the entire sync process
        if (!order.partnerId) {
          console.warn('⚠️ Invoice creation failed for anonymous customer - this is often expected behavior');
          console.warn('⚠️ POS order sync completed successfully, continuing without invoice...');
          return; // Continue without throwing error
        }
        
        throw new Error(
          `Invoice creation failed: ${
            result.error.message ||
            result.error.data?.message ||
            'Unknown error'
          }`,
        );
      }

      console.log(
        `✅ Invoice action triggered successfully for order ${order.posReference}`,
      );

      // The result might contain invoice information
      if (result.result) {
        console.log('📄 Invoice creation result:', result.result);
      }
    } catch (error) {
      console.error('❌ Error creating invoice:', error);
      throw error;
    }
  }

  // ✅ SIMPLIFIED: Use Odoo's native POS order processing for stock operations
  private static async createStockPicking(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
    orderDetails: any,
  ): Promise<void> {
    try {
      console.log(`📦 Processing stock operations for POS order ID: ${orderId}`);

      // ✅ APPROACH: Let Odoo handle everything through its native POS workflow
      // When we create a POS order with state='paid', Odoo automatically:
      // 1. Creates stock pickings
      // 2. Handles lot/serial numbers from pack_lot_ids
      // 3. Validates pickings if configured to do so
      
      // Force trigger the picking creation process
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/_create_order_picking`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.order',
              method: '_create_order_picking',
              args: [[orderId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();
      
      if (result.error) {
        console.warn('⚠️ Picking creation warning:', result.error);
        // Don't throw - picking might already exist or be handled differently
      } else {
        console.log(`✅ Picking creation triggered for order ${order.posReference}`);
      }

      // Give Odoo a moment to process
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Now check if we need to validate any pickings
      await this.validateOrderPickings(serverAddress, sessionId, orderId, order);

    } catch (error) {
      console.error('❌ Error in stock operations:', error);
      // Don't throw - let the order sync complete
      console.log('⚠️ Continuing order sync despite stock operation issues');
    }
  }

  // ✅ NEW: Check and validate pickings for the order
  private static async validateOrderPickings(
    serverAddress: string,
    sessionId: string,
    orderId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`🔍 Checking pickings for order ID: ${orderId}`);

      // Search for pickings related to this order
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'search_read',
              args: [
                [['pos_order_id', '=', orderId]],
                ['id', 'name', 'state'],
              ],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const result = await response.json();

      if (result.error) {
        console.warn('⚠️ Could not search for pickings:', result.error);
        return;
      }

      const pickings = result.result || [];
      console.log(`📦 Found ${pickings.length} picking(s) for order ${order.posReference}`);

      // Validate each picking that's not already done
      for (const picking of pickings) {
        if (picking.state !== 'done') {
          console.log(`� Validating picking ${picking.name} (current state: ${picking.state})`);
          await this.validateSinglePicking(serverAddress, sessionId, picking.id, order);
        } else {
          console.log(`✅ Picking ${picking.name} already validated`);
        }
      }

    } catch (error) {
      console.error('❌ Error validating pickings:', error);
    }
  }

  // ✅ NEW: Validate a single picking
  private static async validateSinglePicking(
    serverAddress: string,
    sessionId: string,
    pickingId: number,
    order: Order,
  ): Promise<void> {
    try {
      // First try to confirm if not confirmed
      const confirmResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/action_confirm`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'action_confirm',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const confirmResult = await confirmResponse.json();
      if (confirmResult.error) {
        console.warn(`⚠️ Could not confirm picking ${pickingId}:`, confirmResult.error);
      }

      // Then try to validate (mark as done)
      const validateResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/button_validate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'button_validate',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const validateResult = await validateResponse.json();
      
      if (validateResult.error) {
        console.warn(`⚠️ Could not validate picking ${pickingId}:`, validateResult.error);
      } else {
        console.log(`✅ Picking ${pickingId} validated successfully for order ${order.posReference}`);
      }

    } catch (error) {
      console.error(`❌ Error validating picking ${pickingId}:`, error);
    }
  }

  // Helper method to get session information including locations
  private static async getSessionInfo(
    serverAddress: string,
    sessionId: string,
    posSessionId: number,
  ): Promise<any> {
    try {
      console.log(`📍 Getting session info for session: ${posSessionId}`);

      // Get session data
      const sessionResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.session',
              method: 'read',
              args: [[posSessionId], ['config_id']],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const sessionResult = await sessionResponse.json();
      if (
        sessionResult.error ||
        !sessionResult.result ||
        sessionResult.result.length === 0
      ) {
        throw new Error('Failed to get session info');
      }

      const sessionData = sessionResult.result[0];

      // Get config information to find the picking type
      const configResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.config/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.config',
              method: 'read',
              args: [
                [sessionData.config_id[0]],
                ['picking_type_id'], // Get picking type from config
              ],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const configResult = await configResponse.json();
      if (
        configResult.error ||
        !configResult.result ||
        configResult.result.length === 0
      ) {
        throw new Error('Failed to get config info');
      }

      const configData = configResult.result[0];

      // Now get the picking type details to find the source location
      let stockLocationId = null;
      let pickingTypeId = null;

      if (configData.picking_type_id) {
        pickingTypeId = configData.picking_type_id[0];

        const pickingTypeResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/stock.picking.type/read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'stock.picking.type',
                method: 'read',
                args: [
                  [pickingTypeId],
                  ['default_location_src_id', 'default_location_dest_id'],
                ],
                kwargs: {},
              },
              id: Date.now().toString(),
            }),
          },
        );

        const pickingTypeResult = await pickingTypeResponse.json();
        if (pickingTypeResult.result && pickingTypeResult.result.length > 0) {
          const pickingTypeData = pickingTypeResult.result[0];
          stockLocationId = pickingTypeData.default_location_src_id
            ? pickingTypeData.default_location_src_id[0]
            : null;

          console.log(
            `📍 Found stock location from picking type: ${stockLocationId}`,
          );
        }
      }

      // If no picking type found in config, search for default outgoing picking type
      if (!pickingTypeId) {
        const defaultPickingResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/stock.picking.type/search`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'stock.picking.type',
                method: 'search',
                args: [[['code', '=', 'outgoing']]],
                kwargs: {limit: 1},
              },
              id: Date.now().toString(),
            }),
          },
        );

        const defaultPickingResult = await defaultPickingResponse.json();
        if (
          defaultPickingResult.result &&
          defaultPickingResult.result.length > 0
        ) {
          pickingTypeId = defaultPickingResult.result[0];

          // Get the location from this default picking type
          const defaultPickingDetailsResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/stock.picking.type/read`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${sessionId}`,
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: {
                  model: 'stock.picking.type',
                  method: 'read',
                  args: [
                    [pickingTypeId],
                    ['default_location_src_id', 'default_location_dest_id'],
                  ],
                  kwargs: {},
                },
                id: Date.now().toString(),
              }),
            },
          );

          const defaultPickingDetailsResult =
            await defaultPickingDetailsResponse.json();
          if (
            defaultPickingDetailsResult.result &&
            defaultPickingDetailsResult.result.length > 0
          ) {
            const pickingTypeData = defaultPickingDetailsResult.result[0];
            stockLocationId = pickingTypeData.default_location_src_id
              ? pickingTypeData.default_location_src_id[0]
              : null;

            console.log(
              `📍 Found stock location from default picking type: ${stockLocationId}`,
            );
          }
        }
      }

      // Get customer location (destination for delivery)
      const customerLocationResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.location/search`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.location',
              method: 'search',
              args: [[['usage', '=', 'customer']]],
              kwargs: {limit: 1},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const customerLocationResult = await customerLocationResponse.json();
      const customerLocationId =
        customerLocationResult.result &&
        customerLocationResult.result.length > 0
          ? customerLocationResult.result[0]
          : 5;

      const sessionInfo = {
        stock_location_id: stockLocationId || 8, // Fallback to default
        customer_location_id: customerLocationId,
        picking_type_id: pickingTypeId || 2, // Fallback to default
      };

      console.log('📍 Session info resolved:', sessionInfo);

      return sessionInfo;
    } catch (error) {
      console.error('❌ Error getting session info:', error);
      // Return default values
      return {
        stock_location_id: 8, // Default stock location
        customer_location_id: 5, // Default customer location
        picking_type_id: 2, // Default delivery picking type
      };
    }
  }

  // Helper method to prepare stock move lines for lots
  private static prepareStockMoveLines(
    packLotIdsStr: string,
    qty: number,
    sessionInfo: any,
  ) {
    try {
      const packLotIds = JSON.parse(packLotIdsStr);
      return packLotIds.map((lot: any) => [
        0,
        0,
        {
          lot_name: lot.lot_name,
          qty_done: lot.quantity || qty,
          location_id: sessionInfo.stock_location_id,
          location_dest_id: sessionInfo.customer_location_id,
        },
      ]);
    } catch (error) {
      console.error('❌ Error preparing stock move lines:', error);
      return [];
    }
  }

  // Method to confirm the stock picking
  private static async confirmStockPicking(
    serverAddress: string,
    sessionId: string,
    pickingId: number,
    order: Order,
  ): Promise<void> {
    try {
      console.log(`✅ Confirming stock picking ID: ${pickingId}`);

      // First, confirm the picking
      const confirmResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/action_confirm`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'action_confirm',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const confirmResult = await confirmResponse.json();

      if (confirmResult.error) {
        console.warn('⚠️ Could not confirm picking:', confirmResult.error);
      }

      // Then, mark as done
      const doneResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking/button_validate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'stock.picking',
              method: 'button_validate',
              args: [[pickingId]],
              kwargs: {},
            },
            id: Date.now().toString(),
          }),
        },
      );

      const doneResult = await doneResponse.json();

      if (doneResult.error) {
        console.warn('⚠️ Could not validate picking:', doneResult.error);
      } else {
        console.log(
          `✅ Stock picking confirmed and validated for order ${order.posReference}`,
        );
      }
    } catch (error) {
      console.error('❌ Error confirming stock picking:', error);
      // Don't throw error to prevent sync failure
      console.log('⚠️ Continuing without picking confirmation');
    }
  }

  // 🆕 Helper methods for persistent sync lock management
  private static async checkPersistentSyncLock(): Promise<boolean> {
    try {
      const lockInfo = await AsyncStorage.getItem(this.SYNC_LOCK_KEY);
      if (!lockInfo) {
        return false;
      }

      const { timestamp } = JSON.parse(lockInfo);
      const now = Date.now();
      
      // Check if lock has expired (30 minutes timeout)
      if (now - timestamp > this.SYNC_LOCK_TIMEOUT) {
        console.log('🔓 Persistent sync lock expired, clearing...');
        await this.clearPersistentSyncLock();
        return false;
      }

      return true;
    } catch (error) {
      console.error('❌ Error checking persistent sync lock:', error);
      return false;
    }
  }

  private static async setPersistentSyncLock(): Promise<void> {
    try {
      const lockInfo = {
        timestamp: Date.now(),
        processId: Math.random().toString(36).substring(7),
      };
      await AsyncStorage.setItem(this.SYNC_LOCK_KEY, JSON.stringify(lockInfo));
    } catch (error) {
      console.error('❌ Error setting persistent sync lock:', error);
    }
  }

  private static async clearPersistentSyncLock(): Promise<void> {
    try {
      await AsyncStorage.removeItem(this.SYNC_LOCK_KEY);
    } catch (error) {
      console.error('❌ Error clearing persistent sync lock:', error);
    }
  }

  // 🆕 Helper methods for individual order sync tracking
  private static async isOrderBeingSynced(orderId: string): Promise<boolean> {
    try {
      const syncFlag = await AsyncStorage.getItem(`order_sync_${orderId}`);
      if (!syncFlag) {
        return false;
      }

      const { timestamp } = JSON.parse(syncFlag);
      const now = Date.now();
      
      // Check if order sync has expired (10 minutes timeout for individual orders)
      if (now - timestamp > 10 * 60 * 1000) {
        console.log(`🔓 Order sync flag expired for ${orderId}, clearing...`);
        await this.markOrderSyncInProgress(orderId, false);
        return false;
      }

      return true;
    } catch (error) {
      console.error(`❌ Error checking order sync flag for ${orderId}:`, error);
      return false;
    }
  }

  private static async markOrderSyncInProgress(orderId: string, inProgress: boolean): Promise<void> {
    try {
      const key = `order_sync_${orderId}`;
      
      if (inProgress) {
        const syncInfo = {
          timestamp: Date.now(),
          orderId: orderId,
        };
        await AsyncStorage.setItem(key, JSON.stringify(syncInfo));
        console.log(`🔒 Marked order ${orderId} as sync in progress`);
      } else {
        await AsyncStorage.removeItem(key);
        console.log(`🔓 Cleared sync flag for order ${orderId}`);
      }
    } catch (error) {
      console.error(`❌ Error managing sync flag for order ${orderId}:`, error);
    }
  }

  // 🆕 Method to clean up expired sync flags (can be called on app startup)
  static async cleanupExpiredSyncFlags(): Promise<void> {
    try {
      console.log('🧹 Cleaning up expired sync flags...');
      
      // Get all AsyncStorage keys
      const allKeys = await AsyncStorage.getAllKeys();
      const orderSyncKeys = allKeys.filter(key => key.startsWith('order_sync_'));
      
      let cleanedCount = 0;
      const now = Date.now();
      
      for (const key of orderSyncKeys) {
        try {
          const syncFlag = await AsyncStorage.getItem(key);
          if (syncFlag) {
            const { timestamp } = JSON.parse(syncFlag);
            
            // Remove expired flags (older than 10 minutes)
            if (now - timestamp > 10 * 60 * 1000) {
              await AsyncStorage.removeItem(key);
              cleanedCount++;
            }
          }
        } catch (error) {
          // If parsing fails, remove the corrupted key
          await AsyncStorage.removeItem(key);
          cleanedCount++;
        }
      }
      
      console.log(`🧹 Cleaned up ${cleanedCount} expired sync flags`);
      
      // Also check and clean persistent sync lock if expired
      await this.checkPersistentSyncLock();
      
    } catch (error) {
      console.error('❌ Error cleaning up sync flags:', error);
    }
  }
}

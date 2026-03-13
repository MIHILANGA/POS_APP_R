import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import {Q} from '@nozbe/watermelondb';
import DirectPaymentService from './DirectPaymentService';

export class POSDueOrdersSyncService {
  /**
   * Sync all due orders for all customers
   * This should be called during session start or periodically
   */
  static async syncAllDueOrders(): Promise<void> {
    try {
      console.log('🔄 Starting POS due orders sync for all customers...');
      
      // Get all customers from local DB
      const customers = await database.collections.get('customers').query().fetch();
      console.log(`📊 Found ${customers.length} customers to sync due orders for`);
      
      let totalSynced = 0;
      let errors = 0;

      // Sync orders for each customer (in batches to avoid overwhelming the server)
      const batchSize = 10;
      for (let i = 0; i < customers.length; i += batchSize) {
        const batch = customers.slice(i, i + batchSize);
        
        await Promise.all(
          batch.map(async (customer: any) => {
            try {
              const orders = await DirectPaymentService.getCustomerDueOrders(customer.odooId);
              totalSynced += orders.length;
              console.log(`✅ Synced ${orders.length} due orders for customer ${customer.name} (${customer.odooId})`);
            } catch (error) {
              errors++;
              console.error(`❌ Error syncing due orders for customer ${customer.odooId}:`, error);
            }
          })
        );
        
        // Small delay between batches
        if (i + batchSize < customers.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
      
      const syncTime = new Date().toISOString();
      await AsyncStorage.setItem('lastDueOrdersSync', syncTime);
      
      console.log(`✅ POS due orders sync completed: ${totalSynced} orders synced, ${errors} errors`);
    } catch (error) {
      console.error('❌ Error syncing all due orders:', error);
    }
  }

  /**
   * Sync due orders for specific customer
   */
  static async syncCustomerDueOrders(customerId: number): Promise<void> {
    try {
      console.log(`🔄 Syncing due orders for customer ${customerId}...`);
      await DirectPaymentService.getCustomerDueOrders(customerId);
      console.log(`✅ Synced due orders for customer ${customerId}`);
    } catch (error) {
      console.error(`❌ Error syncing due orders for customer ${customerId}:`, error);
    }
  }

  /**
   * Get sync status
   */
  static async getSyncStatus(): Promise<{ lastSync: string | null; totalOrders: number }> {
    try {
      const lastSync = await AsyncStorage.getItem('lastDueOrdersSync');
      const allOrders = await database.collections.get('pos_due_orders').query().fetchCount();
      
      return {
        lastSync,
        totalOrders: allOrders,
      };
    } catch (error) {
      console.error('❌ Error getting due orders sync status:', error);
      return { lastSync: null, totalOrders: 0 };
    }
  }

  /**
   * Clear all local due orders
   */
  static async clearAllDueOrders(): Promise<void> {
    try {
      console.log('🗑️ Clearing all local due orders...');
      await database.write(async () => {
        const allOrders = await database.collections.get('pos_due_orders').query().fetch();
        for (const order of allOrders) {
          await order.destroyPermanently();
        }
      });
      await AsyncStorage.removeItem('lastDueOrdersSync');
      console.log('✅ All local due orders cleared');
    } catch (error) {
      console.error('❌ Error clearing due orders:', error);
    }
  }

  /**
   * Update order residual after payment (mark as paid)
   */
  static async updateOrderResidual(orderId: number, newResidual: number): Promise<void> {
    try {
      await database.write(async () => {
        const orders = await database.collections
          .get('pos_due_orders')
          .query(Q.where('odoo_id', orderId))
          .fetch();
        
        if (orders.length > 0) {
          const order = orders[0];
          await order.update((o: any) => {
            o.invoiceAmountResidual = newResidual;
            if (newResidual === 0) {
              o.invoicePaymentState = 'paid';
            }
          });
          console.log(`✅ Updated order ${orderId} residual to ${newResidual}`);
        }
      });
    } catch (error) {
      console.error(`❌ Error updating order ${orderId} residual:`, error);
    }
  }
}

export default POSDueOrdersSyncService;

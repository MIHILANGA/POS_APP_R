import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import database from '../database';
import { Q } from '@nozbe/watermelondb';

/**
 * OfflineManager - Lightweight offline functionality enhancement
 * Works alongside existing functions without replacing them
 * Optimized for performance and speed
 */
export class OfflineManager {
  private static instance: OfflineManager;
  private isOnline: boolean = true;
  private listeners: ((isOnline: boolean) => void)[] = [];
  private initialized: boolean = false;
  private networkCheckCache: { value: boolean; timestamp: number } | null = null;
  private readonly CACHE_DURATION = 5000; // 5 seconds cache

  private constructor() {}

  static getInstance(): OfflineManager {
    if (!OfflineManager.instance) {
      OfflineManager.instance = new OfflineManager();
    }
    return OfflineManager.instance;
  }

  /**
   * Initialize offline manager with network monitoring
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      // Get initial network state
      const netInfo = await NetInfo.fetch();
      this.isOnline = netInfo.isConnected ?? false;

      // Set up network monitoring
      NetInfo.addEventListener((state: NetInfoState) => {
        const wasOnline = this.isOnline;
        this.isOnline = state.isConnected ?? false;
        
        console.log(`🌐 Network status changed: ${wasOnline ? 'Online' : 'Offline'} → ${this.isOnline ? 'Online' : 'Offline'}`);
        
        // Notify all listeners
        this.listeners.forEach(listener => listener(this.isOnline));
        
        // If came back online, trigger sync
        if (!wasOnline && this.isOnline) {
          this.handleConnectionRestored();
        }
      });

      this.initialized = true;
      console.log('🔌 OfflineManager initialized');
    } catch (error) {
      console.error('❌ Failed to initialize OfflineManager:', error);
    }
  }

  /**
   * Fast network status check with caching
   */
  getNetworkStatus(): boolean {
    // Use cached value if still valid
    if (this.networkCheckCache && 
        Date.now() - this.networkCheckCache.timestamp < this.CACHE_DURATION) {
      return this.networkCheckCache.value;
    }
    
    // Update cache
    this.networkCheckCache = {
      value: this.isOnline,
      timestamp: Date.now()
    };
    
    return this.isOnline;
  }

  /**
   * Lightweight network status check - doesn't require initialization
   */
  isNetworkAvailable(): boolean {
    return this.isOnline;
  }

  /**
   * Subscribe to network status changes
   */
  subscribe(callback: (isOnline: boolean) => void): () => void {
    this.listeners.push(callback);
    
    // Return unsubscribe function
    return () => {
      const index = this.listeners.indexOf(callback);
      if (index > -1) {
        this.listeners.splice(index, 1);
      }
    };
  }

  /**
   * Fast offline data availability check - uses cached results
   */
  async quickDataCheck(): Promise<boolean> {
    try {
      // Quick cache check first
      const cacheKey = 'quick_data_status';
      const cached = await AsyncStorage.getItem(cacheKey);
      if (cached) {
        const { status, timestamp } = JSON.parse(cached);
        // Use cached result if less than 30 seconds old
        if (Date.now() - timestamp < 30000) {
          return status;
        }
      }

      // Quick database count check
      const collections = ['customers', 'products', 'payment_methods'];
      let hasData = true;
      
      for (const collectionName of collections) {
        const collection = database.collections.get(collectionName);
        const count = await collection.query().fetchCount();
        if (count === 0) {
          hasData = false;
          break;
        }
      }

      // Cache the result
      await AsyncStorage.setItem(cacheKey, JSON.stringify({
        status: hasData,
        timestamp: Date.now()
      }));

      return hasData;
    } catch (error) {
      console.error('❌ Quick data check failed:', error);
      return false;
    }
  }

  /**
   * Get offline-ready customers
   */
  async getOfflineCustomers() {
    try {
      const customersCollection = database.collections.get('customers');
      return await customersCollection.query().fetch();
    } catch (error) {
      console.error('❌ Error getting offline customers:', error);
      return [];
    }
  }

  /**
   * Get offline-ready products
   */
  async getOfflineProducts() {
    try {
      const productsCollection = database.collections.get('products');
      return await productsCollection.query().fetch();
    } catch (error) {
      console.error('❌ Error getting offline products:', error);
      return [];
    }
  }

  /**
   * Get offline-ready payment methods
   */
  async getOfflinePaymentMethods() {
    try {
      const paymentMethodsCollection = database.collections.get('payment_methods');
      return await paymentMethodsCollection.query().fetch();
    } catch (error) {
      console.error('❌ Error getting offline payment methods:', error);
      return [];
    }
  }

  /**
   * Get offline-ready product lots
   */
  async getOfflineProductLots(productId?: number) {
    try {
      const lotsCollection = database.collections.get('product_lots');
      if (productId) {
        return await lotsCollection.query(
          Q.where('product_id', productId),
          Q.where('quantity', Q.gt(0))
        ).fetch();
      }
      return await lotsCollection.query(Q.where('quantity', Q.gt(0))).fetch();
    } catch (error) {
      console.error('❌ Error getting offline product lots:', error);
      return [];
    }
  }

  /**
   * Store order for offline processing
   */
  async storeOfflineOrder(orderData: any): Promise<boolean> {
    try {
      const offlineOrders = await AsyncStorage.getItem('offline_orders');
      const orders = offlineOrders ? JSON.parse(offlineOrders) : [];
      
      const newOrder = {
        ...orderData,
        offline_id: Date.now(),
        created_offline: true,
        sync_pending: true,
        created_at: new Date().toISOString(),
      };
      
      orders.push(newOrder);
      await AsyncStorage.setItem('offline_orders', JSON.stringify(orders));
      
      console.log('💾 Order stored for offline processing:', newOrder.offline_id);
      return true;
    } catch (error) {
      console.error('❌ Error storing offline order:', error);
      return false;
    }
  }

  /**
   * Get pending offline orders
   */
  async getPendingOfflineOrders(): Promise<any[]> {
    try {
      const offlineOrders = await AsyncStorage.getItem('offline_orders');
      return offlineOrders ? JSON.parse(offlineOrders) : [];
    } catch (error) {
      console.error('❌ Error getting offline orders:', error);
      return [];
    }
  }

  /**
   * Store payment for offline processing
   */
  async storeOfflinePayment(paymentData: any): Promise<boolean> {
    try {
      const offlinePayments = await AsyncStorage.getItem('offline_payments');
      const payments = offlinePayments ? JSON.parse(offlinePayments) : [];
      
      const newPayment = {
        ...paymentData,
        offline_id: Date.now(),
        created_offline: true,
        sync_pending: true,
        created_at: new Date().toISOString(),
      };
      
      payments.push(newPayment);
      await AsyncStorage.setItem('offline_payments', JSON.stringify(payments));
      
      console.log('💾 Payment stored for offline processing:', newPayment.offline_id);
      return true;
    } catch (error) {
      console.error('❌ Error storing offline payment:', error);
      return false;
    }
  }

  /**
   * Get pending offline payments
   */
  async getPendingOfflinePayments(): Promise<any[]> {
    try {
      const offlinePayments = await AsyncStorage.getItem('offline_payments');
      return offlinePayments ? JSON.parse(offlinePayments) : [];
    } catch (error) {
      console.error('❌ Error getting offline payments:', error);
      return [];
    }
  }

  /**
   * Check if critical offline data is missing
   */
  async checkCriticalDataMissing(): Promise<{
    missing: string[];
    canOperate: boolean;
  }> {
    const missing: string[] = [];
    const hasData = await this.quickDataCheck();

    if (!hasData) {
      missing.push('Essential POS data');
    }

    return {
      missing,
      canOperate: missing.length === 0,
    };
  }

  /**
   * Handle connection restored - sync pending data
   */
  private async handleConnectionRestored(): Promise<void> {
    try {
      console.log('🔄 Connection restored, automatically syncing all pending data...');
      
      // Import sync services dynamically to avoid circular dependencies
      const { default: DirectPaymentService } = await import('./DirectPaymentService');
      const { default: SyncService } = await import('./SyncService');
      const { default: NotVisitReasonsService } = await import('./NotVisitReasonsService');
      
      let totalSynced = 0;
      const syncResults = {
        payments: 0,
        customers: 0,
        orders: 0,
        notVisitReasons: 0,
      };

      // 1. Sync pending direct payments
      try {
        console.log('💰 Syncing pending direct payments...');
        const paymentsSynced = await DirectPaymentService.syncUnsyncedPayments();
        syncResults.payments = paymentsSynced;
        totalSynced += paymentsSynced;
        if (paymentsSynced > 0) {
          console.log(`✅ Synced ${paymentsSynced} pending payment(s)`);
        }
      } catch (error) {
        console.error('❌ Error syncing payments:', error);
      }

      // 2. Sync pending customers
      try {
        console.log('👥 Syncing pending customers...');
        const syncResult = await SyncService.syncData();
        if (syncResult.success && syncResult.customersSynced) {
          syncResults.customers = syncResult.customersSynced;
          totalSynced += syncResult.customersSynced;
          console.log(`✅ Synced ${syncResult.customersSynced} pending customer(s)`);
        }
      } catch (error) {
        console.error('❌ Error syncing customers:', error);
      }

      // 3. Sync pending orders
      try {
        console.log('📦 Syncing pending orders...');
        const ordersResult = await SyncService.syncUnsyncedOrders();
        const ordersSynced = (ordersResult && typeof ordersResult === 'object' && 'success' in ordersResult) 
          ? ordersResult.success 
          : 0;
        syncResults.orders = ordersSynced;
        totalSynced += ordersSynced;
        if (ordersSynced > 0) {
          console.log(`✅ Synced ${ordersSynced} pending order(s)`);
        }
      } catch (error) {
        console.error('❌ Error syncing orders:', error);
      }

      // 4. Sync pending not visit reasons
      try {
        console.log('🚫 Syncing pending not visit reasons...');
        const notVisitResult = await NotVisitReasonsService.syncPendingNotVisitReasons();
        if (notVisitResult.syncedCount > 0) {
          syncResults.notVisitReasons = notVisitResult.syncedCount;
          totalSynced += notVisitResult.syncedCount;
          console.log(`✅ Synced ${notVisitResult.syncedCount} not visit reason(s)`);
        }
        if (notVisitResult.failedCount > 0) {
          console.log(`⚠️ Failed to sync ${notVisitResult.failedCount} not visit reason(s) - will retry later`);
        }
      } catch (error) {
        console.error('❌ Error syncing not visit reasons:', error);
      }

      // Summary
      if (totalSynced > 0) {
        console.log(`\n🎉 Auto-sync complete! Total synced: ${totalSynced} items`);
        console.log(`   • Payments: ${syncResults.payments}`);
        console.log(`   • Customers: ${syncResults.customers}`);
        console.log(`   • Orders: ${syncResults.orders}`);
        console.log(`   • Not Visit Reasons: ${syncResults.notVisitReasons}\n`);
        
        // Update last sync time
        await AsyncStorage.setItem('last_auto_sync_time', new Date().toISOString());
        
        // Show user notification
        const syncMessage = [
          `✅ Auto-sync completed!`,
          ``,
          `Synced ${totalSynced} items:`,
          syncResults.payments > 0 ? `• ${syncResults.payments} payment(s)` : null,
          syncResults.customers > 0 ? `• ${syncResults.customers} customer(s)` : null,
          syncResults.orders > 0 ? `• ${syncResults.orders} order(s)` : null,
          syncResults.notVisitReasons > 0 ? `• ${syncResults.notVisitReasons} not visit reason(s)` : null,
        ].filter(Boolean).join('\n');
        
        setTimeout(() => {
          Alert.alert('Sync Complete', syncMessage, [{ text: 'OK' }]);
        }, 1000);
      } else {
        console.log('ℹ️ No pending data to sync');
      }
      
    } catch (error) {
      console.error('❌ Error syncing after connection restored:', error);
    }
  }

  /**
   * Get offline statistics
   */
  async getOfflineStats(): Promise<{
    pendingOrders: number;
    pendingPayments: number;
    lastSync: string | null;
    dataAvailability: any;
  }> {
    try {
      const pendingOrders = await this.getPendingOfflineOrders();
      const pendingPayments = await this.getPendingOfflinePayments();
      const lastSync = await AsyncStorage.getItem('last_sync_time');
      const hasData = await this.quickDataCheck();

      return {
        pendingOrders: pendingOrders.length,
        pendingPayments: pendingPayments.length,
        lastSync,
        dataAvailability: hasData,
      };
    } catch (error) {
      console.error('❌ Error getting offline stats:', error);
      return {
        pendingOrders: 0,
        pendingPayments: 0,
        lastSync: null,
        dataAvailability: null,
      };
    }
  }

  /**
   * Force sync when connection is available
   */
  async forcSync(): Promise<boolean> {
    if (!this.isOnline) {
      console.log('⚠️ Cannot sync - device is offline');
      return false;
    }

    try {
      await this.handleConnectionRestored();
      return true;
    } catch (error) {
      console.error('❌ Error during force sync:', error);
      return false;
    }
  }
}

export default OfflineManager;

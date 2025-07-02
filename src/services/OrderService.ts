import {POSOrder} from '../@types/pos';
import {StorageService} from './StorageService';
import {NetworkService} from './NetworkService';
import {StatsService} from './StatsService';
import AsyncStorage from '@react-native-async-storage/async-storage';

export class OrderService {
  private static instance: OrderService;
  private storageService: StorageService;
  private networkService: NetworkService;
  private statsService: StatsService;

  private constructor() {
    this.storageService = StorageService.getInstance();
    this.networkService = NetworkService.getInstance();
    this.statsService = StatsService.getInstance();
  }

  public static getInstance(): OrderService {
    if (!OrderService.instance) {
      OrderService.instance = new OrderService();
    }
    return OrderService.instance;
  }

  async saveOrder(order: POSOrder): Promise<void> {
    try {
      const orders = await this.storageService.getOrders<POSOrder>();
      orders.push(order);
      await this.storageService.saveOrders(orders);

      // Try to sync with server if online
      if (await this.networkService.isConnected()) {
        await this.syncWithServer();
      }
    } catch (error) {
      console.error('Error saving order:', error);
      throw error;
    }
  }

  async getOrders(): Promise<POSOrder[]> {
    const storedOrders = await this.storageService.getOrders<POSOrder>();

    // Map any orders that might not have create_uid to ensure they have it
    return storedOrders.map(order => ({
      ...order,
      // If create_uid is missing but user_id exists, use user_id as create_uid
      create_uid: order.create_uid || order.user_id,
    }));
  }  async getConfigOrders(configId: number): Promise<POSOrder[]> {
    try {
      const storedOrders = await AsyncStorage.getItem(`config_orders_${configId}`);
      if (storedOrders) {
        const orders = JSON.parse(storedOrders);
        // Sort by date descending (newest first) and ensure create_uid
        return orders
          .map((order: POSOrder) => ({
            ...order,
            create_uid: order.create_uid || order.user_id,
          }))
          .sort((a: POSOrder, b: POSOrder) =>
            new Date(b.date_order).getTime() - new Date(a.date_order).getTime()
          );
      }
      return [];
    } catch (error) {
      console.error('Error getting config orders:', error);
      return [];
    }
  }

  async loadConfigOrders(configId: number): Promise<POSOrder[]> {
    try {
      console.log(`🔄 Loading orders for POS config ${configId}...`);
      
      // First, try to fetch from server if online
      if (await this.networkService.isConnected()) {
        try {
          const serverOrders = await this.networkService.fetchConfigOrders(configId);
          console.log(`✅ Fetched ${serverOrders.length} orders from server for config ${configId}`);
          
          // Store config orders in AsyncStorage with config-specific key
          await AsyncStorage.setItem(
            `config_orders_${configId}`,
            JSON.stringify(serverOrders)
          );
          
          return serverOrders;
        } catch (error) {
          console.error('⚠️ Failed to fetch orders from server:', error);
        }
      }

      // If server fetch fails or offline, try to get from local storage
      return await this.getConfigOrders(configId);
    } catch (error) {
      console.error('❌ Error loading config orders:', error);
      throw error;
    }
  }

  async addOrderToConfig(configId: number, order: POSOrder): Promise<void> {
    try {
      const existingOrders = await this.getConfigOrders(configId);
      
      // Check if order already exists (by id)
      const existingIndex = existingOrders.findIndex(o => o.id === order.id);
      if (existingIndex !== -1) {
        // Update existing order
        existingOrders[existingIndex] = order;
      } else {
        // Add new order
        existingOrders.unshift(order); // Add to beginning for newest first
      }
      
      // Save back to storage
      await AsyncStorage.setItem(
        `config_orders_${configId}`,
        JSON.stringify(existingOrders)
      );
      
      console.log(`✅ Added/updated order ${order.pos_reference || order.name} to config ${configId}`);
    } catch (error) {
      console.error('Error adding order to config:', error);
      throw error;
    }
  }

  async syncWithServer(): Promise<void> {
    try {
      // Get current date and first day of month for filtering
      const today = new Date();
      const firstDayOfMonth = new Date(
        today.getFullYear(),
        today.getMonth(),
        1,
      );

      // Format dates for Odoo (YYYY-MM-DD format)
      const startDate =
        firstDayOfMonth.toISOString().split('T')[0] + ' 00:00:00';
      const endDate = today.toISOString().split('T')[0] + ' 23:59:59';

      // Fetch orders from server
      const serverOrders = await this.networkService.fetchOrders(
        startDate,
        endDate,
      );

      if (serverOrders.length > 0) {
        // Save server orders to local storage
        await this.storageService.saveOrders(serverOrders);
        await this.storageService.setLastSyncTimestamp(
          new Date().toISOString(),
        );
      }
    } catch (error) {
      console.error('Error syncing with server:', error);
      throw error;
    }
  }

  async getTodayStats() {
    return this.statsService.getTodayStats();
  }

  async getMonthlyStats() {
    return this.statsService.getMonthlyStats();
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    return this.storageService.getLastSyncTimestamp();
  }

  async clearOrders(): Promise<void> {
    await this.storageService.removeItem(
      this.storageService.STORAGE_KEYS.ORDERS,
    );
  }

  async clearConfigOrders(configId: number): Promise<void> {
    try {
      await AsyncStorage.removeItem(`config_orders_${configId}`);
      console.log(`✅ Cleared orders for config ${configId}`);
    } catch (error) {
      console.error('Error clearing config orders:', error);
      throw error;
    }
  }

  async hasUnsyncedData(): Promise<boolean> {
    try {
      // Check if we have any orders in local storage that might need syncing
      const orders = await this.getOrders();
      
      // Since we don't have explicit sync flags in the current implementation,
      // we'll consider any local orders as potentially needing sync
      // In a more sophisticated implementation, you would check for is_synced flags
      return orders.length > 0;
    } catch (error) {
      console.error('Error checking for unsynced data:', error);
      return false;
    }
  }

  async syncUnsyncedData(): Promise<void> {
    try {
      console.log('🔄 Starting sync of unsynced data...');
      
      // Get all local orders
      const orders = await this.getOrders();
      
      if (orders.length === 0) {
        console.log('✅ No orders to sync');
        return;
      }

      // Check if we're online
      if (!(await this.networkService.isConnected())) {
        throw new Error('Cannot sync: Device is offline');
      }

      console.log(`📤 Syncing ${orders.length} orders to server...`);
      
      // Use the existing sync method which sends orders to server
      await this.networkService.syncOrders(orders);
      
      console.log('✅ Successfully synced unsynced data');
    } catch (error) {
      console.error('❌ Error syncing unsynced data:', error);
      throw error;
    }
  }
}

export default OrderService;

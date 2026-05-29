import { POSOrder } from '../@types/pos';
import { StorageService } from './StorageService';
import { NetworkService } from './NetworkService';
import { StatsService } from './StatsService';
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
    return storedOrders.map(order => ({
      ...order,
      create_uid: order.create_uid || order.user_id,
    }));
  } async getConfigOrders(configId: number): Promise<POSOrder[]> {
    try {
      const storedOrders = await AsyncStorage.getItem(`config_orders_${configId}`);
      if (storedOrders) {
        const orders = JSON.parse(storedOrders);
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

      if (await this.networkService.isConnected()) {
        try {
          const serverOrders = await this.networkService.fetchConfigOrders(configId);
          console.log(`✅ Fetched ${serverOrders.length} orders from server for config ${configId}`);

          await AsyncStorage.setItem(
            `config_orders_${configId}`,
            JSON.stringify(serverOrders)
          );

          return serverOrders;
        } catch (error) {
          console.error('⚠️ Failed to fetch orders from server:', error);
        }
      }

      return await this.getConfigOrders(configId);
    } catch (error) {
      console.error('❌ Error loading config orders:', error);
      throw error;
    }
  }

  async addOrderToConfig(configId: number, order: POSOrder): Promise<void> {
    try {
      const existingOrders = await this.getConfigOrders(configId);
      const existingIndex = existingOrders.findIndex(o => o.id === order.id);
      if (existingIndex !== -1) {
        existingOrders[existingIndex] = order;
      } else {
        existingOrders.unshift(order);
      }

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
      const today = new Date();
      const sixMonthsAgo = new Date(
        today.getFullYear(),
        today.getMonth() - 6,
        today.getDate(),
      );
      const startDate =
        sixMonthsAgo.toISOString().split('T')[0] + ' 00:00:00';
      const endDate = today.toISOString().split('T')[0] + ' 23:59:59';

      const serverOrders = await this.networkService.fetchOrders(
        startDate,
        endDate,
      );

      if (serverOrders.length > 0) {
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
      const orders = await this.getOrders();
      return orders.length > 0;
    } catch (error) {
      console.error('Error checking for unsynced data:', error);
      return false;
    }
  }

  async syncUnsyncedData(): Promise<void> {
    try {
      console.log('🔄 Starting sync of unsynced data...');

      const orders = await this.getOrders();

      if (orders.length === 0) {
        console.log('✅ No orders to sync');
        return;
      }

      if (!(await this.networkService.isConnected())) {
        throw new Error('Cannot sync: Device is offline');
      }

      console.log(`📤 Syncing ${orders.length} orders to server...`);

      await this.networkService.syncOrders(orders);

      console.log('✅ Successfully synced unsynced data');
    } catch (error) {
      console.error('❌ Error syncing unsynced data:', error);
      throw error;
    }
  }
}

export default OrderService;

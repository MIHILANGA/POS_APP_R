import {POSOrder} from '../@types/pos';
import {StorageService} from './StorageService';
import {NetworkService} from './NetworkService';
import {StatsService} from './StatsService';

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
}

export default OrderService;

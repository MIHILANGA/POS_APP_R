import AsyncStorage from '@react-native-async-storage/async-storage';

export class StorageService {
  private static instance: StorageService;
  public readonly STORAGE_KEYS = {
    ORDERS: '@pos_orders',
    LAST_SYNC: 'lastOrderSync',
    SERVER_ADDRESS: 'lastServerAddress',
    SESSION_ID: 'session_id',
    CONFIG_ID: 'config_id',
  };

  private constructor() {}

  public static getInstance(): StorageService {
    if (!StorageService.instance) {
      StorageService.instance = new StorageService();
    }
    return StorageService.instance;
  }

  async getItem<T>(key: string): Promise<T | null> {
    try {
      const value = await AsyncStorage.getItem(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      console.error(`Error getting item ${key}:`, error);
      return null;
    }
  }

  async setItem<T>(key: string, value: T): Promise<void> {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.error(`Error setting item ${key}:`, error);
      throw error;
    }
  }

  async removeItem(key: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(key);
    } catch (error) {
      console.error(`Error removing item ${key}:`, error);
      throw error;
    }
  }

  // Specific methods for POS orders
  async getOrders<T>(): Promise<T[]> {
    const orders = await this.getItem<T[]>(this.STORAGE_KEYS.ORDERS);
    return orders || [];
  }

  async saveOrders<T>(orders: T[]): Promise<void> {
    await this.setItem(this.STORAGE_KEYS.ORDERS, orders);
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    return this.getItem<string>(this.STORAGE_KEYS.LAST_SYNC);
  }

  async setLastSyncTimestamp(timestamp: string): Promise<void> {
    await this.setItem(this.STORAGE_KEYS.LAST_SYNC, timestamp);
  }

  async getSessionInfo(): Promise<{
    serverAddress: string | null;
    session_id: string | null;
    config_id: string | null;
  }> {
    const [serverAddress, session_id, config_id] = await Promise.all([
      AsyncStorage.getItem(this.STORAGE_KEYS.SERVER_ADDRESS),
      AsyncStorage.getItem(this.STORAGE_KEYS.SESSION_ID),
      AsyncStorage.getItem(this.STORAGE_KEYS.CONFIG_ID),
    ]);

    return { serverAddress, session_id, config_id };
  }
}

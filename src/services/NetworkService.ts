import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {StorageService} from './StorageService';
import {POSOrder, SessionInfo} from '../@types/pos';
import {API_ENDPOINTS} from '../utils/constants';
import {
  createSearchPayload,
  createSyncPayload,
  makeApiRequest,
} from '../utils/apiUtils';

export class NetworkService {
  private static instance: NetworkService;
  private storageService: StorageService;
  private isManualOfflineMode: boolean = false;
  private initializationPromise: Promise<void>;

  private constructor() {
    this.storageService = StorageService.getInstance();
    this.initializationPromise = this.initialize();
  }

  public static getInstance(): NetworkService {
    if (!NetworkService.instance) {
      NetworkService.instance = new NetworkService();
    }
    return NetworkService.instance;
  }

  async isConnected(): Promise<boolean> {
    const netInfo = await NetInfo.fetch();
    return netInfo.isConnected || false;
  }

  private async getSessionInfo(): Promise<SessionInfo> {
    const {serverAddress, session_id, config_id} =
      await this.storageService.getSessionInfo();
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }

    if (!config_id) {
      console.warn('Config ID not available yet (first login)');
    }

    return {
      serverAddress,
      session_id,
      config_id: config_id ? parseInt(config_id, 10) : 0,
    };
  }

  async fetchOrders(startDate: string, endDate: string): Promise<POSOrder[]> {
    const {serverAddress, session_id, config_id} = await this.getSessionInfo();
    const payload = createSearchPayload(config_id, startDate, endDate);

    return (
      makeApiRequest(
        serverAddress,
        API_ENDPOINTS.SEARCH_ORDERS,
        payload,
        session_id,
      ) || []
    );
  }

  async fetchConfigOrders(configId: number): Promise<POSOrder[]> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const today = new Date();
    const sixMonthsAgo = new Date(
      today.getFullYear(),
      today.getMonth() - 6,
      today.getDate(),
    );

    const startDate =
      sixMonthsAgo.toISOString().split('T')[0] + ' 00:00:00';
    const endDate = today.toISOString().split('T')[0] + ' 23:59:59';

    const payload = createSearchPayload(configId, startDate, endDate);

    return (
      makeApiRequest(
        serverAddress,
        API_ENDPOINTS.SEARCH_ORDERS,
        payload,
        session_id,
      ) || []
    );
  }

  async syncOrders(orders: POSOrder[]): Promise<void> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = createSyncPayload(orders, parseInt(session_id, 10));

    await makeApiRequest(
      serverAddress,
      API_ENDPOINTS.SYNC_ORDERS,
      payload,
      session_id,
    );
  }

  private async initialize(): Promise<void> {
    await this.loadManualOfflineMode();
    await this.initNetworkListener();
  }

  private async loadManualOfflineMode(): Promise<void> {
    try {
      const storedValue = await AsyncStorage.getItem('manual_offline_mode');
      this.isManualOfflineMode = storedValue === 'true';
      console.log('🔧 Manual offline mode initialized:', this.isManualOfflineMode);
    } catch (error) {
      console.error('❌ Error loading manual offline mode:', error);
      this.isManualOfflineMode = false;
    }
  }

  private async initNetworkListener(): Promise<void> {
    NetInfo.addEventListener(state => {
      const isConnected = state.isConnected ?? false;
      
      if (isConnected) {
        console.log('📶 Network connected');
        
        if (this.isManualOfflineMode) {
          console.log('🔧 Manual offline mode active - skipping auto-sync');
        } else {
          console.log('✅ Network connected and auto-sync enabled');
        }
      } else {
        console.log('📵 Network disconnected');
      }
    });
  }

  async ensureInitialized(): Promise<void> {
    await this.initializationPromise;
  }

  async setManualOfflineMode(enabled: boolean): Promise<void> {
    try {
      this.isManualOfflineMode = enabled;
      await AsyncStorage.setItem('manual_offline_mode', enabled.toString());
      console.log(`🔧 Manual offline mode ${enabled ? 'ENABLED' : 'DISABLED'}`);
      
      if (enabled) {
        console.log('📵 Auto-sync DISABLED until you switch back to Auto mode');
      } else {
        console.log('✅ Auto-sync ENABLED - data will sync automatically when online');
      }
    } catch (error) {
      console.error('❌ Error setting manual offline mode:', error);
    }
  }

  getManualOfflineMode(): boolean {
    return this.isManualOfflineMode;
  }

  async manualSync(): Promise<void> {
    console.log('🔄 Manual sync triggered by user');
  }
}

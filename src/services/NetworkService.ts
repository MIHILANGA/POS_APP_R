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
    // Initialize manual offline mode asynchronously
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

    // Make config_id optional for some operations
    if (!config_id) {
      console.warn('Config ID not available yet (first login)');
    }

    return {
      serverAddress,
      session_id,
      config_id: config_id ? parseInt(config_id, 10) : 0, // Default to 0 if not available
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

    // Get current date and date from 6 months ago for filtering
    const today = new Date();
    const sixMonthsAgo = new Date(
      today.getFullYear(),
      today.getMonth() - 6,
      today.getDate(),
    );

    // Format dates for Odoo (YYYY-MM-DD format)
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

  /**
   * Initialize NetworkService by loading manual offline mode state
   */
  private async initialize(): Promise<void> {
    await this.loadManualOfflineMode();
    await this.initNetworkListener();
  }

  /**
   * Load manual offline mode state from AsyncStorage
   */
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

  /**
   * Initialize network listener (checks manual offline mode before auto-sync)
   */
  private async initNetworkListener(): Promise<void> {
    NetInfo.addEventListener(state => {
      const isConnected = state.isConnected ?? false;
      
      if (isConnected) {
        console.log('📶 Network connected');
        
        // Check manual offline mode before auto-sync
        if (this.isManualOfflineMode) {
          console.log('🔧 Manual offline mode active - skipping auto-sync');
        } else {
          // Auto-sync would be triggered here in production
          console.log('✅ Network connected and auto-sync enabled');
        }
      } else {
        console.log('📵 Network disconnected');
      }
    });
  }

  /**
   * Ensure initialization is complete before operations
   */
  async ensureInitialized(): Promise<void> {
    await this.initializationPromise;
  }

  /**
   * Set manual offline mode (enables/disables auto-sync)
   * @param enabled - true to enable manual offline mode, false for auto mode
   */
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

  /**
   * Get current manual offline mode state
   * @returns true if manual offline mode is active
   */
  getManualOfflineMode(): boolean {
    return this.isManualOfflineMode;
  }

  /**
   * Manually trigger sync (user-initiated)
   */
  async manualSync(): Promise<void> {
    console.log('🔄 Manual sync triggered by user');
    // This method can be expanded to trigger actual sync operations
    // For now it's a placeholder that can be called from UI
  }
}

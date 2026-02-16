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
  private networkUnsubscribe: (() => void) | null = null;

  private constructor() {
    this.storageService = StorageService.getInstance();
    // Initialize asynchronously to load manual offline mode before starting network listener
    this.initializationPromise = this.initialize();
  }

  private async initialize(): Promise<void> {
    try {
      // Load manual offline mode first
      await this.loadManualOfflineMode();
      // Then start network listener
      await this.initNetworkListener();
      console.log('✅ NetworkService initialized successfully');
    } catch (error) {
      console.error('❌ Error initializing NetworkService:', error);
    }
  }

  private async loadManualOfflineMode(): Promise<void> {
    try {
      const savedMode = await AsyncStorage.getItem('manual_offline_mode');
      this.isManualOfflineMode = savedMode === 'true';
      console.log(`🔧 Manual offline mode initialized: ${this.isManualOfflineMode}`);
    } catch (error) {
      console.error('❌ Error loading manual offline mode:', error);
      this.isManualOfflineMode = false;
    }
  }

  private async initNetworkListener(): Promise<void> {
    // Clean up existing listener if any
    if (this.networkUnsubscribe) {
      this.networkUnsubscribe();
    }

    // Subscribe to network state changes
    this.networkUnsubscribe = NetInfo.addEventListener(state => {
      console.log('🌐 Network state changed:', {
        isConnected: state.isConnected,
        type: state.type,
        isInternetReachable: state.isInternetReachable,
      });

      // Auto-sync when coming back online (only if not in manual offline mode)
      if (state.isConnected && !this.isManualOfflineMode) {
        console.log('✅ Network connected - auto-sync can proceed');
        // Auto-sync logic would be triggered by screens listening to network state
      } else if (this.isManualOfflineMode) {
        console.log('🔧 Manual offline mode active - skipping auto-sync');
      }
    });
  }

  public async ensureInitialized(): Promise<void> {
    await this.initializationPromise;
  }

  public async setManualOfflineMode(enabled: boolean): Promise<void> {
    try {
      this.isManualOfflineMode = enabled;
      await AsyncStorage.setItem('manual_offline_mode', enabled.toString());
      console.log(`🔧 Manual offline mode ${enabled ? 'ENABLED' : 'DISABLED'}`);
      
      if (enabled) {
        console.log('📵 Auto-sync DISABLED until you switch back to Auto mode');
      } else {
        console.log('🔄 Auto-sync ENABLED - will sync when network is available');
      }
    } catch (error) {
      console.error('❌ Error setting manual offline mode:', error);
    }
  }

  public getManualOfflineMode(): boolean {
    return this.isManualOfflineMode;
  }

  public async manualSync(): Promise<{success: boolean; message: string}> {
    if (this.isManualOfflineMode) {
      return {
        success: false,
        message: 'Cannot sync in offline mode - switch to Auto mode first'
      };
    }

    const connected = await this.isConnected();
    if (!connected) {
      return {
        success: false,
        message: 'No internet connection available'
      };
    }

    return {
      success: true,
      message: 'Ready to sync'
    };
  }

  public static getInstance(): NetworkService {
    if (!NetworkService.instance) {
      NetworkService.instance = new NetworkService();
    }
    return NetworkService.instance;
  }

  public static async getInitializedInstance(): Promise<NetworkService> {
    const instance = NetworkService.getInstance();
    await instance.ensureInitialized();
    return instance;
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
}

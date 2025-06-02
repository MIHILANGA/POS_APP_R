import NetInfo from '@react-native-community/netinfo';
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

  private constructor() {
    this.storageService = StorageService.getInstance();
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
      config_id: config_id ? parseInt(config_id) : 0, // Default to 0 if not available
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

  async syncOrders(orders: POSOrder[]): Promise<void> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = createSyncPayload(orders, parseInt(session_id));

    await makeApiRequest(
      serverAddress,
      API_ENDPOINTS.SYNC_ORDERS,
      payload,
      session_id,
    );
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage';

export interface MobileFeatureConfig {
  id?: number;
  name?: string;
  // 📱 Product Screen Features
  app_show_sales_target: boolean;
  app_show_basic_stock_report: boolean;
  app_show_advanced_stock_report: boolean;
  // ⏰ Register Closing Controls
  app_enable_close_time_restriction: boolean;
  app_earliest_close_time: number;
  // 🛒 Cart / Order Line Controls
  app_allow_free_issue: boolean;
  app_allow_item_refund: boolean;
  app_allow_cash_refund: boolean;
  app_allow_remove_item: boolean;
  // 📋 Product Screen Action Menu Items
  app_show_payments_preview: boolean;
  app_show_orders_list: boolean;
  app_show_direct_payment: boolean;
  app_show_payment_history: boolean;
  app_show_cheque_payments: boolean;
  app_show_customer_outstanding: boolean;
  app_show_customer_not_visit: boolean;
  app_show_update_customer: boolean;
  // 📍 Customer Creation & Geolocation Controls
  app_allow_create_customer: boolean;
  app_enable_customer_creation_geolocation: boolean;
  app_require_customer_creation_geolocation: boolean;
  app_check_customer_selection_geolocation: boolean;
  app_validate_customer_distance: boolean;
  app_max_customer_distance_meters: number;
}

export const DEFAULT_FEATURE_CONFIG: MobileFeatureConfig = {
  app_show_sales_target: true,
  app_show_basic_stock_report: false,
  app_show_advanced_stock_report: false,
  app_enable_close_time_restriction: false,
  app_earliest_close_time: 17.0,
  app_allow_free_issue: true,
  app_allow_item_refund: true,
  app_allow_cash_refund: true,
  app_allow_remove_item: true,
  app_show_payments_preview: true,
  app_show_orders_list: true,
  app_show_direct_payment: true,
  app_show_payment_history: true,
  app_show_cheque_payments: true,
  app_show_customer_outstanding: true,
  app_show_customer_not_visit: true,
  app_show_update_customer: false,
  app_allow_create_customer: true,
  app_enable_customer_creation_geolocation: true,
  app_require_customer_creation_geolocation: false,
  app_check_customer_selection_geolocation: true,
  app_validate_customer_distance: true,
  app_max_customer_distance_meters: 50.0,
};

const STORAGE_KEY = '@pos_mobile_feature_config';

class MobileFeatureConfigService {
  private static instance: MobileFeatureConfigService;
  private currentConfig: MobileFeatureConfig = { ...DEFAULT_FEATURE_CONFIG };
  private isLoaded: boolean = false;

  private constructor() {
    this.loadFromStorage();
  }

  public static getInstance(): MobileFeatureConfigService {
    if (!MobileFeatureConfigService.instance) {
      MobileFeatureConfigService.instance = new MobileFeatureConfigService();
    }
    return MobileFeatureConfigService.instance;
  }

  private async loadFromStorage(): Promise<void> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      if (stored) {
        this.currentConfig = { ...DEFAULT_FEATURE_CONFIG, ...JSON.parse(stored) };
      }
    } catch (e) {
      console.warn('⚠️ MobileFeatureConfigService - Failed to load stored config:', e);
    } finally {
      this.isLoaded = true;
    }
  }

  public async getConfig(): Promise<MobileFeatureConfig> {
    if (!this.isLoaded) {
      await this.loadFromStorage();
    }
    return { ...this.currentConfig };
  }

  public getCachedConfig(): MobileFeatureConfig {
    return { ...this.currentConfig };
  }

  public isFeatureEnabled(feature: keyof MobileFeatureConfig): boolean {
    const value = this.currentConfig[feature];
    return typeof value === 'boolean' ? value : true;
  }

  public async fetchAndStoreConfig(configId?: number): Promise<MobileFeatureConfig> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');
      const storedConfigId = await AsyncStorage.getItem('config_id');
      const resolvedConfigId = configId || (storedConfigId ? parseInt(storedConfigId, 10) : 0);

      if (!serverAddress || !session_id || !resolvedConfigId) {
        console.log('ℹ️ MobileFeatureConfigService - Missing server, session, or configId:', {
          hasServer: !!serverAddress,
          hasSession: !!session_id,
          resolvedConfigId,
        });
        return this.currentConfig;
      }

      const cleanServer = serverAddress.replace(/\/+$/, '');
      console.log(`📡 MobileFeatureConfigService - Syncing features for POS config ${resolvedConfigId}...`);

      // 1. First try: Custom method get_mobile_app_config
      try {
        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.config',
            method: 'get_mobile_app_config',
            args: [resolvedConfigId],
            kwargs: {},
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${cleanServer}/web/dataset/call_kw/pos.config/get_mobile_app_config`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        });

        const data = await response.json();
        if (data.result && typeof data.result === 'object' && Object.keys(data.result).length > 0) {
          const merged: MobileFeatureConfig = {
            ...DEFAULT_FEATURE_CONFIG,
            ...data.result,
          };
          this.currentConfig = merged;
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
          console.log('✅ MobileFeatureConfigService - Synced features from server:', merged);
          return merged;
        }

        if (data.error) {
          console.log('ℹ️ get_mobile_app_config returned error, attempting fallback read:', data.error.message || data.error);
        }
      } catch (methodErr) {
        console.log('ℹ️ get_mobile_app_config network error, attempting fallback read:', methodErr);
      }

      // 2. Fallback: Standard pos.config read method
      try {
        const readFields = [
          'id', 'name',
          'app_show_sales_target',
          'app_show_basic_stock_report',
          'app_show_advanced_stock_report',
          'app_enable_close_time_restriction',
          'app_earliest_close_time',
          'app_allow_free_issue',
          'app_allow_item_refund',
          'app_allow_cash_refund',
          'app_allow_remove_item',
          'app_show_payments_preview',
          'app_show_orders_list',
          'app_show_direct_payment',
          'app_show_payment_history',
          'app_show_cheque_payments',
          'app_show_customer_outstanding',
          'app_show_customer_not_visit',
          'app_show_update_customer',
          'app_allow_create_customer',
          'app_enable_customer_creation_geolocation',
          'app_require_customer_creation_geolocation',
          'app_check_customer_selection_geolocation',
          'app_validate_customer_distance',
          'app_max_customer_distance_meters',
        ];

        const readPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.config',
            method: 'read',
            args: [[resolvedConfigId], readFields],
            kwargs: {},
          },
          id: new Date().getTime(),
        };

        const readRes = await fetch(`${cleanServer}/web/dataset/call_kw/pos.config/read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(readPayload),
          credentials: 'include',
        });

        const readData = await readRes.json();
        if (readData.result && Array.isArray(readData.result) && readData.result[0]) {
          const record = readData.result[0];
          const merged: MobileFeatureConfig = {
            ...DEFAULT_FEATURE_CONFIG,
            ...record,
          };
          this.currentConfig = merged;
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
          console.log('✅ MobileFeatureConfigService - Synced features via pos.config/read:', merged);
          return merged;
        }
      } catch (readErr) {
        console.warn('⚠️ MobileFeatureConfigService - Fallback read failed:', readErr);
      }
    } catch (error) {
      console.warn('⚠️ MobileFeatureConfigService - Failed to fetch feature config from server:', error);
    }

    return this.currentConfig;
  }
}

export default MobileFeatureConfigService.getInstance();

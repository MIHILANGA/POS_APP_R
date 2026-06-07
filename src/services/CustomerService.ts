import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {
  transformCustomerDataForOdoo,
  transformPartialCustomerDataForOdoo,
  validateOdooCompatibility,
  logCustomerDataDebug,
  getOdooAPIFields,
} from '../utils/CustomerFieldsCompatibility';
import { retryRequest } from '../utils/requestRetry';
import { OdooSyncService } from './SyncService';

export interface Customer {
  id: number;
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  credit?: number;
  total_due?: number;
  unpaid_invoices_count?: number;
  customer_rank: number;
  is_company?: boolean;
  route_id?: number | [number, string];
  route_name?: string;
  allowed_assortment_id?: number | [number, string];
  allowed_assortment_name?: string;
  property_product_pricelist?: number;
  pricelist_name?: string;
  category_id?: any;
  write_date?: string;
  customer_code?: string;
  address_code?: string;
  street_custom?: string;
  village_name?: string;
  city_custom?: string;
  google_location?: string;
  image_128?: string;
  image_1920?: string;
  shop_front_photo?: string;
  shop_front_photo_filename?: string;
  shop_front_photo_ref?: string;
  client_id?: string;
  discount_precentage?: number;
  is_offline_created?: boolean;
  sync_status?: 'synced' | 'pending' | 'syncing' | 'error';
  created_offline_at?: string;
  last_sync_attempt?: string;
  not_visit_reason?: string;
  not_visit_reason_details?: string;
}

interface PendingCustomer extends Omit<Customer, 'id'> {
  tempId: string;
  status: 'pending' | 'syncing' | 'error' | 'synced';
  error?: string;
  createdAt: string;
  synced_at?: string;
  odooId?: number;
}

class CustomerService {
  private static instance: CustomerService;
  private static readonly CUSTOMER_QUEUE_INDEX_KEY = 'pendingCustomerQueueIndex';
  private static readonly CUSTOMER_QUEUE_PREFIX = 'pendingCustomer:';
  private lastSyncTimestamp: string | null = null;
  private isCreatingCustomer: boolean = false;
  private isSyncing: boolean = false;

  private constructor() { }

  static getInstance(): CustomerService {
    if (!CustomerService.instance) {
      CustomerService.instance = new CustomerService();
    }
    return CustomerService.instance;
  }

  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return { serverAddress, session_id };
  }

  async loadLocalData(): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
    try {
      console.log('🔄 CustomerService - Loading local customer data...');

      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');

      if (localCustomersJson && localCustomersJson.length > 2000000) {
        console.warn('⚠️ CustomerService - Local customer data is too large, clearing it');
        await AsyncStorage.removeItem('localCustomers');
        return { customers: [], pendingCustomers: [] };
      }

      let customers: Customer[] = [];
      let pendingCustomers: PendingCustomer[] = [];

      if (localCustomersJson) {
        try {
          customers = JSON.parse(localCustomersJson);
          customers = customers.map(customer => ({
            ...customer,
            image_1920: (customer.image_1920 && customer.image_1920.length < 100) ? 'STORED_SEPARATELY' : customer.image_1920,
            shop_front_photo: (customer.shop_front_photo && customer.shop_front_photo.length < 100) ? 'STORED_SEPARATELY' : customer.shop_front_photo,
          }));
        } catch (parseError) {
          console.error('❌ CustomerService - Error parsing local customers, clearing data:', parseError);
          await AsyncStorage.removeItem('localCustomers');
          customers = [];
        }
      }

      if (pendingCustomersJson) {
        try {
          pendingCustomers = JSON.parse(pendingCustomersJson);
          pendingCustomers = pendingCustomers.map(customer => ({
            ...customer,
            image_1920: (customer.image_1920 && customer.image_1920.length < 100) ? 'STORED_SEPARATELY' : customer.image_1920,
            shop_front_photo: (customer.shop_front_photo && customer.shop_front_photo.length < 100) ? 'STORED_SEPARATELY' : customer.shop_front_photo,
          }));
        } catch (parseError) {
          console.error('❌ CustomerService - Error parsing pending customers, clearing data:', parseError);
          await AsyncStorage.removeItem('pendingCustomers');
          pendingCustomers = [];
        }
      }

      console.log(`📋 Loaded local data: ${customers.length} local customers, ${pendingCustomers.length} pending customers`);

      const activePendingCustomers = pendingCustomers.filter(pc => pc.status !== 'synced');

      if (activePendingCustomers.length !== pendingCustomers.length) {
        const cleanedCount = pendingCustomers.length - activePendingCustomers.length;
        console.log(`🧹 Filtered out ${cleanedCount} already-synced customers from pending list`);
        await AsyncStorage.setItem('pendingCustomers', JSON.stringify(activePendingCustomers));
      }

      console.log(`✅ CustomerService - Final result: ${customers.length} customers and ${activePendingCustomers.length} pending customers`);
      return {
        customers,
        pendingCustomers: activePendingCustomers,
      };
    } catch (error) {
      console.error('❌ CustomerService - Error loading local customer data:', error);

      if (error instanceof Error && error.message.includes('Row too big')) {
        console.warn('⚠️ CustomerService - CursorWindow error detected, clearing all local customer data');
        await this.clearAllLocalData();
      }

      return { customers: [], pendingCustomers: [] };
    }
  }

  private async saveLocalData(customers: Customer[]): Promise<void> {
    try {
      const customersToSave = customers.map(customer => ({
        ...customer,
        image_1920: (customer.image_1920 && customer.image_1920.length < 100) ? 'STORED_SEPARATELY' : customer.image_1920,
        shop_front_photo: (customer.shop_front_photo && customer.shop_front_photo.length < 100) ? 'STORED_SEPARATELY' : customer.shop_front_photo,
      }));

      await AsyncStorage.setItem('localCustomers', JSON.stringify(customersToSave));
      this.lastSyncTimestamp = new Date().toISOString();
      await AsyncStorage.setItem('lastCustomerSync', this.lastSyncTimestamp);
    } catch (error) {
      console.error('Error saving local customer data:', error);
    }
  }

  private async clearAllLocalData(): Promise<void> {
    try {
      console.log('🧹 CustomerService - Clearing all local customer data');
      await AsyncStorage.multiRemove([
        'localCustomers',
        'pendingCustomers',
        'lastCustomerSync',
        CustomerService.CUSTOMER_QUEUE_INDEX_KEY,
      ]);
      console.log('✅ CustomerService - Local customer data cleared');
    } catch (error) {
      console.error('❌ CustomerService - Error clearing local data:', error);
    }
  }

  private static getCustomerQueueItemKey(customer: Pick<Customer, 'client_id'> & { tempId?: string; id?: number }): string {
    const queueId = customer.client_id || customer.tempId || `${customer.id ?? 'unknown'}`;
    return `${CustomerService.CUSTOMER_QUEUE_PREFIX}${queueId}`;
  }

  static async persistPendingCustomerQueueItem(customer: PendingCustomer): Promise<void> {
    const queueKey = CustomerService.getCustomerQueueItemKey(customer);
    const indexRaw = await AsyncStorage.getItem(CustomerService.CUSTOMER_QUEUE_INDEX_KEY);
    const index: string[] = indexRaw ? JSON.parse(indexRaw) : [];

    if (!index.includes(queueKey)) {
      index.push(queueKey);
    }

    await AsyncStorage.multiSet([
      [queueKey, JSON.stringify(customer)],
      [CustomerService.CUSTOMER_QUEUE_INDEX_KEY, JSON.stringify(index)],
    ]);
  }

  static async removePendingCustomerQueueItem(customer: Pick<Customer, 'client_id'> & { tempId?: string; id?: number }): Promise<void> {
    const queueKey = CustomerService.getCustomerQueueItemKey(customer);
    const indexRaw = await AsyncStorage.getItem(CustomerService.CUSTOMER_QUEUE_INDEX_KEY);
    const index: string[] = indexRaw ? JSON.parse(indexRaw) : [];

    await AsyncStorage.removeItem(queueKey);

    const nextIndex = index.filter(key => key !== queueKey);
    await AsyncStorage.setItem(CustomerService.CUSTOMER_QUEUE_INDEX_KEY, JSON.stringify(nextIndex));
  }

  static async loadPendingCustomerQueueItems(): Promise<PendingCustomer[]> {
    try {
      const indexRaw = await AsyncStorage.getItem(CustomerService.CUSTOMER_QUEUE_INDEX_KEY);
      if (indexRaw) {
        const queueKeys: string[] = JSON.parse(indexRaw);
        if (queueKeys.length > 0) {
          const queueEntries = await AsyncStorage.multiGet(queueKeys);
          const customers = queueEntries
            .map(([, value]) => (value ? JSON.parse(value) : null))
            .filter(Boolean) as PendingCustomer[];

          if (customers.length > 0) {
            return customers;
          }
        }
      }
    } catch (error) {
      console.warn('⚠️ CustomerService - Failed to load durable customer queue, using legacy pendingCustomers:', error);
    }

    return CustomerService.getPendingCustomersLegacy();
  }

  private static async getPendingCustomersLegacy(): Promise<PendingCustomer[]> {
    try {
      const pendingCustomers = await AsyncStorage.getItem('pendingCustomers');
      return pendingCustomers ? JSON.parse(pendingCustomers) : [];
    } catch (error) {
      console.error('Error getting pending customers:', error);
      return [];
    }
  }

  private async hydrateCustomerPhotoData<T extends Record<string, any>>(customerData: T): Promise<T> {
    try {
      if (!customerData.shop_front_photo && customerData.shop_front_photo_ref) {
        const photoBase64 = await AsyncStorage.getItem(customerData.shop_front_photo_ref);
        if (photoBase64) {
          return {
            ...customerData,
            shop_front_photo: photoBase64,
          };
        }
      }
    } catch (error) {
      console.warn('⚠️ CustomerService - Failed to hydrate customer photo from ref:', error);
    }

    return customerData;
  }

  async fetchCustomers(routeId?: number): Promise<Customer[]> {
    const { serverAddress, session_id } = await this.getSessionInfo();

    const domain: any[] = [['customer_rank', '>', 0]];
    if (routeId) {
      domain.push(['route_id', '=', routeId]);
    }

    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'res.partner',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: getOdooAPIFields(),
          domain: domain,
          context: {
            bin_size: true,
          },
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const data = await response.json();
    const customers = data.result || [];

    return customers.map((customer: any) => ({
      ...customer,
      route_name: Array.isArray(customer.route_id) ? customer.route_id[1] : null,
      allowed_assortment_name: Array.isArray(customer.allowed_assortment_id) ? customer.allowed_assortment_id[1] : null,
      pricelist_name: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[1] : null,
      property_product_pricelist: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[0] : customer.property_product_pricelist,
      is_offline_created: false,
      sync_status: 'synced',
    }));
  }

  async createCustomer(customerData: Omit<Customer, 'id'>): Promise<Customer | null> {
    if (this.isCreatingCustomer) {
      console.log('🚫 CustomerService - Already creating customer, ignoring duplicate request');
      return null;
    }

    this.isCreatingCustomer = true;
    console.log('🔒 CustomerService - Customer creation locked');
    let pendingCustomerDraft: PendingCustomer | undefined;
    let hydratedCustomerData: Omit<Customer, 'id'> = customerData;

    try {
      // Automatically assign "Customers" tag
      try {
        const tagId = await this.getCustomersTagId();
        if (tagId) {
          console.log(`🏷️ CustomerService - Automatically assigning tag ID ${tagId} to new customer`);
          // Odoo M2M format: [[6, 0, [ids]]]
          hydratedCustomerData.category_id = [[6, 0, [tagId]]];
        }
      } catch (tagError) {
        console.warn('⚠️ CustomerService - Failed to assign default tag:', tagError);
      }

      hydratedCustomerData = await this.hydrateCustomerPhotoData(customerData as Record<string, any>) as Omit<Customer, 'id'>;

      const validation = validateOdooCompatibility(hydratedCustomerData);
      if (!validation.isValid) {
        console.error('❌ CustomerService - Customer data validation failed:', validation.errors);
        throw new Error(`Customer data validation failed: ${validation.errors.join(', ')}`);
      }

      logCustomerDataDebug(hydratedCustomerData, 'create');
      const currentTime = new Date().toISOString();
      const clientId = hydratedCustomerData.client_id || `c-${Date.now()}`;
      const tempId = `temp_${Date.now()}`;
      pendingCustomerDraft = {
        ...hydratedCustomerData,
        client_id: clientId,
        tempId,
        status: 'pending',
        createdAt: currentTime,
        odooId: undefined,
        is_offline_created: true,
        sync_status: 'pending',
        created_offline_at: currentTime,
      };

      const isConnected = (await NetInfo.fetch()).isConnected;

      if (!isConnected) {
        console.log('📴 CustomerService - No internet connection, creating customer offline');

        if (!pendingCustomerDraft) {
          throw new Error('Pending customer draft was not initialized');
        }

        const pendingCustomers = await this.getPendingCustomers();

        // DUPLICATE CHECK: Look for existing customer with same name+phone in pending queue
        const normalizedName = (customerData.name || '').trim().toLowerCase();
        const normalizedPhone = (customerData.phone || '').trim();

        const existingPending = pendingCustomers.find(c => {
          const cName = (c.name || '').trim().toLowerCase();
          const cPhone = ((c as any).phone || '').trim();
          return cName === normalizedName &&
            normalizedPhone && cPhone && cPhone === normalizedPhone &&
            c.status !== 'synced';
        });

        if (existingPending) {
          console.log(`🔄 CustomerService - DUPLICATE PREVENTED: Customer "${customerData.name}" with phone "${normalizedPhone}" already exists in pending queue`);
          const existingId = Number((existingPending.tempId || '').replace('temp_', '')) || Date.now();
          return {
            ...hydratedCustomerData,
            id: existingId,
            is_offline_created: true,
            sync_status: 'pending' as const,
            created_offline_at: existingPending.createdAt,
          };
        }

        // Also check local customers list for same name+phone
        try {
          const localCustomersJson = await AsyncStorage.getItem('localCustomers');
          const localCustomers: Customer[] = localCustomersJson ? JSON.parse(localCustomersJson) : [];
          const existingLocal = localCustomers.find(c => {
            const cName = (c.name || '').trim().toLowerCase();
            const cPhone = (c.phone || '').trim();
            return cName === normalizedName &&
              normalizedPhone && cPhone && cPhone === normalizedPhone;
          });
          if (existingLocal) {
            console.log(`🔄 CustomerService - DUPLICATE PREVENTED: Customer "${customerData.name}" already exists locally with ID: ${existingLocal.id}`);
            return existingLocal;
          }
        } catch (localCheckError) {
          console.warn('⚠️ CustomerService - Error checking local duplicates:', localCheckError);
        }

        pendingCustomers.push(pendingCustomerDraft);
        await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
        await CustomerService.persistPendingCustomerQueueItem(pendingCustomerDraft);

        const offlineCustomer = {
          ...hydratedCustomerData,
          id: Number((pendingCustomerDraft.tempId || '').replace('temp_', '')) || Date.now(),
          is_offline_created: true,
          sync_status: 'pending' as const,
          created_offline_at: currentTime,
        };

        console.log('✅ CustomerService - Customer created offline successfully:', {
          id: offlineCustomer.id,
          name: offlineCustomer.name,
          route_id: offlineCustomer.route_id,
          tempId: pendingCustomerDraft.tempId,
        });

        return offlineCustomer;
      }

      console.log('🌐 CustomerService - Internet connected, creating customer on server');

      const { serverAddress, session_id } = await this.getSessionInfo();
      const transformedData = transformCustomerDataForOdoo(hydratedCustomerData);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'create',
          args: [transformedData],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      console.log('📡 CustomerService - Sending customer creation request to server...');

      let data: any;
      try {
        const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        });
        data = await response.json();
      } catch (fetchError: any) {
        console.warn('⚠️ CustomerService - Network/timeout error creating customer online:', fetchError?.message || fetchError);
        console.log('🔍 CustomerService - TIMEOUT RECOVERY: Checking if customer exists on server...');

        try {
          const existingOnServer = await OdooSyncService.searchCustomerInOdoo(
            serverAddress,
            session_id,
            hydratedCustomerData.name || '',
            hydratedCustomerData.phone,
            hydratedCustomerData.email,
          );

          if (existingOnServer) {
            console.log(`✅ CustomerService - TIMEOUT RECOVERY SUCCESS: Found existing Odoo ID: ${existingOnServer.id}`);
            data = { result: existingOnServer.id };
          } else {
            console.error('❌ CustomerService - TIMEOUT RECOVERY FAILED: Customer not found. Propagating error to trigger offline fallback.');
            throw fetchError;
          }
        } catch (recoveryError) {
          console.error('❌ CustomerService - Timeout recovery failed:', recoveryError);
          throw fetchError;
        }
      }

      console.log('📡 CustomerService - Server response received:', {
        hasError: !!data.error,
        hasResult: !!data.result,
        customerId: data.result,
      });

      if (data.error) {
        console.error('❌ CustomerService - Server error creating customer:', data.error);
        throw new Error(data.error.data?.message || 'Failed to create customer on server');
      }

      if (data.result) {
        console.log('✅ CustomerService - Customer created on server with ID:', data.result);

        const customerPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.partner',
            method: 'read',
            args: [data.result],
            kwargs: {
              fields: getOdooAPIFields(),
              context: {
                bin_size: true,
              },
            },
          },
          id: new Date().getTime(),
        };

        console.log('📡 CustomerService - Fetching customer details from server...');

        const customerResponse = await retryRequest(
          () => fetch(`${serverAddress}/web/dataset/call_kw/res.partner/read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Cookie': `session_id=${session_id}`,
            },
            body: JSON.stringify(customerPayload),
            credentials: 'include',
          }),
          {
            maxAttempts: 3,
            baseDelayMs: 500,
            timeoutMs: 20000,
          },
        );

        const customerResult = await customerResponse.json();

        console.log('📡 CustomerService - Customer details response:', {
          hasError: !!customerResult.error,
          hasResult: !!customerResult.result,
          resultLength: customerResult.result?.length,
        });

        if (customerResult.error) {
          console.error('❌ CustomerService - Error fetching customer details:', customerResult.error);
          throw new Error(customerResult.error.data?.message || 'Failed to fetch customer details from server');
        }
        if (customerResult.result && customerResult.result[0]) {
          const customer = customerResult.result[0];
          const createdCustomer = {
            ...customer,
            route_name: Array.isArray(customer.route_id) ? customer.route_id[1] : null,
            allowed_assortment_name: Array.isArray(customer.allowed_assortment_id) ? customer.allowed_assortment_id[1] : null,
            pricelist_name: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[1] : null,
            is_offline_created: false,
            sync_status: 'synced' as const,
          };

          console.log('✅ CustomerService - Customer created successfully on server:', {
            id: createdCustomer.id,
            name: createdCustomer.name,
            customer_code: createdCustomer.customer_code,
          });

          // Persist to local storage so the customer appears after modal close/reopen
          try {
            const localCustomersJson = await AsyncStorage.getItem('localCustomers');
            const localCustomers: Customer[] = localCustomersJson ? JSON.parse(localCustomersJson) : [];
            const alreadyExists = localCustomers.some(c => c.id === createdCustomer.id);
            if (!alreadyExists) {
              localCustomers.unshift(createdCustomer);
              await AsyncStorage.setItem('localCustomers', JSON.stringify(localCustomers));
              console.log('✅ CustomerService - Online customer saved to local storage');
            }
          } catch (saveError) {
            console.warn('⚠️ CustomerService - Could not persist customer to local storage:', saveError);
          }

          return createdCustomer;
        } else {
          console.error('❌ CustomerService - Invalid customer data received from server');
          throw new Error('Invalid customer data received from server');
        }
      } else {
        console.error('❌ CustomerService - No customer ID returned from server');
        throw new Error('No customer ID returned from server');
      }
    } catch (error) {
      console.error('❌ CustomerService - Error creating customer:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      const looksNetworkRelated = /network|fetch|timeout|offline|failed to fetch|request failed/i.test(errorMessage);

      if (looksNetworkRelated) {
        try {
          console.warn('⚠️ CustomerService - Falling back to offline queue after network-like failure');

          try {
            const { serverAddress, session_id } = await this.getSessionInfo();
            const existingOnServer = await OdooSyncService.searchCustomerInOdoo(
              serverAddress,
              session_id,
              hydratedCustomerData.name || '',
              hydratedCustomerData.phone,
              hydratedCustomerData.email,
            );

            if (existingOnServer) {
              console.log(
                `✅ CustomerService - Found customer on server after network failure (ID: ${existingOnServer.id}), skipping offline queue`,
              );

              const recoveredCustomer: Customer = {
                ...hydratedCustomerData,
                id: existingOnServer.id,
                name: existingOnServer.name || hydratedCustomerData.name,
                is_offline_created: false,
                sync_status: 'synced',
              };

              try {
                const localCustomersJson = await AsyncStorage.getItem('localCustomers');
                const localCustomers: Customer[] = localCustomersJson ? JSON.parse(localCustomersJson) : [];
                if (!localCustomers.some(c => c.id === recoveredCustomer.id)) {
                  localCustomers.unshift(recoveredCustomer);
                  await AsyncStorage.setItem('localCustomers', JSON.stringify(localCustomers));
                }
              } catch (saveError) {
                console.warn('⚠️ CustomerService - Could not persist recovered customer:', saveError);
              }

              if (pendingCustomerDraft && pendingCustomerDraft.tempId) {
                const pendingCustomers = await this.getPendingCustomers();
                const idx = pendingCustomers.findIndex(
                  c => c.client_id === pendingCustomerDraft!.client_id || c.tempId === pendingCustomerDraft!.tempId,
                );
                if (idx >= 0) {
                  pendingCustomers[idx] = {
                    ...pendingCustomers[idx],
                    status: 'synced',
                    odooId: existingOnServer.id,
                    synced_at: new Date().toISOString(),
                  };
                  await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
                }
              }

              return recoveredCustomer;
            }
          } catch (searchError) {
            console.warn('⚠️ CustomerService - Could not search Odoo before offline fallback:', searchError);
          }

          const pendingCustomers = await this.getPendingCustomers();
          const fallbackDraft = pendingCustomerDraft ?? {
            ...hydratedCustomerData,
            client_id: hydratedCustomerData.client_id || `c-${Date.now()}`,
            tempId: `temp_${Date.now()}`,
            status: 'pending' as const,
            createdAt: new Date().toISOString(),
            odooId: undefined,
            is_offline_created: true,
            sync_status: 'pending' as const,
            created_offline_at: new Date().toISOString(),
          };

          // DUPLICATE CHECK: Prevent re-queueing if already in pending queue
          const normalizedName = (hydratedCustomerData.name || '').trim().toLowerCase();
          const normalizedPhone = (hydratedCustomerData.phone || '').trim();
          const existingPendingDup = pendingCustomers.find(c => {
            const cName = (c.name || '').trim().toLowerCase();
            const cPhone = ((c as any).phone || '').trim();
            return cName === normalizedName &&
              normalizedPhone && cPhone && cPhone === normalizedPhone &&
              c.status !== 'synced';
          });

          if (existingPendingDup) {
            console.log(`🔄 CustomerService - DUPLICATE PREVENTED in fallback: Customer "${hydratedCustomerData.name}" already in pending queue`);
            return {
              ...hydratedCustomerData,
              id: Number((existingPendingDup.tempId || '').replace('temp_', '')) || Date.now(),
              is_offline_created: true,
              sync_status: 'pending' as const,
              created_offline_at: existingPendingDup.createdAt,
            };
          }

          const alreadyQueued = pendingCustomers.some(customer => {
            const queueId = customer.client_id || customer.tempId;
            const draftId = fallbackDraft.client_id || fallbackDraft.tempId;
            return queueId === draftId;
          });

          if (!alreadyQueued) {
            const fallbackCustomer: PendingCustomer = {
              ...fallbackDraft,
            };
            pendingCustomers.push(fallbackCustomer);
            await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
            await CustomerService.persistPendingCustomerQueueItem(fallbackCustomer);
          }

          return {
            ...hydratedCustomerData,
            id: Number((fallbackDraft.tempId || '').replace('temp_', '')) || Date.now(),
            is_offline_created: true,
            sync_status: 'pending' as const,
            created_offline_at: fallbackDraft.created_offline_at,
          };
        } catch (fallbackError) {
          console.error('❌ CustomerService - Offline fallback failed:', fallbackError);
        }
      }

      throw error;
    } finally {
      this.isCreatingCustomer = false;
      console.log('🔓 CustomerService - Customer creation lock released');
    }
  }

  async updateCustomer(customerId: number, customerData: Partial<Customer>): Promise<Customer | null> {
    console.log(`🏗️ CustomerService - Starting customer update process for ID ${customerId}...`);

    try {
      // 1. Update local data first to provide immediate UI feedback
      let updatedLocalCustomer: Customer | null = null;

      // Update localCustomers (synced or merged customers)
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      if (localCustomersJson) {
        const customers: Customer[] = JSON.parse(localCustomersJson);
        const index = customers.findIndex(c => c.id === customerId);
        if (index !== -1) {
          customers[index] = { ...customers[index], ...customerData };
          updatedLocalCustomer = customers[index];
          await AsyncStorage.setItem('localCustomers', JSON.stringify(customers));
          console.log(`✅ CustomerService - localCustomers updated for ID ${customerId}`);
        }
      }

      // Update pendingCustomers (offline-created customers)
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (pendingCustomersJson) {
        const pendingCustomers = JSON.parse(pendingCustomersJson);
        const pIndex = pendingCustomers.findIndex((c: any) => c.id === customerId || c.tempId === customerId);
        if (pIndex !== -1) {
          pendingCustomers[pIndex] = { ...pendingCustomers[pIndex], ...customerData };
          if (!updatedLocalCustomer) updatedLocalCustomer = pendingCustomers[pIndex];
          await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));
          console.log(`✅ CustomerService - pendingCustomers updated for ID ${customerId}`);
        }
      }

      if (!updatedLocalCustomer) {
        console.warn(`⚠️ CustomerService - Customer ${customerId} not found in local storage, but proceeding with server update if possible`);
      }

      // If it's a temp ID (> 10^9), we can't sync to Odoo yet because it doesn't exist there
      if (customerId > 1000000000) {
        console.log('📝 CustomerService - Offline-created customer updated locally, sync will happen during next global sync');
        return updatedLocalCustomer;
      }

      const isConnected = (await NetInfo.fetch()).isConnected;
      if (!isConnected) {
        console.log('📴 CustomerService - No internet connection, update stored locally');
        return updatedLocalCustomer;
      }

      // 2. Update on server
      const { serverAddress, session_id } = await this.getSessionInfo();
      const transformedData = transformPartialCustomerDataForOdoo(customerData);

      console.log('📡 CustomerService - Sending partial customer update to Odoo:', transformedData);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'write',
          args: [[customerId], transformedData],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      console.log('📡 CustomerService - Sending customer update request to server...');

      const response = await retryRequest(
        () => fetch(`${serverAddress}/web/dataset/call_kw/res.partner/write`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        }),
        {
          maxAttempts: 3,
          baseDelayMs: 500,
          timeoutMs: 20000,
        },
      );

      const data = await response.json();

      if (data.error) {
        console.error('❌ CustomerService - Server error updating customer:', data.error);
        throw new Error(data.error.data?.message || 'Failed to update customer on server');
      }

      if (data.result) {
        console.log(`✅ CustomerService - Customer updated on server successfully for ID: ${customerId}`);
        return updatedLocalCustomer;
      } else {
        console.error('❌ CustomerService - Server returned false for update');
        throw new Error('Failed to update customer on server');
      }
    } catch (error) {
      console.error('❌ CustomerService - Error updating customer:', error);
      throw error;
    }
  }

  private async syncCustomerToServer(pendingCustomer: PendingCustomer): Promise<Customer | null> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      const hydratedPendingCustomer = await this.hydrateCustomerPhotoData(pendingCustomer as Record<string, any>);
      const validation = validateOdooCompatibility(hydratedPendingCustomer);
      if (!validation.isValid) {
        console.error('❌ CustomerService - Pending customer data validation failed:', validation.errors);
        throw new Error(`Pending customer data validation failed: ${validation.errors.join(', ')}`);
      }

      logCustomerDataDebug(hydratedPendingCustomer, 'sync');
      const customerData = transformCustomerDataForOdoo(hydratedPendingCustomer);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'create',
          args: [customerData],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const response = await retryRequest(
        () => fetch(`${serverAddress}/web/dataset/call_kw/res.partner/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        }),
        {
          maxAttempts: 3,
          baseDelayMs: 500,
          timeoutMs: 20000,
        },
      );

      const data = await response.json();
      if (data.error) {
        throw new Error(data.error.data.message || 'Failed to sync customer');
      }

      if (data.result) {
        const customerPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.partner',
            method: 'read',
            args: [data.result],
            kwargs: {
              fields: getOdooAPIFields(),
              context: {
                bin_size: true,
              },
            },
          },
          id: new Date().getTime(),
        };

        const customerResponse = await retryRequest(
          () => fetch(`${serverAddress}/web/dataset/call_kw/res.partner/read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Cookie': `session_id=${session_id}`,
            },
            body: JSON.stringify(customerPayload),
            credentials: 'include',
          }),
          {
            maxAttempts: 3,
            baseDelayMs: 500,
            timeoutMs: 20000,
          },
        );

        const customerResult = await customerResponse.json();
        if (customerResult.result && customerResult.result[0]) {
          const customer = customerResult.result[0];
          return {
            ...customer,
            route_name: Array.isArray(customer.route_id) ? customer.route_id[1] : null,
            allowed_assortment_name: Array.isArray(customer.allowed_assortment_id) ? customer.allowed_assortment_id[1] : null,
            pricelist_name: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[1] : null,
            is_offline_created: true,
            sync_status: 'synced',
            created_offline_at: pendingCustomer.created_offline_at,
          };
        }
      }
    } catch (error) {
      console.error('Error syncing customer to server:', error);
      throw error;
    }
    return null;
  }

  private async getPendingCustomers(): Promise<PendingCustomer[]> {
    return CustomerService.loadPendingCustomerQueueItems();
  }

  async syncPendingCustomers(): Promise<void> {
    console.log('⚠️ CustomerService.syncPendingCustomers() DISABLED - sync handled by OdooSyncService');
    return;

    /* ORIGINAL CODE DISABLED TO PREVENT DUPLICATE CUSTOMERS
    // Prevent multiple simultaneous sync operations
    if (this.isSyncing) {
      console.log('🚫 CustomerService - Sync already in progress, skipping duplicate sync request');
      return;
    }

    this.isSyncing = true;
    console.log('🔒 CustomerService - Sync operation locked');

    try {
      const pendingCustomers = await this.getPendingCustomers();
      if (pendingCustomers.length === 0) {
        console.log('✅ No pending customers to sync');
        return;
      }

      const isConnected = (await NetInfo.fetch()).isConnected;
      if (!isConnected) {
        console.log('❌ No internet connection, skipping sync');
        return;
      }

    const updatedPendingCustomers = [...pendingCustomers];

    for (let i = 0; i < pendingCustomers.length; i++) {
      const customer = pendingCustomers[i];
      if (customer.status === 'pending') {
        try {
          // Update status to syncing
          updatedPendingCustomers[i] = { ...customer, status: 'syncing', last_sync_attempt: new Date().toISOString() };
          await AsyncStorage.setItem('pendingCustomers', JSON.stringify(updatedPendingCustomers));

          // Sync to server directly (not through createCustomer to avoid recursion)
          const syncedCustomer = await this.syncCustomerToServer(customer);
          
          if (syncedCustomer) {
            // Remove synced customer from pending list
            updatedPendingCustomers.splice(i, 1);
            i--;
          } else {
            throw new Error('Failed to sync customer to server');
          }
        } catch (error: any) {
          updatedPendingCustomers[i] = {
            ...customer,
            status: 'error',
            error: (error as Error)?.message || 'Unknown error occurred',
            last_sync_attempt: new Date().toISOString(),
          };
        }
      }
    }

    await AsyncStorage.setItem('pendingCustomers', JSON.stringify(updatedPendingCustomers));
    } finally {
      this.isSyncing = false;
      console.log('🔓 CustomerService - Sync operation lock released');
    }
    */ // END OF DISABLED CODE
  }

  async syncWithServer(routeId?: number): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
    console.log('⚠️ CustomerService.syncWithServer() - customer sync DISABLED, only fetching customers');

    try {
      const isConnected = (await NetInfo.fetch()).isConnected;
      if (!isConnected) {
        console.log('❌ No internet connection, returning local data');
        return this.loadLocalData();
      }

      console.log('🔄 Starting customer fetch (sync disabled)...');
      const localData = await this.loadLocalData();

      console.log(`📥 Fetching customers from server${routeId ? ` (route ${routeId})` : ''}...`);
      const serverCustomers = await this.fetchCustomers(routeId);

      console.log('🔄 Merging server customers with local offline-created customers...');
      const unsyncedCustomerIds = await this.getCustomerIdsWithUnsyncedOrders();

      const mergedCustomers = this.mergeCustomersPreservingOffline(
        localData.customers,
        serverCustomers,
        unsyncedCustomerIds
      );

      if (mergedCustomers.length > 0) {
        await this.saveLocalData(mergedCustomers);
        console.log(`✅ Saved ${mergedCustomers.length} merged customers locally (${serverCustomers.length} from server, ${localData.customers.length} local)`);
      }

      const pendingCustomers = await this.getPendingCustomers();
      console.log(`📋 Returning ${mergedCustomers.length} customers and ${pendingCustomers.length} pending customers`);

      return { customers: mergedCustomers, pendingCustomers };
    } catch (error) {
      console.error('Error syncing with server:', error);
      return this.loadLocalData();
    }
  }

  private mergeCustomersPreservingOffline(
    localCustomers: Customer[],
    serverCustomers: Customer[],
    unsyncedCustomerIds: Set<number>
  ): Customer[] {
    console.log('🔄 Merging customers to preserve offline-created ones and local outstanding changes...');
    console.log(`📋 Customers with unsynced orders: ${Array.from(unsyncedCustomerIds).join(', ')}`);

    const serverCustomerIds = new Set(serverCustomers.map(c => c.id));
    const localCustomerMap = new Map(localCustomers.map(c => [c.id, c]));
    const offlineCustomersToKeep = localCustomers.filter(customer =>
      customer.is_offline_created &&
      customer.sync_status !== 'synced' &&
      !serverCustomerIds.has(customer.id)
    );

    console.log(`📋 Preserving ${offlineCustomersToKeep.length} offline-created customers:`,
      offlineCustomersToKeep.map(c => `${c.name} (ID: ${c.id})`)
    );

    const mergedServerCustomers = serverCustomers.map(serverCustomer => {
      const localCustomer = localCustomerMap.get(serverCustomer.id);

      if (localCustomer && unsyncedCustomerIds.has(serverCustomer.id)) {
        const localOutstanding = localCustomer.total_due || 0;
        const serverOutstanding = serverCustomer.total_due || 0;
        const outstandingDiff = localOutstanding - serverOutstanding;

        const localUnpaidCount = localCustomer.unpaid_invoices_count || 0;
        const serverUnpaidCount = serverCustomer.unpaid_invoices_count || 0;
        const unpaidCountDiff = localUnpaidCount - serverUnpaidCount;

        console.log(`💰 Customer ${serverCustomer.name} (ID: ${serverCustomer.id}) HAS UNSYNCED ORDERS - preserving local values:`, {
          outstandingDiff,
          unpaidCountDiff,
          localOutstanding,
          serverOutstanding,
          localUnpaidCount,
          serverUnpaidCount,
          willPreserve: true,
        });

        return {
          ...serverCustomer,
          total_due: Math.max(localOutstanding, serverOutstanding),
          unpaid_invoices_count: Math.max(localUnpaidCount, serverUnpaidCount),
        };
      } else if (localCustomer && !unsyncedCustomerIds.has(serverCustomer.id)) {
        const localOutstanding = localCustomer.total_due || 0;
        const serverOutstanding = serverCustomer.total_due || 0;
        const localUnpaidCount = localCustomer.unpaid_invoices_count || 0;
        const serverUnpaidCount = serverCustomer.unpaid_invoices_count || 0;

        if (localOutstanding !== serverOutstanding || localUnpaidCount !== serverUnpaidCount) {
          console.log(`✅ Updating ${serverCustomer.name} (ID: ${serverCustomer.id}) with server values (no unsynced orders):`, {
            outstanding: `${localOutstanding} → ${serverOutstanding}`,
            unpaidCount: `${localUnpaidCount} → ${serverUnpaidCount}`,
          });
        }
      }

      return serverCustomer;
    });

    const mergedCustomers = [...mergedServerCustomers, ...offlineCustomersToKeep];
    mergedCustomers.sort((a, b) => a.name.localeCompare(b.name));

    console.log(`✅ Merged result: ${serverCustomers.length} server + ${offlineCustomersToKeep.length} offline = ${mergedCustomers.length} total customers`);

    return mergedCustomers;
  }

  private async getCustomerIdsWithUnsyncedOrders(): Promise<Set<number>> {
    try {
      const database = (await import('../database')).default;
      const Order = (await import('../database/models/Order')).default;
      const { Q } = await import('@nozbe/watermelondb');

      // Include orders that are either unsynced OR were recently updated (within 30 min).
      // This prevents Odoo's delayed outstanding computation from wiping local values
      // immediately after sync — Odoo can take several minutes to reflect new outstanding.
      const thirtyMinutesAgo = Date.now() - 30 * 60 * 1000;

      const relevantOrders = await database
        .get('orders')
        .query(
          Q.where('partner_id', Q.notEq(null)),
          Q.or(
            Q.where('is_synced', false),
            Q.where('updated_at', Q.gte(thirtyMinutesAgo))
          )
        )
        .fetch();

      const customerIds = new Set<number>(
        relevantOrders
          .map(order => (order as any).partnerId)
          .filter((id): id is number => id !== null && id !== undefined)
      );

      console.log(`📋 Found ${customerIds.size} customers with unsynced or recently-updated orders:`, Array.from(customerIds));
      return customerIds;
    } catch (error) {
      console.error('❌ Error getting customer IDs with unsynced orders:', error);
      return new Set<number>();
    }
  }

  async initialize(): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
    const localData = await this.loadLocalData();

    // Get session route ID to filter customers by route
    AsyncStorage.getItem('session_route_id').then(sessionRouteId => {
      const routeId = sessionRouteId ? parseInt(sessionRouteId, 10) : undefined;
      return this.syncWithServer(routeId);
    }).then(({ customers }) => {
      if (customers.length > 0) {
        this.saveLocalData(customers);
      }
    }).catch(error => {
      console.error('Background sync with server failed:', error);
    });

    return localData;
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    if (!this.lastSyncTimestamp) {
      this.lastSyncTimestamp = await AsyncStorage.getItem('lastCustomerSync');
    }
    return this.lastSyncTimestamp;
  }

  async checkCustomersWithOutstanding(): Promise<{ hasOutstanding: boolean; outstandingCustomers: Customer[] }> {
    try {
      console.log('🔍 Checking for customers with outstanding amounts for session route...');
      const sessionRouteId = await AsyncStorage.getItem('session_route_id');
      if (!sessionRouteId) {
        console.log('⚠️ No session route ID found. Session not assigned to a specific route.');
        return {
          hasOutstanding: false,
          outstandingCustomers: [],
        };
      }

      const routeId = parseInt(sessionRouteId, 10);
      console.log(`📍 Checking customers for route ID: ${routeId}`);
      const { customers } = await this.loadLocalData();
      const netInfo = await NetInfo.fetch();
      let allCustomers = customers;

      if (netInfo.isConnected) {
        try {
          // Fetch only customers for this route
          allCustomers = await this.fetchCustomers(routeId);
        } catch (error) {
          console.warn('Failed to fetch fresh customer data, using local data:', error);
        }
      }

      const routeCustomersWithOutstanding = allCustomers.filter(customer => {
        const customerRouteId = Array.isArray(customer.route_id)
          ? customer.route_id[0]
          : customer.route_id;
        return customerRouteId === routeId &&
          customer.total_due &&
          customer.total_due > 0;
      });

      console.log(`📊 Found ${routeCustomersWithOutstanding.length} customers in route ${routeId} with outstanding amounts`);

      if (routeCustomersWithOutstanding.length > 0) {
        console.log('Outstanding customers in route:', routeCustomersWithOutstanding.map(c => ({
          id: c.id,
          name: c.name,
          route_id: c.route_id,
          total_due: c.total_due,
        })));
      }

      return {
        hasOutstanding: routeCustomersWithOutstanding.length > 0,
        outstandingCustomers: routeCustomersWithOutstanding,
      };
    } catch (error) {
      console.error('Error checking customers with outstanding for session route:', error);
      return {
        hasOutstanding: false,
        outstandingCustomers: [],
      };
    }
  }
  async handleSyncedCustomers(): Promise<void> {
    try {
      console.log('🔄 CustomerService - Processing synced customers...');

      const pendingCustomers = await this.getPendingCustomers();
      const syncedCustomers = pendingCustomers.filter(c => c.status === 'synced');

      if (syncedCustomers.length === 0) {
        console.log('✅ CustomerService - No synced customers to process');
        return;
      }

      console.log(`🔄 CustomerService - Found ${syncedCustomers.length} synced customers to process`);
      const stillPendingCustomers = pendingCustomers.filter(c => c.status !== 'synced');
      await AsyncStorage.setItem('pendingCustomers', JSON.stringify(stillPendingCustomers));

      console.log(`✅ CustomerService - Removed ${syncedCustomers.length} synced customers from pending list`);
      console.log(`📊 CustomerService - ${stillPendingCustomers.length} customers still pending sync`);

      if ((await NetInfo.fetch()).isConnected) {
        console.log('🔄 CustomerService - Refreshing customer data from server...');
        const sessionRouteId = await AsyncStorage.getItem('session_route_id');
        const routeId = sessionRouteId ? parseInt(sessionRouteId, 10) : undefined;
        const freshCustomers = await this.fetchCustomers(routeId);
        if (freshCustomers.length > 0) {
          await this.saveLocalData(freshCustomers);
          console.log('✅ CustomerService - Customer data refreshed successfully');
        }
      }

    } catch (error) {
      console.error('❌ CustomerService - Error handling synced customers:', error);
    }
  }

  async cleanupSyncedCustomers(): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
    await this.handleSyncedCustomers();
    return this.loadLocalData();
  }

  async checkAndRepairLocalData(): Promise<void> {
    try {
      console.log('🔧 CustomerService - Checking local data integrity...');

      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');

      if (localCustomersJson && localCustomersJson.length > 2000000) {
        console.warn('⚠️ CustomerService - Local customers data too large, clearing');
        await AsyncStorage.removeItem('localCustomers');
      }

      if (pendingCustomersJson && pendingCustomersJson.length > 1000000) {
        console.warn('⚠️ CustomerService - Pending customers data too large, clearing');
        await AsyncStorage.removeItem('pendingCustomers');
      }

      console.log('✅ CustomerService - Data integrity check completed');
    } catch (error) {
      console.error('❌ CustomerService - Error during data integrity check:', error);
      await this.clearAllLocalData();
    }
  }

  async updateCustomerOutstanding(
    customerId: number,
    amountChange: number,
  ): Promise<void> {
    try {
      console.log(
        `💰 Updating customer ${customerId} outstanding by ${amountChange > 0 ? '+' : ''}${amountChange}`,
      );
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      if (localCustomersJson) {
        const customers: Customer[] = JSON.parse(localCustomersJson);
        const customerIndex = customers.findIndex(c => c.id === customerId);

        if (customerIndex !== -1) {
          const customer = customers[customerIndex];
          const currentOutstanding = customer.total_due || 0;
          const newOutstanding = Math.max(0, currentOutstanding + amountChange);
          const currentUnpaidCount = customer.unpaid_invoices_count || 0;
          const newUnpaidCount = amountChange > 0 ? currentUnpaidCount + 1 : currentUnpaidCount;

          customers[customerIndex] = {
            ...customer,
            total_due: newOutstanding,
            unpaid_invoices_count: newUnpaidCount,
          };

          await AsyncStorage.setItem('localCustomers', JSON.stringify(customers));

          console.log(
            `✅ Customer ${customerId} outstanding updated: ${currentOutstanding} → ${newOutstanding}, unpaid orders: ${currentUnpaidCount} → ${newUnpaidCount}`,
          );
        } else {
          console.warn(`⚠️ Customer ${customerId} not found in local storage`);
        }
      }
    } catch (error) {
      console.error('❌ Error updating customer outstanding:', error);
      throw error;
    }
  }

  async getCustomerOutstanding(customerId: number): Promise<number> {
    try {
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      if (localCustomersJson) {
        const customers: Customer[] = JSON.parse(localCustomersJson);
        const customer = customers.find(c => c.id === customerId);
        return customer?.total_due || 0;
      }
      return 0;
    } catch (error) {
      console.error('❌ Error getting customer outstanding:', error);
      return 0;
    }
  }

  async syncCustomerOutstandingBalances(): Promise<void> {
    try {
      console.log('💰 Syncing customer outstanding balances from server...');

      const { serverAddress, session_id } = await this.getSessionInfo();
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'search_read',
          args: [
            [['customer_rank', '>', 0]],
            ['id', 'name', 'credit', 'total_due'],
          ],
          kwargs: { limit: 10000 },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/res.partner/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      const data = await response.json();

      if (data.error) {
        throw new Error('Failed to fetch customer outstanding balances');
      }

      const serverCustomers = data.result || [];
      console.log(`📊 Fetched outstanding balances for ${serverCustomers.length} customers`);

      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      if (localCustomersJson) {
        const localCustomers: Customer[] = JSON.parse(localCustomersJson);
        const balanceMap = new Map<number, number>();
        serverCustomers.forEach((sc: any) => {
          balanceMap.set(sc.id, sc.total_due || sc.credit || 0);
        });

        let updatedCount = 0;
        const updatedCustomers = localCustomers.map(customer => {
          const serverBalance = balanceMap.get(customer.id);
          if (serverBalance !== undefined && serverBalance !== customer.total_due) {
            updatedCount++;
            return { ...customer, total_due: serverBalance };
          }
          return customer;
        });

        if (updatedCount > 0) {
          await AsyncStorage.setItem('localCustomers', JSON.stringify(updatedCustomers));
          console.log(`✅ Updated ${updatedCount} customer outstanding balances from server`);
        } else {
          console.log('✅ All customer balances are up to date');
        }
      }
    } catch (error) {
      console.error('❌ Error syncing customer outstanding balances:', error);
      throw error;
    }
  }

  async getCustomersTagId(): Promise<number | null> {
    try {
      const cachedId = await AsyncStorage.getItem('customers_tag_id');
      if (cachedId) return parseInt(cachedId, 10);

      const isConnected = (await NetInfo.fetch()).isConnected;
      if (!isConnected) return null;

      const { serverAddress, session_id } = await this.getSessionInfo();
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner.category',
          method: 'search_read',
          args: [[['name', '=', 'Customers']]],
          kwargs: {
            fields: ['id'],
            limit: 1,
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner.category/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (data.result && data.result[0]) {
        const id = data.result[0].id;
        await AsyncStorage.setItem('customers_tag_id', id.toString());
        console.log(`✅ CustomerService - Found and cached Customers tag ID: ${id}`);
        return id;
      }

      // Try singular if plural fails
      payload.params.args = [[['name', '=', 'Customer']]];
      const response2 = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner.category/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
      });
      const data2 = await response2.json();
      if (data2.result && data2.result[0]) {
        const id = data2.result[0].id;
        await AsyncStorage.setItem('customers_tag_id', id.toString());
        console.log(`✅ CustomerService - Found and cached Customer tag ID: ${id}`);
        return id;
      }

    } catch (error) {
      console.warn('⚠️ CustomerService - Failed to fetch Customers tag ID:', error);
    }
    return null;
  }

  async syncTags(): Promise<void> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner.category',
          method: 'search_read',
          args: [[]],
          kwargs: {
            fields: ['id', 'name'],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner.category/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`HTTP Error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      if (data.error) {
        console.error('❌ Odoo Error syncing tags:', data.error);
        return;
      }

      if (data.result) {
        await AsyncStorage.setItem('customer_tags', JSON.stringify(data.result));
        console.log(`✅ CustomerService - Synced ${data.result.length} tags from Odoo`);
      } else {
        console.warn('⚠️ CustomerService - No result field in Odoo tag sync response:', data);
      }
    } catch (error) {
      console.error('❌ CustomerService - Error syncing tags:', error);
    }
  }

  async getTagMap(): Promise<{ [id: number]: string }> {
    try {
      const tagsJson = await AsyncStorage.getItem('customer_tags');
      if (!tagsJson) return {};
      const tags = JSON.parse(tagsJson);
      const map: { [id: number]: string } = {};
      tags.forEach((t: any) => {
        map[t.id] = t.name;
      });
      return map;
    } catch (error) {
      console.error('❌ CustomerService - Error getting tag map:', error);
      return {};
    }
  }

  /**
   * Robustly checks if a customer has the "Hotels" tag.
   * Handles both immediate Odoo payloads (arrays) and local DB storage (JSON strings).
   */
  async isHotel(customer: any): Promise<boolean> {
    try {
      if (!customer || !customer.category_id) return false;

      let tags: any[] = [];
      if (typeof customer.category_id === 'string') {
        try {
          tags = JSON.parse(customer.category_id);
        } catch (e) {
          console.warn('⚠️ CustomerService - Failed to parse category_id string:', customer.category_id);
          return false;
        }
      } else if (Array.isArray(customer.category_id)) {
        tags = customer.category_id;
      }

      if (!Array.isArray(tags)) return false;

      // 1. Check if name is already present in the tag object (Odoo sometimes returns [[id, name], ...])
      const hasHotelName = tags.some(tag => {
        const tagName = Array.isArray(tag) ? tag[1] : (typeof tag === 'object' ? tag.name : null);
        return tagName?.toLowerCase().includes('hotel');
      });
      if (hasHotelName) return true;

      // 2. Fallback to tagMap lookup
      const tagMap = await this.getTagMap();
      return tags.some(tag => {
        const tagId = Array.isArray(tag) ? tag[0] : (typeof tag === 'object' ? tag.id : tag);
        const nameFromMap = tagMap[tagId];
        return nameFromMap?.toLowerCase().includes('hotel');
      });

    } catch (error) {
      console.error('❌ CustomerService - Error checking isHotel:', error);
      return false;
    }
  }
}

export default CustomerService.getInstance();

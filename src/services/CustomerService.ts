import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {
  transformCustomerDataForOdoo,
  validateOdooCompatibility,
  logCustomerDataDebug,
  getOdooAPIFields,
} from '../utils/CustomerFieldsCompatibility';

export interface Customer {
  id: number;
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  mobile?: string; // Second phone number
  email?: string;
  credit?: number;
  total_due?: number;
  unpaid_invoices_count?: number;
  customer_rank: number;
  is_company?: boolean; // Individual or Company selection
  route_id?: number | [number, string];
  route_name?: string;
  allowed_assortment_id?: number | [number, string];
  allowed_assortment_name?: string;
  property_product_pricelist?: number;
  pricelist_name?: string;
  // Custom fields from pos_app_config addon
  customer_code?: string;
  address_code?: string;
  street_custom?: string;
  village_name?: string;
  city_custom?: string;
  google_location?: string;
  shop_front_photo?: string;
  shop_front_photo_filename?: string;
  discount_precentage?: number;
  // Fields for offline customer management
  is_offline_created?: boolean;
  sync_status?: 'synced' | 'pending' | 'syncing' | 'error';
  created_offline_at?: string;
  last_sync_attempt?: string;
  // Not visit reason fields
  not_visit_reason?: string;
  not_visit_reason_details?: string;
}

interface PendingCustomer extends Omit<Customer, 'id'> {
  tempId: string;
  status: 'pending' | 'syncing' | 'error' | 'synced';
  error?: string;
  createdAt: string;
  odooId?: number; // Add this field to track Odoo ID
}

class CustomerService {
  private static instance: CustomerService;
  private lastSyncTimestamp: string | null = null;
  private isCreatingCustomer: boolean = false; // Service-level lock
  private isSyncing: boolean = false; // Sync operation lock

  private constructor() {}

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
      
      // First try to load customer data
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      
      // Check if data is corrupted or too large
      if (localCustomersJson && localCustomersJson.length > 2000000) { // 2MB limit
        console.warn('⚠️ CustomerService - Local customer data is too large, clearing it');
        await AsyncStorage.removeItem('localCustomers');
        return { customers: [], pendingCustomers: [] };
      }
      
      let customers: Customer[] = [];
      let pendingCustomers: PendingCustomer[] = [];
      
      // Parse customers data safely
      if (localCustomersJson) {
        try {
          customers = JSON.parse(localCustomersJson);
          // Remove large photo data to prevent CursorWindow errors
          customers = customers.map(customer => ({
            ...customer,
            shop_front_photo: customer.shop_front_photo ? 'STORED_SEPARATELY' : undefined,
          }));
        } catch (parseError) {
          console.error('❌ CustomerService - Error parsing local customers, clearing data:', parseError);
          await AsyncStorage.removeItem('localCustomers');
          customers = [];
        }
      }
      
      // Parse pending customers data safely
      if (pendingCustomersJson) {
        try {
          pendingCustomers = JSON.parse(pendingCustomersJson);
          // Remove large photo data to prevent CursorWindow errors
          pendingCustomers = pendingCustomers.map(customer => ({
            ...customer,
            shop_front_photo: customer.shop_front_photo ? 'STORED_SEPARATELY' : undefined,
          }));
        } catch (parseError) {
          console.error('❌ CustomerService - Error parsing pending customers, clearing data:', parseError);
          await AsyncStorage.removeItem('pendingCustomers');
          pendingCustomers = [];
        }
      }
      
      console.log(`📋 Loaded local data: ${customers.length} local customers, ${pendingCustomers.length} pending customers`);
      
      // Filter out any synced customers from pending list that might not have been cleaned up
      const activePendingCustomers = pendingCustomers.filter(pc => pc.status !== 'synced');
      
      if (activePendingCustomers.length !== pendingCustomers.length) {
        const cleanedCount = pendingCustomers.length - activePendingCustomers.length;
        console.log(`🧹 Filtered out ${cleanedCount} already-synced customers from pending list`);
        // Save the cleaned list back to storage
        await AsyncStorage.setItem('pendingCustomers', JSON.stringify(activePendingCustomers));
      }
      
      console.log(`✅ CustomerService - Final result: ${customers.length} customers and ${activePendingCustomers.length} pending customers`);
      return {
        customers,
        pendingCustomers: activePendingCustomers,
      };
    } catch (error) {
      console.error('❌ CustomerService - Error loading local customer data:', error);
      
      // If there's a critical error, clear all customer data and start fresh
      if (error instanceof Error && error.message.includes('Row too big')) {
        console.warn('⚠️ CustomerService - CursorWindow error detected, clearing all local customer data');
        await this.clearAllLocalData();
      }
      
      return { customers: [], pendingCustomers: [] };
    }
  }

  private async saveLocalData(customers: Customer[]): Promise<void> {
    try {
      // Remove photo data before saving to prevent size issues
      const customersToSave = customers.map(customer => ({
        ...customer,
        shop_front_photo: customer.shop_front_photo ? 'STORED_SEPARATELY' : undefined,
      }));
      
      await AsyncStorage.setItem('localCustomers', JSON.stringify(customersToSave));
      this.lastSyncTimestamp = new Date().toISOString();
      await AsyncStorage.setItem('lastCustomerSync', this.lastSyncTimestamp);
    } catch (error) {
      console.error('Error saving local customer data:', error);
    }
  }

  /**
   * Clear all local customer data - used for recovery from storage errors
   */
  private async clearAllLocalData(): Promise<void> {
    try {
      console.log('🧹 CustomerService - Clearing all local customer data');
      await AsyncStorage.multiRemove([
        'localCustomers',
        'pendingCustomers',
        'lastCustomerSync',
      ]);
      console.log('✅ CustomerService - Local customer data cleared');
    } catch (error) {
      console.error('❌ CustomerService - Error clearing local data:', error);
    }
  }

  async fetchCustomers(routeId?: number): Promise<Customer[]> {
    const { serverAddress, session_id } = await this.getSessionInfo();

    // Build domain with route filter if provided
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

    // Process route_id, allowed_assortment_id, and property_product_pricelist fields to extract names
    return customers.map((customer: any) => ({
      ...customer,
      route_name: Array.isArray(customer.route_id) ? customer.route_id[1] : null,
      allowed_assortment_name: Array.isArray(customer.allowed_assortment_id) ? customer.allowed_assortment_id[1] : null,
      pricelist_name: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[1] : null,
      property_product_pricelist: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[0] : customer.property_product_pricelist,
      // Mark server customers as synced (not offline created)
      is_offline_created: false,
      sync_status: 'synced',
    }));
  }

  async createCustomer(customerData: Omit<Customer, 'id'>): Promise<Customer | null> {
    // Service-level protection against multiple simultaneous customer creation
    if (this.isCreatingCustomer) {
      console.log('🚫 CustomerService - Already creating customer, ignoring duplicate request');
      return null;
    }

    this.isCreatingCustomer = true;
    console.log('🔒 CustomerService - Customer creation locked');

    try {
      // Validate customer data compatibility with pos_app_config addon
      const validation = validateOdooCompatibility(customerData);
      if (!validation.isValid) {
        console.error('❌ CustomerService - Customer data validation failed:', validation.errors);
        throw new Error(`Customer data validation failed: ${validation.errors.join(', ')}`);
      }

      // Log customer data for debugging
      logCustomerDataDebug(customerData, 'create');

      const isConnected = (await NetInfo.fetch()).isConnected;

      if (!isConnected) {
        console.log('📴 CustomerService - No internet connection, creating customer offline');

        // Store customer locally with a temporary ID and mark as offline created
        const currentTime = new Date().toISOString();
        const pendingCustomer: PendingCustomer = {
          ...customerData,
          tempId: `temp_${Date.now()}`,
          status: 'pending',
          createdAt: currentTime,
          odooId: undefined, // Initialize as undefined, will be set when synced
          // Add offline creation fields
          is_offline_created: true,
          sync_status: 'pending',
          created_offline_at: currentTime,
        };

        const pendingCustomers = await this.getPendingCustomers();
        pendingCustomers.push(pendingCustomer);
        await AsyncStorage.setItem('pendingCustomers', JSON.stringify(pendingCustomers));

        const offlineCustomer = {
          ...customerData,
          id: parseInt(pendingCustomer.tempId.replace('temp_', ''), 10),
          is_offline_created: true,
          sync_status: 'pending' as const,
          created_offline_at: currentTime,
        };

        console.log('✅ CustomerService - Customer created offline successfully:', {
          id: offlineCustomer.id,
          name: offlineCustomer.name,
          route_id: offlineCustomer.route_id,
          tempId: pendingCustomer.tempId,
        });

        return offlineCustomer;
      }

      // If online, create customer on server
      console.log('🌐 CustomerService - Internet connected, creating customer on server');

      const { serverAddress, session_id } = await this.getSessionInfo();

      // Transform customer data for Odoo compatibility
      const transformedData = transformCustomerDataForOdoo(customerData);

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

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();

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

        // Fetch the created customer details with all custom fields
        const customerPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.partner',
            method: 'read',
            args: [data.result],
            kwargs: {
              fields: getOdooAPIFields(),
            },
          },
          id: new Date().getTime(),
        };

        console.log('📡 CustomerService - Fetching customer details from server...');

        const customerResponse = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(customerPayload),
          credentials: 'include',
        });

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
            // Mark as synced for online created customers
            is_offline_created: false,
            sync_status: 'synced' as const,
          };

          console.log('✅ CustomerService - Customer created successfully on server:', {
            id: createdCustomer.id,
            name: createdCustomer.name,
            customer_code: createdCustomer.customer_code,
          });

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
      throw error;
    } finally {
      this.isCreatingCustomer = false;
      console.log('🔓 CustomerService - Customer creation lock released');
    }
  }

  private async syncCustomerToServer(pendingCustomer: PendingCustomer): Promise<Customer | null> {
    try {
      const { serverAddress, session_id } = await this.getSessionInfo();

      // Validate customer data compatibility with pos_app_config addon
      const validation = validateOdooCompatibility(pendingCustomer);
      if (!validation.isValid) {
        console.error('❌ CustomerService - Pending customer data validation failed:', validation.errors);
        throw new Error(`Pending customer data validation failed: ${validation.errors.join(', ')}`);
      }

      // Log customer data for debugging
      logCustomerDataDebug(pendingCustomer, 'sync');

      // Transform customer data for Odoo compatibility
      const customerData = transformCustomerDataForOdoo(pendingCustomer);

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

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      if (data.error) {
        throw new Error(data.error.data.message || 'Failed to sync customer');
      }

      if (data.result) {
        // Fetch the created customer details with all custom fields
        const customerPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.partner',
            method: 'read',
            args: [data.result],
            kwargs: {
              fields: getOdooAPIFields(),
            },
          },
          id: new Date().getTime(),
        };

        const customerResponse = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(customerPayload),
          credentials: 'include',
        });

        const customerResult = await customerResponse.json();
        if (customerResult.result && customerResult.result[0]) {
          const customer = customerResult.result[0];
          return {
            ...customer,
            route_name: Array.isArray(customer.route_id) ? customer.route_id[1] : null,
            allowed_assortment_name: Array.isArray(customer.allowed_assortment_id) ? customer.allowed_assortment_id[1] : null,
            pricelist_name: Array.isArray(customer.property_product_pricelist) ? customer.property_product_pricelist[1] : null,
            // Mark as originally offline created but now synced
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
    try {
      const pendingCustomers = await AsyncStorage.getItem('pendingCustomers');
      return pendingCustomers ? JSON.parse(pendingCustomers) : [];
    } catch (error) {
      console.error('Error getting pending customers:', error);
      return [];
    }
  }

  async syncPendingCustomers(): Promise<void> {
    // DISABLED: This was causing duplicate customer creation
    // Customer sync is now handled by OdooSyncService with proper duplicate prevention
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
    // DISABLED: Customer sync is now handled by OdooSyncService
    console.log('⚠️ CustomerService.syncWithServer() - customer sync DISABLED, only fetching customers');
    
    try {
      const isConnected = (await NetInfo.fetch()).isConnected;
      if (!isConnected) {
        console.log('❌ No internet connection, returning local data');
        return this.loadLocalData();
      }

      console.log('🔄 Starting customer fetch (sync disabled)...');
      // DISABLED: Customer sync handled by OdooSyncService
      // await this.syncPendingCustomers();

      // Load existing local data first to preserve unsynced customers
      const localData = await this.loadLocalData();

      // Then fetch all customers from server
      console.log(`📥 Fetching customers from server${routeId ? ` (route ${routeId})` : ''}...`);
      const serverCustomers = await this.fetchCustomers(routeId);
      
      // 🔄 CRITICAL FIX: Merge server customers with local offline-created customers
      console.log('🔄 Merging server customers with local offline-created customers...');
      
      // Get list of customer IDs with unsynced orders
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

  // 🆕 NEW: Merge server customers with local offline customers to prevent data loss
  private mergeCustomersPreservingOffline(
    localCustomers: Customer[], 
    serverCustomers: Customer[],
    unsyncedCustomerIds: Set<number>
  ): Customer[] {
    console.log('🔄 Merging customers to preserve offline-created ones and local outstanding changes...');
    console.log(`📋 Customers with unsynced orders: ${Array.from(unsyncedCustomerIds).join(', ')}`);
    
    // Create maps for quick lookup
    const serverCustomerIds = new Set(serverCustomers.map(c => c.id));
    const localCustomerMap = new Map(localCustomers.map(c => [c.id, c]));
    
    // Keep offline-created customers that haven't been synced yet
    const offlineCustomersToKeep = localCustomers.filter(customer => 
      customer.is_offline_created && 
      customer.sync_status !== 'synced' && 
      !serverCustomerIds.has(customer.id) // Make sure they're not already on server
    );

    console.log(`📋 Preserving ${offlineCustomersToKeep.length} offline-created customers:`, 
      offlineCustomersToKeep.map(c => `${c.name} (ID: ${c.id})`)
    );

    // 💰 CRITICAL: Preserve local outstanding changes ONLY for customers with unsynced orders
    const mergedServerCustomers = serverCustomers.map(serverCustomer => {
      const localCustomer = localCustomerMap.get(serverCustomer.id);
      
      if (localCustomer && unsyncedCustomerIds.has(serverCustomer.id)) {
        // This customer has unsynced orders - ALWAYS preserve local values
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
        
        // Always preserve local values when there are unsynced orders
        return {
          ...serverCustomer,
          total_due: Math.max(localOutstanding, serverOutstanding),
          unpaid_invoices_count: Math.max(localUnpaidCount, serverUnpaidCount),
        };
      } else if (localCustomer && !unsyncedCustomerIds.has(serverCustomer.id)) {
        // No unsynced orders - trust server values (payments may have been made)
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
      
      // Use server data as-is (either no local data, or no unsynced orders)
      return serverCustomer;
    });

    // Merge: server customers (with preserved local changes) + offline customers
    const mergedCustomers = [...mergedServerCustomers, ...offlineCustomersToKeep];
    
    // Sort by name for consistency
    mergedCustomers.sort((a, b) => a.name.localeCompare(b.name));
    
    console.log(`✅ Merged result: ${serverCustomers.length} server + ${offlineCustomersToKeep.length} offline = ${mergedCustomers.length} total customers`);
    
    return mergedCustomers;
  }

  // 🆕 Get customer IDs that have unsynced orders
  private async getCustomerIdsWithUnsyncedOrders(): Promise<Set<number>> {
    try {
      const database = (await import('../database')).default;
      const Order = (await import('../database/models/Order')).default;
      const {Q} = await import('@nozbe/watermelondb');
      
      // Query orders that are not synced and have a partner_id
      const unsyncedOrders = await database
        .get<Order>('orders')
        .query(
          Q.where('is_synced', false),
          Q.where('partner_id', Q.notEq(null))
        )
        .fetch();
      
      // Extract unique customer IDs
      const customerIds = new Set<number>(
        unsyncedOrders
          .map(order => order.partnerId)
          .filter((id): id is number => id !== null && id !== undefined)
      );
      
      console.log(`📋 Found ${customerIds.size} customers with unsynced orders:`, Array.from(customerIds));
      return customerIds;
    } catch (error) {
      console.error('❌ Error getting customer IDs with unsynced orders:', error);
      return new Set<number>();
    }
  }

  async initialize(): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
    // First load local data
    const localData = await this.loadLocalData();

    // Then try to sync with server in background (with customer integration)
    this.syncWithServer().then(({ customers }) => {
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

  // Check if any customers have outstanding amounts (for session route only)
  async checkCustomersWithOutstanding(): Promise<{ hasOutstanding: boolean; outstandingCustomers: Customer[] }> {
    try {
      console.log('🔍 Checking for customers with outstanding amounts for session route...');
      
      // Get the session route ID from AsyncStorage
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
      
      // Load local customers first
      const { customers } = await this.loadLocalData();
      
      // Check if network is available for fresh data
      const netInfo = await NetInfo.fetch();
      let allCustomers = customers;
      
      if (netInfo.isConnected) {
        try {
          // Try to fetch fresh customer data if online
          allCustomers = await this.fetchCustomers();
        } catch (error) {
          console.warn('Failed to fetch fresh customer data, using local data:', error);
          // Fall back to local data if fetch fails
        }
      }
      
      // Filter customers by session route and outstanding amounts
      const routeCustomersWithOutstanding = allCustomers.filter(customer => {
        // Check if customer belongs to the session route
        const customerRouteId = Array.isArray(customer.route_id)
          ? customer.route_id[0]
          : customer.route_id;

        // Customer must belong to session route AND have outstanding amount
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
      // Return false in case of error to not block session closing
      return {
        hasOutstanding: false,
        outstandingCustomers: [],
      };
    }
  }

  /**
   * Handle successfully synced customers by removing them from pending list
   * and refreshing the local customer data
   */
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
      
      // Remove synced customers from pending list
      const stillPendingCustomers = pendingCustomers.filter(c => c.status !== 'synced');
      await AsyncStorage.setItem('pendingCustomers', JSON.stringify(stillPendingCustomers));
      
      console.log(`✅ CustomerService - Removed ${syncedCustomers.length} synced customers from pending list`);
      console.log(`📊 CustomerService - ${stillPendingCustomers.length} customers still pending sync`);
      
      // Refresh local customer data to include the newly synced customers
      if ((await NetInfo.fetch()).isConnected) {
        console.log('🔄 CustomerService - Refreshing customer data from server...');
        const freshCustomers = await this.fetchCustomers();
        if (freshCustomers.length > 0) {
          await this.saveLocalData(freshCustomers);
          console.log('✅ CustomerService - Customer data refreshed successfully');
        }
      }
      
    } catch (error) {
      console.error('❌ CustomerService - Error handling synced customers:', error);
    }
  }

  /**
   * Clean up synced customers and refresh data
   * This should be called periodically or after sync operations
   */
  async cleanupSyncedCustomers(): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
    await this.handleSyncedCustomers();
    return this.loadLocalData();
  }

  /**
   * Check and repair corrupted local data
   */
  async checkAndRepairLocalData(): Promise<void> {
    try {
      console.log('🔧 CustomerService - Checking local data integrity...');
      
      // Check if storage has become corrupted
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      
      // Check data size and integrity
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

  /**
   * Update customer outstanding balance locally
   * Used when creating credit orders or payments
   */
  async updateCustomerOutstanding(
    customerId: number,
    amountChange: number,
  ): Promise<void> {
    try {
      console.log(
        `💰 Updating customer ${customerId} outstanding by ${amountChange > 0 ? '+' : ''}${amountChange}`,
      );

      // Update in AsyncStorage
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      if (localCustomersJson) {
        const customers: Customer[] = JSON.parse(localCustomersJson);
        const customerIndex = customers.findIndex(c => c.id === customerId);

        if (customerIndex !== -1) {
          const customer = customers[customerIndex];
          const currentOutstanding = customer.total_due || 0;
          const newOutstanding = Math.max(0, currentOutstanding + amountChange);
          
          // 📊 Increment unpaid invoices count when adding credit (new unpaid order)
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

  /**
   * Get customer outstanding balance from local storage
   */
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

  /**
   * Sync customer outstanding balances from server
   * Should be called during app sync to get latest balances
   */
  async syncCustomerOutstandingBalances(): Promise<void> {
    try {
      console.log('💰 Syncing customer outstanding balances from server...');

      const { serverAddress, session_id } = await this.getSessionInfo();

      // Fetch customers with outstanding balances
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

      // Update local customer data with server balances
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      if (localCustomersJson) {
        const localCustomers: Customer[] = JSON.parse(localCustomersJson);

        // Create a map of server balances for quick lookup
        const balanceMap = new Map<number, number>();
        serverCustomers.forEach((sc: any) => {
          balanceMap.set(sc.id, sc.total_due || sc.credit || 0);
        });

        // Update local customers with server balances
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
}

export default CustomerService.getInstance();

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

export interface Customer {
  id: number;
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  email?: string;
  credit?: number;
  total_due?: number;
  customer_rank: number;
  route_id?: number | [number, string];
  route_name?: string;
  allowed_assortment_id?: number | [number, string];
  allowed_assortment_name?: string;
  property_product_pricelist?: number;
  pricelist_name?: string;
  // Fields for offline customer management
  is_offline_created?: boolean;
  sync_status?: 'synced' | 'pending' | 'syncing' | 'error';
  created_offline_at?: string;
  last_sync_attempt?: string;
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
      const localCustomersJson = await AsyncStorage.getItem('localCustomers');
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      
      const localCustomers: Customer[] = localCustomersJson ? JSON.parse(localCustomersJson) : [];
      const pendingCustomers: PendingCustomer[] = pendingCustomersJson ? JSON.parse(pendingCustomersJson) : [];
      
      console.log(`📋 Loaded local data: ${localCustomers.length} local customers, ${pendingCustomers.length} pending customers`);
      
      // Filter out any synced customers from pending list that might not have been cleaned up
      const activePendingCustomers = pendingCustomers.filter(pc => pc.status !== 'synced');
      
      if (activePendingCustomers.length !== pendingCustomers.length) {
        const cleanedCount = pendingCustomers.length - activePendingCustomers.length;
        console.log(`🧹 Filtered out ${cleanedCount} already-synced customers from pending list`);
        // Save the cleaned list back to storage
        await AsyncStorage.setItem('pendingCustomers', JSON.stringify(activePendingCustomers));
      }
      
      return {
        customers: localCustomers,
        pendingCustomers: activePendingCustomers,
      };
    } catch (error) {
      console.error('Error loading local customer data:', error);
      return { customers: [], pendingCustomers: [] };
    }
  }

  private async saveLocalData(customers: Customer[]): Promise<void> {
    try {
      await AsyncStorage.setItem('localCustomers', JSON.stringify(customers));
      this.lastSyncTimestamp = new Date().toISOString();
      await AsyncStorage.setItem('lastCustomerSync', this.lastSyncTimestamp);
    } catch (error) {
      console.error('Error saving local customer data:', error);
    }
  }

  async fetchCustomers(): Promise<Customer[]> {
    const { serverAddress, session_id } = await this.getSessionInfo();

    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'res.partner',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: [
            'id',
            'name',
            'street',
            'street2',
            'city',
            'phone',
            'email',
            'credit',
            'total_due',
            'customer_rank',
            'route_id',
            'allowed_assortment_id',
            'property_product_pricelist',
          ],
          domain: [['customer_rank', '>', 0]],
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
          tempId: pendingCustomer.tempId,
        });

        return offlineCustomer;
      }

      // If online, create customer on server
      console.log('🌐 CustomerService - Internet connected, creating customer on server');
      
      const { serverAddress, session_id } = await this.getSessionInfo();

      // Filter customer data to only include fields that are valid for Odoo res.partner model
      const filteredCustomerData = {
        name: customerData.name,
        street: customerData.street,
        street2: customerData.street2,
        city: customerData.city,
        phone: customerData.phone,
        email: customerData.email,
        customer_rank: customerData.customer_rank,
        route_id: customerData.route_id,
        allowed_assortment_id: customerData.allowed_assortment_id,
        property_product_pricelist: customerData.property_product_pricelist,
      };

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'create',
          args: [filteredCustomerData],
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
        
        // Fetch the created customer details
        const customerPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.partner',
            method: 'read',
            args: [data.result],
            kwargs: {
              fields: ['id', 'name', 'street', 'street2', 'city', 'phone', 'email', 'credit', 'total_due', 'customer_rank', 'route_id', 'allowed_assortment_id'],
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
            // Mark as synced for online created customers
            is_offline_created: false,
            sync_status: 'synced' as const,
          };
          
          console.log('✅ CustomerService - Customer created successfully on server:', {
            id: createdCustomer.id,
            name: createdCustomer.name,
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

      // Remove temp fields that shouldn't be sent to server
      const customerData = {
        name: pendingCustomer.name,
        street: pendingCustomer.street,
        street2: pendingCustomer.street2,
        city: pendingCustomer.city,
        phone: pendingCustomer.phone,
        email: pendingCustomer.email,
        customer_rank: pendingCustomer.customer_rank,
        route_id: pendingCustomer.route_id,
        allowed_assortment_id: pendingCustomer.allowed_assortment_id,
        property_product_pricelist: pendingCustomer.property_product_pricelist,
      };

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
        // Fetch the created customer details
        const customerPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.partner',
            method: 'read',
            args: [data.result],
            kwargs: {
              fields: ['id', 'name', 'street', 'street2', 'city', 'phone', 'email', 'credit', 'total_due', 'customer_rank', 'route_id', 'allowed_assortment_id'],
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

  async syncWithServer(): Promise<{ customers: Customer[]; pendingCustomers: PendingCustomer[] }> {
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
      console.log('📥 Fetching customers from server...');
      const serverCustomers = await this.fetchCustomers();
      
      // 🔄 CRITICAL FIX: Merge server customers with local offline-created customers
      console.log('🔄 Merging server customers with local offline-created customers...');
      const mergedCustomers = this.mergeCustomersPreservingOffline(localData.customers, serverCustomers);
      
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
  private mergeCustomersPreservingOffline(localCustomers: Customer[], serverCustomers: Customer[]): Customer[] {
    console.log('🔄 Merging customers to preserve offline-created ones...');
    
    // Create a map of server customer IDs for quick lookup
    const serverCustomerIds = new Set(serverCustomers.map(c => c.id));
    
    // Keep offline-created customers that haven't been synced yet
    const offlineCustomersToKeep = localCustomers.filter(customer => 
      customer.is_offline_created && 
      customer.sync_status !== 'synced' && 
      !serverCustomerIds.has(customer.id) // Make sure they're not already on server
    );

    console.log(`📋 Preserving ${offlineCustomersToKeep.length} offline-created customers:`, 
      offlineCustomersToKeep.map(c => `${c.name} (ID: ${c.id})`)
    );

    // Merge: server customers + preserved offline customers
    const mergedCustomers = [...serverCustomers, ...offlineCustomersToKeep];
    
    // Sort by name for consistency
    mergedCustomers.sort((a, b) => a.name.localeCompare(b.name));
    
    console.log(`✅ Merged result: ${serverCustomers.length} server + ${offlineCustomersToKeep.length} offline = ${mergedCustomers.length} total customers`);
    
    return mergedCustomers;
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
}

export default CustomerService.getInstance();

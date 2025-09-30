import AsyncStorage from '@react-native-async-storage/async-storage';

export interface NotVisitingReason {
  id: number;
  name: string;
  // Note: description field is not available in the Odoo model
}

export interface CustomerNotVisitReason {
  id?: number;
  customer_id: number;
  reason_id: number;
  addtional_details?: string; // Note: matches the Odoo model field name (with typo)
}

export interface CustomerNotVisitReasonDisplay extends CustomerNotVisitReason {
  customer_name?: string;
  reason_name?: string;
}

class NotVisitReasonsService {
  private static instance: NotVisitReasonsService;
  private reasons: NotVisitingReason[] = [];
  private lastSync = 0;
  private readonly CACHE_DURATION = 60 * 60 * 1000; // 1 hour

  private constructor() {}

  public static getInstance(): NotVisitReasonsService {
    if (!NotVisitReasonsService.instance) {
      NotVisitReasonsService.instance = new NotVisitReasonsService();
    }
    return NotVisitReasonsService.instance;
  }

  /**
   * Load all not visiting reasons with offline-first approach
   */
  async getNotVisitingReasons(): Promise<NotVisitingReason[]> {
    const now = Date.now();
    console.log('📋 NotVisitReasonsService: Getting not visiting reasons...');
    console.log('📊 Current state:', { 
      reasonsCount: this.reasons.length, 
      lastSync: this.lastSync, 
      cacheAge: now - this.lastSync 
    });
    
    // Try to load from cache first
    if (this.reasons.length === 0) {
      console.log('💾 Loading from cache...');
      await this.loadFromCache();
      console.log('💾 After cache load:', { reasonsCount: this.reasons.length });
    }

    // Check if we need to sync with server (if online and cache is old)
    if (now - this.lastSync > this.CACHE_DURATION) {
      console.log('🌐 Cache is old or empty, syncing from server...');
      try {
        await this.syncReasonsFromServer();
        console.log('✅ Server sync completed:', { reasonsCount: this.reasons.length });
      } catch (error) {
        console.log('❌ Failed to sync reasons from server, using cached data:', error);
      }
    } else {
      console.log('✅ Using cached data (cache is fresh)');
    }

    console.log('📋 Returning reasons:', this.reasons);
    return this.reasons;
  }

  /**
   * Load reasons from local cache
   */
  private async loadFromCache(): Promise<void> {
    try {
      const cachedReasons = await AsyncStorage.getItem('not_visiting_reasons');
      const lastSyncTime = await AsyncStorage.getItem('not_visiting_reasons_sync');
      
      if (cachedReasons) {
        this.reasons = JSON.parse(cachedReasons);
        this.lastSync = lastSyncTime ? parseInt(lastSyncTime) : 0;
      }
    } catch (error) {
      console.error('Error loading cached reasons:', error);
    }
  }

  /**
   * Get session info for API calls
   */
  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return { serverAddress, session_id };
  }

  /**
   * Sync reasons from server and cache them
   */
  private async syncReasonsFromServer(): Promise<void> {
    try {
      console.log('🌐 Syncing not visiting reasons from server...');
      const { serverAddress, session_id } = await this.getSessionInfo();
      console.log('📡 Server info:', { serverAddress: serverAddress?.substring(0, 30) + '...', hasSession: !!session_id });

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'not.visiting.reasons',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name'],
            domain: []
          },
        },
        id: new Date().getTime(),
      };

      console.log('📤 Sending request to:', `${serverAddress}/web/dataset/call_kw/not.visiting.reasons/search_read`);
      console.log('📤 Payload:', JSON.stringify(payload, null, 2));

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/not.visiting.reasons/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      console.log('📥 Response status:', response.status);
      const data = await response.json();
      console.log('📥 Response data:', JSON.stringify(data, null, 2));
      
      if (data.error) {
        console.error('❌ Server returned error:', data.error);
        throw new Error(data.error.data?.message || 'Failed to fetch reasons from server');
      }

      if (data.result) {
        console.log('✅ Received reasons from server:', data.result.length, 'items');
        this.reasons = data.result;
        this.lastSync = Date.now();
        
        // Cache the data
        await AsyncStorage.setItem('not_visiting_reasons', JSON.stringify(this.reasons));
        await AsyncStorage.setItem('not_visiting_reasons_sync', this.lastSync.toString());
        console.log('💾 Cached reasons successfully');
      } else {
        console.log('⚠️ No result in server response');
      }
    } catch (error) {
      console.error('❌ Error syncing reasons from server:', error);
      throw error;
    }
  }

  /**
   * Submit a customer not visit reason
   */
  async submitCustomerNotVisitReason(data: {
    customer_id: number;
    reason_id: number;
    additional_details?: string;
  }): Promise<boolean> {
    try {
      const notVisitData: CustomerNotVisitReason = {
        customer_id: data.customer_id,
        reason_id: data.reason_id,
        addtional_details: data.additional_details || '' // Note: field name matches Odoo model (with typo)
      };

      // Try to submit to server first
      try {
        const { serverAddress, session_id } = await this.getSessionInfo();

        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'customer.not.visit.reasons',
            method: 'create',
            args: [notVisitData],
            kwargs: {}
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${serverAddress}/web/dataset/call_kw/customer.not.visit.reasons/create`, {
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
          throw new Error(data.error.data?.message || 'Failed to submit to server');
        }

        if (data.result) {
          console.log('Successfully submitted not visit reason to server');
          return true;
        }
      } catch (error) {
        console.log('Failed to submit to server, storing locally:', error);
        // Store locally for later sync
        await this.storeForLaterSync(notVisitData);
        return true;
      }

      return false;
    } catch (error) {
      console.error('Error submitting customer not visit reason:', error);
      return false;
    }
  }

  /**
   * Store not visit reason locally for later sync
   */
  private async storeForLaterSync(data: CustomerNotVisitReason): Promise<void> {
    try {
      const existingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      const pendingReasons: CustomerNotVisitReason[] = existingData ? JSON.parse(existingData) : [];
      
      pendingReasons.push({
        ...data,
        id: Date.now() // Temporary ID for local storage
      });

      await AsyncStorage.setItem('pending_not_visit_reasons', JSON.stringify(pendingReasons));
    } catch (error) {
      console.error('Error storing not visit reason locally:', error);
    }
  }

  /**
   * Sync pending not visit reasons to server
   */
  async syncPendingNotVisitReasons(): Promise<number> {
    try {
      const pendingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      if (!pendingData) return 0;

      const pendingReasons: CustomerNotVisitReason[] = JSON.parse(pendingData);
      let syncedCount = 0;
      const failedReasons: CustomerNotVisitReason[] = [];

      const { serverAddress, session_id } = await this.getSessionInfo();

      for (const reason of pendingReasons) {
        try {
          const { id, ...reasonData } = reason; // Remove temporary ID
          
          const payload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'customer.not.visit.reasons',
              method: 'create',
              args: [reasonData],
              kwargs: {}
            },
            id: new Date().getTime(),
          };

          const response = await fetch(`${serverAddress}/web/dataset/call_kw/customer.not.visit.reasons/create`, {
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
            throw new Error(data.error.data?.message || 'Failed to sync reason');
          }

          if (data.result) {
            syncedCount++;
          } else {
            failedReasons.push(reason);
          }
        } catch (error) {
          console.error('Failed to sync not visit reason:', error);
          failedReasons.push(reason);
        }
      }

      // Update storage with only failed reasons
      if (failedReasons.length > 0) {
        await AsyncStorage.setItem('pending_not_visit_reasons', JSON.stringify(failedReasons));
      } else {
        await AsyncStorage.removeItem('pending_not_visit_reasons');
      }

      return syncedCount;
    } catch (error) {
      console.error('Error syncing pending not visit reasons:', error);
      return 0;
    }
  }

  /**
   * Get pending not visit reasons count (for sync status)
   */
  async getPendingCount(): Promise<number> {
    try {
      const pendingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      if (!pendingData) return 0;
      
      const pendingReasons: CustomerNotVisitReason[] = JSON.parse(pendingData);
      return pendingReasons.length;
    } catch (error) {
      console.error('Error getting pending count:', error);
      return 0;
    }
  }

  /**
   * Clear all cached data (for testing or reset)
   */
  async clearCache(): Promise<void> {
    try {
      await AsyncStorage.multiRemove([
        'not_visiting_reasons',
        'not_visiting_reasons_sync',
        'pending_not_visit_reasons'
      ]);
      this.reasons = [];
      this.lastSync = 0;
    } catch (error) {
      console.error('Error clearing cache:', error);
    }
  }
}

export default NotVisitReasonsService.getInstance();
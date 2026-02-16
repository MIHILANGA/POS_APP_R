import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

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
  private readonly RETRY_ATTEMPTS = 3;
  private readonly RETRY_DELAY = 2000; // 2 seconds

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
    
    // Always load from cache first for offline-first approach
    if (this.reasons.length === 0) {
      console.log('💾 Loading from cache...');
      await this.loadFromCache();
    }

    // Check network connectivity before trying to sync
    const isConnected = await this.isOnline();
    console.log('🌐 Network status:', isConnected ? 'Online' : 'Offline');

    // Only attempt server sync if online and cache is old
    if (isConnected && (now - this.lastSync > this.CACHE_DURATION)) {
      console.log('🔄 Attempting to sync reasons from server...');
      try {
        await this.syncReasonsFromServer();
        console.log('✅ Successfully synced reasons from server');
      } catch (error) {
        console.log('❌ Failed to sync reasons from server, using cached data:', error);
        // Continue with cached data - don't fail the operation
      }
    } else if (!isConnected) {
      console.log('📴 Offline mode: Using cached reasons only');
    } else {
      console.log('⏰ Cache is fresh, no sync needed');
    }

    // Always return cached reasons (offline-first approach)
    console.log('📋 Returning reasons:', this.reasons.length, 'items');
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
   * Check if device is online
   */
  private async isOnline(): Promise<boolean> {
    try {
      const netInfo = await NetInfo.fetch();
      return netInfo.isConnected === true && netInfo.isInternetReachable === true;
    } catch (error) {
      console.warn('⚠️ Error checking network status:', error);
      return false;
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
   * Submit a customer not visit reason with offline-first approach
   */
  async submitCustomerNotVisitReason(data: {
    customer_id: number;
    reason_id: number;
    additional_details?: string;
  }): Promise<{ success: boolean; isOffline: boolean; message?: string }> {
    try {
      const notVisitData: CustomerNotVisitReason = {
        customer_id: data.customer_id,
        reason_id: data.reason_id,
        addtional_details: data.additional_details || '' // Note: field name matches Odoo model (with typo)
      };

      console.log('📝 Submitting not visit reason:', notVisitData);

      // Store in TWO places:
      // 1. Session storage (for blocking customer selection) - NOT removed until session close
      await this.storeForSession(notVisitData);
      console.log('💾 Stored not visit reason in session storage (for customer blocking)');
      
      // 2. Pending sync storage (for syncing to server) - removed after successful sync
      const localId = await this.storeForLaterSync(notVisitData);
      console.log('💾 Stored not visit reason in sync queue with ID:', localId);

      // Check network connectivity
      const isConnected = await this.isOnline();
      console.log('🌐 Network status for submission:', isConnected ? 'Online' : 'Offline');

      if (isConnected) {
        // Try to submit to server with retry mechanism
        try {
          const success = await this.submitToServerWithRetry(notVisitData);
          if (success) {
            console.log('✅ Successfully submitted not visit reason to server');
            // Remove from sync queue (but keep in session storage for blocking)
            await this.removeFromLocalStorage(localId);
            console.log('🗑️ Removed from sync queue (session storage kept for blocking)');
            return { success: true, isOffline: false, message: 'Submitted successfully' };
          }
        } catch (error) {
          console.log('❌ Failed to submit to server after retries, will sync later:', error);
          // Keep in sync queue for later sync
        }
      }

      const message = isConnected 
        ? 'Server error - saved locally for sync' 
        : 'Offline - saved locally for sync';
      
      return { success: true, isOffline: true, message };

    } catch (error) {
      console.error('❌ Error submitting customer not visit reason:', error);
      return { success: false, isOffline: false, message: 'Failed to save not visit reason' };
    }
  }

  /**
   * Store not visit reason for current session (blocks customer selection)
   * This is NOT removed until session close
   */
  private async storeForSession(data: CustomerNotVisitReason): Promise<void> {
    try {
      const existingData = await AsyncStorage.getItem('session_not_visit_reasons');
      const sessionReasons: any[] = existingData ? JSON.parse(existingData) : [];
      
      // Check if already exists
      const exists = sessionReasons.some(entry => entry.customer_id === data.customer_id);
      if (!exists) {
        sessionReasons.push({
          ...data,
          created_at: new Date().toISOString(),
        });
        
        await AsyncStorage.setItem('session_not_visit_reasons', JSON.stringify(sessionReasons));
        console.log('💾 Added to session not visit reasons:', data.customer_id);
      }
    } catch (error) {
      console.error('❌ Error storing session not visit reason:', error);
    }
  }

  /**
   * Submit to server with retry mechanism
   */
  private async submitToServerWithRetry(notVisitData: CustomerNotVisitReason): Promise<boolean> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= this.RETRY_ATTEMPTS; attempt++) {
      try {
        console.log(`📡 Submission attempt ${attempt}/${this.RETRY_ATTEMPTS}`);
        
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

        // Create timeout controller for better error handling
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

        try {
          const response = await fetch(`${serverAddress}/web/dataset/call_kw/customer.not.visit.reasons/create`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Cookie': `session_id=${session_id}`,
            },
            body: JSON.stringify(payload),
            credentials: 'include',
            signal: controller.signal,
          });

          clearTimeout(timeoutId);
          
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }

          const data = await response.json();
          
          if (data.error) {
            throw new Error(data.error.data?.message || 'Server returned error');
          }

          if (data.result) {
            return true; // Success
          }

          throw new Error('No result returned from server');

        } catch (fetchError) {
          clearTimeout(timeoutId);
          throw fetchError;
        }

      } catch (error) {
        lastError = error as Error;
        console.log(`❌ Attempt ${attempt} failed:`, error);
        
        // If this isn't the last attempt, wait before retrying
        if (attempt < this.RETRY_ATTEMPTS) {
          console.log(`⏳ Waiting ${this.RETRY_DELAY}ms before retry...`);
          await new Promise(resolve => setTimeout(resolve, this.RETRY_DELAY));
        }
      }
    }

    // All attempts failed
    throw lastError || new Error('All submission attempts failed');
  }  /**
   * Store not visit reason locally for later sync with enhanced metadata
   */
  private async storeForLaterSync(data: CustomerNotVisitReason): Promise<number> {
    try {
      const existingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      const pendingReasons: any[] = existingData ? JSON.parse(existingData) : [];
      
      const localId = Date.now(); // Temporary ID for local storage
      const pendingEntry = {
        ...data,
        id: localId,
        created_at: new Date().toISOString(), // Track when it was created
        sync_attempts: 0, // Track sync attempts
        last_sync_attempt: null, // Track last sync attempt
        status: 'pending' // Track status
      };

      pendingReasons.push(pendingEntry);

      await AsyncStorage.setItem('pending_not_visit_reasons', JSON.stringify(pendingReasons));
      console.log('💾 Stored not visit reason locally with metadata:', {
        id: pendingEntry.id,
        customer_id: pendingEntry.customer_id,
        reason_id: pendingEntry.reason_id,
        created_at: pendingEntry.created_at
      });
      
      return localId;
    } catch (error) {
      console.error('❌ Error storing not visit reason locally:', error);
      throw error;
    }
  }

  /**
   * Remove a successfully synced entry from local storage
   */
  private async removeFromLocalStorage(localId: number): Promise<void> {
    try {
      const existingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      if (!existingData) return;
      
      const pendingReasons: any[] = JSON.parse(existingData);
      const filteredReasons = pendingReasons.filter(entry => entry.id !== localId);
      
      if (filteredReasons.length > 0) {
        await AsyncStorage.setItem('pending_not_visit_reasons', JSON.stringify(filteredReasons));
      } else {
        await AsyncStorage.removeItem('pending_not_visit_reasons');
      }
      
      console.log(`🗑️ Removed local entry ${localId} from storage`);
    } catch (error) {
      console.error('❌ Error removing from local storage:', error);
    }
  }

  /**
   * Get count of pending not visit reasons waiting to be synced
   */
  async getPendingCount(): Promise<number> {
    try {
      const pendingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      if (!pendingData) return 0;
      
      const pendingReasons = JSON.parse(pendingData);
      return Array.isArray(pendingReasons) ? pendingReasons.length : 0;
    } catch (error) {
      console.error('Error getting pending count:', error);
      return 0;
    }
  }

  /**
   * Get detailed status of pending submissions
   */
  async getPendingStatus(): Promise<{
    count: number;
    oldestSubmission?: string;
    newestSubmission?: string;
    failedCount: number;
  }> {
    try {
      const pendingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      if (!pendingData) {
        return { count: 0, failedCount: 0 };
      }
      
      const pendingReasons = JSON.parse(pendingData);
      if (!Array.isArray(pendingReasons) || pendingReasons.length === 0) {
        return { count: 0, failedCount: 0 };
      }

      const failedCount = pendingReasons.filter(r => r.status === 'failed').length;
      const dates = pendingReasons
        .map(r => r.created_at)
        .filter(Boolean)
        .sort();

      return {
        count: pendingReasons.length,
        oldestSubmission: dates[0],
        newestSubmission: dates[dates.length - 1],
        failedCount,
      };
    } catch (error) {
      console.error('Error getting pending status:', error);
      return { count: 0, failedCount: 0 };
    }
  }

  /**
   * Clear all pending submissions (use with caution)
   */
  async clearPendingSubmissions(): Promise<void> {
    try {
      await AsyncStorage.removeItem('pending_not_visit_reasons');
      console.log('🗑️ Cleared all pending not visit reason submissions');
    } catch (error) {
      console.error('Error clearing pending submissions:', error);
    }
  }

  /**
   * Sync pending not visit reasons to server with enhanced error handling
   */
  async syncPendingNotVisitReasons(): Promise<{ 
    syncedCount: number; 
    failedCount: number; 
    totalCount: number; 
    message: string; 
  }> {
    console.log('🔄 Starting sync of pending not visit reasons...');
    
    try {
      // Check network connectivity first
      const isConnected = await this.isOnline();
      if (!isConnected) {
        console.log('📴 No internet connection, skipping sync');
        return { 
          syncedCount: 0, 
          failedCount: 0, 
          totalCount: 0, 
          message: 'No internet connection' 
        };
      }

      const pendingData = await AsyncStorage.getItem('pending_not_visit_reasons');
      if (!pendingData) {
        console.log('✅ No pending not visit reasons to sync');
        return { 
          syncedCount: 0, 
          failedCount: 0, 
          totalCount: 0, 
          message: 'No pending data' 
        };
      }

      const pendingReasons: any[] = JSON.parse(pendingData);
      console.log(`📋 Found ${pendingReasons.length} pending not visit reasons to sync`);
      
      let syncedCount = 0;
      const failedReasons: any[] = [];
      const { serverAddress, session_id } = await this.getSessionInfo();

      for (const reason of pendingReasons) {
        try {
          console.log(`📤 Syncing reason ${reason.id}...`);
          
          // Update sync attempt metadata
          reason.sync_attempts = (reason.sync_attempts || 0) + 1;
          reason.last_sync_attempt = new Date().toISOString();
          reason.status = 'syncing';

          // Remove metadata before sending to server
          const { id, created_at, sync_attempts, last_sync_attempt, status, ...reasonData } = reason;
          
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

          // Use the same retry mechanism as direct submission
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 15000); // 15 second timeout for sync

          try {
            const response = await fetch(`${serverAddress}/web/dataset/call_kw/customer.not.visit.reasons/create`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Cookie': `session_id=${session_id}`,
              },
              body: JSON.stringify(payload),
              credentials: 'include',
              signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
              throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            
            if (data.error) {
              throw new Error(data.error.data?.message || 'Server returned error');
            }

            if (data.result) {
              syncedCount++;
              console.log(`✅ Successfully synced reason ${reason.id}`);
            } else {
              throw new Error('No result returned from server');
            }

          } catch (fetchError) {
            clearTimeout(timeoutId);
            throw fetchError;
          }

        } catch (error) {
          console.error(`❌ Failed to sync reason ${reason.id}:`, error);
          reason.status = 'failed';
          reason.last_error = (error as Error).message;
          
          // Only keep failed reasons that haven't exceeded max attempts
          if (reason.sync_attempts < 5) { // Max 5 sync attempts
            failedReasons.push(reason);
          } else {
            console.log(`⚠️ Reason ${reason.id} exceeded max sync attempts, discarding`);
          }
        }
      }

      // Update storage with only failed reasons that can be retried
      if (failedReasons.length > 0) {
        await AsyncStorage.setItem('pending_not_visit_reasons', JSON.stringify(failedReasons));
        console.log(`💾 Saved ${failedReasons.length} failed reasons for retry`);
      } else {
        await AsyncStorage.removeItem('pending_not_visit_reasons');
        console.log('🗑️ Cleared all pending not visit reasons');
      }

      const message = `Synced ${syncedCount}/${pendingReasons.length} not visit reasons`;
      console.log(`✅ Sync completed: ${message}`);

      return { 
        syncedCount, 
        failedCount: failedReasons.length, 
        totalCount: pendingReasons.length, 
        message 
      };

    } catch (error) {
      console.error('❌ Error syncing pending not visit reasons:', error);
      return { 
        syncedCount: 0, 
        failedCount: 0, 
        totalCount: 0, 
        message: `Sync error: ${(error as Error).message}` 
      };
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
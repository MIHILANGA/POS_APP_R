import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import PaymentMethod from '../database/models/PaymentMethod';
import { Q } from '@nozbe/watermelondb';

export class PaymentMethodService {
  // Fetch payment methods from Odoo for a specific session
  static async fetchPaymentMethodsFromOdoo(sessionId: number): Promise<any[]> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        throw new Error('Missing server configuration');
      }

      console.log(`🔄 Fetching payment methods for session: ${sessionId}`);

      // First, get the session to find the config_id
      const sessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'read',
          args: [[sessionId]],
          kwargs: {
            fields: ['config_id'],
          },
        },
        id: new Date().getTime(),
      };

      const sessionResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(sessionPayload),
        }
      );

      const sessionData = await sessionResponse.json();
      console.log('📋 Session data:', sessionData);

      if (!sessionData.result || sessionData.result.length === 0) {
        throw new Error('Session not found');
      }

      const configId = sessionData.result[0].config_id[0];
      console.log(`📋 Config ID for session: ${configId}`);

      // Now fetch payment methods for this config
      const paymentMethodPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.payment.method',
          method: 'search_read',
          args: [[['config_ids', 'in', [configId]]]],
          kwargs: {
            fields: [
              'id',
              'name',
              'type',
              'use_payment_terminal',
              'is_cash_count',
              'split_transactions',
              'outstanding_account_id',
              'config_ids',
              'journal_id',
            ],
          },
        },
        id: new Date().getTime(),
      };

      const paymentMethodResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.payment.method/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(paymentMethodPayload),
        }
      );

      const paymentMethodData = await paymentMethodResponse.json();
      console.log('💳 Payment methods data:', paymentMethodData);

      if (paymentMethodData.error) {
        console.error('❌ Odoo API Error:', paymentMethodData.error);
        throw new Error(paymentMethodData.error.data?.message || 'Failed to fetch payment methods');
      }

      if (!paymentMethodData.result) {
        console.log('⚠️ No payment methods found for this session');
        return [];
      }

      console.log(`✅ Found ${paymentMethodData.result.length} payment methods`);
      return paymentMethodData.result;

    } catch (error) {
      // Check if it's a session error - don't log as error since it's expected when not logged in
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('Session not found') || errorMessage.includes('session')) {
        console.log('ℹ️ No active session - payment methods will use local cache');
        return [];
      }
      
      console.error('❌ Error fetching payment methods from Odoo:', error);
      throw error;
    }
  }

  // Store payment methods in WatermelonDB
  static async storePaymentMethodsInDB(paymentMethods: any[], sessionId: number): Promise<void> {
    try {
      console.log(`💾 Storing ${paymentMethods.length} payment methods in WatermelonDB for session ${sessionId}`);

      await database.write(async () => {
        // First, deactivate all existing payment methods for this session
        const existingMethods = await database.collections
          .get<PaymentMethod>('payment_methods')
          .query(Q.where('session_id', sessionId))
          .fetch();

        // Deactivate existing methods
        await Promise.all(
          existingMethods.map(method =>
            method.update(paymentMethod => {
              paymentMethod.isActive = false;
            })
          )
        );

        // Add new payment methods
        for (const method of paymentMethods) {
          // Check if this payment method already exists for this session
          const existingMethod = await database.collections
            .get<PaymentMethod>('payment_methods')
            .query(
              Q.where('odoo_id', method.id),
              Q.where('session_id', sessionId)
            )
            .fetch();

          // Get journal ID - handle both single ID and [id, name] format
          let journalId = 1; // Default fallback
          if (method.journal_id) {
            if (Array.isArray(method.journal_id)) {
              journalId = method.journal_id[0]; // Extract ID from [id, name] format
            } else {
              journalId = method.journal_id; // Direct ID
            }
          }

          console.log(`💳 Processing payment method: ${method.name} with journal ID: ${journalId}`);

          if (existingMethod.length > 0) {
            // Update existing method
            await existingMethod[0].update(paymentMethod => {
              paymentMethod.name = method.name;
              paymentMethod.type = method.type || 'cash';
              paymentMethod.usePaymentTerminal = method.use_payment_terminal || false;
              paymentMethod.isCashCount = method.is_cash_count || false;
              paymentMethod.splitTransactions = method.split_transactions || false;
              paymentMethod.outstandingAccountId = method.outstanding_account_id ? method.outstanding_account_id[0] : null;
              paymentMethod.journalId = journalId; // 🆕 Save journal ID
              paymentMethod.isActive = true;
            });

            console.log(`🔄 Updated payment method: ${method.name} (Journal ID: ${journalId})`);
          } else {
            // Create new payment method
            await database.collections
              .get<PaymentMethod>('payment_methods')
              .create(paymentMethod => {
                paymentMethod.odooId = method.id;
                paymentMethod.name = method.name;
                paymentMethod.type = method.type || 'cash';
                paymentMethod.usePaymentTerminal = method.use_payment_terminal || false;
                paymentMethod.isCashCount = method.is_cash_count || false;
                paymentMethod.splitTransactions = method.split_transactions || false;
                paymentMethod.outstandingAccountId = method.outstanding_account_id ? method.outstanding_account_id[0] : null;
                paymentMethod.sessionId = sessionId;
                paymentMethod.journalId = journalId; // 🆕 Save journal ID
                paymentMethod.isActive = true;
              });

            console.log(`✅ Created payment method: ${method.name} (Journal ID: ${journalId})`);
          }
        }
      });

      console.log('✅ All payment methods stored successfully');
    } catch (error) {
      console.error('❌ Error storing payment methods in DB:', error);
      throw error;
    }
  }

  // Get active payment methods for a session from WatermelonDB
  static async getActivePaymentMethods(sessionId: number | string): Promise<PaymentMethod[]> {
    try {
      // Convert string to number to ensure consistent database query
      const numericSessionId = typeof sessionId === 'string' ? parseInt(sessionId, 10) : sessionId;
      
      const paymentMethods = await database.collections
        .get<PaymentMethod>('payment_methods')
        .query(
          Q.where('session_id', numericSessionId),
          Q.where('is_active', true),
          Q.sortBy('name')
        )
        .fetch();

      console.log(`📋 Found ${paymentMethods.length} active payment methods for session ${numericSessionId}`);
      return paymentMethods;
    } catch (error) {
      console.error('❌ Error getting payment methods from DB:', error);
      return [];
    }
  }

  // Fetch and store payment methods (main method to call)
  static async fetchAndStorePaymentMethods(sessionId: number): Promise<PaymentMethod[]> {
    try {
      console.log(`🔄 Starting payment methods sync for session: ${sessionId}`);

      // Fetch from Odoo
      const odooPaymentMethods = await this.fetchPaymentMethodsFromOdoo(sessionId);

      // Store in WatermelonDB
      await this.storePaymentMethodsInDB(odooPaymentMethods, sessionId);

      // Return the stored payment methods
      const storedMethods = await this.getActivePaymentMethods(sessionId);

      console.log(`✅ Payment methods sync completed. Stored ${storedMethods.length} methods.`);
      return storedMethods;

    } catch (error) {
      // Check if it's a session error - don't log as error since it's expected when not logged in
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('Session not found') || errorMessage.includes('session')) {
        console.log('ℹ️ No active session - using local payment methods');
      } else {
        console.error('❌ Error in fetchAndStorePaymentMethods:', error);
      }

      // Fallback: try to get from local DB
      console.log('🔄 Falling back to local payment methods...');
      const localMethods = await this.getActivePaymentMethods(sessionId);

      if (localMethods.length > 0) {
        console.log(`📋 Using ${localMethods.length} local payment methods`);
        return localMethods;
      }

      throw error;
    }
  }

  // Clear payment methods for a session (when session is closed)
  static async clearPaymentMethodsForSession(sessionId: number): Promise<void> {
    try {
      await database.write(async () => {
        const paymentMethods = await database.collections
          .get<PaymentMethod>('payment_methods')
          .query(Q.where('session_id', sessionId))
          .fetch();

        await Promise.all(
          paymentMethods.map(method =>
            method.update(paymentMethod => {
              paymentMethod.isActive = false;
            })
          )
        );
      });

      console.log(`✅ Payment methods cleared for session: ${sessionId}`);
    } catch (error) {
      console.error('❌ Error clearing payment methods:', error);
    }
  }

  // Get all payment methods (for debugging)
  static async getAllPaymentMethods(): Promise<PaymentMethod[]> {
    try {
      const paymentMethods = await database.collections
        .get<PaymentMethod>('payment_methods')
        .query()
        .fetch();

      return paymentMethods;
    } catch (error) {
      console.error('❌ Error getting all payment methods:', error);
      return [];
    }
  }

  // Get journal ID for a specific payment method
  static async getJournalIdForPaymentMethod(paymentMethodId: number, sessionId: number): Promise<number> {
    try {
      const paymentMethod = await database.collections
        .get<PaymentMethod>('payment_methods')
        .query(
          Q.where('odoo_id', paymentMethodId),
          Q.where('session_id', sessionId),
          Q.where('is_active', true)
        )
        .fetch();

      if (paymentMethod.length > 0) {
        const journalId = paymentMethod[0].journalId;
        console.log(`💳 Found journal ID ${journalId} for payment method ${paymentMethodId}`);
        return journalId;
      } else {
        console.warn(`⚠️ Payment method ${paymentMethodId} not found, using default journal ID 1`);
        return 1; // Default to cash journal
      }
    } catch (error) {
      console.error(`❌ Error getting journal ID for payment method ${paymentMethodId}:`, error);
      return 1; // Default fallback
    }
  }

  // Get payment method details including journal info
  static async getPaymentMethodDetails(paymentMethodId: number, sessionId: number): Promise<PaymentMethod | null> {
    try {
      const paymentMethods = await database.collections
        .get<PaymentMethod>('payment_methods')
        .query(
          Q.where('odoo_id', paymentMethodId),
          Q.where('session_id', sessionId),
          Q.where('is_active', true)
        )
        .fetch();

      return paymentMethods.length > 0 ? paymentMethods[0] : null;
    } catch (error) {
      console.error('❌ Error getting payment method details:', error);
      return null;
    }
  }

  // Debug function to show all payment methods with journal IDs
  static async debugPaymentMethods(sessionId: number): Promise<void> {
    try {
      const paymentMethods = await this.getActivePaymentMethods(sessionId);

      console.log(`📋 Payment Methods for Session ${sessionId}:`);
      paymentMethods.forEach(method => {
        console.log(`  💳 ${method.name} (ID: ${method.odooId}, Journal: ${method.journalId}, Type: ${method.type})`);
      });
    } catch (error) {
      console.error('❌ Error debugging payment methods:', error);
    }
  }

  // 🚀 Ensure default payment methods exist for offline operation
  static async ensureDefaultPaymentMethods(sessionId: number): Promise<PaymentMethod[]> {
    try {
      // 🔧 OFFLINE FIX: Handle invalid session IDs for offline mode
      let effectiveSessionId = sessionId;
      if (!sessionId || sessionId === 0) {
        // Create a default offline session ID
        effectiveSessionId = 999999; // Use a recognizable offline session ID
        console.log(`⚠️ Invalid session ID (${sessionId}), using offline session ID: ${effectiveSessionId}`);
        
        // Store this offline session ID for consistency
        const AsyncStorage = require('@react-native-async-storage/async-storage');
        await AsyncStorage.setItem('pos_session_id', effectiveSessionId.toString());
        console.log('💾 Stored offline session ID in AsyncStorage');
      }
      
      // First check if we have any payment methods
      const existingMethods = await this.getActivePaymentMethods(effectiveSessionId);
      
      if (existingMethods.length > 0) {
        console.log(`✅ Found ${existingMethods.length} existing payment methods for session ${effectiveSessionId}`);
        // Also save to backup storage for recovery
        await this.backupPaymentMethods(existingMethods, effectiveSessionId);
        return existingMethods;
      }

      console.log(`🏪 No payment methods found, creating default methods for offline session ${effectiveSessionId}...`);
      
      const defaultMethods = [
        {
          id: 999001, // Use high IDs to avoid conflicts with Odoo IDs
          name: 'Cash (Default)',
          type: 'cash',
          use_payment_terminal: false,
          is_cash_count: true,
          split_transactions: false,
          outstanding_account_id: null,
          journal_id: 1,
        },
        {
          id: 999002,
          name: 'Bank Transfer (Default)',
          type: 'bank',
          use_payment_terminal: false,
          is_cash_count: false,
          split_transactions: false,
          outstanding_account_id: null,
          journal_id: 2,
        },
        {
          id: 999003,
          name: 'Credit/Later Payment (Default)',
          type: 'pay_later',
          use_payment_terminal: false,
          is_cash_count: false,
          split_transactions: false,
          outstanding_account_id: null,
          journal_id: 3,
        }
      ];

      // Store default methods in local database using effective session ID
      await this.storePaymentMethodsInDB(defaultMethods, effectiveSessionId);
      
      // Return the stored methods using effective session ID
      const storedMethods = await this.getActivePaymentMethods(effectiveSessionId);
      console.log(`✅ Created and stored ${storedMethods.length} default payment methods for session ${effectiveSessionId}`);
      
      return storedMethods;

    } catch (error) {
      console.error('❌ Error ensuring default payment methods:', error);
      throw error;
    }
  }

  // � OFFLINE UTILITY: Ensure offline billing setup is complete
  static async ensureOfflineBillingReadiness(): Promise<{ sessionId: number; paymentMethods: PaymentMethod[] }> {
    try {
      console.log('🏪 Ensuring offline billing readiness...');
      
      // Get or create offline session ID
      const AsyncStorage = require('@react-native-async-storage/async-storage');
      let sessionId = await AsyncStorage.getItem('pos_session_id');
      
      if (!sessionId) {
        sessionId = '999999'; // Default offline session ID
        await AsyncStorage.setItem('pos_session_id', sessionId);
        console.log('🆔 Created offline session ID:', sessionId);
      }
      
      const sessionIdNum = parseInt(sessionId, 10);
      
      // Ensure payment methods exist for offline billing
      const paymentMethods = await this.ensureDefaultPaymentMethods(sessionIdNum);
      
      console.log(`✅ Offline billing ready with session ${sessionIdNum} and ${paymentMethods.length} payment methods`);
      
      return {
        sessionId: sessionIdNum,
        paymentMethods: paymentMethods
      };
    } catch (error) {
      console.error('❌ Failed to setup offline billing:', error);
      throw error;
    }
  }

  // �🚀 Enhanced method to get payment methods with automatic fallback
  static async getPaymentMethodsWithFallback(sessionId: number | string): Promise<PaymentMethod[]> {
    try {
      // Convert to number for consistent handling
      const numericSessionId = typeof sessionId === 'string' ? parseInt(sessionId, 10) : sessionId;
      
      // Try to get from local database first
      let methods = await this.getActivePaymentMethods(numericSessionId);
      
      if (methods.length === 0) {
        console.log('⚠️ No local payment methods found, checking network connectivity...');
        
        // 🔄 OFFLINE FIX: Check network connectivity before attempting server calls
        const NetInfo = require('@react-native-community/netinfo');
        const netInfo = await NetInfo.fetch();
        
        if (netInfo.isConnected) {
          console.log('📶 Online: Attempting to fetch from Odoo...');
          try {
            // Try to fetch from Odoo
            methods = await this.fetchAndStorePaymentMethods(numericSessionId);
          } catch (odooError) {
            console.log('⚠️ Odoo fetch failed, creating default methods...');
            // If Odoo fails, create default methods
            methods = await this.ensureDefaultPaymentMethods(numericSessionId);
          }
        } else {
          console.log('📵 OFFLINE: Creating default payment methods for offline operation...');
          // 🔧 OFFLINE FIX: Directly create default methods without trying server
          methods = await this.ensureDefaultPaymentMethods(numericSessionId);
        }
      } else {
        console.log(`✅ Found ${methods.length} local payment methods for session ${numericSessionId}`);
      }

      return methods;

    } catch (error) {
      console.error('❌ Error in getPaymentMethodsWithFallback:', error);
      
      // Last resort: try to create default methods
      try {
        const numericSessionId = typeof sessionId === 'string' ? parseInt(sessionId, 10) : sessionId;
        console.log('🆘 Last resort: Creating default payment methods...');
        return await this.ensureDefaultPaymentMethods(numericSessionId);
      } catch (defaultError) {
        console.error('❌ Failed to create default payment methods:', defaultError);
        return []; // Return empty array as last fallback
      }
    }
  }

  // 🛡️ Backup and recovery methods to prevent payment method loss
  static async backupPaymentMethods(methods: PaymentMethod[], sessionId: number): Promise<void> {
    try {
      const backupKey = `payment_methods_backup_${sessionId}`;
      const backupData = {
        methods: methods.map(m => ({
          odooId: m.odooId,
          name: m.name,
          type: m.type,
          usePaymentTerminal: m.usePaymentTerminal,
          isCashCount: m.isCashCount,
          splitTransactions: m.splitTransactions,
          outstandingAccountId: m.outstandingAccountId,
          journalId: m.journalId,
          sessionId: m.sessionId,
        })),
        timestamp: Date.now(),
        sessionId: sessionId,
      };
      
      await AsyncStorage.setItem(backupKey, JSON.stringify(backupData));
      console.log(`💾 Backed up ${methods.length} payment methods for session ${sessionId}`);
    } catch (error) {
      console.error('❌ Failed to backup payment methods:', error);
    }
  }

  static async restorePaymentMethodsFromBackup(sessionId: number): Promise<PaymentMethod[]> {
    try {
      const backupKey = `payment_methods_backup_${sessionId}`;
      const backupData = await AsyncStorage.getItem(backupKey);
      
      if (!backupData) {
        console.log('💾 No payment methods backup found');
        return [];
      }

      const parsedBackup = JSON.parse(backupData);
      const methods = parsedBackup.methods || [];
      const timestamp = parsedBackup.timestamp || 0;
      
      // Check if backup is not too old (7 days)
      const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
      const age = Date.now() - timestamp;
      
      if (age > maxAge) {
        console.log('💾 Payment methods backup is too old, discarding');
        await AsyncStorage.removeItem(backupKey);
        return [];
      }

      console.log(`💾 Restoring ${methods.length} payment methods from backup (age: ${Math.round(age / 3600000)}h)`);
      
      // Recreate payment methods in database
      await this.storePaymentMethodsInDB(methods, sessionId);
      
      // Return the restored methods
      const restoredMethods = await this.getActivePaymentMethods(sessionId);
      console.log(`✅ Successfully restored ${restoredMethods.length} payment methods`);
      
      return restoredMethods;
    } catch (error) {
      console.error('❌ Failed to restore payment methods from backup:', error);
      return [];
    }
  }

  // 🛡️ Method to prevent accidental deletion of payment methods
  static async protectedClearPaymentMethods(sessionId: number, force: boolean = false): Promise<void> {
    try {
      if (!force) {
        // Create backup before clearing
        const existingMethods = await this.getActivePaymentMethods(sessionId);
        if (existingMethods.length > 0) {
          await this.backupPaymentMethods(existingMethods, sessionId);
          console.log('🛡️ Created backup before clearing payment methods');
        }
      }

      // Proceed with clearing
      await database.write(async () => {
        const paymentMethodsCollection = database.collections.get<PaymentMethod>('payment_methods');
        const methodsToDelete = await paymentMethodsCollection.query(
          Q.where('session_id', sessionId)
        ).fetch();

        const deletePromises = methodsToDelete.map(method => method.markAsDeleted());
        await Promise.all(deletePromises);
      });

      console.log(`🛡️ Cleared payment methods for session ${sessionId} with backup protection`);
    } catch (error) {
      console.error('❌ Error in protected clear:', error);
      throw error;
    }
  }

  // 🔧 Auto-recovery method that tries multiple strategies
  static async performAutoRecovery(sessionId: number): Promise<PaymentMethod[]> {
    try {
      console.log('🔧 Starting auto-recovery for payment methods...');

      // Strategy 1: Try to get existing methods from database
      let methods = await this.getActivePaymentMethods(sessionId);
      if (methods.length > 0) {
        console.log('🔧 Recovery strategy 1: Found existing methods in database');
        return methods;
      }

      // Strategy 2: Try to restore from backup
      methods = await this.restorePaymentMethodsFromBackup(sessionId);
      if (methods.length > 0) {
        console.log('🔧 Recovery strategy 2: Restored from backup');
        return methods;
      }

      // Strategy 3: Try to fetch from Odoo
      try {
        methods = await this.fetchAndStorePaymentMethods(sessionId);
        if (methods.length > 0) {
          console.log('🔧 Recovery strategy 3: Fetched from Odoo');
          return methods;
        }
      } catch (odooError) {
        console.warn('🔧 Odoo fetch failed during recovery:', odooError);
      }

      // Strategy 4: Create default methods as last resort
      methods = await this.ensureDefaultPaymentMethods(sessionId);
      console.log('🔧 Recovery strategy 4: Created default methods');
      
      return methods;
    } catch (error) {
      console.error('❌ Auto-recovery failed completely:', error);
      return [];
    }
  }
}
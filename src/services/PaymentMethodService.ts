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
            fields: ['config_id']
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
              'config_ids'
            ]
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

          if (existingMethod.length > 0) {
            // Update existing method
            await existingMethod[0].update(paymentMethod => {
              paymentMethod.name = method.name;
              paymentMethod.type = method.type || 'cash';
              paymentMethod.usePaymentTerminal = method.use_payment_terminal || false;
              paymentMethod.isCashCount = method.is_cash_count || false;
              paymentMethod.splitTransactions = method.split_transactions || false;
              paymentMethod.outstandingAccountId = method.outstanding_account_id ? method.outstanding_account_id[0] : null;
              paymentMethod.isActive = true;
            });

            console.log(`🔄 Updated payment method: ${method.name}`);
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
                paymentMethod.isActive = true;
              });

            console.log(`✅ Created payment method: ${method.name}`);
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
  static async getActivePaymentMethods(sessionId: number): Promise<PaymentMethod[]> {
    try {
      const paymentMethods = await database.collections
        .get<PaymentMethod>('payment_methods')
        .query(
          Q.where('session_id', sessionId),
          Q.where('is_active', true),
          Q.sortBy('name')
        )
        .fetch();

      console.log(`📋 Found ${paymentMethods.length} active payment methods for session ${sessionId}`);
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
      console.error('❌ Error in fetchAndStorePaymentMethods:', error);
      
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
}
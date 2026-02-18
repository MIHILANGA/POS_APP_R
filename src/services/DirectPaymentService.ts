import AsyncStorage from '@react-native-async-storage/async-storage';
import {Q} from '@nozbe/watermelondb';
import database from '../database';
import CustomerPayment from '../database/models/CustomerPayment';
import PaymentRepository from '../database/repo/PaymentRepository';
import Journal from '../database/models/Journal';
import PaymentMethod from '../database/models/PaymentMethod';
import Customer from '../database/models/Customer';
import {generateAppPaymentId} from '../utils/generateUUID';

export interface DirectPaymentData {
  customerId: number;
  customerName: string;
  amount: number;
  journalId: number;
  paymentMethodId: number;
  memo?: string;
  paymentType?: 'inbound' | 'outbound';
  partnerType?: 'customer' | 'supplier';
  checkImage?: string;
  checkDate?: string;
  checkNo?: string;
}

export interface DirectPaymentResult {
  success: boolean;
  paymentId?: string;
  odooId?: number;
  error?: string;
  isOffline?: boolean;
}

export class DirectPaymentService {
  static async reduceCustomerOutstanding(customerId: number, amount: number): Promise<void> {
    try {
      console.log(`👤 Reducing customer ${customerId} outstanding by ${amount}`);
      let customerFound = false;
      try {
        await database.write(async () => {
          const customers = await database
            .get<Customer>('customers')
            .query(Q.where('odoo_id', customerId))
            .fetch();

          if (customers.length > 0) {
            const customer = customers[0];
            const currentOutstanding = customer.total_due || 0;
            const newOutstanding = Math.max(0, currentOutstanding - amount);

            await customer.update(record => {
              record.total_due = newOutstanding;
              console.log(`👤 Customer ${customerId} outstanding: ${currentOutstanding} → ${newOutstanding}`);
            });

            console.log(`✅ Updated customer outstanding in WatermelonDB: ${customer.name}`);
            customerFound = true;
          }
        });
      } catch (dbError) {
        console.warn('Could not update in WatermelonDB:', dbError);
      }

      if (!customerFound) {
        try {
          const localCustomersData = await AsyncStorage.getItem('localCustomers');
          if (localCustomersData) {
            const customers = JSON.parse(localCustomersData);
            const customerIndex = customers.findIndex((c: any) => c.id === customerId);
            
            if (customerIndex !== -1) {
              const customer = customers[customerIndex];
              const currentOutstanding = customer.total_due || 0;
              const newOutstanding = Math.max(0, currentOutstanding - amount);
              
              customers[customerIndex].total_due = newOutstanding;
              await AsyncStorage.setItem('localCustomers', JSON.stringify(customers));
              
              console.log(`👤 Customer ${customerId} outstanding: ${currentOutstanding} → ${newOutstanding}`);
              console.log(`✅ Updated customer outstanding in AsyncStorage: ${customer.name}`);
              customerFound = true;
            }
          }
        } catch (storageError) {
          console.warn('Could not update in AsyncStorage:', storageError);
        }
      }

      if (!customerFound) {
        console.warn(`⚠️ Customer with ID ${customerId} not found in local database or AsyncStorage`);
      }
    } catch (error) {
      console.error('❌ Error reducing customer outstanding:', error);
      throw error;
    }
  }

  private static async getCurrentUserId(): Promise<number | null> {
    try {
      const userIdStr = await AsyncStorage.getItem('user_id');
      if (userIdStr) {
        return parseInt(userIdStr, 10);
      }
      return null;
    } catch (error) {
      console.error('Error getting current user ID:', error);
      return null;
    }
  }


  private static async getSessionInfo(): Promise<{ serverAddress: string; session_id: string; user_id: number }> {
    const serverAddress = await AsyncStorage.getItem('server_address');
    const session_id = await AsyncStorage.getItem('session_id');
    const user_id = await this.getCurrentUserId();

    console.log('🔍 Session info check:', {
      hasServerAddress: !!serverAddress,
      hasSessionId: !!session_id,
      hasUserId: !!user_id,
      serverAddress: serverAddress ? `${serverAddress.substring(0, 20)}...` : 'null',
      userId: user_id,
    });

    if (!serverAddress || !session_id || !user_id) {
      const missing = [];
      if (!serverAddress) missing.push('server_address');
      if (!session_id) missing.push('session_id');
      if (!user_id) missing.push('user_id');
      
      throw new Error(`Missing required session data: ${missing.join(', ')}`);
    }

    return { serverAddress, session_id, user_id };
  }

  static async getAvailableJournals(): Promise<Journal[]> {
    try {
      console.log('🏦 Fetching user-specific journals...');
      let canUseServerCall = false;
      let sessionInfo = null;
      
      try {
        sessionInfo = await this.getSessionInfo();
        canUseServerCall = true;
        console.log('✅ Session data available, will fetch from server');
      } catch (sessionError: any) {
        console.warn('⚠️ Session data missing, will use local journals only:', sessionError.message);
        canUseServerCall = false;
      }

      if (!canUseServerCall) {
        console.log('🔄 Using local journals due to missing session data');
        return this.getLocalJournals();
      }

      const { serverAddress, session_id, user_id } = sessionInfo!;
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.journal',
          method: 'search_read',
          args: [
            [
              ['is_allow_for_app', '=', true],
              ['allowed_users', 'in', [user_id]],
              ['type', 'in', ['cash', 'bank']],
            ],
            ['id', 'name', 'code', 'type', 'is_allow_for_app', 'allowed_users']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/account.journal/search_read`, {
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
        console.error('❌ Error fetching user journals:', data.error);
        return this.getLocalJournals();
      }

      const serverJournals = data.result || [];
      console.log(`✅ Fetched ${serverJournals.length} user-allowed journals from server`);
      console.log('� User-allowed journals:', serverJournals.map((j: any) => ({
        id: j.id,
        name: j.name,
        code: j.code,
        type: j.type,
        allowedUsers: j.allowed_users?.length || 0,
      })));

      const convertedJournals: Journal[] = serverJournals.map((j: any) => ({
        id: `journal_${j.id}`,
        odooId: j.id,
        name: j.name,
        code: j.code || '',
        type: j.type,
        isAllowForApp: true,
        isActive: true,
        isPosJournal: j.type === 'cash' || j.type === 'bank',
      } as Journal));

      if (convertedJournals.length === 0) {
        console.warn('⚠️ No user-allowed journals found! Check:');
        console.warn(`   1. User ID ${user_id} is in allowed_users list of journals`);
        console.warn('   2. Journals have is_allow_for_app=True');
        console.warn('   3. Journals are of type cash or bank');
        console.log('🔄 No server journals found, trying local fallback...');
        return this.getLocalJournals();
      }

      return convertedJournals;
    } catch (error) {
      console.error('❌ Error fetching user-allowed journals:', error);
      console.log('🔄 Falling back to local journals...');
      return this.getLocalJournals();
    }
  }

  private static async getLocalJournals(): Promise<Journal[]> {
    try {
      const journals = await PaymentRepository.getActiveJournals();
      const paymentJournals = journals.filter(
        journal =>
          journal.type === 'cash' ||
          journal.type === 'bank' ||
          journal.isPosJournal,
      );

      console.log('💳 Local fallback journals:', paymentJournals.length);
      return paymentJournals;
    } catch (error) {
      console.error('Error fetching local journals:', error);
      return [];
    }
  }

  static async getAvailablePaymentMethods(): Promise<PaymentMethod[]> {
    try {
      const paymentMethods = await PaymentRepository.getInboundPaymentMethods();
      console.log('💳 Available inbound payment methods:', paymentMethods.length);
      console.log('📋 Payment method details:', paymentMethods.map(pm => ({
        id: pm.odooId,
        name: pm.name,
        type: pm.type,
        paymentDirection: pm.paymentDirection,
        journalId: pm.journalId,
      })));
      
      return paymentMethods;
    } catch (error) {
      console.error('Error fetching available payment methods:', error);
      return [];
    }
  }

  static async getJournalById(journalId: number): Promise<Journal | null> {
    try {
      return await PaymentRepository.getJournalByOdooId(journalId);
    } catch (error) {
      console.error('Error fetching journal by ID:', error);
      return null;
    }
  }

  static async getPaymentMethodById(
    paymentMethodId: number,
  ): Promise<PaymentMethod | null> {
    try {
      return await PaymentRepository.getPaymentMethodByOdooId(paymentMethodId);
    } catch (error) {
      console.error('Error fetching payment method by ID:', error);
      return null;
    }
  }

  private static async checkNetworkConnection(): Promise<boolean> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      if (!serverAddress) {
        return false;
      }

      const response = await fetch(`${serverAddress}/web/database/list`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {},
          id: 1,
        }),
        timeout: 5000,
      } as any);

      return response.ok;
    } catch {
      return false;
    }
  }

  static async createDirectPayment(
    paymentData: DirectPaymentData,
  ): Promise<DirectPaymentResult> {
    try {
      console.log('💰 Creating direct payment...', paymentData);
      const paymentMethod = await PaymentRepository.getPaymentMethodByOdooId(
        paymentData.paymentMethodId,
      );
      const journal = await PaymentRepository.getJournalByOdooId(
        paymentData.journalId,
      );

      if (!paymentMethod) {
        return {
          success: false,
          error: 'Payment method not found',
        };
      }

      if (!journal) {
        return {
          success: false,
          error: 'Journal not found',
        };
      }

      const userId = await AsyncStorage.getItem('user_id');
      const userName = await AsyncStorage.getItem('username');
      const companyId = await AsyncStorage.getItem('company_id');

      if (!userId || !userName || !companyId) {
        throw new Error('Missing user session data');
      }

      const reference = `PAY/${new Date().getFullYear()}/${String(
        Date.now(),
      ).slice(-6)}`;

      const appPaymentId = generateAppPaymentId(paymentData.journalId, parseInt(userId, 10));
      console.log('🆔 Generated app_payment_id:', appPaymentId);
      const localPayment = await database.write(async () => {
        return await database.collections
          .get<CustomerPayment>('customer_payments')
          .create(payment => {
            payment.reference = reference;
            payment.appPaymentId = appPaymentId;
            payment.customerId = paymentData.customerId;
            payment.customerName = paymentData.customerName;
            payment.amount = paymentData.amount;
            payment.paymentMethodId = paymentData.paymentMethodId;
            payment.paymentMethodName = paymentMethod.name;
            payment.paymentDate = Date.now();
            payment.description = paymentData.memo || '';
            payment.checkImage = paymentData.checkImage || '';
            payment.checkDate = paymentData.checkDate || '';
            payment.checkNo = paymentData.checkNo || '';
            payment.status = 'draft';
            payment.userId = parseInt(userId, 10);
            payment.userName = userName;
            payment.sessionId = 0;
            payment.companyId = parseInt(companyId, 10);
            payment.isSynced = false;
            payment.needsSync = true;
          });
      });

      const isOnline = await this.checkNetworkConnection();
      let odooId: number | undefined;

      if (isOnline) {
        try {
          odooId = await this.syncPaymentToOdoo(
            localPayment,
            journal,
            paymentData,
          );

          await database.write(async () => {
            await localPayment.update(payment => {
              payment.odooId = odooId;
              payment.isSynced = true;
              payment.needsSync = false;
              payment.status = 'posted';
            });
          });

          console.log('✅ Payment synced with Odoo:', {
            localId: localPayment.id,
            odooId,
            reference,
          });
        } catch (syncError) {
          console.warn(
            '⚠️ Failed to sync payment to Odoo, will retry later:',
            syncError,
          );
          console.warn('Sync error details:', {
            error: syncError instanceof Error ? syncError.message : syncError,
            paymentReference: reference,
            stack: syncError instanceof Error ? syncError.stack : undefined,
          });

        }
      }

      try {
        console.log(`💰 Reducing customer ${paymentData.customerId} outstanding by ${paymentData.amount}`);
        await this.reduceCustomerOutstanding(paymentData.customerId, paymentData.amount);
        console.log('✅ Customer outstanding balance updated successfully');
      } catch (outstandingError) {
        console.warn('⚠️ Failed to update customer outstanding balance:', outstandingError);
      }

      return {
        success: true,
        paymentId: localPayment.id,
        odooId,
        isOffline: !isOnline,
      };
    } catch (error) {
      console.error('❌ Error creating direct payment:', error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : 'Failed to create payment',
      };
    }
  }

  private static async syncPaymentToOdoo(
    payment: CustomerPayment,
    journal: any,
    paymentData: DirectPaymentData,
  ): Promise<number> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !sessionId) {
        throw new Error('Server address or session ID not found');
      }

      console.log('🔄 Starting payment sync to Odoo:', {
        reference: payment.reference,
        customerId: paymentData.customerId,
        amount: paymentData.amount,
        journalId: paymentData.journalId,
      });

      const odooPaymentData: any = {
        name: payment.reference,
        app_payment_id: payment.appPaymentId,
        partner_id: paymentData.customerId,
        amount: paymentData.amount,
        payment_type: paymentData.paymentType || 'inbound',
        partner_type: paymentData.partnerType || 'customer',
        journal_id: paymentData.journalId,
        payment_method_line_id: paymentData.paymentMethodId,
        memo: paymentData.memo || payment.reference,
        date: new Date().toISOString().split('T')[0],
        check_image: paymentData.checkImage || false,
        check_no: paymentData.checkNo || false,
        check_date: paymentData.checkDate || false,
      };

      console.log('📤 Syncing payment to Odoo:', {
        ...odooPaymentData,
        check_image: odooPaymentData.check_image ? '[image data]' : false,
      });

      const response = await fetch(`${serverAddress}/web/dataset/call_kw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${sessionId}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'account.payment',
            method: 'create',
            args: [odooPaymentData],
            kwargs: {},
          },
          id: new Date().getTime(),
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      let data;
      try {
        data = await response.json();
      } catch (parseError) {
        console.error('❌ Failed to parse response as JSON:', parseError);
        throw new Error('Invalid JSON response from server');
      }

      if (data.error) {
        console.error('💥 Odoo API Error Details:', {
          error: data.error,
          paymentData: odooPaymentData,
          response: data,
        });
        
        let errorMessage = 'Odoo API error';
        if (data.error.message) {
          errorMessage = data.error.message;
        } else if (data.error.data?.message) {
          errorMessage = data.error.data.message;
        } else if (data.error.data?.arguments?.[0]) {
          errorMessage = data.error.data.arguments[0];
        }
        
        throw new Error(errorMessage);
      }

      if (!data.result && data.result !== 0) {
        console.error('💥 Unexpected Odoo response format:', data);
        throw new Error('Invalid response from Odoo - no result field');
      }

      const paymentId = data.result;
      console.log('✅ Payment created in Odoo with ID:', paymentId);

      try {
        await this.postPaymentInOdoo(paymentId);
        console.log('✅ Payment posted successfully in Odoo:', paymentId);
      } catch (postError) {
        console.warn('⚠️ Payment created but failed to post in Odoo:', {
          paymentId,
          error: postError instanceof Error ? postError.message : postError,
        });
      }

      return paymentId;
    } catch (error) {
      console.error('❌ Error syncing payment to Odoo:', {
        reference: payment.reference,
        error: error instanceof Error ? error.message : error,
        stack: error instanceof Error ? error.stack?.substring(0, 300) : undefined,
      });
      throw error;
    }
  }
  private static async postPaymentInOdoo(paymentId: number): Promise<void> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !sessionId) {
        throw new Error('Server address or session ID not found');
      }

      const response = await fetch(`${serverAddress}/web/dataset/call_kw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${sessionId}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'account.payment',
            method: 'action_post',
            args: [[paymentId]],
            kwargs: {},
          },
          id: new Date().getTime(),
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      let data;
      try {
        data = await response.json();
      } catch (parseError) {
        console.error('❌ Failed to parse post response as JSON:', parseError);
        throw new Error('Invalid JSON response from server during post');
      }

      if (data.error) {
        console.error('💥 Error posting payment in Odoo:', {
          error: data.error,
          paymentId,
          response: data,
        });
        
        let errorMessage = 'Failed to post payment';
        if (data.error.message) {
          errorMessage = data.error.message;
        } else if (data.error.data?.message) {
          errorMessage = data.error.data.message;
        } else if (data.error.data?.arguments?.[0]) {
          errorMessage = data.error.data.arguments[0];
        }
        
        throw new Error(errorMessage);
      }

      console.log('✅ Payment posted in Odoo:', paymentId);
    } catch (error) {
      console.error('❌ Error posting payment in Odoo:', error);
      throw error;
    }
  }

  static async getPaymentJournals(): Promise<Journal[]> {
    return await this.getAvailableJournals();
  }

  static async getPaymentMethodsForJournal(
    journalId: number,
  ): Promise<PaymentMethod[]> {
    try {
      const paymentMethods = await PaymentRepository.getInboundPaymentMethodsByJournal(journalId);

      console.log(`💳 Loaded inbound payment methods for journal ${journalId}:`, paymentMethods.length);
      console.log('📋 Payment method details:', paymentMethods.map(pm => ({
        id: pm.odooId,
        name: pm.name,
        type: pm.type,
        paymentDirection: pm.paymentDirection,
      })));

      return paymentMethods;
    } catch (error) {
      console.error('Error fetching payment methods for journal:', error);
      return [];
    }
  }

  static async syncUnsyncedPayments(): Promise<number> {
    try {
      console.log('🔄 Syncing unsynced payments...');

      const unsyncedPayments = await database.collections
        .get<CustomerPayment>('customer_payments')
        .query(Q.where('needs_sync', true))
        .fetch();

      if (unsyncedPayments.length === 0) {
        console.log('No unsynced payments found');
        return 0;
      }

      let syncedCount = 0;

      for (const payment of unsyncedPayments) {
        try {
          if (payment.odooId && payment.isSynced) {
            console.log(`⏭️ Skipping already synced payment ${payment.reference} (Odoo ID: ${payment.odooId})`);
            continue;
          }
          const paymentMethod =
            await PaymentRepository.getPaymentMethodByOdooId(
              payment.paymentMethodId,
            );
          if (!paymentMethod) {
            console.warn(`⚠️ Payment method ${payment.paymentMethodId} not found for payment ${payment.reference}`);
            continue;
          }

          const journal = await PaymentRepository.getJournalByOdooId(
            paymentMethod.journalId,
          );
          if (!journal) {
            console.warn(`⚠️ Journal ${paymentMethod.journalId} not found for payment ${payment.reference}`);
            continue;
          }

          const paymentData: DirectPaymentData = {
            customerId: payment.customerId,
            customerName: payment.customerName,
            amount: payment.amount,
            journalId: journal.odooId,
            paymentMethodId: payment.paymentMethodId,
            memo: payment.description || '',
            checkImage: payment.checkImage || undefined,
            checkDate: payment.checkDate || undefined,
            checkNo: payment.checkNo || undefined,
          };

          console.log(`🔄 Syncing payment ${payment.reference} with check data:`, {
            hasCheckImage: !!paymentData.checkImage,
            checkDate: paymentData.checkDate,
            checkNo: paymentData.checkNo,
          });

          const odooId = await this.syncPaymentToOdoo(
            payment,
            journal,
            paymentData,
          );

          await database.write(async () => {
            await payment.update(record => {
              record.odooId = odooId;
              record.isSynced = true;
              record.needsSync = false;
              record.status = 'posted';
            });
          });

          syncedCount++;
          console.log(`✅ Synced payment ${payment.reference} to Odoo ID: ${odooId}`);
        } catch (error) {
          console.error(
            `❌ Failed to sync payment ${payment.reference}:`,
            error,
          );

          if (error instanceof Error) {
            console.error('Error details:', {
              name: error.name,
              message: error.message,
              stack: error.stack?.substring(0, 500),
            });
          } else {
            console.error('Non-Error object thrown:', error);
          }
        }
      }

      console.log(
        `✅ Synced ${syncedCount} of ${unsyncedPayments.length} payments`,
      );
      return syncedCount;
    } catch (error) {
      console.error('❌ Error syncing unsynced payments:', error);
      return 0;
    }
  }
  static async getPaymentById(
    paymentId: string,
  ): Promise<CustomerPayment | null> {
    try {
      return await database.collections
        .get<CustomerPayment>('customer_payments')
        .find(paymentId);
    } catch (error) {
      console.error('Error fetching payment by ID:', error);
      return null;
    }
  }

  static async getAllPayments(): Promise<CustomerPayment[]> {
    try {
      return await database.collections
        .get<CustomerPayment>('customer_payments')
        .query()
        .fetch();
    } catch (error) {
      console.error('Error fetching all payments:', error);
      return [];
    }
  }
  static async getUnsyncedPaymentsCount(): Promise<number> {
    try {
      const unsynced = await database.collections
        .get<CustomerPayment>('customer_payments')
        .query(Q.where('needs_sync', true))
        .fetchCount();
      return unsynced;
    } catch (error) {
      console.error('Error getting unsynced payments count:', error);
      return 0;
    }
  }
}

export default DirectPaymentService;

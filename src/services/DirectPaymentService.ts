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
  checkImage?: string; // Base64 encoded image
  checkDate?: string; // Check date in YYYY-MM-DD format
  checkNo?: string; // Check number
}

export interface DirectPaymentResult {
  success: boolean;
  paymentId?: string;
  odooId?: number;
  error?: string;
  isOffline?: boolean;
}

export class DirectPaymentService {
  /**
   * Reduce customer outstanding balance
   */
  static async reduceCustomerOutstanding(customerId: number, amount: number): Promise<void> {
    try {
      console.log(`👤 Reducing customer ${customerId} outstanding by ${amount}`);

      // First try to find customer in WatermelonDB (for locally created customers)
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

      // If not found in WatermelonDB, try AsyncStorage (for server-synced customers)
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

  /**
   * Get current user ID from AsyncStorage
   */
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

  /**
   * Get session info for API calls
   */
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

  /**
   * Get all available journals for payment selection
   * Filters by is_allow_for_app=True and current user in allowed_users list
   */
  static async getAvailableJournals(): Promise<Journal[]> {
    try {
      console.log('🏦 Fetching user-specific journals...');
      
      // Check if we have session data for server call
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

      // If we can't make server call, use local journals immediately
      if (!canUseServerCall) {
        console.log('🔄 Using local journals due to missing session data');
        return this.getLocalJournals();
      }

      // Make server call with session data
      const { serverAddress, session_id, user_id } = sessionInfo!;

      // Fetch journals with user filtering from Odoo
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.journal',
          method: 'search_read',
          args: [
            [
              ['is_allow_for_app', '=', true],
              ['allowed_users', 'in', [user_id]], // Filter by current user in allowed_users
              ['type', 'in', ['cash', 'bank']], // Only cash and bank journals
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
        // Fallback to local journals if server call fails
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

      // Convert server journals to local Journal objects (simplified)
      const convertedJournals: Journal[] = serverJournals.map((j: any) => ({
        id: `journal_${j.id}`,
        odooId: j.id,
        name: j.name,
        code: j.code || '',
        type: j.type,
        isAllowForApp: true, // Already filtered by this
        isActive: true,
        isPosJournal: j.type === 'cash' || j.type === 'bank',
      } as Journal));

      if (convertedJournals.length === 0) {
        console.warn('⚠️ No user-allowed journals found! Check:');
        console.warn(`   1. User ID ${user_id} is in allowed_users list of journals`);
        console.warn('   2. Journals have is_allow_for_app=True');
        console.warn('   3. Journals are of type cash or bank');
        
        // If no server journals, try local as final fallback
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

  /**
   * Fallback method to get local journals (existing logic)
   */
  private static async getLocalJournals(): Promise<Journal[]> {
    try {
      // Get all active journals from local database
      const journals = await PaymentRepository.getActiveJournals();

      // Filter for payment-relevant journal types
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

  /**
   * Get all available payment methods
   * Only returns inbound payment methods
   */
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

  /**
   * Get journal by ID for validation
   */
  static async getJournalById(journalId: number): Promise<Journal | null> {
    try {
      return await PaymentRepository.getJournalByOdooId(journalId);
    } catch (error) {
      console.error('Error fetching journal by ID:', error);
      return null;
    }
  }

  /**
   * Get payment method by ID for validation
   */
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

  /**
   * Check network connection
   */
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

  /**
   * Create a direct payment using account.payment model
   */
  static async createDirectPayment(
    paymentData: DirectPaymentData,
  ): Promise<DirectPaymentResult> {
    try {
      console.log('💰 Creating direct payment...', paymentData);

      // Validate payment method and journal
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

      // Get current user info
      const userId = await AsyncStorage.getItem('user_id');
      const userName = await AsyncStorage.getItem('username');
      const companyId = await AsyncStorage.getItem('company_id');

      if (!userId || !userName || !companyId) {
        throw new Error('Missing user session data');
      }

      // Generate reference
      const reference = `PAY/${new Date().getFullYear()}/${String(
        Date.now(),
      ).slice(-6)}`;

      // 🆔 Generate unique app_payment_id for duplicate prevention in Odoo
      const appPaymentId = generateAppPaymentId(paymentData.journalId, parseInt(userId, 10));
      console.log('🆔 Generated app_payment_id:', appPaymentId);

      // Create local payment record first
      const localPayment = await database.write(async () => {
        return await database.collections
          .get<CustomerPayment>('customer_payments')
          .create(payment => {
            payment.reference = reference;
            payment.appPaymentId = appPaymentId; // 🆔 Store unique app payment ID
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

      // Try to sync with Odoo if online
      const isOnline = await this.checkNetworkConnection();
      let odooId: number | undefined;

      if (isOnline) {
        try {
          odooId = await this.syncPaymentToOdoo(
            localPayment,
            journal,
            paymentData,
          );

          // Update local record with Odoo ID and sync status
          await database.write(async () => {
            await localPayment.update(payment => {
              payment.odooId = odooId;
              payment.isSynced = true;
              payment.needsSync = false;
              payment.status = 'posted'; // Odoo payments are usually posted immediately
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
          // Keep as unsynced, will be synced later
        }
      }

      // Reduce customer outstanding balance after successful payment creation
      try {
        console.log(`💰 Reducing customer ${paymentData.customerId} outstanding by ${paymentData.amount}`);
        await this.reduceCustomerOutstanding(paymentData.customerId, paymentData.amount);
        console.log('✅ Customer outstanding balance updated successfully');
      } catch (outstandingError) {
        console.warn('⚠️ Failed to update customer outstanding balance:', outstandingError);
        // Don't fail the payment creation if outstanding update fails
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

  /**
   * Sync payment to Odoo using account.payment model
   */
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

      // Prepare payment data for Odoo account.payment model
      const odooPaymentData: any = {
        name: payment.reference, // Payslip reference in the name field
        app_payment_id: payment.appPaymentId, // 🆔 Unique ID for duplicate prevention
        partner_id: paymentData.customerId,
        amount: paymentData.amount,
        payment_type: paymentData.paymentType || 'inbound',
        partner_type: paymentData.partnerType || 'customer',
        journal_id: paymentData.journalId,
        payment_method_line_id: paymentData.paymentMethodId,
        memo: paymentData.memo || payment.reference, // Use 'memo' field for payment reference/notes
        date: new Date().toISOString().split('T')[0], // Payment date - always current date
        check_image: paymentData.checkImage || false, // Add image data if available
        check_no: paymentData.checkNo || false, // Add check number if available
        check_date: paymentData.checkDate || false, // Check date - separate field for check date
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
        
        // Extract more detailed error information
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

      // Post the payment (confirm it)
      try {
        await this.postPaymentInOdoo(paymentId);
        console.log('✅ Payment posted successfully in Odoo:', paymentId);
      } catch (postError) {
        console.warn('⚠️ Payment created but failed to post in Odoo:', {
          paymentId,
          error: postError instanceof Error ? postError.message : postError,
        });
        // Don't throw error here - payment was created successfully
        // The posting failure can be handled separately if needed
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

  /**
   * Post (confirm) payment in Odoo
   */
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
        
        // Extract detailed error information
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

  /**
   * Get available journals for payments (alias for getAvailableJournals)
   */
  static async getPaymentJournals(): Promise<Journal[]> {
    return await this.getAvailableJournals();
  }

  /**
   * Get payment methods for a specific journal
   * Only returns inbound payment methods
   */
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

  /**
   * Sync all unsynced payments to Odoo
   */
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
          // Skip if already synced (prevent duplication)
          if (payment.odooId && payment.isSynced) {
            console.log(`⏭️ Skipping already synced payment ${payment.reference} (Odoo ID: ${payment.odooId})`);
            continue;
          }

          // Get journal for this payment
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

          // Prepare payment data with ALL fields including check details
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

          // Sync to Odoo
          const odooId = await this.syncPaymentToOdoo(
            payment,
            journal,
            paymentData,
          );

          // Update local record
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
          
          // Log detailed error information
          if (error instanceof Error) {
            console.error('Error details:', {
              name: error.name,
              message: error.message,
              stack: error.stack?.substring(0, 500), // Limit stack trace length
            });
          } else {
            console.error('Non-Error object thrown:', error);
          }
          
          // Continue with next payment rather than failing the entire sync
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

  /**
   * Get payment by ID
   */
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

  /**
   * Get all payments
   */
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

  /**
   * Get unsynced payments count
   */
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

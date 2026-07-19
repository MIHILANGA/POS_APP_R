import AsyncStorage from '@react-native-async-storage/async-storage';
import { Q } from '@nozbe/watermelondb';
import database from '../database';
import CustomerPayment from '../database/models/CustomerPayment';
import PaymentRepository from '../database/repo/PaymentRepository';
import Journal from '../database/models/Journal';
import PaymentMethod from '../database/models/PaymentMethod';
import Customer from '../database/models/Customer';
import { generateAppPaymentId } from '../utils/generateUUID';

export interface POSDueOrder {
  id: number;
  pos_reference: string;
  date_order: string;
  amount_total: number;
  invoice_amount_residual: number;
  account_move_id: number | false;
  invoice_payment_state: string;
}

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
  posDueOrderIds?: number[];
}

export interface DirectPaymentResult {
  success: boolean;
  paymentId?: string;
  odooId?: number;
  error?: string;
  isOffline?: boolean;
}

export class DirectPaymentService {
  private static normalizePaymentStatus(status?: string | null): 'draft' | 'validated' | 'cancelled' {
    const normalizedStatus = (status || '').toLowerCase();

    if (['validated', 'posted', 'paid', 'done', 'invoiced', 'in_process'].includes(normalizedStatus)) {
      return 'validated';
    }

    if (['cancelled', 'canceled', 'cancel'].includes(normalizedStatus)) {
      return 'cancelled';
    }

    return 'draft';
  }

  static async reduceCustomerOutstanding(customerId: number, amount: number, fullyPaidOrdersCount: number = 0): Promise<void> {
    try {
      console.log(`👤 Reducing customer ${customerId} outstanding by ${amount}, fully paid orders: ${fullyPaidOrdersCount}`);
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
            const currentUnpaidCount = customer.unpaid_invoices_count || 0;
            const newUnpaidCount = Math.max(0, currentUnpaidCount - fullyPaidOrdersCount);

            await customer.update(record => {
              record.total_due = newOutstanding;
              if (fullyPaidOrdersCount > 0) {
                record.unpaid_invoices_count = newUnpaidCount;
              }
              console.log(`👤 Customer ${customerId} outstanding: ${currentOutstanding} → ${newOutstanding}, unpaid count: ${currentUnpaidCount} → ${newUnpaidCount}`);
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
              const currentUnpaidCount = customer.unpaid_invoices_count || 0;
              const newUnpaidCount = Math.max(0, currentUnpaidCount - fullyPaidOrdersCount);

              customers[customerIndex].total_due = newOutstanding;
              if (fullyPaidOrdersCount > 0) {
                customers[customerIndex].unpaid_invoices_count = newUnpaidCount;
              }
              await AsyncStorage.setItem('localCustomers', JSON.stringify(customers));

              console.log(`👤 Customer ${customerId} outstanding: ${currentOutstanding} → ${newOutstanding}, unpaid count: ${currentUnpaidCount} → ${newUnpaidCount}`);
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
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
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
      if (!serverAddress) missing.push('lastServerAddress');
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
        headers: { 'Content-Type': 'application/json' },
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

  static async getCustomerDueOrders(customerId: number): Promise<POSDueOrder[]> {
    try {
      console.log('📋 Fetching due orders for customer:', customerId);

      // Try to fetch from server first
      try {
        const sessionInfo = await this.getSessionInfo();
        const { serverAddress, session_id } = sessionInfo;

        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.order',
            method: 'search_read',
            args: [
              [
                ['partner_id', 'child_of', customerId],
                ['state', 'in', ['paid', 'done', 'invoiced']],
                ['account_move', '!=', false],
                ['account_move.move_type', '=', 'out_invoice'],
                ['account_move.payment_state', 'in', ['not_paid', 'partial']],
              ],
              [
                'id',
                'pos_reference',
                'date_order',
                'amount_total',
                'invoice_amount_residual',
                'invoice_payment_state',
                'account_move',
              ],
            ],
            kwargs: { limit: 100 },
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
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
          console.error('❌ Error fetching due orders from server:', data.error);
          throw new Error('Server error');
        }

        const orders = data.result || [];
        const filteredOrders = orders.filter(
          (order: any) => order.invoice_amount_residual > 0
        );

        console.log(`✅ Found ${filteredOrders.length} due orders from server for customer ${customerId}`);

        // Save to local DB for offline use
        await this.saveDueOrdersToLocal(customerId, filteredOrders);

        return filteredOrders.map((order: any) => ({
          id: order.id,
          pos_reference: order.pos_reference,
          date_order: order.date_order,
          amount_total: order.amount_total,
          invoice_amount_residual: order.invoice_amount_residual,
          account_move_id: order.account_move,
          invoice_payment_state: order.invoice_payment_state,
        }));
      } catch (networkError) {
        console.log('⚠️ Network error or offline, fetching from local DB...');

        // Fallback to local database
        const localOrders = await database.collections
          .get('pos_due_orders')
          .query(Q.where('customer_id', customerId), Q.where('invoice_amount_residual', Q.gt(0)))
          .fetch();

        console.log(`📱 Found ${localOrders.length} due orders from local DB for customer ${customerId}`);

        return localOrders.map((order: any) => ({
          id: order.odooId,
          pos_reference: order.posReference,
          date_order: order.dateOrder,
          amount_total: order.amountTotal,
          invoice_amount_residual: order.invoiceAmountResidual,
          account_move_id: order.accountMoveId,
          invoice_payment_state: order.invoicePaymentState,
        }));
      }
    } catch (error) {
      console.error('❌ Error fetching customer due orders:', error);
      return [];
    }
  }

  static async saveDueOrdersToLocal(customerId: number, orders: any[]): Promise<void> {
    try {
      await database.write(async () => {
        const posDueOrdersCollection = database.collections.get('pos_due_orders');

        // Delete existing orders for this customer
        const existingOrders = await posDueOrdersCollection
          .query(Q.where('customer_id', customerId))
          .fetch();

        for (const order of existingOrders) {
          await order.destroyPermanently();
        }

        // Insert new orders
        for (const order of orders) {
          await posDueOrdersCollection.create((newOrder: any) => {
            newOrder.odooId = order.id;
            newOrder.customerId = customerId;
            newOrder.posReference = order.pos_reference;
            newOrder.dateOrder = order.date_order;
            newOrder.amountTotal = order.amount_total;
            newOrder.invoiceAmountResidual = order.invoice_amount_residual;
            newOrder.accountMoveId = typeof order.account_move === 'number' ? order.account_move : order.account_move[0];
            newOrder.invoicePaymentState = order.invoice_payment_state;
          });
        }

        console.log(`💾 Saved ${orders.length} due orders to local DB for customer ${customerId}`);
      });
    } catch (error) {
      console.error('❌ Error saving due orders to local DB:', error);
    }
  }

  static async getOrdersByIds(orderIds: number[]): Promise<POSDueOrder[]> {
    try {
      if (!orderIds || orderIds.length === 0) {
        return [];
      }

      console.log('📋 Fetching orders by IDs:', orderIds);

      // Try server first
      try {
        const sessionInfo = await this.getSessionInfo();
        const { serverAddress, session_id } = sessionInfo;

        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.order',
            method: 'search_read',
            args: [
              [['id', 'in', orderIds]],
              [
                'id',
                'pos_reference',
                'date_order',
                'amount_total',
                'invoice_amount_residual',
                'invoice_payment_state',
                'account_move',
              ],
            ],
            kwargs: {},
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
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
          console.error('❌ Error fetching orders by IDs from server:', data.error);
          throw new Error('Server error');
        }

        const orders = data.result || [];
        console.log(`✅ Found ${orders.length} orders by IDs from server`);

        return orders.map((order: any) => ({
          id: order.id,
          pos_reference: order.pos_reference,
          date_order: order.date_order,
          amount_total: order.amount_total,
          invoice_amount_residual: order.invoice_amount_residual,
          account_move_id: order.account_move,
          invoice_payment_state: order.invoice_payment_state,
        }));
      } catch (networkError) {
        console.log('⚠️ Network error or offline, fetching from local DB...');

        // Fallback to local database
        const localOrders = await database.collections
          .get('pos_due_orders')
          .query(Q.where('odoo_id', Q.oneOf(orderIds)))
          .fetch();

        console.log(`📱 Found ${localOrders.length} orders from local DB`);

        return localOrders.map((order: any) => ({
          id: order.odooId,
          pos_reference: order.posReference,
          date_order: order.dateOrder,
          amount_total: order.amountTotal,
          invoice_amount_residual: order.invoiceAmountResidual,
          account_move_id: order.accountMoveId,
          invoice_payment_state: order.invoicePaymentState,
        }));
      }
    } catch (error) {
      console.error('❌ Error fetching orders by IDs:', error);
      return [];
    }
  }

  static async createDirectPayment(
    paymentData: DirectPaymentData,
  ): Promise<DirectPaymentResult> {
    try {
      console.log('💰 Creating direct payment...', paymentData);

      // Calculate how many orders will be FULLY paid by allocating payment across orders
      let fullyPaidOrdersCount = 0;
      if (paymentData.posDueOrderIds && paymentData.posDueOrderIds.length > 0) {
        try {
          const orders = await this.getOrdersByIds(paymentData.posDueOrderIds);

          // Sort orders by residual amount (smallest first) to maximize fully paid count
          const sortedOrders = [...orders].sort((a, b) => a.invoice_amount_residual - b.invoice_amount_residual);

          let remainingPayment = paymentData.amount;

          // Allocate payment to each order in sequence
          for (const order of sortedOrders) {
            if (remainingPayment >= order.invoice_amount_residual) {
              // This order will be fully paid
              fullyPaidOrdersCount++;
              remainingPayment -= order.invoice_amount_residual;
              console.log(`✅ Order ${order.pos_reference} (${order.invoice_amount_residual}) will be fully paid`);
            } else {
              // This order will be partially paid
              console.log(`⚠️ Order ${order.pos_reference} will be partially paid (${remainingPayment} of ${order.invoice_amount_residual})`);
              break; // No more orders can be fully paid
            }
          }

          console.log(`📊 Payment allocation: ${fullyPaidOrdersCount} of ${orders.length} orders will be fully paid`);
        } catch (error) {
          console.error('❌ Error calculating fully paid orders:', error);
        }
      }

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
            payment.posDueOrderIds = paymentData.posDueOrderIds ? JSON.stringify(paymentData.posDueOrderIds) : '';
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
              payment.status = 'validated';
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
        console.log(`💰 Reducing customer ${paymentData.customerId} outstanding by ${paymentData.amount}, fully paid orders: ${fullyPaidOrdersCount}`);
        await this.reduceCustomerOutstanding(paymentData.customerId, paymentData.amount, fullyPaidOrdersCount);
        console.log('✅ Customer outstanding balance and unpaid count updated successfully');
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

      // 🔍 Check if cheque_nb or x_studio_cheque_date fields exist in Odoo's account.payment model via fields_get (bypasses access restrictions)
      const existingFields = new Set<string>();
      try {
        const fieldsResponse = await fetch(`${serverAddress}/web/dataset/call_kw`, {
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
              method: 'fields_get',
              args: [['cheque_nb', 'x_studio_cheque_date'], ['type']],
              kwargs: {},
            },
            id: new Date().getTime(),
          }),
        });
        const fieldsData = await fieldsResponse.json();
        if (fieldsData.result) {
          Object.keys(fieldsData.result).forEach((fieldName) => {
            existingFields.add(fieldName);
          });
          console.log('🔍 Checked Odoo account.payment fields via fields_get. Found:', Array.from(existingFields));
        } else if (fieldsData.error) {
          console.warn('⚠️ Odoo returned error for fields_get:', fieldsData.error);
        }
      } catch (e) {
        console.warn('⚠️ Failed to call fields_get on account.payment:', e);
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

      if (existingFields.has('cheque_nb')) {
        odooPaymentData.cheque_nb = paymentData.checkNo || false;
      }
      if (existingFields.has('x_studio_cheque_date')) {
        odooPaymentData.x_studio_cheque_date = paymentData.checkDate || false;
      }

      // Only include pos_due_order_ids if there are actual order IDs to link
      if (paymentData.posDueOrderIds && paymentData.posDueOrderIds.length > 0) {
        odooPaymentData.pos_due_order_ids = [[6, 0, paymentData.posDueOrderIds]];
        console.log('🔗 Linking payment to POS orders:', paymentData.posDueOrderIds);
      }

      console.log('📤 Syncing payment to Odoo:', {
        reference: payment.reference,
        partner_id: odooPaymentData.partner_id,
        amount: odooPaymentData.amount,
        journal_id: odooPaymentData.journal_id,
        payment_method_line_id: odooPaymentData.payment_method_line_id,
        has_check_image: !!paymentData.checkImage,
        pos_due_order_ids: odooPaymentData.pos_due_order_ids || 'none',
        memo: odooPaymentData.memo,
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
            posDueOrderIds: payment.posDueOrderIds ? JSON.parse(payment.posDueOrderIds) : undefined,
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
              record.status = 'validated';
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

  static async fetchPaymentsFromServer(): Promise<number> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');
      const userIdStr = await AsyncStorage.getItem('user_id');
      const userName = await AsyncStorage.getItem('username') || '';
      const companyIdStr = await AsyncStorage.getItem('company_id');

      if (!serverAddress || !sessionId || !userIdStr) {
        console.warn('⚠️ fetchPaymentsFromServer: missing session info, skipping');
        return 0;
      }

      const userId = parseInt(userIdStr, 10);
      const companyId = companyIdStr ? parseInt(companyIdStr, 10) : 0;

      console.log('📥 Fetching payments from Odoo server for user:', userId);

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
            method: 'search_read',
            args: [[['create_uid', '=', userId], ['payment_type', '=', 'inbound']]],
            kwargs: {
              fields: [
                'id', 'name', 'app_payment_id', 'partner_id', 'amount', 'date',
                'state', 'payment_method_line_id', 'journal_id', 'memo',
                'check_no', 'check_date', 'check_image', 'ref',
              ],
              limit: 200,
              order: 'date desc',
            },
          },
          id: Date.now(),
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error: ${response.status}`);
      }

      const data = await response.json();
      if (data.error) {
        throw new Error(data.error.data?.message || data.error.message || 'Odoo API error');
      }

      const serverPayments: any[] = data.result || [];
      console.log(`📥 Fetched ${serverPayments.length} payments from server`);

      if (serverPayments.length === 0) {
        return 0;
      }

      const collection = database.collections.get<CustomerPayment>('customer_payments');
      const allLocal = await collection.query().fetch();

      // Build lookup maps for deduplication — use > 0 check, NOT truthy, to handle 0 default
      const byOdooId = new Map<number, CustomerPayment>();
      const byAppPaymentId = new Map<string, CustomerPayment>();
      const byReference = new Map<string, CustomerPayment>();

      for (const p of allLocal) {
        const raw = (p as any)._raw;
        if (raw.odoo_id > 0) {
          byOdooId.set(raw.odoo_id, p);
        }
        if (raw.app_payment_id) {
          byAppPaymentId.set(raw.app_payment_id, p);
        }
        if (raw.reference) {
          byReference.set(raw.reference, p);
        }
      }

      let upserted = 0;

      await database.write(async () => {
        for (const sp of serverPayments) {
          const odooId: number = sp.id;
          const appPaymentId: string = sp.app_payment_id || '';
          const serverRef: string = sp.name || '';
          const status = this.normalizePaymentStatus(sp.state);

          // Check all three keys — if ANY match, this record already exists locally
          const existing =
            byOdooId.get(odooId) ||
            (appPaymentId ? byAppPaymentId.get(appPaymentId) : undefined) ||
            (serverRef ? byReference.get(serverRef) : undefined);

          if (existing) {
            const raw = (existing as any)._raw;
            const needsUpdate =
              raw.status !== status ||
              (raw.odoo_id !== odooId && odooId > 0) ||
              (!raw.check_date && sp.check_date) ||
              (!raw.check_no && (sp.check_no || sp.ref));

            if (needsUpdate) {
              await existing.update((rec: any) => {
                rec.status = status;
                if (odooId > 0) {
                  rec.odooId = odooId;
                }
                if (appPaymentId) {
                  rec.appPaymentId = appPaymentId;
                }
                if (sp.check_no || sp.ref) {
                  rec.checkNo = sp.check_no || sp.ref;
                }
                if (sp.check_date) {
                  rec.checkDate = sp.check_date;
                }
                if (sp.check_image) {
                  rec.checkImage = sp.check_image;
                }
                rec.isSynced = true;
                rec.needsSync = false;
              });
              upserted++;
            }
          } else {
            // Genuinely new payment from server — create local record
            const customerId: number = Array.isArray(sp.partner_id) ? sp.partner_id[0] : (sp.partner_id || 0);
            const customerName: string = Array.isArray(sp.partner_id) ? sp.partner_id[1] : '';
            const paymentMethodId: number = Array.isArray(sp.payment_method_line_id) ? sp.payment_method_line_id[0] : 0;
            const paymentMethodName: string = Array.isArray(sp.payment_method_line_id) ? sp.payment_method_line_id[1] : '';
            const paymentDate: number = sp.date ? new Date(sp.date).getTime() : Date.now();

            await collection.create((rec: any) => {
              rec.odooId = odooId;
              rec.reference = serverRef || `PAY/${odooId}`;
              rec.appPaymentId = appPaymentId;
              rec.customerId = customerId;
              rec.customerName = customerName;
              rec.amount = sp.amount || 0;
              rec.paymentMethodId = paymentMethodId;
              rec.paymentMethodName = paymentMethodName;
              rec.paymentDate = paymentDate;
              rec.description = sp.memo || '';
              rec.checkImage = sp.check_image || '';
              rec.checkDate = sp.check_date || '';
              rec.checkNo = sp.check_no || sp.ref || '';
              rec.posDueOrderIds = '';
              rec.status = status;
              rec.userId = userId;
              rec.userName = userName;
              rec.sessionId = 0;
              rec.companyId = companyId;
              rec.isSynced = true;
              rec.needsSync = false;
            });
            upserted++;
          }
        }
      });

      console.log(`✅ Upserted ${upserted} payments from server into local DB`);
      return upserted;
    } catch (error) {
      console.error('❌ Error fetching payments from server:', error);
      return 0;
    }
  }

  static async deduplicateLocalPayments(): Promise<number> {
    try {
      const collection = database.collections.get<CustomerPayment>('customer_payments');
      const allLocal = await collection.query().fetch();

      if (allLocal.length === 0) {
        return 0;
      }

      // Group records by the best unique key available
      // Priority: app_payment_id > reference
      const groups = new Map<string, CustomerPayment[]>();

      for (const p of allLocal) {
        const raw = (p as any)._raw;
        // Use app_payment_id as the primary dedup key (most specific)
        // Fall back to reference (payment name)
        const key = (raw.app_payment_id && raw.app_payment_id.trim())
          ? `app:${raw.app_payment_id.trim()}`
          : `ref:${(raw.reference || '').trim()}`;

        if (!key || key === 'ref:') {
          continue; // can't dedup without a key
        }

        const group = groups.get(key) || [];
        group.push(p);
        groups.set(key, group);
      }

      const toDelete: CustomerPayment[] = [];

      for (const [, group] of groups) {
        if (group.length <= 1) {
          continue;
        }

        // Sort: prefer records with odoo_id > 0 first, then by created_at desc
        group.sort((a, b) => {
          const aRaw = (a as any)._raw;
          const bRaw = (b as any)._raw;
          const aHasOdoo = (aRaw.odoo_id || 0) > 0 ? 1 : 0;
          const bHasOdoo = (bRaw.odoo_id || 0) > 0 ? 1 : 0;
          if (bHasOdoo !== aHasOdoo) {
            return bHasOdoo - aHasOdoo;
          }
          return (bRaw.created_at || 0) - (aRaw.created_at || 0);
        });

        // Keep first (best), mark rest for deletion
        for (let i = 1; i < group.length; i++) {
          toDelete.push(group[i]);
        }
      }

      if (toDelete.length === 0) {
        console.log('✅ No duplicate payments found in local DB');
        return 0;
      }

      console.log(`🧹 Removing ${toDelete.length} duplicate payment records from local DB`);

      await database.write(async () => {
        for (const dup of toDelete) {
          await dup.destroyPermanently();
        }
      });

      console.log(`✅ Removed ${toDelete.length} duplicates`);
      return toDelete.length;
    } catch (error) {
      console.error('❌ Error deduplicating local payments:', error);
      return 0;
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

  /**
   * Fetches direct payments from Odoo backend for the current session/day
   */
  static async fetchSessionDirectPayments(sessionStartMs: number): Promise<Array<{ paymentMethodName: string; totalAmount: number; count: number }>> {
    try {
      console.log('🌐 Fetching session direct payments from Odoo backend...');
      const sessionInfo = await this.getSessionInfo();
      const { serverAddress, session_id, user_id } = sessionInfo;

      // Use UTC ISO string for create_date comparison (Odoo stores create_date in UTC)
      // We convert the timestamp to YYYY-MM-DD HH:MM:SS format
      const sessionStartUtc = new Date(sessionStartMs).toISOString().replace('T', ' ').substring(0, 19);

      console.log(`🔍 Querying account.payment for user ${user_id} since ${sessionStartUtc} (UTC)`);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.payment',
          method: 'search_read',
          args: [
            [
              ['partner_type', '=', 'customer'],
              ['payment_type', '=', 'inbound'],
              ['create_uid', '=', user_id],
              ['create_date', '>=', sessionStartUtc],
              ['state', 'not in', ['draft', 'cancel']],
            ],
            ['amount', 'journal_id', 'ref', 'create_uid', 'date']
          ],
          kwargs: { limit: 1000 },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/account.payment/search_read`, {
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
        console.error('❌ Error fetching direct payments from server:', data.error);
        throw new Error(data.error.message || 'Server error');
      }

      const payments = data.result || [];
      console.log(`✅ Found ${payments.length} direct payments from Odoo backend`);

      const directMap: Record<string, { totalAmount: number; count: number }> = {};
      for (const p of payments) {
        const journalName = Array.isArray(p.journal_id) ? p.journal_id[1] : 'Unknown Journal';
        const amount = p.amount || 0;

        if (!directMap[journalName]) {
          directMap[journalName] = { totalAmount: 0, count: 0 };
        }
        directMap[journalName].totalAmount += amount;
        directMap[journalName].count += 1;
      }

      return Object.entries(directMap)
        .map(([name, val]) => ({
          paymentMethodName: name,
          totalAmount: val.totalAmount,
          count: val.count
        }))
        .sort((a, b) => b.totalAmount - a.totalAmount);

    } catch (error) {
      console.error('❌ Error in fetchSessionDirectPayments:', error);
      throw error;
    }
  }

  /**
   * Fetches the start_at time for a given POS session from Odoo
   */
  static async getSessionStartTime(posSessionId: number): Promise<number> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const odooSessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !odooSessionId) {
        throw new Error('Missing server address or odoo session ID');
      }

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `session_id=${odooSessionId}` },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.session',
            method: 'read',
            args: [[posSessionId], ['start_at']],
            kwargs: {},
          },
          id: Date.now(),
        }),
      });

      const data = await response.json();
      const startAt: string | undefined = data?.result?.[0]?.start_at;
      if (startAt) {
        return new Date(startAt.replace(' ', 'T') + 'Z').getTime();
      }

      // Default fallback: start of today
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return today.getTime();
    } catch (error) {
      console.warn('⚠️ Could not fetch session start_at:', error);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return today.getTime();
    }
  }

  /**
   * Fetches detailed direct payments from Odoo backend for the current session
   */
  static async fetchSessionDirectPaymentDetails(sessionStartMs: number): Promise<Array<{
    reference: string;
    customerName: string;
    date: Date;
    amount: number;
    journalName: string;
  }>> {
    try {
      const sessionInfo = await this.getSessionInfo();
      const { serverAddress, session_id, user_id } = sessionInfo;

      const sessionStartUtc = new Date(sessionStartMs).toISOString().replace('T', ' ').substring(0, 19);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.payment',
          method: 'search_read',
          args: [
            [
              ['partner_type', '=', 'customer'],
              ['payment_type', '=', 'inbound'],
              ['create_uid', '=', user_id],
              ['create_date', '>=', sessionStartUtc],
              ['state', 'not in', ['draft', 'cancel']],
            ],
            ['amount', 'journal_id', 'ref', 'partner_id', 'date', 'create_date']
          ],
          kwargs: { limit: 1000 },
        },
        id: Date.now(),
      };

      const resp = await fetch(`${serverAddress}/web/dataset/call_kw/account.payment/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await resp.json();
      if (data.error) throw new Error(data.error.message || 'Server error');

      const payments = data.result || [];
      return payments.map((p: any) => ({
        reference: p.ref || p.id.toString(),
        customerName: Array.isArray(p.partner_id) ? p.partner_id[1] : 'Unknown Customer',
        date: new Date(p.create_date + 'Z'),
        amount: p.amount || 0,
        journalName: Array.isArray(p.journal_id) ? p.journal_id[1] : 'Unknown Journal',
      }));
    } catch (error) {
      console.error('❌ Error in fetchSessionDirectPaymentDetails:', error);
      throw error;
    }
  }

  /**
   * Fetches detailed direct payments from local WatermelonDB
   */
  static async fetchLocalDirectPaymentDetails(sessionStartMs: number): Promise<Array<{
    reference: string;
    customerName: string;
    date: Date;
    amount: number;
    journalName: string;
  }>> {
    try {
      const { default: database } = await import('../database');
      const userId = await AsyncStorage.getItem('user_id');
      const currentUserId = userId ? parseInt(userId, 10) : null;
      const nowMs = Date.now();

      const allPM = await this.getAvailablePaymentMethods();
      const pmIdToJournal: Record<number, string> = {};
      for (const pm of allPM) {
        const jId = (pm as any).journalId;
        if (jId) {
          const journal = await this.getJournalById(jId);
          if (journal) pmIdToJournal[(pm as any).odooId] = (journal as any).name;
        }
      }

      const allCPs = await database.collections.get('customer_payments').query().fetch();
      const detailedPayments = [];

      for (const cp of allCPs) {
        const raw = (cp as any)._raw;
        const ts: number = raw.payment_date ?? 0;
        const tsMs = ts > 1e10 ? ts : ts * 1000;
        const status: string = raw.status ?? '';
        const cpUserId: number = raw.user_id;

        if (
          tsMs >= sessionStartMs &&
          tsMs <= nowMs &&
          status !== 'cancelled' &&
          (!currentUserId || cpUserId === currentUserId)
        ) {
          const pmId: number = raw.payment_method_id ?? 0;
          const journalName = (pmId && pmIdToJournal[pmId])
            ? pmIdToJournal[pmId]
            : (raw.payment_method_name ?? 'Unknown');

          detailedPayments.push({
            reference: raw.reference || `CP-${raw.odoo_id || cp.id}`,
            customerName: raw.customer_name || raw.partner_name || 'Unknown Customer',
            date: new Date(tsMs),
            amount: raw.amount || 0,
            journalName: journalName,
          });
        }
      }

      return detailedPayments.sort((a, b) => b.date.getTime() - a.date.getTime());
    } catch (error) {
      console.error('❌ Error in fetchLocalDirectPaymentDetails:', error);
      return [];
    }
  }
}


export default DirectPaymentService;

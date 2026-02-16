import AsyncStorage from '@react-native-async-storage/async-storage';
import {CustomerPaymentRepo} from '../database/repo/CustomerPaymentRepo';
import CustomerPayment from '../database/models/CustomerPayment';

export class CustomerPaymentService {

  // Create a new customer payment
  static async createPayment(paymentData: {
    customerId: number;
    customerName: string;
    amount: number;
    paymentMethodId: number;
    paymentMethodName: string;
    description?: string;
  }): Promise<CustomerPayment> {
    try {
      // Get current user info from storage
      const userId = await AsyncStorage.getItem('user_id');
      const userName = await AsyncStorage.getItem('username');
      const sessionId = await AsyncStorage.getItem('session_id');
      const companyId = await AsyncStorage.getItem('company_id');

      if (!userId || !userName || !sessionId || !companyId) {
        throw new Error('Missing user session data');
      }

      // Generate reference
      const reference = await CustomerPaymentRepo.generateReference();

      const payment = await CustomerPaymentRepo.createPayment({
        reference,
        customerId: paymentData.customerId,
        customerName: paymentData.customerName,
        amount: paymentData.amount,
        paymentMethodId: paymentData.paymentMethodId,
        paymentMethodName: paymentData.paymentMethodName,
        paymentDate: Date.now(),
        description: paymentData.description,
        userId: parseInt(userId, 10),
        userName,
        sessionId: parseInt(sessionId, 10),
        companyId: parseInt(companyId, 10),
      });

      console.log('✅ Payment created:', {
        id: payment.id,
        reference: payment.reference,
        amount: payment.amount,
        customer: payment.customerName,
      });

      return payment;
    } catch (error) {
      console.error('❌ Error creating payment:', error);
      throw error;
    }
  }

  // Get payments for current user
  static async getUserPayments(): Promise<CustomerPayment[]> {
    try {
      const userId = await AsyncStorage.getItem('user_id');
      if (!userId) {
        throw new Error('User not logged in');
      }

      return await CustomerPaymentRepo.getPaymentsByUser(parseInt(userId, 10));
    } catch (error) {
      console.error('❌ Error fetching user payments:', error);
      throw error;
    }
  }

  // Validate a payment
  static async validatePayment(paymentId: string): Promise<CustomerPayment> {
    try {
      const payment = await CustomerPaymentRepo.updatePaymentStatus(paymentId, 'validated');
      console.log('✅ Payment validated:', payment.reference);
      return payment;
    } catch (error) {
      console.error('❌ Error validating payment:', error);
      throw error;
    }
  }

  // Cancel a payment
  static async cancelPayment(paymentId: string): Promise<CustomerPayment> {
    try {
      const payment = await CustomerPaymentRepo.updatePaymentStatus(paymentId, 'cancelled');
      console.log('❌ Payment cancelled:', payment.reference);
      return payment;
    } catch (error) {
      console.error('❌ Error cancelling payment:', error);
      throw error;
    }
  }

  // Sync payments to Odoo
  static async syncPaymentsToOdoo(): Promise<void> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !sessionId) {
        throw new Error('Missing server configuration');
      }

      const unsyncedPayments = await CustomerPaymentRepo.getUnsyncedPayments();
      console.log(`🔄 Syncing ${unsyncedPayments.length} payments to Odoo...`);

      for (const payment of unsyncedPayments) {
        try {
          await this.syncSinglePaymentToOdoo(payment, serverAddress, sessionId);
        } catch (error) {
          console.error(`❌ Failed to sync payment ${payment.reference}:`, error);
          // Continue with other payments
        }
      }

      console.log('✅ Payment sync completed');
    } catch (error) {
      console.error('❌ Error syncing payments:', error);
      throw error;
    }
  }

  // Sync a single payment to Odoo
  private static async syncSinglePaymentToOdoo(
    payment: CustomerPayment,
    serverAddress: string,
    sessionId: string
  ): Promise<void> {
    try {
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.payment',
          method: 'create',
          args: [{
            partner_id: payment.customerId,
            amount: payment.amount,
            payment_method_id: payment.paymentMethodId,
            payment_date: new Date(payment.paymentDate).toISOString().split('T')[0],
            ref: payment.reference,
            communication: payment.description || '',
            payment_type: 'inbound',
            partner_type: 'customer',
            journal_id: 1, // Default journal, could be dynamic
            state: payment.status === 'validated' ? 'posted' : 'draft',
          }],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.payment/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (data.error) {
        throw new Error(data.error.message || 'Unknown Odoo error');
      }

      const odooId = data.result;
      await CustomerPaymentRepo.markAsSynced(payment.id, odooId);

      console.log(`✅ Synced payment ${payment.reference} to Odoo (ID: ${odooId})`);
    } catch (error) {
      console.error(`❌ Error syncing payment ${payment.reference}:`, error);
      throw error;
    }
  }

  // Get payment by ID
  static async getPaymentById(paymentId: string): Promise<CustomerPayment> {
    try {
      return await CustomerPaymentRepo.getPaymentById(paymentId);
    } catch (error) {
      console.error('❌ Error fetching payment:', error);
      throw error;
    }
  }

  // Get payments by customer
  static async getPaymentsByCustomer(customerId: number): Promise<CustomerPayment[]> {
    try {
      return await CustomerPaymentRepo.getPaymentsByCustomer(customerId);
    } catch (error) {
      console.error('❌ Error fetching customer payments:', error);
      throw error;
    }
  }

  // Format payment data for display
  static formatPaymentForDisplay(payment: CustomerPayment) {
    return {
      id: payment.id,
      reference: payment.reference,
      customerName: payment.customerName,
      amount: payment.amount.toFixed(2),
      paymentMethodName: payment.paymentMethodName,
      paymentDate: new Date(payment.paymentDate).toLocaleDateString(),
      status: payment.status,
      description: payment.description || '',
      isSynced: payment.isSynced,
      appPaymentId: payment.appPaymentId, // 🆔 Include app_payment_id for display
    };
  }

  // Generate receipt data for printing
  static generateReceiptData(payment: CustomerPayment) {
    return {
      type: 'PAYMENT_RECEIPT',
      reference: payment.reference,
      date: new Date(payment.paymentDate).toLocaleString(),
      customer: {
        name: payment.customerName,
      },
      payment: {
        amount: payment.amount.toFixed(2),
        method: payment.paymentMethodName,
        description: payment.description || '',
      },
      user: payment.userName,
      status: payment.status.toUpperCase(),
    };
  }
}

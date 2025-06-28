import {Q} from '@nozbe/watermelondb';
import database from '../index';
import CustomerPayment from '../models/CustomerPayment';

export class CustomerPaymentRepo {
  
  // Get all customer payments for a specific user
  static async getPaymentsByUser(userId: number): Promise<CustomerPayment[]> {
    try {
      const paymentsCollection = database.collections.get<CustomerPayment>('customer_payments');
      return await paymentsCollection
        .query(Q.where('user_id', userId), Q.sortBy('payment_date', Q.desc))
        .fetch();
    } catch (error) {
      console.error('Error fetching payments by user:', error);
      throw error;
    }
  }

  // Get all unsynced customer payments
  static async getUnsyncedPayments(): Promise<CustomerPayment[]> {
    try {
      const paymentsCollection = database.collections.get<CustomerPayment>('customer_payments');
      return await paymentsCollection
        .query(Q.where('needs_sync', true), Q.where('is_synced', false))
        .fetch();
    } catch (error) {
      console.error('Error fetching unsynced payments:', error);
      throw error;
    }
  }

  // Create a new customer payment
  static async createPayment(paymentData: {
    reference: string;
    customerId: number;
    customerName: string;
    amount: number;
    paymentMethodId: number;
    paymentMethodName: string;
    paymentDate: number;
    description?: string;
    userId: number;
    userName: string;
    sessionId: number;
    companyId: number;
  }): Promise<CustomerPayment> {
    try {
      return await database.write(async () => {
        const paymentsCollection = database.collections.get<CustomerPayment>('customer_payments');
        return await paymentsCollection.create((payment) => {
          payment.reference = paymentData.reference;
          payment.customerId = paymentData.customerId;
          payment.customerName = paymentData.customerName;
          payment.amount = paymentData.amount;
          payment.paymentMethodId = paymentData.paymentMethodId;
          payment.paymentMethodName = paymentData.paymentMethodName;
          payment.paymentDate = paymentData.paymentDate;
          payment.description = paymentData.description || '';
          payment.status = 'draft';
          payment.userId = paymentData.userId;
          payment.userName = paymentData.userName;
          payment.sessionId = paymentData.sessionId;
          payment.companyId = paymentData.companyId;
          payment.isSynced = false;
          payment.needsSync = true;
        });
      });
    } catch (error) {
      console.error('Error creating payment:', error);
      throw error;
    }
  }

  // Update payment status
  static async updatePaymentStatus(paymentId: string, status: 'draft' | 'validated' | 'cancelled'): Promise<CustomerPayment> {
    try {
      return await database.write(async () => {
        const payment = await database.collections.get<CustomerPayment>('customer_payments').find(paymentId);
        return await payment.update((record) => {
          record.status = status;
          record.needsSync = true;
        });
      });
    } catch (error) {
      console.error('Error updating payment status:', error);
      throw error;
    }
  }

  // Mark payment as synced
  static async markAsSynced(paymentId: string, odooId: number): Promise<CustomerPayment> {
    try {
      return await database.write(async () => {
        const payment = await database.collections.get<CustomerPayment>('customer_payments').find(paymentId);
        return await payment.update((record) => {
          record.odooId = odooId;
          record.isSynced = true;
          record.needsSync = false;
        });
      });
    } catch (error) {
      console.error('Error marking payment as synced:', error);
      throw error;
    }
  }

  // Get payment by ID
  static async getPaymentById(paymentId: string): Promise<CustomerPayment> {
    try {
      const paymentsCollection = database.collections.get<CustomerPayment>('customer_payments');
      return await paymentsCollection.find(paymentId);
    } catch (error) {
      console.error('Error fetching payment by ID:', error);
      throw error;
    }
  }

  // Delete payment
  static async deletePayment(paymentId: string): Promise<void> {
    try {
      await database.write(async () => {
        const payment = await database.collections.get<CustomerPayment>('customer_payments').find(paymentId);
        await payment.destroyPermanently();
      });
    } catch (error) {
      console.error('Error deleting payment:', error);
      throw error;
    }
  }

  // Get payments by customer
  static async getPaymentsByCustomer(customerId: number): Promise<CustomerPayment[]> {
    try {
      const paymentsCollection = database.collections.get<CustomerPayment>('customer_payments');
      return await paymentsCollection
        .query(Q.where('customer_id', customerId), Q.sortBy('payment_date', Q.desc))
        .fetch();
    } catch (error) {
      console.error('Error fetching payments by customer:', error);
      throw error;
    }
  }

  // Generate reference number
  static async generateReference(): Promise<string> {
    try {
      const paymentsCollection = database.collections.get<CustomerPayment>('customer_payments');
      const lastPayment = await paymentsCollection
        .query(Q.sortBy('created_at', Q.desc), Q.take(1))
        .fetch();
      
      let nextNumber = 1;
      if (lastPayment.length > 0) {
        const lastRef = lastPayment[0].reference;
        const match = lastRef.match(/PAY(\d+)/);
        if (match) {
          nextNumber = parseInt(match[1], 10) + 1;
        }
      }
      
      return `PAY${nextNumber.toString().padStart(6, '0')}`;
    } catch (error) {
      console.error('Error generating reference:', error);
      return `PAY${Date.now().toString().slice(-6)}`;
    }
  }
}

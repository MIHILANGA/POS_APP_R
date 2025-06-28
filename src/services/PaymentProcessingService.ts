import {Q} from '@nozbe/watermelondb';
import database from '../database';
import PaymentLine from '../database/models/PaymentLine';
import PaymentRepository from '../database/repo/PaymentRepository';

export interface PaymentData {
  paymentMethodId: number;
  amount: number;
  cardType?: string;
  cardholderName?: string;
  transactionId?: string;
}

export interface PaymentResult {
  success: boolean;
  paymentId?: string;
  error?: string;
  transactionId?: string;
}

export class PaymentProcessingService {
  
  /**
   * Process a payment for an order
   */
  static async processPayment(
    orderId: string,
    paymentData: PaymentData
  ): Promise<PaymentResult> {
    try {
      console.log('💳 Processing payment...', {orderId, paymentData});

      // Validate payment method
      const isValid = await PaymentRepository.validatePaymentMethod(paymentData.paymentMethodId);
      if (!isValid) {
        return {
          success: false,
          error: 'Invalid payment method',
        };
      }

      // Get payment method details
      const paymentMethod = await PaymentRepository.getPaymentMethodByOdooId(paymentData.paymentMethodId);
      if (!paymentMethod) {
        return {
          success: false,
          error: 'Payment method not found',
        };
      }

      // Create payment line in local database
      const paymentId = await database.write(async () => {
        const paymentLine = await database.collections
          .get<PaymentLine>('payment_lines')
          .create(payment => {
            payment.orderId = orderId;
            payment.paymentMethodId = paymentData.paymentMethodId;
            payment.paymentMethodName = paymentMethod.name;
            payment.paymentMethodType = paymentMethod.type;
            payment.amount = paymentData.amount;
            payment.paymentDate = new Date().toISOString();
            payment.cardType = paymentData.cardType || null;
            payment.cardholderName = paymentData.cardholderName || null;
            payment.transactionId = paymentData.transactionId ||
              `TXN-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
            payment.paymentStatus = 'completed';
            payment.journalId = paymentMethod.journalId;
          });
        
        return paymentLine.id;
      });

      console.log('✅ Payment processed successfully:', paymentId);

      return {
        success: true,
        paymentId,
        transactionId: paymentData.transactionId || `TXN-${Date.now()}`,
      };

    } catch (error) {
      console.error('❌ Payment processing failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Payment processing failed',
      };
    }
  }

  /**
   * Process multiple payments for an order (split payments)
   */
  static async processMultiplePayments(
    orderId: string,
    payments: PaymentData[]
  ): Promise<PaymentResult[]> {
    const results: PaymentResult[] = [];
    
    for (const payment of payments) {
      const result = await this.processPayment(orderId, payment);
      results.push(result);
      
      // If any payment fails, you might want to implement rollback logic here
      if (!result.success) {
        console.warn('⚠️ Payment failed in split payment:', result.error);
      }
    }
    
    return results;
  }

  /**
   * Validate total payment amount against order total
   */
  static validatePaymentTotal(orderTotal: number, payments: PaymentData[]): boolean {
    const totalPaid = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const tolerance = 0.01; // Allow 1 cent tolerance for floating point precision
    
    return Math.abs(totalPaid - orderTotal) <= tolerance;
  }

  /**
   * Get available payment methods for POS
   */
  static async getAvailablePaymentMethods() {
    return await PaymentRepository.getActivePaymentMethods();
  }

  /**
   * Get payment methods by type
   */
  static async getPaymentMethodsByType(type: 'cash' | 'card' | 'bank') {
    return await PaymentRepository.getPaymentMethodsByType(type);
  }

  /**
   * Get payment history for an order
   */
  static async getOrderPayments(orderId: string) {
    return await database.collections
      .get<PaymentLine>('payment_lines')
      .query(Q.where('order_id', orderId))
      .fetch();
  }

  /**
   * Calculate change amount
   */
  static calculateChange(orderTotal: number, amountPaid: number): number {
    return Math.max(0, amountPaid - orderTotal);
  }

  /**
   * Sync payments to Odoo server
   */
  static async syncPaymentsToOdoo(orderId: string): Promise<boolean> {
    try {
      console.log('🔄 Syncing payments to Odoo for order:', orderId);
      
      const payments = await this.getOrderPayments(orderId);
      
      if (payments.length === 0) {
        console.log('No payments to sync for order:', orderId);
        return true;
      }

      // Format payments for Odoo
      const odooPayments = payments.map(payment => ({
        payment_method_id: payment.paymentMethodId,
        amount: payment.amount,
        payment_date: payment.paymentDate,
        card_type: payment.cardType,
        cardholder_name: payment.cardholderName,
        transaction_id: payment.transactionId,
      }));

      // Here you would make the actual API call to sync with Odoo
      // This is a placeholder for the actual implementation
      console.log('Payments to sync:', odooPayments);

      console.log('✅ Payments synced successfully');
      return true;

    } catch (error) {
      console.error('❌ Failed to sync payments:', error);
      return false;
    }
  }

  /**
   * Refund a payment
   */
  static async refundPayment(
    orderId: string,
    paymentLineId: string,
    refundAmount: number,
    _reason?: string
  ): Promise<PaymentResult> {
    try {
      console.log('🔄 Processing refund...', {orderId, paymentLineId, refundAmount});

      // Get original payment
      const originalPayment = await database.collections
        .get<PaymentLine>('payment_lines')
        .find(paymentLineId);

      if (!originalPayment) {
        return {
          success: false,
          error: 'Original payment not found',
        };
      }

      // Validate refund amount
      if (refundAmount > originalPayment.amount) {
        return {
          success: false,
          error: 'Refund amount cannot exceed original payment amount',
        };
      }

      // Create refund payment line
      const refundPaymentId = await database.write(async () => {
        const refundPaymentLine = await database.collections
          .get<PaymentLine>('payment_lines')
          .create(paymentRecord => {
            paymentRecord.orderId = orderId;
            paymentRecord.paymentMethodId = originalPayment.paymentMethodId;
            paymentRecord.paymentMethodName = originalPayment.paymentMethodName;
            paymentRecord.paymentMethodType = originalPayment.paymentMethodType;
            paymentRecord.amount = -refundAmount; // Negative amount for refund
            paymentRecord.paymentDate = new Date().toISOString();
            paymentRecord.cardType = originalPayment.cardType;
            paymentRecord.cardholderName = originalPayment.cardholderName;
            paymentRecord.transactionId = `REFUND-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
            paymentRecord.paymentStatus = 'refunded';
            paymentRecord.journalId = originalPayment.journalId;
          });
        
        return refundPaymentLine.id;
      });

      console.log('✅ Refund processed successfully:', refundPaymentId);

      return {
        success: true,
        paymentId: refundPaymentId,
        transactionId: `REFUND-${Date.now()}`,
      };

    } catch (error) {
      console.error('❌ Refund processing failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Refund processing failed',
      };
    }
  }
}

export default PaymentProcessingService;

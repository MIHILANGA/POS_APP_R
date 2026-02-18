import {JournalService} from '../services/JournalService';
import PaymentProcessingService, {PaymentData} from '../services/PaymentProcessingService';
import PaymentRepository from '../database/repo/PaymentRepository';

export async function examplePaymentFlow() {
  try {
    console.log('🚀 Starting example payment flow...');

    console.log('📥 Syncing payment data from Odoo...');
    await JournalService.syncAllPaymentData();

    console.log('💳 Getting available payment methods...');
    const paymentMethods = await PaymentRepository.getActivePaymentMethods();
    console.log('Available payment methods:', paymentMethods.map(pm => ({
      id: pm.odooId,
      name: pm.name,
      type: pm.type,
      isCash: pm.isCashCount,
    })));

    console.log('🏦 Getting available journals...');
    const journals = await PaymentRepository.getActiveJournals();
    console.log('Available journals:', journals.map(j => ({
      id: j.odooId,
      name: j.name,
      type: j.type,
      code: j.code,
    })));

    if (paymentMethods.length > 0) {
      const orderId = `ORDER-${Date.now()}`;
      const paymentData: PaymentData = {
        paymentMethodId: paymentMethods[0].odooId,
        amount: 100.00,
        transactionId: `TXN-${Date.now()}`,
      };

      console.log('💰 Processing single payment...');
      const result = await PaymentProcessingService.processPayment(orderId, paymentData);
      console.log('Payment result:', result);

      if (result.success) {
        console.log('📋 Getting payment history...');
        const payments = await PaymentProcessingService.getOrderPayments(orderId);
        console.log('Order payments:', payments.map(p => ({
          id: p.id,
          method: p.paymentMethodName,
          amount: p.amount,
          status: p.paymentStatus,
        })));
      }
    }

    if (paymentMethods.length >= 2) {
      const orderId2 = `ORDER-SPLIT-${Date.now()}`;
      const splitPayments: PaymentData[] = [
        {
          paymentMethodId: paymentMethods[0].odooId,
          amount: 60.00,
        },
        {
          paymentMethodId: paymentMethods[1] ? paymentMethods[1].odooId : paymentMethods[0].odooId,
          amount: 40.00,
        },
      ];

      console.log('💰💰 Processing split payment...');
      const splitResults = await PaymentProcessingService.processMultiplePayments(orderId2, splitPayments);
      console.log('Split payment results:', splitResults);

      const isValid = PaymentProcessingService.validatePaymentTotal(100.00, splitPayments);
      console.log('Payment total is valid:', isValid);

      const change = PaymentProcessingService.calculateChange(100.00, 110.00);
      console.log('Change amount:', change);
    }

    console.log('✅ Example payment flow completed successfully!');

  } catch (error) {
    console.error('❌ Example payment flow failed:', error);
  }
}

export async function exampleGetPaymentMethodsByType() {
  try {
    console.log('🔍 Getting payment methods by type...');

    const cashMethods = await PaymentRepository.getCashPaymentMethods();
    console.log('Cash payment methods:', cashMethods.map(pm => pm.name));

    const cardMethods = await PaymentRepository.getCardPaymentMethods();
    console.log('Card payment methods:', cardMethods.map(pm => pm.name));

    const journals = await PaymentRepository.getActiveJournals();
    if (journals.length > 0) {
      const journalMethods = await PaymentRepository.getPaymentMethodsByJournal(journals[0].odooId);
      console.log(`Payment methods for journal ${journals[0].name}:`, journalMethods.map(pm => pm.name));
    }

  } catch (error) {
    console.error('❌ Failed to get payment methods by type:', error);
  }
}

export async function examplePaymentRefund() {
  try {
    console.log('🔄 Example payment refund...');
    const paymentMethods = await PaymentRepository.getActivePaymentMethods();
    if (paymentMethods.length === 0) {
      console.log('No payment methods available for refund example');
      return;
    }

    const orderId = `ORDER-REFUND-${Date.now()}`;
    const paymentData: PaymentData = {
      paymentMethodId: paymentMethods[0].odooId,
      amount: 50.00,
    };

    const paymentResult = await PaymentProcessingService.processPayment(orderId, paymentData);

    if (paymentResult.success && paymentResult.paymentId) {
      const refundResult = await PaymentProcessingService.refundPayment(
        orderId,
        paymentResult.paymentId,
        25.00,
        'Customer request'
      );

      console.log('Refund result:', refundResult);
      const payments = await PaymentProcessingService.getOrderPayments(orderId);
      console.log('Payment history after refund:', payments.map(p => ({
        amount: p.amount,
        status: p.paymentStatus,
        transactionId: p.transactionId,
      })));
    }

  } catch (error) {
    console.error('❌ Payment refund example failed:', error);
  }
}
export const PaymentExamples = {
  completeFlow: examplePaymentFlow,
  getMethodsByType: exampleGetPaymentMethodsByType,
  refundExample: examplePaymentRefund,
};

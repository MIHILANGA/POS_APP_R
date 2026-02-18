import {Q} from '@nozbe/watermelondb';
import database from '../index';
import Journal from '../models/Journal';
import PaymentMethod from '../models/PaymentMethod';

export class PaymentRepository {
  static async getAllJournals() {
    return await database.collections.get<Journal>('journals').query().fetch();
  }

  static async getActiveJournals() {
    return await database.collections
      .get<Journal>('journals')
      .query(Q.where('is_active', true))
      .fetch();
  }

  static async getAppAllowedJournals() {
    return await this.getActiveJournals();
  }

  static async getJournalById(id: string) {
    return await database.collections.get<Journal>('journals').find(id);
  }

  static async getJournalByOdooId(odooId: number) {
    const journals = await database.collections
      .get<Journal>('journals')
      .query(Q.where('odoo_id', odooId))
      .fetch();
    return journals.length > 0 ? journals[0] : null;
  }

  static async getJournalsByType(type: string) {
    return await database.collections
      .get<Journal>('journals')
      .query(Q.where('type', type))
      .fetch();
  }

  static async getAllPaymentMethods() {
    return await database.collections.get<PaymentMethod>('payment_methods').query().fetch();
  }

  static async getActivePaymentMethods() {
    return await database.collections
      .get<PaymentMethod>('payment_methods')
      .query(Q.where('is_active', true))
      .fetch();
  }
  static async getInboundPaymentMethods() {
    const activePaymentMethods = await this.getActivePaymentMethods();
    return activePaymentMethods.filter(method => 
      method.paymentDirection === 'inbound' || method.paymentDirection === 'both'
    );
  }

  static async getPaymentMethodById(id: string) {
    return await database.collections.get<PaymentMethod>('payment_methods').find(id);
  }

  static async getPaymentMethodByOdooId(odooId: number) {
    const methods = await database.collections
      .get<PaymentMethod>('payment_methods')
      .query(Q.where('odoo_id', odooId))
      .fetch();
    return methods.length > 0 ? methods[0] : null;
  }

  static async getPaymentMethodsByJournal(journalId: number) {
    return await database.collections
      .get<PaymentMethod>('payment_methods')
      .query(Q.where('journal_id', journalId))
      .fetch();
  }

  static async getInboundPaymentMethodsByJournal(journalId: number) {
    const journalMethods = await this.getPaymentMethodsByJournal(journalId);
    const activeMethods = journalMethods.filter(method => method.isActive);
    return activeMethods.filter(method => 
      method.paymentDirection === 'inbound' || method.paymentDirection === 'both'
    );
  }

  static async getPaymentMethodsByType(type: string) {
    return await database.collections
      .get<PaymentMethod>('payment_methods')
      .query(Q.where('type', type))
      .fetch();
  }

  static async getCashPaymentMethods() {
    return await database.collections
      .get<PaymentMethod>('payment_methods')
      .query(Q.where('is_cash_count', true))
      .fetch();
  }

  static async getCardPaymentMethods() {
    return await database.collections
      .get<PaymentMethod>('payment_methods')
      .query(Q.where('type', 'card'))
      .fetch();
  }

  static async getJournalWithPaymentMethods(journalId: number) {
    const journal = await this.getJournalByOdooId(journalId);
    if (!journal) {
      return null;
    }

    const paymentMethods = await this.getPaymentMethodsByJournal(journalId);

    return {
      journal,
      paymentMethods,
    };
  }

  static async getAllPaymentData() {
    const journals = await this.getAllJournals();
    const paymentMethods = await this.getAllPaymentMethods();

    return {
      journals,
      paymentMethods,
    };
  }

  static async validatePaymentMethod(paymentMethodId: number): Promise<boolean> {
    const method = await this.getPaymentMethodByOdooId(paymentMethodId);
    return method ? method.isActive : false;
  }

  static async getPaymentMethodForTransaction(type: 'cash' | 'card' | 'bank' = 'cash') {
    let methods: PaymentMethod[] = [];

    switch (type) {
      case 'cash':
        methods = await this.getCashPaymentMethods();
        break;
      case 'card':
        methods = await this.getCardPaymentMethods();
        break;
      default:
        methods = await this.getActivePaymentMethods();
        break;
    }

    return methods.length > 0 ? methods[0] : null;
  }
}

export default PaymentRepository;

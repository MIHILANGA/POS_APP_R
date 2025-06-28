import AsyncStorage from '@react-native-async-storage/async-storage';
import {Q} from '@nozbe/watermelondb';
import database from '../database';
import Journal from '../database/models/Journal';
import PaymentMethod from '../database/models/PaymentMethod';

export class JournalService {
  private static async makeOdooRequest(endpoint: string, params: any) {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');
      
      if (!serverAddress || !sessionId) {
        throw new Error('Server address or session ID not found');
      }

      const response = await fetch(`${serverAddress}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${sessionId}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params,
          id: new Date().getTime(),
        }),
      });

      const data = await response.json();
      
      if (data.error) {
        throw new Error(data.error.message || 'Unknown Odoo error');
      }

      return data.result;
    } catch (error) {
      console.error('Odoo request error:', error);
      throw error;
    }
  }

  static async fetchAndStoreJournals() {
    try {
      console.log('🏦 Fetching journals from Odoo...');
      
      const companyId = await AsyncStorage.getItem('company_id');
      if (!companyId) {
        throw new Error('Company ID not found');
      }

      // Fetch journals from Odoo
      const journals = await this.makeOdooRequest('/web/dataset/call_kw', {
        model: 'account.journal',
        method: 'search_read',
        args: [
          [
            ['company_id', '=', parseInt(companyId, 10)],
            ['type', 'in', ['cash', 'bank']], // Only cash and bank journals for POS
          ],
          [
            'id', 'name', 'code', 'type', 'sequence',
            'currency_id', 'company_id', 'active',
          ],
        ],
        kwargs: {},
      });

      console.log(`📄 Found ${journals.length} journals`);

      // Store journals in WatermelonDB
      await database.write(async () => {
        // Clear existing journals
        const existingJournals = await database.collections.get<Journal>('journals').query().fetch();
        await database.batch(...existingJournals.map(journal => journal.prepareDestroyPermanently()));

        // Create new journals
        const journalRecords = journals.map((journal: any) => {
          return database.collections.get<Journal>('journals').prepareCreate(record => {
            record.odooId = journal.id;
            record.name = journal.name;
            record.code = journal.code;
            record.type = journal.type;
            record.sequence = journal.sequence || 0;
            record.isPosJournal = true; // Since we're filtering for POS relevant journals
            record.currencyId = journal.currency_id ? journal.currency_id[0] : null;
            record.currencyName = journal.currency_id ? journal.currency_id[1] : null;
            record.currencySymbol = undefined; // Will be fetched separately if needed
            record.companyId = journal.company_id[0];
            record.isActive = journal.active;
          });
        });

        await database.batch(...journalRecords);
      });

      console.log('✅ Journals stored successfully');
      return journals;
    } catch (error) {
      console.error('❌ Error fetching journals:', error);
      throw error;
    }
  }

  static async fetchAndStorePaymentMethods() {
    try {
      console.log('💳 Fetching payment methods from Odoo account.payment.method.line...');
      
      const companyId = await AsyncStorage.getItem('company_id');
      if (!companyId) {
        throw new Error('Company ID not found');
      }

      // Fetch payment method lines from account.payment.method.line
      const paymentMethods = await this.makeOdooRequest('/web/dataset/call_kw', {
        model: 'account.payment.method.line',
        method: 'search_read',
        args: [
          [
            ['journal_id.company_id', '=', parseInt(companyId, 10)],
            ['journal_id.type', 'in', ['cash', 'bank']], // Only cash and bank journals
          ],
          [
            'id', 'name', 'code', 'payment_type', 'journal_id',
            'payment_method_id', 'sequence',
          ],
        ],
        kwargs: {},
      });

      console.log(`💳 Found ${paymentMethods.length} payment method lines`);

      // Store payment methods in WatermelonDB
      await database.write(async () => {
        // Clear existing payment methods
        const existingMethods = await database.collections.get<PaymentMethod>('payment_methods').query().fetch();
        await database.batch(...existingMethods.map(method => method.prepareDestroyPermanently()));

        // Create new payment methods from account.payment.method.line
        const methodRecords = paymentMethods.map((method: any) => {
          return database.collections.get<PaymentMethod>('payment_methods').prepareCreate(record => {
            record.odooId = method.id;
            record.name = method.name;
            record.type = method.payment_type || 'inbound'; // Use payment_type from payment method line
            record.usePaymentTerminal = false; // Default for payment method lines
            record.isCashCount = false; // Default for payment method lines
            record.splitTransactions = false; // Default for payment method lines
            record.outstandingAccountId = null; // Not directly available in payment method lines
            record.sessionId = 0; // Will be updated when session starts
            record.isActive = true;
            record.journalId = method.journal_id ? method.journal_id[0] : 0;
          });
        });

        await database.batch(...methodRecords);
      });

      console.log('✅ Payment methods stored successfully');
      return paymentMethods;
    } catch (error) {
      console.error('❌ Error fetching payment methods:', error);
      throw error;
    }
  }

  static async syncAllPaymentData() {
    try {
      console.log('🔄 Starting payment data sync...');
      
      await this.fetchAndStoreJournals();
      await this.fetchAndStorePaymentMethods();
      
      console.log('✅ Payment data sync completed successfully');
    } catch (error) {
      console.error('❌ Payment data sync failed:', error);
      throw error;
    }
  }

  static async getJournals() {
    try {
      return await database.collections.get<Journal>('journals').query().fetch();
    } catch (error) {
      console.error('Error fetching journals from local DB:', error);
      return [];
    }
  }

  static async getPaymentMethods() {
    try {
      return await database.collections.get<PaymentMethod>('payment_methods').query().fetch();
    } catch (error) {
      console.error('Error fetching payment methods from local DB:', error);
      return [];
    }
  }

  static async getPaymentMethodsByJournal(journalId: number) {
    try {
      return await database.collections
        .get<PaymentMethod>('payment_methods')
        .query(Q.where('journal_id', journalId))
        .fetch();
    } catch (error) {
      console.error('Error fetching payment methods by journal:', error);
      return [];
    }
  }
}

// Re-export for convenience
export default JournalService;

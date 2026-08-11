import AsyncStorage from '@react-native-async-storage/async-storage';
import { Q } from '@nozbe/watermelondb';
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
      const userId = await AsyncStorage.getItem('user_id');
      if (!companyId) {
        throw new Error('Company ID not found');
      }

      const journalDomain: any[] = [
        ['company_id', '=', parseInt(companyId, 10)],
        ['type', 'in', ['cash', 'bank']],
        ['is_allow_for_app', '=', true],
      ];

      if (userId) {
        journalDomain.push(['allowed_users', 'in', [parseInt(userId, 10)]]);
      }

      console.log('🔍 Fetching journals for user with domain:', journalDomain);
      let journals = await this.makeOdooRequest('/web/dataset/call_kw', {
        model: 'account.journal',
        method: 'search_read',
        args: [
          journalDomain,
          [
            'id', 'name', 'code', 'type', 'sequence',
            'currency_id', 'company_id', 'active', 'is_allow_for_app',
          ],
        ],
        kwargs: {},
      });

      console.log(`📄 Raw response from Odoo:`, journals);
      console.log(`🔍 Found ${journals.length} journals with is_allow_for_app=true and user allowed`);

      if (journals.length === 0) {
        console.warn('⚠️ No journals found for this user with is_allow_for_app=true');
        console.warn('⚠️ Please check your Odoo journals and ensure user is in "Allowed Users" and "Allow for POS App" is enabled');
      }

      await database.write(async () => {
        const existingJournals = await database.collections.get<Journal>('journals').query().fetch();
        console.log(`🗑️ Clearing ${existingJournals.length} existing journals from database`);

        if (existingJournals.length > 0) {
          await database.batch(...existingJournals.map(journal => journal.prepareDestroyPermanently()));
        }

        const journalRecords = [];

        for (let i = 0; i < journals.length; i++) {
          const journal = journals[i];

          try {
            console.log(`� Processing journal ${i + 1}/${journals.length}: ${journal.name}`);
            const safeJournal = {
              id: journal.id || 0,
              name: journal.name || `Journal ${i + 1}`,
              code: journal.code || '',
              type: journal.type || 'cash',
              sequence: journal.sequence || 0,
              currency_id: journal.currency_id,
              company_id: journal.company_id,
              active: journal.active !== false,
              is_allow_for_app: journal.is_allow_for_app || false
            };

            console.log(`💾 Safe journal object:`, safeJournal);

            const journalRecord = database.collections.get<Journal>('journals').prepareCreate(record => {
              record.odooId = safeJournal.id;
              record.name = safeJournal.name;
              record.code = safeJournal.code;
              record.type = safeJournal.type;
              record.sequence = safeJournal.sequence;
              record.isPosJournal = true;

              if (safeJournal.currency_id && safeJournal.currency_id !== false && Array.isArray(safeJournal.currency_id)) {
                record.currencyId = safeJournal.currency_id[0];
                record.currencyName = safeJournal.currency_id[1];
              } else {
                record.currencyId = undefined;
                record.currencyName = undefined;
              }

              record.currencySymbol = undefined;

              if (safeJournal.company_id && Array.isArray(safeJournal.company_id)) {
                record.companyId = safeJournal.company_id[0];
              } else {
                record.companyId = 1;
              }

              record.isActive = safeJournal.active;
              record.isAllowForApp = safeJournal.is_allow_for_app;
            });

            journalRecords.push(journalRecord);
            console.log(`✅ Successfully prepared journal record: ${safeJournal.name}`);

          } catch (journalError) {
            console.error(`❌ Error processing journal ${i}: ${journal.name}`, journalError);
          }
        }

        if (journalRecords.length > 0) {
          console.log(`💾 Storing ${journalRecords.length} journal records in database...`);
          await database.batch(...journalRecords);
          console.log(`✅ Successfully stored ${journalRecords.length} journals in database`);
        } else {
          console.log('💾 No journal records to store');
        }
      });

      console.log('✅ Journal sync completed successfully');
      return journals;

    } catch (error) {
      console.error('❌ Error in fetchAndStoreJournals:', error);
      throw error;
    }
  }

  static async fetchAndStorePaymentMethods() {
    try {
      console.log('💳 Fetching payment methods from Odoo account.payment.method.line...');

      const companyId = await AsyncStorage.getItem('company_id');
      const userId = await AsyncStorage.getItem('user_id');
      if (!companyId) {
        throw new Error('Company ID not found');
      }

      const methodDomain: any[] = [
        ['journal_id.company_id', '=', parseInt(companyId, 10)],
        ['journal_id.type', 'in', ['cash', 'bank']],
        ['journal_id.is_allow_for_app', '=', true],
        ['payment_method_id.payment_type', '=', 'inbound'],
      ];

      if (userId) {
        methodDomain.push(['journal_id.allowed_users', 'in', [parseInt(userId, 10)]]);
      }

      const paymentMethods = await this.makeOdooRequest('/web/dataset/call_kw', {
        model: 'account.payment.method.line',
        method: 'search_read',
        args: [
          methodDomain,
          [
            'id', 'name', 'code', 'payment_type', 'journal_id',
            'payment_method_id', 'sequence',
          ],
        ],
        kwargs: {},
      });

      console.log(`💳 Found ${paymentMethods.length} INBOUND payment method lines for app-allowed journals (user filtered)`);

      await database.write(async () => {
        const existingMethods = await database.collections.get<PaymentMethod>('payment_methods').query().fetch();
        console.log(`🗑️ Clearing ${existingMethods.length} existing payment methods from database`);

        if (existingMethods.length > 0) {
          await database.batch(...existingMethods.map(method => method.prepareDestroyPermanently()));
        }

        const methodRecords = [];

        for (let i = 0; i < paymentMethods.length; i++) {
          const method = paymentMethods[i];

          try {
            console.log(`💳 Processing payment method ${i + 1}/${paymentMethods.length}: ${method.name}`);

            const methodRecord = database.collections.get<PaymentMethod>('payment_methods').prepareCreate(record => {
              record.odooId = method.id;
              record.name = method.name || `Payment Method ${i + 1}`;
              record.type = 'inbound';
              record.usePaymentTerminal = false;
              record.isCashCount = false;
              record.splitTransactions = false;
              record.outstandingAccountId = null;
              record.sessionId = 0;
              record.isActive = true;
              record.journalId = method.journal_id ? method.journal_id[0] : 0;
              record.paymentDirection = 'inbound';
            });

            methodRecords.push(methodRecord);
            console.log(`✅ Successfully prepared payment method record: ${method.name}`);

          } catch (methodError) {
            console.error(`❌ Error processing payment method ${i}: ${method.name}`, methodError);
          }
        }

        if (methodRecords.length > 0) {
          console.log(`💾 Storing ${methodRecords.length} payment method records in database...`);
          await database.batch(...methodRecords);
          console.log(`✅ Successfully stored ${methodRecords.length} payment methods in database`);
        } else {
          console.log('💾 No payment method records to store');
        }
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

      const journals = await this.fetchAndStoreJournals();
      console.log(`📊 Synced ${journals.length} journals with is_allow_for_app=true`);

      const paymentMethods = await this.fetchAndStorePaymentMethods();
      console.log(`💳 Synced ${paymentMethods.length} INBOUND payment methods for app-allowed journals`);

      const storedJournals = await database.collections.get<Journal>('journals').query().fetch();
      console.log(`💾 Verification: ${storedJournals.length} journals stored in local database`);

      const allowedJournals = storedJournals.filter(j => j.isAllowForApp === true);
      console.log(`✅ Verification: ${allowedJournals.length} journals with isAllowForApp=true stored locally`);

      const storedPaymentMethods = await database.collections.get<PaymentMethod>('payment_methods').query().fetch();
      console.log(`💾 Verification: ${storedPaymentMethods.length} payment methods stored in local database`);

      console.log('✅ Payment data sync completed successfully');

      return {
        journalsSynced: journals.length,
        journalsStored: storedJournals.length,
        allowedJournals: allowedJournals.length,
        paymentMethodsSynced: paymentMethods.length,
        paymentMethodsStored: storedPaymentMethods.length
      };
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

  static async debugJournalField() {
    try {
      console.log('🐛 DEBUG: Checking is_allow_for_app field in Odoo...');

      const companyId = await AsyncStorage.getItem('company_id');
      if (!companyId) {
        throw new Error('Company ID not found');
      }

      const allJournals = await this.makeOdooRequest('/web/dataset/call_kw', {
        model: 'account.journal',
        method: 'search_read',
        args: [
          [
            ['company_id', '=', parseInt(companyId, 10)],
            ['type', 'in', ['cash', 'bank']],
          ],
          [
            'id', 'name', 'code', 'type', 'is_allow_for_app', 'active',
          ],
        ],
        kwargs: {},
      });

      console.log('🐛 DEBUG: All cash/bank journals:', allJournals.map((j: any) => ({
        id: j.id,
        name: j.name,
        type: j.type,
        is_allow_for_app: j.is_allow_for_app,
        has_field: j.hasOwnProperty('is_allow_for_app'),
      })));

      const allowedJournals = allJournals.filter((j: any) => j.is_allow_for_app === true);
      console.log('🐛 DEBUG: Journals with is_allow_for_app=true:', allowedJournals.length);

      return {
        total: allJournals.length,
        allowed: allowedJournals.length,
        journals: allJournals,
      };
    } catch (error) {
      console.error('🐛 DEBUG: Error checking journal field:', error);
      throw error;
    }
  }

  static async checkLocalJournals() {
    try {
      console.log('🔍 Checking journals stored in local database...');

      const localJournals = await database.collections.get<Journal>('journals').query().fetch();

      console.log(`🔍 Found ${localJournals.length} journals in local database:`);

      const journalData = localJournals.map(j => ({
        id: j.odooId,
        name: j.name,
        type: j.type,
        isActive: j.isActive,
        isAllowForApp: j.isAllowForApp,
        isPosJournal: j.isPosJournal
      }));

      console.log('🔍 Local journal details:', journalData);
      const allowedCount = journalData.filter(j => j.isAllowForApp === true).length;
      console.log(`🔍 Local journals with isAllowForApp=true: ${allowedCount}`);

      return {
        count: localJournals.length,
        allowedCount: allowedCount,
        journals: journalData
      };
    } catch (error) {
      console.error('🔍 Error checking local journals:', error);
      throw error;
    }
  }

  static async checkLocalPaymentMethods() {
    try {
      console.log('🔍 Checking payment methods stored in local database...');

      const localPaymentMethods = await database.collections.get<PaymentMethod>('payment_methods').query().fetch();

      console.log(`🔍 Found ${localPaymentMethods.length} payment methods in local database:`);

      const paymentMethodData = localPaymentMethods.map(pm => ({
        id: pm.odooId,
        name: pm.name,
        type: pm.type,
        journalId: pm.journalId,
        isActive: pm.isActive
      }));

      console.log('🔍 Local payment method details:', paymentMethodData);

      return {
        count: localPaymentMethods.length,
        paymentMethods: paymentMethodData
      };
    } catch (error) {
      console.error('🔍 Error checking local payment methods:', error);
      throw error;
    }
  }

  static async debugPaymentMethods() {
    try {
      console.log('🐛 DEBUG: Checking payment methods in Odoo...');

      const companyId = await AsyncStorage.getItem('company_id');
      if (!companyId) {
        throw new Error('Company ID not found');
      }

      const paymentMethods = await this.makeOdooRequest('/web/dataset/call_kw', {
        model: 'account.payment.method.line',
        method: 'search_read',
        args: [
          [
            ['journal_id.company_id', '=', parseInt(companyId, 10)],
            ['journal_id.type', 'in', ['cash', 'bank']],
            ['journal_id.is_allow_for_app', '=', true],
            ['payment_method_id.payment_type', '=', 'inbound'],
          ],
          [
            'id', 'name', 'code', 'payment_type', 'journal_id',
            'payment_method_id', 'sequence',
          ],
        ],
        kwargs: {},
      });

      console.log('🐛 DEBUG: INBOUND payment methods for app-allowed journals:', paymentMethods.map((pm: any) => ({
        id: pm.id,
        name: pm.name,
        payment_type: pm.payment_type,
        journal_id: pm.journal_id,
        journal_name: pm.journal_id ? pm.journal_id[1] : 'Unknown'
      })));

      return {
        total: paymentMethods.length,
        paymentMethods: paymentMethods
      };
    } catch (error) {
      console.error('🐛 DEBUG: Error checking payment methods:', error);
      throw error;
    }
  }

  static async debugLocalJournals() {
    try {
      console.log('🐛 LOCAL DEBUG: Checking journals stored in local database...');

      const localJournals = await database.collections.get<Journal>('journals').query().fetch();

      console.log(`🐛 LOCAL DEBUG: Found ${localJournals.length} journals in local database`);
      console.log('🐛 LOCAL DEBUG: Local journals:', localJournals.map((j: any) => ({
        id: j._raw.odoo_id,
        name: j._raw.name,
        type: j._raw.type,
        is_allow_for_app: j._raw.is_allow_for_app,
        is_active: j._raw.is_active,
      })));

      const localAllowedJournals = localJournals.filter((j: any) => j._raw.is_allow_for_app === true);
      console.log('🐛 LOCAL DEBUG: Local journals with is_allow_for_app=true:', localAllowedJournals.length);

      return {
        totalLocal: localJournals.length,
        allowedLocal: localAllowedJournals.length,
        localJournals: localJournals.map((j: any) => j._raw),
      };
    } catch (error) {
      console.error('🐛 LOCAL DEBUG: Error checking local journals:', error);
      throw error;
    }
  }

  static async clearPaymentData(): Promise<void> {
    try {
      console.log('🧹 Clearing local payment data cache (journals and methods)');
      await database.write(async () => {
        const journals = await database.get<Journal>('journals').query().fetch();
        const methods = await database.get<PaymentMethod>('payment_methods').query().fetch();

        if (journals.length > 0 || methods.length > 0) {
          await database.batch(
            ...journals.map(j => j.prepareDestroyPermanently()),
            ...methods.map(m => m.prepareDestroyPermanently())
          );
        }
      });
      console.log('✅ Payment data cleared successfully');
    } catch (error) {
      console.error('❌ Error clearing payment data:', error);
    }
  }
}

export default JournalService;

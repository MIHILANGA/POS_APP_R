import AsyncStorage from '@react-native-async-storage/async-storage';

export interface CustomerDiscountRule {
  id: number;
  discount_percentage: number;
  required_amount: number;
  formula: 'equal' | 'greater';
  partner_id: number;
}

export interface CustomerDiscountCache {
  [customerId: number]: CustomerDiscountRule[];
}

export interface DiscountCalculationResult {
  discountPercentage: number;
  discountAmount: number;
  appliedRule: CustomerDiscountRule | null;
}

class CustomerDiscountService {
  private static instance: CustomerDiscountService;
  private discountCache: CustomerDiscountCache = {};
  private readonly CACHE_KEY = 'customer_discount_cache';
  private readonly CACHE_EXPIRY_KEY = 'customer_discount_cache_expiry';
  private readonly CACHE_DURATION = 24 * 60 * 60 * 1000;

  static getInstance(): CustomerDiscountService {
    if (!CustomerDiscountService.instance) {
      CustomerDiscountService.instance = new CustomerDiscountService();
    }
    return CustomerDiscountService.instance;
  }

  async initialize(): Promise<void> {
    try {
      await this.loadFromCache();
      const stats = this.getDiscountStatistics();
      console.log('✅ CustomerDiscountService initialized -', stats.totalCustomersWithRules, 'customers with', stats.totalRules, 'total discount rules cached');
    } catch (error) {
      console.error('❌ Error initializing CustomerDiscountService:', error);
    }
  }

  async isSessionAvailable(): Promise<boolean> {
    try {
      await this.getSessionInfo();
      return true;
    } catch (error) {
      console.warn('⚠️ Session not available for discount service:', error);
      return false;
    }
  }

  async fetchCustomerDiscountRules(customerId: number): Promise<CustomerDiscountRule[]> {
    try {
      const sessionAvailable = await this.isSessionAvailable();
      if (!sessionAvailable) {
        console.warn('⚠️ Session not available, skipping discount rules fetch for customer:', customerId);
        return [];
      }

      const { serverAddress, session_id } = await this.getSessionInfo();

      console.log('📊 Fetching discount rules for customer:', customerId);

      const discountPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sales.discount.lines',
          method: 'search_read',
          args: [
            [['partner_id', '=', customerId]],
            ['id', 'discount_percentage', 'required_amount', 'formula', 'partner_id']
          ],
          kwargs: { limit: 100 },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/sales.discount.lines/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(discountPayload),
          credentials: 'include',
        }
      );

      const data = await response.json();

      if (data.error) {
        console.error('❌ Error fetching customer discount rules:', data.error);
        return [];
      }

      const discountRules = (data.result || []).map((rule: any) => ({
        id: rule.id,
        discount_percentage: rule.discount_percentage || 0,
        required_amount: rule.required_amount || 0,
        formula: rule.formula || 'equal',
        partner_id: Array.isArray(rule.partner_id) ? rule.partner_id[0] : rule.partner_id,
      }));

      console.log('✅ Fetched discount rules:', discountRules.length);

      this.discountCache[customerId] = discountRules;
      await this.saveToCache();

      return discountRules;
    } catch (error) {
      console.error('❌ Error fetching customer discount rules:', error);
      return [];
    }
  }

  async getCustomerDiscountRules(customerId: number, forceRefresh = false): Promise<CustomerDiscountRule[]> {
    if (!forceRefresh && this.discountCache[customerId]) {
      console.log('📋 Using cached discount rules for customer:', customerId);
      return this.discountCache[customerId];
    }

    const sessionAvailable = await this.isSessionAvailable();
    if (!sessionAvailable) {
      console.log('� Offline mode: No discount rules available for customer:', customerId);
      return [];
    }

    console.log('🔄 Fetching discount rules from server for customer:', customerId);
    return await this.fetchCustomerDiscountRules(customerId);
  }

  calculateDiscount(
    customerId: number,
    billTotal: number,
    discountRules?: CustomerDiscountRule[]
  ): DiscountCalculationResult {
    const rules = discountRules || this.discountCache[customerId] || [];

    if (rules.length === 0) {
      return {
        discountPercentage: 0,
        discountAmount: 0,
        appliedRule: null,
      };
    }

    const sortedRules = [...rules].sort((a, b) => b.required_amount - a.required_amount);

    let applicableRule: CustomerDiscountRule | null = null;

    for (const rule of sortedRules) {
      if (rule.formula === 'equal' && billTotal === rule.required_amount) {
        applicableRule = rule;
        break;
      } else if (rule.formula === 'greater' && billTotal >= rule.required_amount) {
        applicableRule = rule;
        break;
      }
    }

    if (!applicableRule) {
      return {
        discountPercentage: 0,
        discountAmount: 0,
        appliedRule: null,
      };
    }

    const discountAmount = (billTotal * applicableRule.discount_percentage) / 100;

    console.log('💰 Discount calculated:', {
      customerId,
      billTotal,
      discountPercentage: applicableRule.discount_percentage,
      discountAmount,
      appliedRule: applicableRule,
    });

    return {
      discountPercentage: applicableRule.discount_percentage,
      discountAmount,
      appliedRule: applicableRule,
    };
  }

  async fetchMultipleCustomerDiscountRules(customerIds: number[]): Promise<void> {
    try {
      const sessionAvailable = await this.isSessionAvailable();
      if (!sessionAvailable) {
        console.warn('⚠️ Session not available, skipping batch discount rules fetch for', customerIds.length, 'customers');
        return;
      }

      const { serverAddress, session_id } = await this.getSessionInfo();

      console.log('📊 Batch fetching discount rules for', customerIds.length, 'customers');

      const discountPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sales.discount.lines',
          method: 'search_read',
          args: [
            [['partner_id', 'in', customerIds]],
            ['id', 'discount_percentage', 'required_amount', 'formula', 'partner_id']
          ],
          kwargs: { limit: 1000 },
        },
        id: new Date().getTime(),
      };

      console.log('📤 Sending batch discount payload for customers:', customerIds.slice(0, 5), '...');

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/sales.discount.lines/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(discountPayload),
          credentials: 'include',
        }
      );

      console.log('📥 Batch discount response status:', response.status);
      const data = await response.json();

      if (data.error) {
        console.error('❌ Error batch fetching customer discount rules:', data.error);
        return;
      }

      const allRules = (data.result || []).map((rule: any) => ({
        id: rule.id,
        discount_percentage: rule.discount_percentage || 0,
        required_amount: rule.required_amount || 0,
        formula: rule.formula || 'equal',
        partner_id: Array.isArray(rule.partner_id) ? rule.partner_id[0] : rule.partner_id,
      }));

      console.log('📊 Retrieved', allRules.length, 'discount rules from server');

      const rulesByCustomer: CustomerDiscountCache = {};
      allRules.forEach((rule: CustomerDiscountRule) => {
        if (!rulesByCustomer[rule.partner_id]) {
          rulesByCustomer[rule.partner_id] = [];
        }
        rulesByCustomer[rule.partner_id].push(rule);
      });

      Object.assign(this.discountCache, rulesByCustomer);
      await this.saveToCache();

      console.log('✅ Batch loaded discount rules for', Object.keys(rulesByCustomer).length, 'customers with discount rules');
      console.log('💾 Customers with discount rules:', Object.keys(rulesByCustomer).map(id => `Customer ${id}: ${rulesByCustomer[parseInt(id)].length} rules`));
    } catch (error) {
      console.error('❌ Error batch fetching customer discount rules:', error);
    }
  }

  async preloadAllCustomerDiscountRules(): Promise<void> {
    try {
      const sessionAvailable = await this.isSessionAvailable();
      if (!sessionAvailable) {
        console.warn('⚠️ Session not available, skipping discount rules preload');
        return;
      }

      const { serverAddress, session_id } = await this.getSessionInfo();

      console.log('🔄 Preloading ALL customer discount rules for offline use...');

      const discountPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'sales.discount.lines',
          method: 'search_read',
          args: [
            [],
            ['id', 'discount_percentage', 'required_amount', 'formula', 'partner_id']
          ],
          kwargs: { limit: 10000 },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/sales.discount.lines/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(discountPayload),
          credentials: 'include',
        }
      );

      const data = await response.json();

      if (data.error) {
        console.error('❌ Error preloading all discount rules:', data.error);
        return;
      }

      const allRules = (data.result || []).map((rule: any) => ({
        id: rule.id,
        discount_percentage: rule.discount_percentage || 0,
        required_amount: rule.required_amount || 0,
        formula: rule.formula || 'equal',
        partner_id: Array.isArray(rule.partner_id) ? rule.partner_id[0] : rule.partner_id,
      }));

      console.log('🎯 Preloaded', allRules.length, 'total discount rules');

      const rulesByCustomer: CustomerDiscountCache = {};
      allRules.forEach((rule: CustomerDiscountRule) => {
        if (!rulesByCustomer[rule.partner_id]) {
          rulesByCustomer[rule.partner_id] = [];
        }
        rulesByCustomer[rule.partner_id].push(rule);
      });

      this.discountCache = rulesByCustomer;
      await this.saveToCache();

      const customersWithRules = Object.keys(rulesByCustomer).length;
      console.log('✅ Preloaded discount rules for', customersWithRules, 'customers');
      console.log('💾 Discount rules cache populated for offline use');
      
      if (customersWithRules > 0) {
        const sampleCustomers = Object.keys(rulesByCustomer).slice(0, 3);
        console.log('📋 Sample preloaded discount rules:');
        sampleCustomers.forEach(customerId => {
          const rules = rulesByCustomer[parseInt(customerId)];
          console.log(`  Customer ${customerId}: ${rules.length} rules -`, rules.map(rule => 
            `${rule.required_amount} ${rule.formula} ${rule.discount_percentage}%`
          ).join(', '));
        });
      }
    } catch (error) {
      console.error('❌ Error preloading all discount rules:', error);
    }
  }

  async clearCache(): Promise<void> {
    try {
      this.discountCache = {};
      await AsyncStorage.removeItem(this.CACHE_KEY);
      await AsyncStorage.removeItem(this.CACHE_EXPIRY_KEY);
      console.log('✅ Discount cache cleared');
    } catch (error) {
      console.error('❌ Error clearing discount cache:', error);
    }
  }

  getCachedDiscountRules(): CustomerDiscountCache {
    return { ...this.discountCache };
  }

  hasDiscountRulesForCustomer(customerId: number): boolean {
    return (this.discountCache[customerId]?.length || 0) > 0;
  }

  getDiscountStatistics(): {
    totalCustomersWithRules: number;
    totalRules: number;
    cacheSize: number;
  } {
    const totalCustomersWithRules = Object.keys(this.discountCache).length;
    const totalRules = Object.values(this.discountCache).reduce((sum, rules) => sum + rules.length, 0);
    const cacheSize = JSON.stringify(this.discountCache).length;

    return {
      totalCustomersWithRules,
      totalRules,
      cacheSize,
    };
  }

  private async loadFromCache(): Promise<void> {
    try {
      const cacheData = await AsyncStorage.getItem(this.CACHE_KEY);
      const expiryData = await AsyncStorage.getItem(this.CACHE_EXPIRY_KEY);

      if (cacheData && expiryData) {
        const expiry = parseInt(expiryData, 10);
        const now = Date.now();

        if (now < expiry) {
          this.discountCache = JSON.parse(cacheData);
          console.log('✅ Loaded discount cache from storage');
        } else {
          console.log('⚠️ Discount cache expired, clearing...');
          await this.clearCache();
        }
      }
    } catch (error) {
      console.error('❌ Error loading discount cache:', error);
    }
  }

  private async saveToCache(): Promise<void> {
    try {
      const expiry = Date.now() + this.CACHE_DURATION;
      await AsyncStorage.setItem(this.CACHE_KEY, JSON.stringify(this.discountCache));
      await AsyncStorage.setItem(this.CACHE_EXPIRY_KEY, expiry.toString());
      console.log('💾 Discount cache saved to storage');
    } catch (error) {
      console.error('❌ Error saving discount cache:', error);
    }
  }

  private async getSessionInfo(): Promise<{
    serverAddress: string;
    session_id: string;
    userId: number;
  }> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');
      const userId = await AsyncStorage.getItem('user_id');

      if (!serverAddress) {
        throw new Error('Server address not found in session');
      }
      if (!sessionId) {
        throw new Error('Session ID not found in session');
      }
      if (!userId) {
        throw new Error('User ID not found in session');
      }

      return {
        serverAddress,
        session_id: sessionId,
        userId: parseInt(userId, 10),
      };
    } catch (error) {
      console.error('❌ Session information error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Missing session information: ${errorMessage}`);
    }
  }
}

export default CustomerDiscountService.getInstance();
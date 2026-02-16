import database from '../database';
import Product from '../database/models/Product';
import Lot from '../database/models/Lot';
import PaymentMethod from '../database/models/PaymentMethod';
import Customer from '../database/models/Customer';
import FreeIssueList from '../database/models/FreeIssueList';
import FreeIssueRule from '../database/models/FreeIssueRule';
import FreeIssueProduct from '../database/models/FreeIssueProduct';
import Pricelist from '../database/models/Pricelist';
import PricelistItem from '../database/models/PricelistItem';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Q } from '@nozbe/watermelondb';

export interface DataAvailabilityResult {
  isAvailable: boolean;
  missingData: string[];
  details: {
    products: { count: number; available: boolean };
    lots: { count: number; available: boolean };
    categories: { count: number; available: boolean };
    paymentMethods: { count: number; available: boolean };
    customers: { count: number; available: boolean };
    freeIssueData: { count: number; available: boolean };
    pricelists: { count: number; available: boolean };
    pricelistItems: { count: number; available: boolean };
  };
}

export class DataAvailabilityService {
  private static instance: DataAvailabilityService;

  private constructor() {}

  static getInstance(): DataAvailabilityService {
    if (!DataAvailabilityService.instance) {
      DataAvailabilityService.instance = new DataAvailabilityService();
    }
    return DataAvailabilityService.instance;
  }

  /**
   * Check if all essential data is available for POS operations
   */
  async checkDataAvailability(sessionId?: number): Promise<DataAvailabilityResult> {
    console.log('🔍 Checking data availability for POS operations...');
    
    try {
      // Run all checks in parallel for better performance
      const [
        productsCheck,
        lotsCheck,
        categoriesCheck,
        paymentMethodsCheck,
        customersCheck,
        freeIssueCheck,
        pricelistsCheck,
        pricelistItemsCheck,
      ] = await Promise.all([
        this.checkProducts(),
        this.checkLots(),
        this.checkCategories(),
        this.checkPaymentMethods(sessionId),
        this.checkCustomers(),
        this.checkFreeIssueData(),
        this.checkPricelists(),
        this.checkPricelistItems(),
      ]);

      const details = {
        products: productsCheck,
        lots: lotsCheck,
        categories: categoriesCheck,
        paymentMethods: paymentMethodsCheck,
        customers: customersCheck,
        freeIssueData: freeIssueCheck,
        pricelists: pricelistsCheck,
        pricelistItems: pricelistItemsCheck,
      };

      // Determine missing data
      const missingData: string[] = [];
      
      if (!productsCheck.available) missingData.push('products');
      if (!categoriesCheck.available) missingData.push('categories');
      if (!paymentMethodsCheck.available) missingData.push('payment methods');
      if (!customersCheck.available) missingData.push('customers');
      
      // Optional data (won't block operation but should be noted)
      const optionalMissing: string[] = [];
      if (!lotsCheck.available) optionalMissing.push('lot numbers');
      if (!freeIssueCheck.available) optionalMissing.push('free issue data');
      if (!pricelistsCheck.available) optionalMissing.push('pricelists');

      // Essential data must be available, optional data is just logged
      const isAvailable = missingData.length === 0;

      console.log('📊 Data availability check results:', {
        isAvailable,
        missingEssential: missingData,
        missingOptional: optionalMissing,
        details,
      });

      return {
        isAvailable,
        missingData: [...missingData, ...optionalMissing],
        details,
      };
    } catch (error) {
      console.error('❌ Error checking data availability:', error);
      return {
        isAvailable: false,
        missingData: ['data availability check failed'],
        details: {
          products: { count: 0, available: false },
          lots: { count: 0, available: false },
          categories: { count: 0, available: false },
          paymentMethods: { count: 0, available: false },
          customers: { count: 0, available: false },
          freeIssueData: { count: 0, available: false },
          pricelists: { count: 0, available: false },
          pricelistItems: { count: 0, available: false },
        },
      };
    }
  }

  /**
   * Check if products are available in WatermelonDB
   */
  private async checkProducts(): Promise<{ count: number; available: boolean }> {
    try {
      const products = await database.get<Product>('products')
        .query(Q.where('available_in_pos', true))
        .fetch();
      
      const count = products.length;
      const available = count > 0;
      
      console.log(`📦 Products check: ${count} products available: ${available}`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking products:', error);
      return { count: 0, available: false };
    }
  }

  /**
   * Check if lot numbers are available in WatermelonDB
   */
  private async checkLots(): Promise<{ count: number; available: boolean }> {
    try {
      const lots = await database.get<Lot>('lots').query().fetch();
      
      const count = lots.length;
      const available = true; // Lots are optional, so always consider available
      
      console.log(`🏷️ Lots check: ${count} lots (optional data)`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking lots:', error);
      return { count: 0, available: true }; // Lots are optional
    }
  }

  /**
   * Check if categories are available in AsyncStorage
   */
  private async checkCategories(): Promise<{ count: number; available: boolean }> {
    try {
      const categoriesData = await AsyncStorage.getItem('localCategories');
      const categories = categoriesData ? JSON.parse(categoriesData) : [];
      
      const count = categories.length;
      const available = count > 0;
      
      console.log(`📂 Categories check: ${count} categories available: ${available}`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking categories:', error);
      return { count: 0, available: false };
    }
  }

  /**
   * Check if payment methods are available in WatermelonDB
   */
  private async checkPaymentMethods(sessionId?: number): Promise<{ count: number; available: boolean }> {
    try {
      let query = database.get<PaymentMethod>('payment_methods')
        .query(Q.where('is_active', true));
      
      // If sessionId is provided, filter by session
      if (sessionId) {
        query = database.get<PaymentMethod>('payment_methods')
          .query(
            Q.where('is_active', true),
            Q.where('session_id', sessionId)
          );
      }
      
      const paymentMethods = await query.fetch();
      
      const count = paymentMethods.length;
      const available = count > 0;
      
      console.log(`💳 Payment methods check: ${count} methods available: ${available}${sessionId ? ` (session ${sessionId})` : ''}`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking payment methods:', error);
      return { count: 0, available: false };
    }
  }

  /**
   * Check if customers are available in WatermelonDB
   */
  private async checkCustomers(): Promise<{ count: number; available: boolean }> {
    try {
      const customers = await database.get<Customer>('customers').query().fetch();
      
      const count = customers.length;
      const available = count > 0;
      
      console.log(`👥 Customers check: ${count} customers available: ${available}`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking customers:', error);
      return { count: 0, available: false };
    }
  }

  /**
   * Check if free issue data is available in WatermelonDB
   */
  private async checkFreeIssueData(): Promise<{ count: number; available: boolean }> {
    try {
      const [lists, rules, products] = await Promise.all([
        database.get<FreeIssueList>('free_issue_lists')
          .query(Q.where('is_active', true))
          .fetch(),
        database.get<FreeIssueRule>('free_issue_rules')
          .query(Q.where('is_active', true))
          .fetch(),
        database.get<FreeIssueProduct>('free_issue_products')
          .query(Q.where('is_active', true))
          .fetch(),
      ]);
      
      const totalCount = lists.length + rules.length + products.length;
      const available = true; // Free issue data is optional
      
      console.log(`🎁 Free issue data check: ${totalCount} items (${lists.length} lists, ${rules.length} rules, ${products.length} products) - optional data`);
      return { count: totalCount, available };
    } catch (error) {
      console.error('❌ Error checking free issue data:', error);
      return { count: 0, available: true }; // Free issue data is optional
    }
  }

  /**
   * Check if pricelists are available in WatermelonDB
   */
  private async checkPricelists(): Promise<{ count: number; available: boolean }> {
    try {
      const pricelists = await database.get<Pricelist>('pricelists')
        .query(Q.where('is_active', true))
        .fetch();
      
      const count = pricelists.length;
      const available = true; // Pricelists are optional
      
      console.log(`💰 Pricelists check: ${count} pricelists - optional data`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking pricelists:', error);
      return { count: 0, available: true }; // Pricelists are optional
    }
  }

  /**
   * Check if pricelist items are available in WatermelonDB
   */
  private async checkPricelistItems(): Promise<{ count: number; available: boolean }> {
    try {
      const pricelistItems = await database.get<PricelistItem>('pricelist_items')
        .query(Q.where('is_active', true))
        .fetch();
      
      const count = pricelistItems.length;
      const available = true; // Pricelist items are optional
      
      console.log(`🏷️ Pricelist items check: ${count} items - optional data`);
      return { count, available };
    } catch (error) {
      console.error('❌ Error checking pricelist items:', error);
      return { count: 0, available: true }; // Pricelist items are optional
    }
  }

  /**
   * Get a summary of available data for display purposes
   */
  async getDataSummary(sessionId?: number): Promise<string> {
    const result = await this.checkDataAvailability(sessionId);
    
    const summaryParts: string[] = [];
    
    if (result.details.products.available) {
      summaryParts.push(`${result.details.products.count} products`);
    }
    
    if (result.details.categories.available) {
      summaryParts.push(`${result.details.categories.count} categories`);
    }
    
    if (result.details.customers.available) {
      summaryParts.push(`${result.details.customers.count} customers`);
    }
    
    if (result.details.paymentMethods.available) {
      summaryParts.push(`${result.details.paymentMethods.count} payment methods`);
    }
    
    if (result.details.lots.count > 0) {
      summaryParts.push(`${result.details.lots.count} lot numbers`);
    }
    
    if (result.details.freeIssueData.count > 0) {
      summaryParts.push(`free issue data`);
    }
    
    if (result.details.pricelists.count > 0) {
      summaryParts.push(`${result.details.pricelists.count} pricelists`);
    }

    return summaryParts.length > 0 
      ? `Available: ${summaryParts.join(', ')}`
      : 'No data available';
  }

  /**
   * Quick check if minimum data is available for basic POS operations
   */
  async hasMinimumData(): Promise<boolean> {
    try {
      console.log('🚦 Checking minimum data for POS operations...');
      
      // Check products
      const productsCount = await database.get<Product>('products')
        .query(Q.where('available_in_pos', true))
        .fetchCount();
      
      // Check categories (optional - not required for POS operations)
      const categoriesData = await AsyncStorage.getItem('localCategories');
      const categoriesCount = categoriesData ? JSON.parse(categoriesData).length : 0;
      
      // Check payment methods (any active ones)
      const paymentMethodsCount = await database.get<PaymentMethod>('payment_methods')
        .query(Q.where('is_active', true))
        .fetchCount();
      
      // Check customers
      const customersCount = await database.get<Customer>('customers')
        .query()
        .fetchCount();

      // 🔧 FIX: Categories are optional - POS can work without them
      const hasMinimum = productsCount > 0 && paymentMethodsCount > 0 && customersCount > 0;
      
      console.log(`🚦 Minimum data check result: ${hasMinimum}`);
      console.log(`   - Products: ${productsCount}`);
      console.log(`   - Categories: ${categoriesCount}`);
      console.log(`   - Payment Methods: ${paymentMethodsCount}`);
      console.log(`   - Customers: ${customersCount}`);
      
      return hasMinimum;
    } catch (error) {
      console.error('❌ Error checking minimum data:', error);
      return false;
    }
  }
}

export default DataAvailabilityService.getInstance();
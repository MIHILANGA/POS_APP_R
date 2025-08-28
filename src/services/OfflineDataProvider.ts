import database from '../database';
import { OfflineManager } from './OfflineManager';
import CustomerService from './CustomerService';
import ProductService from './ProductService';
import { PaymentMethodService } from './PaymentMethodService';
import PricelistService from './PricelistService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Customer from '../database/models/Customer';
import Product from '../database/models/Product';
import PaymentMethod from '../database/models/PaymentMethod';
import Pricelist from '../database/models/Pricelist';

/**
 * OfflineDataProvider - Ensures all essential data is available offline
 */
export class OfflineDataProvider {
  private static instance: OfflineDataProvider;
  private offlineManager: OfflineManager;

  private constructor() {
    this.offlineManager = OfflineManager.getInstance();
  }

  static getInstance(): OfflineDataProvider {
    if (!OfflineDataProvider.instance) {
      OfflineDataProvider.instance = new OfflineDataProvider();
    }
    return OfflineDataProvider.instance;
  }

  /**
   * Initialize and ensure all critical data is available offline
   */
  async ensureCriticalDataAvailable(): Promise<{
    success: boolean;
    message: string;
    details: any;
  }> {
    try {
      console.log('🔄 Checking critical offline data availability...');

      // Use quickDataCheck to verify data availability
      const hasData = await this.offlineManager.quickDataCheck();
      const missing: string[] = [];
      const details: any = {};

      // Check and load customers
      try {
        const customers = await this.offlineManager.getOfflineCustomers();
        if (!customers || customers.length === 0) {
          console.log('📥 Loading customers for offline use...');
          await this.loadCustomersOffline();
          details.customers = 'Loaded from cache/default';
        } else {
          details.customers = `Available (${customers.length} customers)`;
        }
      } catch (error) {
        console.warn('⚠️ Failed to load customers:', error);
        missing.push('customers');
        details.customers = 'Failed to load';
      }

      // Check and load products
      try {
        const products = await this.offlineManager.getOfflineProducts();
        if (!products || products.length === 0) {
          console.log('📥 Loading products for offline use...');
          await this.loadProductsOffline();
          details.products = 'Loaded from cache/default';
        } else {
          details.products = `Available (${products.length} products)`;
        }
      } catch (error) {
        console.warn('⚠️ Failed to load products:', error);
        missing.push('products');
        details.products = 'Failed to load';
      }

      // Check and load payment methods
      try {
        const paymentMethods = await this.offlineManager.getOfflinePaymentMethods();
        if (!paymentMethods || paymentMethods.length === 0) {
          console.log('📥 Loading payment methods for offline use...');
          await this.loadPaymentMethodsOffline();
          details.paymentMethods = 'Loaded from cache/default';
        } else {
          details.paymentMethods = `Available (${paymentMethods.length} methods)`;
        }
      } catch (error) {
        console.warn('⚠️ Failed to load payment methods:', error);
        missing.push('paymentMethods');
        details.paymentMethods = 'Failed to load';
      }

      // Check and load pricelists
      try {
        const pricelists = await database.get('pricelists').query().fetch();
        if (!pricelists || pricelists.length === 0) {
          console.log('📥 Loading pricelists for offline use...');
          await this.loadPricelistsOffline();
          details.pricelists = 'Loaded from cache/default';
        } else {
          details.pricelists = `Available (${pricelists.length} pricelists)`;
        }
      } catch (error) {
        console.warn('⚠️ Failed to load pricelists:', error);
        console.log('⚠️ Pricelists not available offline (non-critical)');
        details.pricelists = 'Not available';
      }

      // Product lots are optional for basic operation
      try {
        const lots = await this.offlineManager.getOfflineProductLots();
        details.lots = lots && lots.length > 0 ? `Available (${lots.length} lots)` : 'No lots available';
      } catch (error) {
        details.lots = 'Not available';
      }

      const success = missing.length === 0;
      const message = success 
        ? 'All critical data available for offline operation'
        : `Missing critical data: ${missing.join(', ')}`;

      console.log(success ? '✅' : '⚠️', message);
      return { success, message, details };

    } catch (error) {
      console.error('❌ Error ensuring critical data:', error);
      return {
        success: false,
        message: 'Failed to ensure critical data availability',
        details: { error: (error as Error).message },
      };
    }
  }

  /**
   * Load customers for offline use
   */
  private async loadCustomersOffline(): Promise<void> {
    try {
      // Try to load cached customers first
      const cachedCustomers = await AsyncStorage.getItem('cached_customers');
      if (cachedCustomers) {
        const customers = JSON.parse(cachedCustomers);
        console.log(`📦 Loading ${customers.length} cached customers`);
        // Store in WatermelonDB
        await this.storeCustomersInDB(customers);
        return;
      }

      // If no cached data, create default customers for offline operation
      await this.createDefaultCustomers();
    } catch (error) {
      console.error('❌ Error loading customers offline:', error);
      throw error;
    }
  }

  /**
   * Load products for offline use
   */
  private async loadProductsOffline(): Promise<void> {
    try {
      // Try to load cached products first
      const cachedProducts = await AsyncStorage.getItem('cached_products');
      if (cachedProducts) {
        const products = JSON.parse(cachedProducts);
        console.log(`📦 Loading ${products.length} cached products`);
        // Store in WatermelonDB
        await this.storeProductsInDB(products);
        return;
      }

      // If no cached data, create default products for offline operation
      await this.createDefaultProducts();
    } catch (error) {
      console.error('❌ Error loading products offline:', error);
      throw error;
    }
  }

  /**
   * Load payment methods for offline use
   */
  private async loadPaymentMethodsOffline(): Promise<void> {
    try {
      // Try to load cached payment methods first
      const cachedMethods = await AsyncStorage.getItem('cached_payment_methods');
      if (cachedMethods) {
        const methods = JSON.parse(cachedMethods);
        console.log(`📦 Loading ${methods.length} cached payment methods`);
        await this.storePaymentMethodsInDB(methods);
        return;
      }

      // Create default payment methods for offline operation
      await this.createDefaultPaymentMethods();
    } catch (error) {
      console.error('❌ Error loading payment methods offline:', error);
      throw error;
    }
  }

  /**
   * Load pricelists for offline use
   */
  private async loadPricelistsOffline(): Promise<void> {
    try {
      // Try to load cached pricelists first
      const cachedPricelists = await AsyncStorage.getItem('cached_pricelists');
      if (cachedPricelists) {
        const pricelists = JSON.parse(cachedPricelists);
        console.log(`📦 Loading ${pricelists.length} cached pricelists`);
        await this.storePricelistsInDB(pricelists);
        return;
      }

      // Create default pricelist for offline operation
      await this.createDefaultPricelist();
    } catch (error) {
      console.error('❌ Error loading pricelists offline:', error);
      throw error;
    }
  }

  /**
   * Store customers in WatermelonDB
   */
  private async storeCustomersInDB(customers: any[]): Promise<void> {
    await database.write(async () => {
      const customersCollection = database.collections.get<Customer>('customers');
      
      for (const customerData of customers) {
        try {
          await customersCollection.create(customer => {
            (customer as any).odoo_id = customerData.id || Date.now();
            (customer as any).name = customerData.name || 'Unknown Customer';
            (customer as any).email = customerData.email || '';
            (customer as any).phone = customerData.phone || '';
            (customer as any).street = customerData.street || '';
            (customer as any).city = customerData.city || '';
            (customer as any).propertyProductPricelist = customerData.property_product_pricelist?.[0] || null;
          });
        } catch (error) {
          console.error('Error creating customer:', error);
        }
      }
    });
  }

  /**
   * Store products in WatermelonDB
   */
  private async storeProductsInDB(products: any[]): Promise<void> {
    await database.write(async () => {
      const productsCollection = database.collections.get<Product>('products');
      
      for (const productData of products) {
        try {
          await productsCollection.create(product => {
            (product as any).odoo_id = productData.id || Date.now();
            (product as any).name = productData.name || 'Unknown Product';
            (product as any).default_code = productData.default_code || '';
            (product as any).lst_price = productData.list_price || 0;
            (product as any).standard_price = productData.standard_price || 0;
            (product as any).categ_id = productData.categ_id ? JSON.stringify(productData.categ_id) : '';
            (product as any).uom_id = productData.uom_id ? JSON.stringify(productData.uom_id) : '';
            (product as any).tracking = productData.tracking || 'none';
            (product as any).type = productData.type || 'product';
            (product as any).available_in_pos = productData.available_in_pos || true;
            (product as any).qty_available = productData.qty_available || 0;
            (product as any).image_128 = productData.image_128 || '';
            (product as any).active = productData.active !== false;
            (product as any).to_weight = productData.to_weight || false;
          });
        } catch (error) {
          console.error('Error creating product:', error);
        }
      }
    });
  }

  /**
   * Store payment methods in WatermelonDB
   */
  private async storePaymentMethodsInDB(methods: any[]): Promise<void> {
    await database.write(async () => {
      const methodsCollection = database.collections.get<PaymentMethod>('payment_methods');
      
      for (const methodData of methods) {
        try {
          await methodsCollection.create(method => {
            (method as any).odoo_id = methodData.id || Date.now();
            (method as any).name = methodData.name || 'Unknown Payment Method';
            (method as any).type = methodData.type || 'cash';
            (method as any).use_payment_terminal = methodData.use_payment_terminal || false;
            (method as any).is_cash_count = methodData.is_cash_count || false;
            (method as any).split_transactions = methodData.split_transactions || false;
            (method as any).outstanding_account_id = methodData.outstanding_account_id || null;
            (method as any).session_id = methodData.session_id || 1;
            (method as any).is_active = methodData.active !== false;
            (method as any).journal_id = methodData.journal_id || 1;
          });
        } catch (error) {
          console.error('Error creating payment method:', error);
        }
      }
    });
  }

  /**
   * Store pricelists in WatermelonDB
   */
  private async storePricelistsInDB(pricelists: any[]): Promise<void> {
    await database.write(async () => {
      const pricelistsCollection = database.collections.get<Pricelist>('pricelists');
      
      for (const pricelistData of pricelists) {
        try {
          await pricelistsCollection.create(pricelist => {
            (pricelist as any).odoo_id = pricelistData.id || Date.now();
            (pricelist as any).name = pricelistData.name || 'Default Pricelist';
            (pricelist as any).currency_id = pricelistData.currency_id?.[0] || null;
          });
        } catch (error) {
          console.error('Error creating pricelist:', error);
        }
      }
    });
  }

  /**
   * Create default customers for offline operation
   */
  private async createDefaultCustomers(): Promise<void> {
    const defaultCustomers = [
      {
        id: 1,
        name: 'Walk-in Customer',
        email: '',
        phone: '',
        vat: '',
        street: '',
        city: '',
        zip: '',
      },
      {
        id: 2,
        name: 'Cash Customer',
        email: '',
        phone: '',
        vat: '',
        street: '',
        city: '',
        zip: '',
      },
    ];

    await this.storeCustomersInDB(defaultCustomers);
    console.log('✅ Created default customers for offline operation');
  }

  /**
   * Create default products for offline operation
   */
  private async createDefaultProducts(): Promise<void> {
    const defaultProducts = [
      {
        id: 1,
        name: 'Sample Product 1',
        default_code: 'SAMPLE001',
        list_price: 10.00,
        standard_price: 8.00,
        tracking: 'none',
        type: 'product',
        available_in_pos: true,
        qty_available: 100,
        active: true,
        to_weight: false,
      },
      {
        id: 2,
        name: 'Sample Product 2',
        default_code: 'SAMPLE002',
        list_price: 25.00,
        standard_price: 20.00,
        tracking: 'none',
        type: 'product',
        available_in_pos: true,
        qty_available: 50,
        active: true,
        to_weight: false,
      },
    ];

    await this.storeProductsInDB(defaultProducts);
    console.log('✅ Created default products for offline operation');
  }

  /**
   * Create default payment methods for offline operation
   */
  private async createDefaultPaymentMethods(): Promise<void> {
    const defaultMethods = [
      {
        id: 1,
        name: 'Cash',
        use_payment_terminal: false,
        active: true,
        type: 'cash',
      },
      {
        id: 2,
        name: 'Credit Card',
        use_payment_terminal: false,
        active: true,
        type: 'card',
      },
      {
        id: 3,
        name: 'Bank Transfer',
        use_payment_terminal: false,
        active: true,
        type: 'bank',
      },
    ];

    await this.storePaymentMethodsInDB(defaultMethods);
    console.log('✅ Created default payment methods for offline operation');
  }

  /**
   * Create default pricelist for offline operation
   */
  private async createDefaultPricelist(): Promise<void> {
    const defaultPricelists = [
      {
        id: 1,
        name: 'Default Pricelist',
        active: true,
        discount_policy: 'with_discount',
      },
    ];

    await this.storePricelistsInDB(defaultPricelists);
    console.log('✅ Created default pricelist for offline operation');
  }

  /**
   * Cache data for future offline use
   */
  async cacheDataForOffline(data: {
    customers?: any[];
    products?: any[];
    paymentMethods?: any[];
    pricelists?: any[];
  }): Promise<void> {
    try {
      if (data.customers) {
        await AsyncStorage.setItem('cached_customers', JSON.stringify(data.customers));
        console.log(`💾 Cached ${data.customers.length} customers`);
      }

      if (data.products) {
        await AsyncStorage.setItem('cached_products', JSON.stringify(data.products));
        console.log(`💾 Cached ${data.products.length} products`);
      }

      if (data.paymentMethods) {
        await AsyncStorage.setItem('cached_payment_methods', JSON.stringify(data.paymentMethods));
        console.log(`💾 Cached ${data.paymentMethods.length} payment methods`);
      }

      if (data.pricelists) {
        await AsyncStorage.setItem('cached_pricelists', JSON.stringify(data.pricelists));
        console.log(`💾 Cached ${data.pricelists.length} pricelists`);
      }

      // Update last cache time
      await AsyncStorage.setItem('last_cache_time', new Date().toISOString());
    } catch (error) {
      console.error('❌ Error caching data for offline:', error);
    }
  }
}

export default OfflineDataProvider;

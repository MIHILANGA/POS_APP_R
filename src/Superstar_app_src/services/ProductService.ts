import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {replaceAllProducts} from '../database/repo/ProductRepo';
import {replaceAllProductLots} from '../database/repo/ProductLotRepo';
import PerformanceService from './PerformanceService'; // 🚀 Add performance service

export interface OdooProduct {
  id: number;
  name: string;
  display_name?: string;
  lst_price: number;
  standard_price: number;
  categ_id: [number, string];
  pos_categ_ids: number[];
  taxes_id: number[];
  barcode?: string;
  qty_available?: number;
  default_code?: string;
  to_weight: boolean;
  uom_id: [number, string];
  description_sale?: string;
  description?: string;
  product_tmpl_id: [number, string];
  tracking: string;
  write_date: string;
  available_in_pos: boolean;
  image_128?: string;
  // Lot-related fields for order items
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  has_lot?: boolean;
  pack_lot_ids?: any[];
}

export interface POSCategory {
  id: number;
  name: string;
  parent_id: [number, string] | false;
  child_ids: number[];
  write_date: string;
  has_image: boolean;
  color: number;
  sequence: number;
  image_128?: string;
}

class ProductService {
  private static instance: ProductService;
  private lastSyncTimestamp: string | null = null;
  private performanceService = PerformanceService.getInstance(); // 🚀 Add performance service

  private constructor() {}

  static getInstance(): ProductService {
    if (!ProductService.instance) {
      ProductService.instance = new ProductService();
    }
    return ProductService.instance;
  }

  private async getSessionInfo(): Promise<{
    serverAddress: string;
    session_id: string;
  }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return {serverAddress, session_id};
  }

  // Only categories remain in AsyncStorage
  async loadLocalCategories(): Promise<POSCategory[]> {
    try {
      const localCategories = await AsyncStorage.getItem('localCategories');
      return localCategories ? JSON.parse(localCategories) : [];
    } catch (error) {
      console.error('Error loading local category data:', error);
      return [];
    }
  }

  private async saveLocalCategories(categories: POSCategory[]): Promise<void> {
    try {
      await AsyncStorage.setItem('localCategories', JSON.stringify(categories));
    } catch (error) {
      console.error('Error saving local category data:', error);
    }
  }

  async fetchProducts(): Promise<OdooProduct[]> {
    // 🚀 OPTIMIZATION: Use performance service for caching and monitoring
    return await this.performanceService.cachedOperation(
      'fetchProducts',
      async () => {
        const {serverAddress, session_id} = await this.getSessionInfo();
        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.product',
            method: 'search_read',
            args: [],
            kwargs: {
              domain: [
                ['available_in_pos', '=', true],
                ['sale_ok', '=', true],
                ['active', '=', true],
              ],
              fields: [
                'id',
                'name',
                'display_name',
                'lst_price',
                'standard_price',
                'categ_id',
                'pos_categ_ids',
                'taxes_id',
                'barcode',
                'default_code',
                'to_weight',
                'uom_id',
                'description_sale',
                'description',
                'product_tmpl_id',
                'tracking',
                'write_date',
                'available_in_pos',
                'image_128',
              ],
            },
          },
          id: new Date().getTime(),
        };

        const response = await fetch(
          `${serverAddress}/web/dataset/call_kw/product.product/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(payload),
            credentials: 'include',
          },
        );

        const data = await response.json();
        return data.result || [];
      },
      120000 // Cache for 2 minutes
    );
  }

  async fetchProductLots(): Promise<any[]> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'stock.production.lot',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: [
            'id',
            'name',
            'product_id',
            'quantity',
            'expiration_date',
            'location_id',
          ],
          domain: [],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/stock.production.lot/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );

    const data = await response.json();
    return data.result || [];
  }

  async fetchCategories(): Promise<POSCategory[]> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'pos.category',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: [
            'id',
            'name',
            'parent_id',
            'child_ids',
            'write_date',
            'has_image',
            'color',
            'sequence',
            'image_128',
          ],
          domain: [],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/pos.category/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );

    const data = await response.json();
    return data.result || [];
  }

  async syncWithServer(): Promise<{
    products: OdooProduct[];
    categories: POSCategory[];
    lots: any[];
    quantities: {[productId: number]: number};
  }> {
    // 🚀 OPTIMIZATION: Use performance service to queue requests and prevent duplicates
    return await this.performanceService.queuedRequest(
      'syncWithServer',
      async () => {
        return await this.performanceService.measurePerformance(
          'fullServerSync',
          async () => {
            try {
              const isConnected = (await NetInfo.fetch()).isConnected;
              if (!isConnected) {
                return {
                  products: [],
                  categories: await this.loadLocalCategories(),
                  lots: [],
                  quantities: {},
                };
              }

              // 🚀 OPTIMIZATION: Use batch operations for better performance
              console.log('🔄 Starting optimized server sync...');

              // 1. Fetch location ID first (needed for lots and quantities)
              const locationId = await this.performanceService.measurePerformance(
                'fetchSessionLocationId',
                () => this.fetchSessionLocationId()
              );

              // 2. Execute core operations in parallel where possible
              const [products, categories, quantities, lots] = await Promise.all([
                this.performanceService.measurePerformance('fetchProducts', () => this.fetchProducts()),
                this.performanceService.measurePerformance('fetchCategories', () => this.fetchCategories()),
                this.performanceService.measurePerformance('fetchQuantities', () => 
                  this.fetchProductQuantitiesByLocation(locationId)
                ),
                this.performanceService.measurePerformance('fetchLots', () => 
                  this.fetchProductLotsByLocation(locationId)
                )
              ]);

              console.log('📊 Sync results:', {
                products: products.length,
                categories: categories.length,
                lots: lots.length,
                quantities: Object.keys(quantities).length,
              });

              // 3. Merge quantities into products
              const productsWithQty = products.map(product => ({
                ...product,
                qty_available: quantities[product.id] || 0,
              }));

              // 4. Store data in parallel
              await Promise.all([
                this.performanceService.measurePerformance('storeProducts', () => 
                  replaceAllProducts(productsWithQty)
                ),
                this.performanceService.measurePerformance('storeLots', () => 
                  replaceAllProductLots(lots)
                ),
                this.performanceService.measurePerformance('storeCategories', () => 
                  this.saveLocalCategories(categories)
                )
              ]);

              // 5. Update sync timestamp
              this.lastSyncTimestamp = new Date().toISOString();
              await AsyncStorage.setItem('lastProductSync', this.lastSyncTimestamp);

              console.log('✅ Optimized sync completed successfully');

              return {products: productsWithQty, categories, lots, quantities};
            } catch (error) {
              console.error('❌ Error in optimized sync:', error);
              return {
                products: [],
                categories: await this.loadLocalCategories(),
                lots: [],
                quantities: {},
              };
            }
          }
        );
      }
    );
  }

  async initialize(): Promise<{
    products: OdooProduct[];
    categories: POSCategory[];
    lots: any[];
  }> {
    // Only categories are loaded from AsyncStorage, products/lots from WatermelonDB elsewhere
    const categories = await this.loadLocalCategories();
    this.syncWithServer(); // Sync in background
    return {products: [], categories, lots: []};
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    if (!this.lastSyncTimestamp) {
      this.lastSyncTimestamp = await AsyncStorage.getItem('lastProductSync');
    }
    return this.lastSyncTimestamp;
  }

  async fetchSessionLocationId(): Promise<number> {
    const {serverAddress, session_id} = await this.getSessionInfo();

    // 1. Get the current session (assuming you have the session id)
    const posSessionId = await AsyncStorage.getItem('pos_session_id');
    console.log('📋 Checking POS session ID from AsyncStorage:', posSessionId);
    
    if (!posSessionId) {
      console.warn('❌ No POS session ID set, using fallback location');
      
      // Log all stored session info for debugging
      const configId = await AsyncStorage.getItem('config_id');
      const sessionRouteId = await AsyncStorage.getItem('session_route_id');
      console.log('🔍 Session debugging info:', {
        pos_session_id: posSessionId,
        config_id: configId,
        session_route_id: sessionRouteId,
        server_session_id: session_id
      });
      
      return this.getFallbackLocationId();
    }

    console.log(`✅ Using POS session ID: ${posSessionId}`);

    try {
      // 2. Fetch the session with its config_id
      const sessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'read',
          args: [[Number(posSessionId)]],
          kwargs: {
            fields: ['config_id'],
          },
        },
        id: new Date().getTime(),
      };

      const sessionRes = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.session/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(sessionPayload),
          credentials: 'include',
        },
      );
      const sessionData = await sessionRes.json();
      
      // Handle Odoo error responses
      if (sessionData.error) {
        console.warn('❌ Odoo session fetch error:', sessionData.error);
        return this.getFallbackLocationId();
      }
      
      const configId = sessionData.result?.[0]?.config_id?.[0];
      if (!configId) {
        console.warn('❌ No POS config found for session, using fallback location');
        return this.getFallbackLocationId();
      }

      // 3. Fetch the config to get picking_type_id
      const configPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.config',
          method: 'read',
          args: [[configId]],
          kwargs: {
            fields: ['picking_type_id'],
          },
        },
        id: new Date().getTime(),
      };

      const configRes = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.config/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(configPayload),
          credentials: 'include',
        },
      );
      const configData = await configRes.json();
      
      if (configData.error) {
        console.warn('❌ Odoo config fetch error:', configData.error);
        return this.getFallbackLocationId();
      }
      
      const pickingTypeId = configData.result?.[0]?.picking_type_id?.[0];
      if (!pickingTypeId) {
        console.warn('❌ No picking type found for POS config, using fallback location');
        return this.getFallbackLocationId();
      }

      // 4. Fetch the picking type to get default_location_src_id
      const pickingTypePayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'stock.picking.type',
          method: 'read',
          args: [[pickingTypeId]],
          kwargs: {
            fields: ['default_location_src_id'],
          },
        },
        id: new Date().getTime(),
      };

      const pickingTypeRes = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.picking.type/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(pickingTypePayload),
          credentials: 'include',
        },
      );
      const pickingTypeData = await pickingTypeRes.json();
      
      if (pickingTypeData.error) {
        console.warn('❌ Odoo picking type fetch error:', pickingTypeData.error);
        return this.getFallbackLocationId();
      }
      
      const locationId = pickingTypeData.result?.[0]?.default_location_src_id?.[0];
      if (!locationId) {
        console.warn('❌ No stock location found for POS picking type, using fallback location');  
        return this.getFallbackLocationId();
      }

      return locationId;
    } catch (error) {
      console.error('❌ Error fetching session location ID:', error);
      return this.getFallbackLocationId();
    }
  }

  // Fallback method when POS configuration is not available
  private async getFallbackLocationId(): Promise<number> {
    try {
      const {serverAddress, session_id} = await this.getSessionInfo();
      
      // Try to get the default stock location (usually ID 8 or 'Stock' location)
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'stock.location',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name'],
            domain: [['usage', '=', 'internal']],
            limit: 1,
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/stock.location/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      const data = await response.json();
      if (data.result && data.result.length > 0) {
        const fallbackLocationId = data.result[0].id;
        console.log(`✅ Using fallback location ID: ${fallbackLocationId} (${data.result[0].name})`);
        return fallbackLocationId;
      }
      
      // If no location found, return a default ID (commonly used default)
      console.warn('⚠️ No stock location found, using default location ID: 8');
      return 8;
    } catch (error) {
      console.error('❌ Error in fallback location fetch:', error);
      // Return commonly used default stock location ID
      return 8;
    }
  }

  // 2. Fetch all stock quants for the location with qty > 0
  async fetchProductIdsWithStockInLocation(
    locationId: number,
  ): Promise<number[]> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'stock.quant',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: ['product_id', 'quantity', 'location_id'],
          domain: [
            ['location_id', '=', locationId],
            ['quantity', '>', 0],
          ],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/stock.quant/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );
    const data = await response.json();
    // Get unique product IDs
    const productIds = Array.from(
      new Set(
        (data.result || [])
          .map((quant: any) => quant.product_id?.[0])
          .filter(Boolean),
      ),
    ) as number[];
    return productIds;
  }

  // 4. Fetch only those products
  async fetchProductsByIds(ids: number[]): Promise<OdooProduct[]> {
    if (!ids.length) {
      console.log('No product IDs to fetch.');
      return [];
    }
    console.log('Fetching products for IDs:', ids);
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'product.product',
        method: 'search_read',
        args: [],
        kwargs: {
          domain: [
            ['id', 'in', ids],
            ['available_in_pos', '=', true],
            ['sale_ok', '=', true],
            ['active', '=', true],
          ],
          fields: [
            'id',
            'name',
            'display_name',
            'lst_price',
            'standard_price',
            'categ_id',
            'pos_categ_ids',
            'taxes_id',
            'barcode',
            'default_code',
            'to_weight',
            'uom_id',
            'description_sale',
            'description',
            'product_tmpl_id',
            'tracking',
            'write_date',
            'available_in_pos',
            'image_128',
          ],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/product.product/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );

    const data = await response.json();
    console.log('Fetched products:', data.result || []);
    return data.result || [];
  }

  async registerAction(register: any, navigation: any) {
    if (register && register.current_session_id) {
      // Store POS config ID and POS session ID for later use
      await AsyncStorage.setItem('config_id', register.config_id[0].toString());
      await AsyncStorage.setItem(
        'pos_session_id',
        register.current_session_id[0].toString(),
      );
      navigation.navigate('Product', {
        register,
        sessionId: register.current_session_id[0],
      });
      await this.syncWithServer();
    }
  }

  async fetchProductQuantitiesByLocation(
    locationId: number,
  ): Promise<{[productId: number]: number}> {
    const {serverAddress, session_id} = await this.getSessionInfo();
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'stock.quant',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: ['product_id', 'quantity', 'location_id'],
          domain: [['location_id', '=', locationId]],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/stock.quant/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );
    const data = await response.json();
    // Map product_id to quantity
    const quantities: {[productId: number]: number} = {};
    (data.result || []).forEach((quant: any) => {
      const pid = quant.product_id?.[0];
      if (pid) {
        quantities[pid] = (quantities[pid] || 0) + (quant.quantity || 0);
      }
    });
    console.log('Fetched product quantities by location:', quantities);
    return quantities;
  }

  async fetchProductLotsByLocation(locationId: number): Promise<any[]> {
    const {serverAddress, session_id} = await this.getSessionInfo();

    console.log('Fetching lots for location:', locationId);

    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'stock.quant',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: [
            'product_id',
            'quantity',
            'location_id',
            'lot_id', // This gives us [lot_id, lot_name]
          ],
          domain: [
            ['location_id', '=', locationId],
            ['quantity', '>', 0],
            ['lot_id', '!=', false], // Only quants with a lot/serial
          ],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(
      `${serverAddress}/web/dataset/call_kw/stock.quant/search_read`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      },
    );

    const data = await response.json();
    const quants = data.result || [];

    console.log('Raw stock quants with lots:', quants);

    // Transform the data to match your schema
    const lotsWithQuantities = quants.map((quant: any) => {
      return {
        odoo_id: quant.lot_id[0], // Lot ID from Odoo
        name: quant.lot_id[1], // Lot name/serial number
        product_id: quant.product_id[0], // Product ID (number)
        product_name: quant.product_id[1], // Product name for reference
        quantity: quant.quantity,
        location_id: quant.location_id[0], // Location ID (number)
        location_name: quant.location_id[1], // Location name for reference
        expiration_date: '', // Will be fetched separately if needed
        use_date: '',
        removal_date: '',
        alert_date: '',
      };
    });

    console.log('Processed lots for WatermelonDB:', lotsWithQuantities);
    return lotsWithQuantities;
  }
}

export default ProductService.getInstance();

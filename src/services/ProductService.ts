import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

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

  private constructor() {}

  static getInstance(): ProductService {
    if (!ProductService.instance) {
      ProductService.instance = new ProductService();
    }
    return ProductService.instance;
  }

  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return { serverAddress, session_id };
  }

  async loadLocalData(): Promise<{ products: OdooProduct[]; categories: POSCategory[] }> {
    try {
      const localProducts = await AsyncStorage.getItem('localProducts');
      const localCategories = await AsyncStorage.getItem('localCategories');
      return {
        products: localProducts ? JSON.parse(localProducts) : [],
        categories: localCategories ? JSON.parse(localCategories) : []
      };
    } catch (error) {
      console.error('Error loading local product data:', error);
      return { products: [], categories: [] };
    }
  }

  private async saveLocalData(products: OdooProduct[], categories: POSCategory[]): Promise<void> {
    try {
      await AsyncStorage.setItem('localProducts', JSON.stringify(products));
      await AsyncStorage.setItem('localCategories', JSON.stringify(categories));
      this.lastSyncTimestamp = new Date().toISOString();
      await AsyncStorage.setItem('lastProductSync', this.lastSyncTimestamp);
    } catch (error) {
      console.error('Error saving local product data:', error);
    }
  }

  async fetchProducts(): Promise<OdooProduct[]> {
    const { serverAddress, session_id } = await this.getSessionInfo();
    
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
            ['active', '=', true]
          ],
          fields: [
            'id', 'name', 'display_name', 'lst_price', 'standard_price',
            'categ_id', 'pos_categ_ids', 'taxes_id', 'barcode',
            'default_code', 'to_weight', 'uom_id', 'description_sale',
            'description', 'product_tmpl_id', 'tracking', 'write_date',
            'available_in_pos', 'image_128'
          ],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(`${serverAddress}/web/dataset/call_kw/product.product/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const data = await response.json();
    return data.result || [];
  }

  async fetchCategories(): Promise<POSCategory[]> {
    const { serverAddress, session_id } = await this.getSessionInfo();
    
    const payload = {
      jsonrpc: '2.0',
      method: 'call',
      params: {
        model: 'pos.category',
        method: 'search_read',
        args: [],
        kwargs: {
          fields: [
            'id', 'name', 'parent_id', 'child_ids', 'write_date',
            'has_image', 'color', 'sequence', 'image_128'
          ],
          domain: [],
        },
      },
      id: new Date().getTime(),
    };

    const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.category/search_read`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const data = await response.json();
    return data.result || [];
  }

  async syncWithServer(): Promise<{ products: OdooProduct[]; categories: POSCategory[] }> {
    try {
      const isConnected = (await NetInfo.fetch()).isConnected;
      if (!isConnected) {
        return this.loadLocalData();
      }

      // Fetch both products and categories
      const [products, categories] = await Promise.all([
        this.fetchProducts(),
        this.fetchCategories()
      ]);

      if (products.length > 0 || categories.length > 0) {
        await this.saveLocalData(products, categories);
      }

      return { products, categories };
    } catch (error) {
      console.error('Error syncing with server:', error);
      return this.loadLocalData();
    }
  }

  async initialize(): Promise<{ products: OdooProduct[]; categories: POSCategory[] }> {
    // First load local data
    const localData = await this.loadLocalData();
    
    // Then try to sync with server in background
    this.syncWithServer().then(({ products, categories }) => {
      if (products.length > 0 || categories.length > 0) {
        this.saveLocalData(products, categories);
      }
    });

    return localData;
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    if (!this.lastSyncTimestamp) {
      this.lastSyncTimestamp = await AsyncStorage.getItem('lastProductSync');
    }
    return this.lastSyncTimestamp;
  }
}

export default ProductService.getInstance(); 
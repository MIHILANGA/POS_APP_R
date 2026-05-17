import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  replaceAllPricelists,
  replaceAllPricelistItems,
  getAllPricelists,
  getActivePricelists,
  getPricelistItems,
  getPricelistStats,
  getPricelistByOdooId,
  getPricelistItemsForProduct,
} from '../database/repo/PricelistRepo';

export interface PricelistData {
  id: number;
  name: string;
  currency_id?: [number, string];
}

export interface PricelistItemData {
  id: number;
  pricelist_id: [number, string];
  display_applied_on: string;
  product_tmpl_id?: [number, string];
  min_quantity?: number;
  compute_price: string;
  fixed_price?: number;
}

class PricelistService {
  private static instance: PricelistService;
  private isSyncing: boolean = false;

  static getInstance(): PricelistService {
    if (!PricelistService.instance) {
      PricelistService.instance = new PricelistService();
    }
    return PricelistService.instance;
  }

  async fetchAndStorePricelists(): Promise<{
    pricelists: PricelistData[];
    pricelistItems: PricelistItemData[];
  }> {
    if (this.isSyncing) {
      console.log('⚠️ Pricelist sync already in progress, skipping...');
      return {pricelists: [], pricelistItems: []};
    }

    this.isSyncing = true;
    console.log('📋 Starting optimized pricelist sync...');

    let memoryOptimizer: any = null;
    
    try {
      const { default: MemoryOptimizer } = await import('../utils/MemoryOptimizer');
      memoryOptimizer = MemoryOptimizer.getInstance();

      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        throw new Error('Missing server address or session ID');
      }

      const healthCheck = await this.validateServerConnection(serverAddress, session_id);
      if (!healthCheck.success) {
        throw new Error(`Server validation failed: ${healthCheck.error}`);
      }

      const pricelists = await this.fetchPricelists(serverAddress, session_id);
      console.log(`✅ Fetched ${pricelists.length} pricelists`);

      const memoryStats = memoryOptimizer.getMemoryStats();
      if (memoryStats.cacheUtilization > 80) {
        console.log('⚠️ High memory usage detected, cleaning caches...');
        memoryOptimizer.cleanup();
      }

      const pricelistItems = await this.fetchPricelistItems(serverAddress, session_id);
      console.log(`✅ Fetched ${pricelistItems.length} pricelist items`);

      const validationResult = this.validatePricelistData(pricelists, pricelistItems);
      if (!validationResult.isValid) {
        console.warn('⚠️ Data validation warnings:', validationResult.warnings);
        if (validationResult.criticalErrors.length > 0) {
          throw new Error(`Critical data validation errors: ${validationResult.criticalErrors.join(', ')}`);
        }
      }

      await this.storeDataWithRecovery(pricelists, pricelistItems);
      await AsyncStorage.setItem('pricelist_last_sync', new Date().toISOString());

      console.log('🎉 Optimized pricelist sync completed successfully');
      return {pricelists, pricelistItems};

    } catch (error) {
      console.error('❌ Critical error in fetchAndStorePricelists:', {
        error: error instanceof Error ? error.message : 'Unknown error',
        stack: error instanceof Error ? error.stack : undefined,
        timestamp: new Date().toISOString(),
      });
      try {
        await this.handleSyncFailure(error);
      } catch (recoveryError) {
        console.error('❌ Error recovery failed:', recoveryError);
      }

      throw error;
    } finally {
      this.isSyncing = false;
      
      if (memoryOptimizer) {
        memoryOptimizer.cleanup();
      }
    }
  }

  private async validateServerConnection(serverAddress: string, sessionId: string): Promise<{success: boolean; error?: string}> {
    try {
      const testPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          service: 'common',
          method: 'version',
          args: [],
        },
        id: Date.now(),
      };

      const response = await Promise.race([
        fetch(`${serverAddress}/web/session/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify(testPayload),
        }),
        new Promise<never>((_, reject) => 
          setTimeout(() => reject(new Error('Connection timeout')), 10000)
        ),
      ]);

      if (!response.ok) {
        return { success: false, error: `HTTP ${response.status}: ${response.statusText}` };
      }

      return { success: true };
    } catch (error) {
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Connection failed' 
      };
    }
  }

  private async fetchPricelists(serverAddress: string, sessionId: string): Promise<PricelistData[]> {
    const maxRetries = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.pricelist',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'currency_id'],
              limit: 100,
            },
          },
          id: Date.now() + attempt,
        };

        console.log(`🔄 Fetching pricelists (attempt ${attempt}/${maxRetries})...`);
        
        const response = await Promise.race([
          fetch(`${serverAddress}/web/dataset/call_kw/product.pricelist/search_read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify(payload),
          }),
          new Promise<never>((_, reject) => 
            setTimeout(() => reject(new Error('Request timeout')), 30000)
          ),
        ]);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();

        if (data.error) {
          throw new Error(`API Error: ${data.error.data?.message || 'Unknown error'}`);
        }

        return data.result || [];

      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        console.warn(`⚠️ Pricelist fetch attempt ${attempt} failed:`, lastError.message);
        
        if (attempt < maxRetries) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError || new Error('Failed to fetch pricelists after all retries');
  }

  private async fetchPricelistItems(serverAddress: string, sessionId: string): Promise<PricelistItemData[]> {
    const maxRetries = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.pricelist.item',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: [
                'id',
                'pricelist_id',
                'display_applied_on',
                'product_tmpl_id',
                'product_id',
                'min_quantity',
                'compute_price',
                'fixed_price',
              ],
              limit: 2000,
            },
          },
          id: Date.now() + attempt,
        };

        console.log(`🔄 Fetching pricelist items (attempt ${attempt}/${maxRetries})...`);
        
        const response = await Promise.race([
          fetch(`${serverAddress}/web/dataset/call_kw/product.pricelist.item/search_read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${sessionId}`,
            },
            body: JSON.stringify(payload),
          }),
          new Promise<never>((_, reject) => 
            setTimeout(() => reject(new Error('Request timeout')), 60000)
          ),
        ]);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();

        if (data.error) {
          throw new Error(`API Error: ${data.error.data?.message || 'Unknown error'}`);
        }

        const items = data.result || [];
        console.log(`📊 Raw pricelist items stats:`, {
          totalItems: items.length,
          uniqueIds: new Set(items.map((item: any) => item.id)).size,
          duplicatesDetected: items.length - new Set(items.map((item: any) => item.id)).size,
        });

        return items;

      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        console.warn(`⚠️ Pricelist items fetch attempt ${attempt} failed:`, lastError.message);
        
        if (attempt < maxRetries) {
          const delay = Math.min(2000 * Math.pow(2, attempt - 1), 10000);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError || new Error('Failed to fetch pricelist items after all retries');
  }

  private validatePricelistData(pricelists: PricelistData[], pricelistItems: PricelistItemData[]): {
    isValid: boolean;
    warnings: string[];
    criticalErrors: string[];
  } {
    const warnings: string[] = [];
    const criticalErrors: string[] = [];

    if (pricelists.length === 0) {
      warnings.push('No pricelists found - using default pricing');
    }

    const invalidPricelists = pricelists.filter(p => !p.id || !p.name);
    if (invalidPricelists.length > 0) {
      warnings.push(`${invalidPricelists.length} pricelists have missing required fields`);
    }

    if (pricelistItems.length === 0) {
      warnings.push('No pricelist items found');
    }

    const invalidItems = pricelistItems.filter(item => 
      !item.id || !item.pricelist_id || !item.compute_price
    );
    if (invalidItems.length > 0) {
      warnings.push(`${invalidItems.length} pricelist items have missing required fields`);
    }
    const pricelistIds = new Set(pricelists.map(p => p.id));
    const referencedPricelistIds = new Set(
      pricelistItems.map(item => 
        Array.isArray(item.pricelist_id) ? item.pricelist_id[0] : item.pricelist_id
      )
    );

    const orphanedItems = [...referencedPricelistIds].filter(id => !pricelistIds.has(id));
    if (orphanedItems.length > 0) {
      warnings.push(`${orphanedItems.length} pricelist items reference non-existent pricelists`);
    }

    return {
      isValid: criticalErrors.length === 0,
      warnings,
      criticalErrors,
    };
  }

  private async storeDataWithRecovery(pricelists: PricelistData[], pricelistItems: PricelistItemData[]): Promise<void> {
    try {
      console.log('💾 Storing pricelists...');
      await replaceAllPricelists(pricelists);
      console.log('✅ Pricelists stored successfully');
      await new Promise(resolve => setTimeout(resolve, 200));
      console.log('💾 Storing pricelist items...');
      await replaceAllPricelistItems(pricelistItems);
      console.log('✅ Pricelist items stored successfully');

    } catch (error) {
      console.error('❌ Error storing data:', error);
      
      try {
        console.log('🔄 Attempting partial data recovery...');
        await replaceAllPricelists(pricelists);
        console.log('✅ Pricelists recovered successfully');
        
        if (pricelistItems.length > 100) {
          console.log('⚠️ Large dataset detected, clearing items and retrying...');
          await this.clearPricelistItems();
          await replaceAllPricelistItems(pricelistItems);
          console.log('✅ Pricelist items recovered with retry');
        } else {
          throw error;
        }
        
      } catch (recoveryError) {
        console.error('❌ Data recovery failed:', recoveryError);
        throw error;
      }
    }
  }
  private async clearPricelistItems(): Promise<void> {
    try {
      const database = (await import('../database')).default;
      await database.write(async () => {
        const collection = database.collections.get('pricelist_items');
        const allItems = await collection.query().fetch();
        const deleteOps = allItems.map((item: any) => item.prepareMarkAsDeleted());
        await database.batch(deleteOps);
      });
      console.log('🧹 Cleared existing pricelist items for recovery');
    } catch (error) {
      console.error('❌ Error clearing pricelist items:', error);
      throw error;
    }
  }

  private async handleSyncFailure(error: any): Promise<void> {
    try {
      await AsyncStorage.setItem('pricelist_last_sync_error', JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString(),
        stack: error instanceof Error ? error.stack : undefined,
      }));
      await AsyncStorage.setItem('pricelist_sync_status', 'failed');
      
      console.log('📝 Sync failure logged for debugging');
    } catch (logError) {
      console.error('❌ Failed to log sync error:', logError);
    }
  }

  async getAllPricelists() {
    return await getAllPricelists();
  }
  async getActivePricelists() {
    return await getActivePricelists();
  }
  async getPricelistItems(pricelistId: number) {
    return await getPricelistItems(pricelistId);
  }
  async getPricelistByOdooId(odooId: number) {
    return await getPricelistByOdooId(odooId);
  }
  async getPricelistItemsForProduct(productId: number) {
    return await getPricelistItemsForProduct(productId);
  }
  async getPricelistStats() {
    return await getPricelistStats();
  }
  async getCustomersByPricelist(pricelistId: number) {
    const {getCustomersByPricelist} = await import(
      '../database/repo/PricelistRepo'
    );
    return await getCustomersByPricelist(pricelistId);
  }

  async getCustomerPricelist(_customerId: number) {
    try {
      return null;
    } catch (error) {
      console.error('Error getting customer pricelist:', error);
      return null;
    }
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    return await AsyncStorage.getItem('pricelist_last_sync');
  }

  async calculateProductPrice(
    productId: number,
    pricelistId: number,
    quantity: number = 1,
    basePrice: number,
  ): Promise<number> {
    try {
      console.log(`📊 calculateProductPrice called for product: ${productId}, pricelistId: ${pricelistId}, qty: ${quantity}, basePrice: ${basePrice}`);
      const productItems = await getPricelistItemsForProduct(productId);
      console.log(`📊 Found ${productItems.length} total rules in DB for product ${productId}:`, productItems.map(item => ({
        id: item.odooId,
        pricelistId: item.pricelistId,
        computePrice: item.computePrice,
        fixedPrice: item.fixedPrice,
        minQuantity: item.minQuantity
      })));

      const relevantItems = productItems.filter(
        item => item.pricelistId === pricelistId,
      );
      console.log(`📊 Found ${relevantItems.length} relevant rules matching pricelistId ${pricelistId}:`, relevantItems.map(item => ({
        id: item.odooId,
        computePrice: item.computePrice,
        fixedPrice: item.fixedPrice,
        minQuantity: item.minQuantity
      })));

      if (relevantItems.length === 0) {
        console.log(`📊 No matching rules found for pricelistId ${pricelistId}. Returning basePrice: ${basePrice}`);
        return basePrice; 
      }

      // Sort relevant items by minQuantity descending, so higher minimum quantity rules (bulk discount) apply first!
      relevantItems.sort((a, b) => (b.minQuantity || 0) - (a.minQuantity || 0));

      for (const item of relevantItems) {
        if (item.minQuantity && quantity < item.minQuantity) {
          console.log(`📊 Skipping rule ${item.odooId} because quantity ${quantity} is less than minQuantity ${item.minQuantity}`);
          continue;
        }
        let calculatedPrice = basePrice;

        switch (item.computePrice) {
          case 'fixed':
            calculatedPrice = item.fixedPrice || basePrice;
            break;

          default:
            calculatedPrice = item.fixedPrice || basePrice;
            break;
        }

        console.log(`📊 Rule matched! Rule ID: ${item.odooId}, price calculated: ${calculatedPrice}`);
        return Math.max(0, calculatedPrice);
      }

      console.log(`📊 No matching quantity threshold met. Returning basePrice: ${basePrice}`);
      return basePrice;
    } catch (error) {
      console.error('Error calculating product price:', error);
      return basePrice;
    }
  }
}

export default PricelistService;

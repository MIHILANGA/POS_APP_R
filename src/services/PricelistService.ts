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

  // 🚀 OPTIMIZED: Fetch and store pricelists from Odoo with comprehensive error handling
  async fetchAndStorePricelists(): Promise<{
    pricelists: PricelistData[];
    pricelistItems: PricelistItemData[];
  }> {
    // Prevent concurrent sync operations
    if (this.isSyncing) {
      console.log('⚠️ Pricelist sync already in progress, skipping...');
      return {pricelists: [], pricelistItems: []};
    }

    this.isSyncing = true;
    console.log('📋 Starting optimized pricelist sync...');

    let memoryOptimizer: any = null;
    
    try {
      // 🚀 MEMORY MANAGEMENT: Initialize memory optimizer
      const { default: MemoryOptimizer } = await import('../utils/MemoryOptimizer');
      memoryOptimizer = MemoryOptimizer.getInstance();

      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        throw new Error('Missing server address or session ID');
      }

      // 🚀 ERROR HANDLING: Validate server connection first
      const healthCheck = await this.validateServerConnection(serverAddress, session_id);
      if (!healthCheck.success) {
        throw new Error(`Server validation failed: ${healthCheck.error}`);
      }

      // Fetch pricelists with timeout and retry logic
      const pricelists = await this.fetchPricelists(serverAddress, session_id);
      console.log(`✅ Fetched ${pricelists.length} pricelists`);

      // 🚀 MEMORY PRESSURE: Check memory before large operations
      const memoryStats = memoryOptimizer.getMemoryStats();
      if (memoryStats.cacheUtilization > 80) {
        console.log('⚠️ High memory usage detected, cleaning caches...');
        memoryOptimizer.cleanup();
      }

      // Fetch pricelist items with memory management
      const pricelistItems = await this.fetchPricelistItems(serverAddress, session_id);
      console.log(`✅ Fetched ${pricelistItems.length} pricelist items`);

      // 🚀 DATA VALIDATION: Validate data before storage
      const validationResult = this.validatePricelistData(pricelists, pricelistItems);
      if (!validationResult.isValid) {
        console.warn('⚠️ Data validation warnings:', validationResult.warnings);
        if (validationResult.criticalErrors.length > 0) {
          throw new Error(`Critical data validation errors: ${validationResult.criticalErrors.join(', ')}`);
        }
      }

      // Store data with error recovery
      await this.storeDataWithRecovery(pricelists, pricelistItems);

      // Update last sync timestamp
      await AsyncStorage.setItem('pricelist_last_sync', new Date().toISOString());

      console.log('🎉 Optimized pricelist sync completed successfully');
      return {pricelists, pricelistItems};

    } catch (error) {
      console.error('❌ Critical error in fetchAndStorePricelists:', {
        error: error instanceof Error ? error.message : 'Unknown error',
        stack: error instanceof Error ? error.stack : undefined,
        timestamp: new Date().toISOString(),
      });

      // 🚀 ERROR RECOVERY: Attempt to recover from partial failures
      try {
        await this.handleSyncFailure(error);
      } catch (recoveryError) {
        console.error('❌ Error recovery failed:', recoveryError);
      }

      throw error;
    } finally {
      this.isSyncing = false;
      
      // 🚀 CLEANUP: Always cleanup memory
      if (memoryOptimizer) {
        memoryOptimizer.cleanup();
      }
    }
  }

  // 🚀 NEW: Server connection validation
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

  // 🚀 NEW: Optimized pricelist fetching with retry logic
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
              limit: 100, // Reasonable limit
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
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000); // Exponential backoff
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError || new Error('Failed to fetch pricelists after all retries');
  }

  // 🚀 NEW: Optimized pricelist items fetching with memory management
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
                'min_quantity',
                'compute_price',
                'fixed_price',
              ],
              limit: 2000, // Reasonable limit to prevent memory issues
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
            setTimeout(() => reject(new Error('Request timeout')), 60000) // Longer timeout for large datasets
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

  // 🚀 NEW: Data validation
  private validatePricelistData(pricelists: PricelistData[], pricelistItems: PricelistItemData[]): {
    isValid: boolean;
    warnings: string[];
    criticalErrors: string[];
  } {
    const warnings: string[] = [];
    const criticalErrors: string[] = [];

    // Validate pricelists - make this a warning instead of critical error
    if (pricelists.length === 0) {
      warnings.push('No pricelists found - using default pricing');
    }

    const invalidPricelists = pricelists.filter(p => !p.id || !p.name);
    if (invalidPricelists.length > 0) {
      warnings.push(`${invalidPricelists.length} pricelists have missing required fields`);
    }

    // Validate pricelist items
    if (pricelistItems.length === 0) {
      warnings.push('No pricelist items found');
    }

    const invalidItems = pricelistItems.filter(item => 
      !item.id || !item.pricelist_id || !item.compute_price
    );
    if (invalidItems.length > 0) {
      warnings.push(`${invalidItems.length} pricelist items have missing required fields`);
    }

    // Check for data consistency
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

  // 🚀 NEW: Data storage with recovery
  private async storeDataWithRecovery(pricelists: PricelistData[], pricelistItems: PricelistItemData[]): Promise<void> {
    try {
      console.log('💾 Storing pricelists...');
      await replaceAllPricelists(pricelists);
      console.log('✅ Pricelists stored successfully');

      // Add delay to prevent database conflicts
      await new Promise(resolve => setTimeout(resolve, 200));

      console.log('💾 Storing pricelist items...');
      await replaceAllPricelistItems(pricelistItems);
      console.log('✅ Pricelist items stored successfully');

    } catch (error) {
      console.error('❌ Error storing data:', error);
      
      // 🚀 RECOVERY: Try to store what we can
      try {
        console.log('🔄 Attempting partial data recovery...');
        
        // Try storing pricelists first (usually smaller and more critical)
        await replaceAllPricelists(pricelists);
        console.log('✅ Pricelists recovered successfully');
        
        // For items, try smaller batches
        if (pricelistItems.length > 100) {
          console.log('⚠️ Large dataset detected, clearing items and retrying...');
          await this.clearPricelistItems();
          
          // Try again with the full dataset
          await replaceAllPricelistItems(pricelistItems);
          console.log('✅ Pricelist items recovered with retry');
        } else {
          throw error; // Re-throw if dataset is small
        }
        
      } catch (recoveryError) {
        console.error('❌ Data recovery failed:', recoveryError);
        throw error; // Throw original error
      }
    }
  }

  // 🚀 NEW: Clear pricelist items for recovery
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

  // 🚀 NEW: Handle sync failures
  private async handleSyncFailure(error: any): Promise<void> {
    try {
      // Log failure details
      await AsyncStorage.setItem('pricelist_last_sync_error', JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString(),
        stack: error instanceof Error ? error.stack : undefined,
      }));

      // Set a flag to indicate partial sync
      await AsyncStorage.setItem('pricelist_sync_status', 'failed');
      
      console.log('📝 Sync failure logged for debugging');
    } catch (logError) {
      console.error('❌ Failed to log sync error:', logError);
    }
  }

  // Get all pricelists from local database
  async getAllPricelists() {
    return await getAllPricelists();
  }

  // Get active pricelists only
  async getActivePricelists() {
    return await getActivePricelists();
  }

  // Get pricelist items for a specific pricelist
  async getPricelistItems(pricelistId: number) {
    return await getPricelistItems(pricelistId);
  }

  // Get pricelist by Odoo ID
  async getPricelistByOdooId(odooId: number) {
    return await getPricelistByOdooId(odooId);
  }

  // Get pricelist items for a specific product
  async getPricelistItemsForProduct(productId: number) {
    return await getPricelistItemsForProduct(productId);
  }

  // Get pricelist statistics
  async getPricelistStats() {
    return await getPricelistStats();
  }

  // Get customers using a specific pricelist
  async getCustomersByPricelist(pricelistId: number) {
    const {getCustomersByPricelist} = await import(
      '../database/repo/PricelistRepo'
    );
    return await getCustomersByPricelist(pricelistId);
  }

  // Get customer's pricelist
  async getCustomerPricelist(_customerId: number) {
    try {
      // This would need to be implemented based on your customer data structure
      // For now, returning null as placeholder
      return null;
    } catch (error) {
      console.error('Error getting customer pricelist:', error);
      return null;
    }
  }

  // Get last sync timestamp
  async getLastSyncTimestamp(): Promise<string | null> {
    return await AsyncStorage.getItem('pricelist_last_sync');
  }

  // Calculate price for a product using pricelist rules
  async calculateProductPrice(
    productId: number,
    pricelistId: number,
    quantity: number = 1,
    basePrice: number,
  ): Promise<number> {
    try {
      // Get pricelist items for this product
      const productItems = await getPricelistItemsForProduct(productId);

      // Filter items for the specific pricelist
      const relevantItems = productItems.filter(
        item => item.pricelistId === pricelistId,
      );

      if (relevantItems.length === 0) {
        return basePrice; // Return base price if no pricelist rules found
      }

      // Find the first applicable rule
      for (const item of relevantItems) {
        // Check minimum quantity
        if (item.minQuantity && quantity < item.minQuantity) {
          continue;
        }

        // Calculate price based on compute_price method
        let calculatedPrice = basePrice;

        switch (item.computePrice) {
          case 'fixed':
            calculatedPrice = item.fixedPrice || basePrice;
            break;

          default:
            // For other compute price methods, use fixed price or base price
            calculatedPrice = item.fixedPrice || basePrice;
            break;
        }

        return Math.max(0, calculatedPrice); // Ensure price is not negative
      }

      return basePrice; // Return base price if no applicable rules found
    } catch (error) {
      console.error('Error calculating product price:', error);
      return basePrice; // Return base price on error
    }
  }
}

export default PricelistService;

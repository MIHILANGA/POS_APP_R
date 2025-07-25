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

  // Fetch and store pricelists from Odoo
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
    console.log('📋 Starting pricelist sync...');

    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        throw new Error('Missing server address or session ID');
      }

      // Fetch pricelists
      const pricelistPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'product.pricelist',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'currency_id'],
          },
        },
        id: new Date().getTime(),
      };

      console.log('🔄 Fetching pricelists from Odoo...');
      const pricelistResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/product.pricelist/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(pricelistPayload),
          credentials: 'include',
        },
      );

      const pricelistData = await pricelistResponse.json();

      if (pricelistData.error) {
        throw new Error(
          `Pricelist fetch error: ${
            pricelistData.error.data?.message || 'Unknown error'
          }`,
        );
      }

      const pricelists: PricelistData[] = pricelistData.result || [];
      console.log(`✅ Fetched ${pricelists.length} pricelists`);

      // Fetch pricelist items
      const pricelistItemPayload = {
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
          },
        },
        id: new Date().getTime(),
      };

      console.log('🔄 Fetching pricelist items from Odoo...');
      const pricelistItemResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/product.pricelist.item/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(pricelistItemPayload),
          credentials: 'include',
        },
      );

      const pricelistItemData = await pricelistItemResponse.json();

      if (pricelistItemData.error) {
        throw new Error(
          `Pricelist item fetch error: ${
            pricelistItemData.error.data?.message || 'Unknown error'
          }`,
        );
      }

      const pricelistItems: PricelistItemData[] =
        pricelistItemData.result || [];
      console.log(`✅ Fetched ${pricelistItems.length} pricelist items`);

      // Log detailed pricelist items data
      console.log('📋 Detailed pricelist items from Odoo:', {
        totalItems: pricelistItems.length,
        itemsForPricelist27: pricelistItems.filter(item =>
          (Array.isArray(item.pricelist_id) ? item.pricelist_id[0] : item.pricelist_id) === 27
        ).map(item => ({
          id: item.id,
          pricelist_id: item.pricelist_id,
          product_tmpl_id: item.product_tmpl_id,
          min_quantity: item.min_quantity,
          fixed_price: item.fixed_price,
          compute_price: item.compute_price,
          display_applied_on: item.display_applied_on,
        })),
        sampleItems: pricelistItems.slice(0, 10).map(item => ({
          id: item.id,
          pricelist_id: item.pricelist_id,
          product_tmpl_id: item.product_tmpl_id,
          min_quantity: item.min_quantity,
          fixed_price: item.fixed_price,
          compute_price: item.compute_price,
          display_applied_on: item.display_applied_on,
        })),
      });

      // Store in WatermelonDB
      console.log('💾 Storing pricelists in local database...');
      await replaceAllPricelists(pricelists);
      console.log('✅ Pricelists stored successfully');

      // Small delay to prevent database queue conflicts
      await new Promise(resolve => setTimeout(resolve, 100));

      console.log('💾 Storing pricelist items in local database...');
      await replaceAllPricelistItems(pricelistItems);
      console.log('✅ Pricelist items stored successfully');

      // Update last sync timestamp
      await AsyncStorage.setItem(
        'pricelist_last_sync',
        new Date().toISOString(),
      );

      console.log('🎉 Pricelist sync completed successfully');
      return {pricelists, pricelistItems};
    } catch (error) {
      console.error('❌ Error in fetchAndStorePricelists:', error);
      throw error;
    } finally {
      this.isSyncing = false;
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

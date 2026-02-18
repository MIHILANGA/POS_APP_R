import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import FreeIssueRepository from '../database/repo/FreeIssueRepository';

export class FreeIssueService {
  static async fetchAndStoreFreeIssueData() {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        console.warn(
          '⚠️ FreeIssueService: Missing server address or session ID',
        );
        return;
      }

      console.log('🎁 Fetching complete free issue data from server...');
      console.log('📋 Fetching free issue lists...');
      const listPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.free.issue',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'line_ids'],
            domain: [],
          },
        },
        id: new Date().getTime(),
      };

      const listResponse = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.free.issue/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(listPayload),
          credentials: 'include',
        },
      );

      if (!listResponse.ok) {
        throw new Error(`HTTP error! status: ${listResponse.status}`);
      }

      const listData = await listResponse.json();
      const freeIssueLists = listData.result || [];

      console.log('📝 Fetching free issue rules...');
      let freeIssueRules = [];
      if (freeIssueLists.length > 0) {
        const allListIds = freeIssueLists.map((l: any) => l.id);
        const rulePayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.free.issue.line',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'product_ids', 'qualify_product_ids', 'quantity', 'free_quantity', 'pos_free_issue_id'],
              domain: [['pos_free_issue_id', 'in', allListIds]],
            },
          },
          id: new Date().getTime(),
        };

        const ruleResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/pos.free.issue.line/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(rulePayload),
            credentials: 'include',
          },
        );

        if (ruleResponse.ok) {
          const ruleData = await ruleResponse.json();
          freeIssueRules = ruleData.result || [];
        }
      }

      console.log('🛍️ Fetching free product details...');
      const allFreeProductIds = freeIssueRules.flatMap((rule: any) =>
        Array.isArray(rule.qualify_product_ids) ? rule.qualify_product_ids : []
      );

      let productDetails = [];
      if (allFreeProductIds.length > 0) {
        const productPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.product',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'image_128', 'categ_id', 'tracking'],
              domain: [['id', 'in', allFreeProductIds]],
            },
          },
          id: new Date().getTime(),
        };

        const productResponse = await fetch(
          `${serverAddress}/web/dataset/call_kw/product.product/search_read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `session_id=${session_id}`,
            },
            body: JSON.stringify(productPayload),
            credentials: 'include',
          },
        );

        if (productResponse.ok) {
          const productData = await productResponse.json();
          productDetails = productData.result || [];
        }
      }

      console.log('💾 Storing data in WatermelonDB...');

      console.log('📋 Storing free issue lists...');
      await FreeIssueRepository.bulkCreateOrUpdateFreeIssueLists(freeIssueLists);

      console.log('📝 Storing free issue rules...');
      await FreeIssueRepository.bulkCreateOrUpdateFreeIssueRules(freeIssueRules);

      console.log('🛍️ Storing free issue products...');
      await FreeIssueRepository.bulkCreateOrUpdateFreeIssueProducts(productDetails);

      console.log('✅ Stored complete free issue data in WatermelonDB:', {
        lists: freeIssueLists.length,
        rules: freeIssueRules.length,
        products: productDetails.length,
      });

      const freeIssueData = {
        lists: freeIssueLists,
        rules: freeIssueRules,
        products: productDetails,
        lastSync: new Date().toISOString(),
      };

      await AsyncStorage.setItem(
        'freeIssueData',
        JSON.stringify(freeIssueData),
      );

    } catch (error) {
      console.error('❌ Error fetching/storing free issue data:', error);
      try {
        await FreeIssueRepository.bulkCreateOrUpdateFreeIssueLists([]);
        await FreeIssueRepository.bulkCreateOrUpdateFreeIssueRules([]);
        await FreeIssueRepository.bulkCreateOrUpdateFreeIssueProducts([]);
      } catch (dbError) {
        console.error('❌ Error clearing free issue data:', dbError);
      }
    }
  }

  static async getLocalFreeIssueData() {
    try {
      const data = await FreeIssueRepository.getFreeIssueDataStructure();

      if (data.lists.length > 0 || data.rules.length > 0 || data.products.length > 0) {
        console.log('🎁 Using WatermelonDB data for free issue');
        return data;
      }

      console.log('📱 Falling back to AsyncStorage for free issue data');
      const asyncData = await AsyncStorage.getItem('freeIssueData');
      return asyncData ? JSON.parse(asyncData) : { lists: [], rules: [], products: [] };
    } catch (error) {
      console.error('❌ Error getting local free issue data:', error);
      return { lists: [], rules: [], products: [] };
    }
  }

  static async getLocalFreeIssueRules() {
    const data = await this.getLocalFreeIssueData();
    return data.rules || [];
  }

  static async getLocalFreeIssueLists() {
    const data = await this.getLocalFreeIssueData();
    return data.lists || [];
  }

  static async getLocalFreeIssueProducts() {
    const data = await this.getLocalFreeIssueData();
    return data.products || [];
  }

  static async hasLocalFreeIssueData(): Promise<boolean> {
    try {
      const lists = await FreeIssueRepository.getAllFreeIssueLists();
      const rules = await FreeIssueRepository.getAllFreeIssueRules();
      return lists.length > 0 || rules.length > 0;
    } catch (error) {
      console.error('❌ Error checking local free issue data:', error);
      return false;
    }
  }

  static async clearLocalFreeIssueData(): Promise<void> {
    try {
      await FreeIssueRepository.clearAllFreeIssueData();
      await AsyncStorage.removeItem('freeIssueData');
      await AsyncStorage.removeItem('freeIssueRules');
      await AsyncStorage.removeItem('freeIssueLastSync');
      console.log('✅ Local free issue data cleared');
    } catch (error) {
      console.error('❌ Error clearing local free issue data:', error);
    }
  }

  static setupAutoUpdate() {
    NetInfo.addEventListener((state: any) => {
      if (state.isConnected) {
        console.log('📡 Network connected - syncing free issue data');
        FreeIssueService.fetchAndStoreFreeIssueData();
      }
    });
  }

  static async syncAllFreeIssueData() {
    console.log('🔄 Syncing all free issue data...');
    await this.fetchAndStoreFreeIssueData();
  }
}

export default FreeIssueService;

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

export class FreeIssueService {
  static async fetchAndStoreFreeIssueData() {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');
      if (!serverAddress || !session_id) return;
      // Fetch all free.issue lists
      const listPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'free.issue',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'line_ids'],
            domain: [['active', '=', true]],
          },
        },
        id: new Date().getTime(),
      };
      const listResponse = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(listPayload),
        credentials: 'include',
      });
      const listData = await listResponse.json();
      let lists = listData.result || [];
      let rules = [];
      if (lists.length > 0) {
        const allListIds = lists.map((l: any) => l.id);
        const rulePayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'free.issue.line',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'description', 'product_ids', 'min_quantity', 'free_quantity', 'free_issue_id'],
              domain: [['free_issue_id', 'in', allListIds]],
            },
          },
          id: new Date().getTime(),
        };
        const ruleResponse = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue.line/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(rulePayload),
          credentials: 'include',
        });
        const ruleData = await ruleResponse.json();
        rules = ruleData.result || [];
      }
      await AsyncStorage.setItem('freeIssueData', JSON.stringify({ lists, rules }));
    } catch (error) {
      console.error('Error fetching/storing free issue data:', error);
    }
  }

  static async getLocalFreeIssueData() {
    const data = await AsyncStorage.getItem('freeIssueData');
    return data ? JSON.parse(data) : { lists: [], rules: [] };
  }

  static async getFreeIssueDataWithFallback() {
    const state = await NetInfo.fetch();
    if (state.isConnected) {
      try {
        await FreeIssueService.fetchAndStoreFreeIssueData();
        return await FreeIssueService.getLocalFreeIssueData();
      } catch {
        return await FreeIssueService.getLocalFreeIssueData();
      }
    } else {
      return await FreeIssueService.getLocalFreeIssueData();
    }
  }

  static setupAutoUpdate() {
    NetInfo.addEventListener(state => {
      if (state.isConnected) {
        FreeIssueService.fetchAndStoreFreeIssueData();
      }
    });
  }

  static async getProductDetails(productIds: number[]) {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');
      if (!serverAddress || !session_id) return [];

      const productPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'product.product',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'image_128', 'categ_id'],
            domain: [['id', 'in', productIds]],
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
        body: JSON.stringify(productPayload),
        credentials: 'include',
      });

      const data = await response.json();
      return data.result || [];
    } catch (error) {
      console.error('Error fetching product details:', error);
      return [];
    }
  }
}

export default FreeIssueService;
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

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

      console.log('🎁 Fetching free issue rules from server...');

      // Fetch all free.issue.line and related data
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'free.issue.line',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: [
              'id',
              'description',
              'product_ids',
              'min_quantity',
              'free_quantity',
              'free_issue_id',
            ],
            domain: [['free_issue_id.active', '=', true]],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/free.issue.line/search_read`,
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

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();

      if (data.result && Array.isArray(data.result)) {
        await AsyncStorage.setItem(
          'freeIssueRules',
          JSON.stringify(data.result),
        );
        console.log(`✅ Stored ${data.result.length} free issue rules locally`);
      } else {
        console.warn('⚠️ No free issue rules found or invalid response format');
        await AsyncStorage.setItem('freeIssueRules', JSON.stringify([]));
      }
    } catch (error) {
      console.error('❌ Error fetching/storing free issue data:', error);
      // Store empty array on error to prevent app crashes
      await AsyncStorage.setItem('freeIssueRules', JSON.stringify([]));
    }
  }

  static async getLocalFreeIssueRules() {
    try {
      const rules = await AsyncStorage.getItem('freeIssueRules');
      return rules ? JSON.parse(rules) : [];
    } catch (error) {
      console.error('❌ Error getting local free issue rules:', error);
      return [];
    }
  }

  // Check if local free issue data is available
  static async hasLocalFreeIssueData(): Promise<boolean> {
    try {
      const rules = await AsyncStorage.getItem('freeIssueRules');
      return rules ? JSON.parse(rules).length > 0 : false;
    } catch (error) {
      console.error('❌ Error checking local free issue data:', error);
      return false;
    }
  }

  // Clear local free issue data
  static async clearLocalFreeIssueData(): Promise<void> {
    try {
      await AsyncStorage.removeItem('freeIssueRules');
      console.log('✅ Local free issue data cleared');
    } catch (error) {
      console.error('❌ Error clearing local free issue data:', error);
    }
  }

  static setupAutoUpdate() {
    NetInfo.addEventListener(state => {
      if (state.isConnected) {
        console.log('📡 Network connected - syncing free issue data');
        FreeIssueService.fetchAndStoreFreeIssueData();
      }
    });
  }
}

export default FreeIssueService;

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

export class FreeIssueService {
  static async fetchAndStoreFreeIssueData() {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');
      if (!serverAddress || !session_id) {return;}
      // Fetch all free.issue.line and related products
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'free.issue.line',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'description', 'product_ids', 'min_quantity', 'free_quantity', 'free_issue_id'],
            domain: [['free_issue_id.active', '=', true]],
          },
        },
        id: new Date().getTime(),
      };
      const response = await fetch(`${serverAddress}/web/dataset/call_kw/free.issue.line/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });
      const data = await response.json();
      if (data.result) {
        await AsyncStorage.setItem('freeIssueRules', JSON.stringify(data.result));
      }
    } catch (error) {
      console.error('Error fetching/storing free issue data:', error);
    }
  }

  static async getLocalFreeIssueRules() {
    const rules = await AsyncStorage.getItem('freeIssueRules');
    return rules ? JSON.parse(rules) : [];
  }

  static setupAutoUpdate() {
    NetInfo.addEventListener(state => {
      if (state.isConnected) {
        FreeIssueService.fetchAndStoreFreeIssueData();
      }
    });
  }
}

export default FreeIssueService;

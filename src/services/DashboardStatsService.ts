import AsyncStorage from '@react-native-async-storage/async-storage';

export interface DashboardStats {
  today: {
    orderCount: number;
    totalSales: number;
  };
  monthly: {
    orderCount: number;
    totalSales: number;
  };
}

class DashboardStatsService {
  private static instance: DashboardStatsService;

  private constructor() {}

  static getInstance(): DashboardStatsService {
    if (!DashboardStatsService.instance) {
      DashboardStatsService.instance = new DashboardStatsService();
    }
    return DashboardStatsService.instance;
  }

  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string; user_id: string }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    const user_id = await AsyncStorage.getItem('user_id');
    
    if (!serverAddress || !session_id || !user_id) {
      throw new Error('Missing server address, session ID, or user ID');
    }
    
    return { serverAddress, session_id, user_id };
  }

  /**
   * Fetch today's order statistics for the current user (filtered by create_uid)
   */
  async getTodayStats(): Promise<{ orderCount: number; totalSales: number }> {
    try {
      const { serverAddress, session_id, user_id } = await this.getSessionInfo();
      
      // Get today's date in YYYY-MM-DD format
      const today = new Date();
      const todayStr = today.toISOString().split('T')[0];
      
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [[
            ['date_order', '>=', `${todayStr} 00:00:00`],
            ['date_order', '<=', `${todayStr} 23:59:59`],
            ['create_uid', '=', parseInt(user_id)],
            ['state', 'in', ['paid', 'done', 'invoiced']] // Only completed orders
          ]],
          kwargs: {
            fields: ['amount_total', 'date_order', 'state', 'create_uid'],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      
      if (data.error) {
        throw new Error(data.error.data?.message || 'Failed to fetch today\'s stats');
      }

      const orders = data.result || [];
      const orderCount = orders.length;
      const totalSales = orders.reduce((sum: number, order: any) => sum + (order.amount_total || 0), 0);

      console.log(`📊 Today's Stats (User ID: ${user_id}): ${orderCount} orders, Rs. ${totalSales.toFixed(2)} total sales`);
      
      return {
        orderCount,
        totalSales,
      };
    } catch (error) {
      console.error('Error fetching today\'s stats:', error);
      throw error;
    }
  }

  /**
   * Fetch monthly order statistics for the current user (filtered by create_uid)
   */
  async getMonthlyStats(): Promise<{ orderCount: number; totalSales: number }> {
    try {
      const { serverAddress, session_id, user_id } = await this.getSessionInfo();
      
      // Get current month's date range
      const now = new Date();
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      
      const firstDayStr = firstDay.toISOString().split('T')[0];
      const lastDayStr = lastDay.toISOString().split('T')[0];
      
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [[
            ['date_order', '>=', `${firstDayStr} 00:00:00`],
            ['date_order', '<=', `${lastDayStr} 23:59:59`],
            ['create_uid', '=', parseInt(user_id)],
            ['state', 'in', ['paid', 'done', 'invoiced']] // Only completed orders
          ]],
          kwargs: {
            fields: ['amount_total', 'date_order', 'state', 'create_uid'],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      
      if (data.error) {
        throw new Error(data.error.data?.message || 'Failed to fetch monthly stats');
      }

      const orders = data.result || [];
      const orderCount = orders.length;
      const totalSales = orders.reduce((sum: number, order: any) => sum + (order.amount_total || 0), 0);

      console.log(`📊 Monthly Stats (User ID: ${user_id}): ${orderCount} orders, Rs. ${totalSales.toFixed(2)} total sales`);
      
      return {
        orderCount,
        totalSales,
      };
    } catch (error) {
      console.error('Error fetching monthly stats:', error);
      throw error;
    }
  }

  /**
   * Fetch both today's and monthly statistics
   */
  async getDashboardStats(): Promise<DashboardStats> {
    try {
      console.log('🔄 Fetching dashboard statistics...');
      
      const [todayStats, monthlyStats] = await Promise.all([
        this.getTodayStats(),
        this.getMonthlyStats(),
      ]);

      const stats: DashboardStats = {
        today: todayStats,
        monthly: monthlyStats,
      };

      console.log('✅ Dashboard stats fetched successfully:', stats);
      
      return stats;
    } catch (error) {
      console.error('❌ Error fetching dashboard stats:', error);
      throw error;
    }
  }

}

export default DashboardStatsService;

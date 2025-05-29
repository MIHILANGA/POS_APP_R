import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

interface POSOrder {
  id: number;
  name: string;
  date_order: string;
  amount_total: number;
  state: string;
  partner_id?: [number, string] | false;
  user_id: [number, string];
  session_id: [number, string];
  config_id: [number, string];
  amount_tax?: number;
  amount_paid?: number;
  amount_return?: number;
  pos_reference?: string;
  lines?: any[];
}

class OrderService {
  private static instance: OrderService;
  private STORAGE_KEY = '@pos_orders';
  private lastSyncTimestamp: string | null = null;

  private constructor() {}

  public static getInstance(): OrderService {
    if (!OrderService.instance) {
      OrderService.instance = new OrderService();
    }
    return OrderService.instance;
  }

  private async getSessionInfo(): Promise<{ serverAddress: string; session_id: string; config_id: number }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    const config_id = await AsyncStorage.getItem('config_id');
    if (!serverAddress || !session_id || !config_id) {
      throw new Error('Missing server address, session ID, or config ID');
    }
    return { serverAddress, session_id, config_id: parseInt(config_id) };
  }

  async saveOrder(order: POSOrder): Promise<void> {
    try {
      const existingOrders = await this.getOrders();
      existingOrders.push(order);
      await AsyncStorage.setItem(this.STORAGE_KEY, JSON.stringify(existingOrders));
      
      // Try to sync with server if online
      const netInfo = await NetInfo.fetch();
      if (netInfo.isConnected) {
        await this.syncWithServer();
      }
    } catch (error) {
      console.error('Error saving order:', error);
      throw error;
    }
  }

  async getOrders(): Promise<POSOrder[]> {
    try {
      const orders = await AsyncStorage.getItem(this.STORAGE_KEY);
      return orders ? JSON.parse(orders) : [];
    } catch (error) {
      console.error('Error getting orders:', error);
      return [];
    }
  }

  async syncWithServer(): Promise<void> {
    try {
      const { serverAddress, session_id, config_id } = await this.getSessionInfo();
      
      // Get current date and first day of month for filtering
      const today = new Date();
      const firstDayOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      
      // Format dates for Odoo (YYYY-MM-DD format)
      const startDate = firstDayOfMonth.toISOString().split('T')[0] + ' 00:00:00';
      const endDate = today.toISOString().split('T')[0] + ' 23:59:59';

      console.log('Fetching orders from', startDate, 'to', endDate, 'for config_id:', config_id);

      // Fetch orders from server for the current month
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: [
              'id', 'name', 'date_order', 'amount_total', 'state',
              'partner_id', 'user_id', 'session_id', 'config_id',
              'amount_tax', 'amount_paid', 'amount_return', 'pos_reference'
            ],
            domain: [
              ['config_id', '=', config_id],
              ['state', 'in', ['paid', 'done', 'invoiced']],
              ['date_order', '>=', startDate],
              ['date_order', '<=', endDate]
            ],
            order: 'date_order desc'
          },
        },
        id: new Date().getTime(),
      };

      console.log('Syncing orders with payload:', JSON.stringify(payload, null, 2));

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
        console.error('Error syncing orders:', data.error);
        throw new Error(data.error.data?.message || 'Failed to fetch orders');
      }

      if (data.result) {
        console.log('Received', data.result.length, 'orders from server');
        console.log('Sample order:', data.result[0]);
        
        // Save server orders to local storage
        await AsyncStorage.setItem(this.STORAGE_KEY, JSON.stringify(data.result));
        this.lastSyncTimestamp = new Date().toISOString();
        await AsyncStorage.setItem('lastOrderSync', this.lastSyncTimestamp);
        
        console.log('Orders saved to local storage');
      } else {
        console.log('No orders received from server');
      }
    } catch (error) {
      console.error('Error syncing with server:', error);
      throw error;
    }
  }

  async getTodayStats(): Promise<{ orderCount: number; totalSales: number }> {
    try {
      const orders = await this.getOrders();
      const today = new Date().toISOString().split('T')[0];
      
      console.log('All orders:', orders.length);
      
      const todayOrders = orders.filter(order => {
        const orderDate = order.date_order.split(' ')[0];
        const isToday = orderDate === today;
        const isValidState = ['paid', 'done', 'invoiced'].includes(order.state);
        
        if (isToday) {
          console.log('Today order found:', {
            name: order.name,
            date: orderDate,
            state: order.state,
            amount: order.amount_total
          });
        }
        
        return isToday && isValidState;
      });

      console.log('Today orders count:', todayOrders.length);

      const totalSales = todayOrders.reduce((sum, order) => {
        return sum + (order.amount_total || 0);
      }, 0);

      console.log('Today stats:', { orderCount: todayOrders.length, totalSales });

      return {
        orderCount: todayOrders.length,
        totalSales: totalSales
      };
    } catch (error) {
      console.error('Error getting today stats:', error);
      return { orderCount: 0, totalSales: 0 };
    }
  }

  async getMonthlyStats(): Promise<{ orderCount: number; totalSales: number }> {
    try {
      const orders = await this.getOrders();
      const currentDate = new Date();
      const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)
        .toISOString().split('T')[0];
      
      console.log('Calculating monthly stats from', firstDayOfMonth);
      
      const monthlyOrders = orders.filter(order => {
        const orderDate = order.date_order.split(' ')[0];
        const isThisMonth = orderDate >= firstDayOfMonth;
        const isValidState = ['paid', 'done', 'invoiced'].includes(order.state);
        
        return isThisMonth && isValidState;
      });

      console.log('Monthly orders count:', monthlyOrders.length);

      const totalSales = monthlyOrders.reduce((sum, order) => {
        return sum + (order.amount_total || 0);
      }, 0);

      console.log('Monthly stats:', { orderCount: monthlyOrders.length, totalSales });

      return {
        orderCount: monthlyOrders.length,
        totalSales: totalSales
      };
    } catch (error) {
      console.error('Error getting monthly stats:', error);
      return { orderCount: 0, totalSales: 0 };
    }
  }

  async getLastSyncTimestamp(): Promise<string | null> {
    if (!this.lastSyncTimestamp) {
      this.lastSyncTimestamp = await AsyncStorage.getItem('lastOrderSync');
    }
    return this.lastSyncTimestamp;
  }

  async clearOrders(): Promise<void> {
    try {
      await AsyncStorage.removeItem(this.STORAGE_KEY);
    } catch (error) {
      console.error('Error clearing orders:', error);
      throw error;
    }
  }
}

export default OrderService; 
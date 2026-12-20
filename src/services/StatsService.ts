import { StorageService } from './StorageService';
import { POSOrder, POSStats } from '../@types/pos';
import { ORDER_STATES } from '../utils/constants';
import { getTodayRange, getMonthRange } from '../utils/dateUtils';

export class StatsService {
  private static instance: StatsService;
  private storageService: StorageService;

  private constructor() {
    this.storageService = StorageService.getInstance();
  }

  public static getInstance(): StatsService {
    if (!StatsService.instance) {
      StatsService.instance = new StatsService();
    }
    return StatsService.instance;
  }

  private filterOrdersByDate(orders: POSOrder[], startDate: string, endDate: string): POSOrder[] {
    return orders.filter(order => {
      const orderDate = order.date_order.split(' ')[0];
      const isValidState = ([
        ORDER_STATES.PAID,
        ORDER_STATES.DONE,
        ORDER_STATES.INVOICED,
      ] as string[]).includes(order.state);
      return orderDate >= startDate && orderDate <= endDate && isValidState;
    });
  }

  private calculateStats(orders: POSOrder[]): POSStats {
    const totalSales = orders.reduce((sum, order) => sum + (order.amount_total || 0), 0);
    return {
      orderCount: orders.length,
      totalSales,
    };
  }

  async getTodayStats(): Promise<POSStats> {
    try {
      const orders = await this.storageService.getOrders<POSOrder>();
      const { startDate, endDate } = getTodayRange();

      const todayOrders = this.filterOrdersByDate(orders, startDate, endDate);
      return this.calculateStats(todayOrders);
    } catch (error) {
      console.error('Error getting today stats:', error);
      return { orderCount: 0, totalSales: 0 };
    }
  }

  async getMonthlyStats(): Promise<POSStats> {
    try {
      const orders = await this.storageService.getOrders<POSOrder>();
      const { startDate, endDate } = getMonthRange();

      const monthlyOrders = this.filterOrdersByDate(orders, startDate, endDate);
      return this.calculateStats(monthlyOrders);
    } catch (error) {
      console.error('Error getting monthly stats:', error);
      return { orderCount: 0, totalSales: 0 };
    }
  }
}

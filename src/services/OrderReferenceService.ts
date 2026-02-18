import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import { Q } from '@nozbe/watermelondb';

export class OrderReferenceService {
  private static async getDeviceId(): Promise<string> {
    try {
      const deviceIdKey = 'device_unique_id';
      let deviceId = await AsyncStorage.getItem(deviceIdKey);

      if (!deviceId) {
        deviceId = Math.random().toString(36).substring(2, 6).toUpperCase();
        await AsyncStorage.setItem(deviceIdKey, deviceId);
        console.log('📱 Generated new device ID:', deviceId);
      }

      return deviceId;
    } catch (error) {
      console.error('❌ Error getting device ID:', error);
      return 'XXXX';
    }
  }
  private static async checkReferenceExists(reference: string): Promise<boolean> {
    try {
      const existingOrders = await database.get<Order>('orders')
        .query(Q.where('pos_reference', reference))
        .fetchCount();
      
      return existingOrders > 0;
    } catch (error) {
      console.error('❌ Error checking reference existence:', error);
      return false;
    }
  }
  static async generateOrderReference(sessionId: number, configId: number): Promise<string> {
    const maxAttempts = 5;
    const retryDelay = 50;
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        console.log(`🔢 Generating custom order reference (attempt ${attempt}/${maxAttempts}) for session:`, sessionId, 'config:', configId);

        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
        const sessionNumber = String(sessionId).padStart(5, '0');
        const daySequence = await this.getDaySequence(today);
        const orderSequence = await this.getTodayOrderSequence(today, tomorrow);
        const deviceId = await this.getDeviceId();
        const timeComponent = (Date.now() % 10000 + attempt).toString(36).toUpperCase().padStart(2, '0');
        const randomComponent = Math.random().toString(36).substring(2, 4).toUpperCase();
        const uniqueId = `${deviceId}${timeComponent}${randomComponent}`.substring(0, 6);
        const orderReference = `Order ${sessionNumber}-${daySequence}-${orderSequence}-${uniqueId}`;
        const exists = await this.checkReferenceExists(orderReference);
        
        if (exists) {
          console.log(`⚠️ Reference ${orderReference} already exists, retrying... (attempt ${attempt}/${maxAttempts})`);
          if (attempt < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, retryDelay));
          }
          continue;
        }

        console.log('✅ Generated unique order reference:', orderReference);
        return orderReference;

      } catch (error) {
        console.error(`❌ Error generating order reference (attempt ${attempt}):`, error);
        
        if (attempt === maxAttempts) {
          console.log('⚠️ All attempts failed, using timestamp-based fallback');
          const timestamp = Date.now();
          const random = Math.random().toString(36).substring(2, 8).toUpperCase();
          const deviceId = await this.getDeviceId();
          return `Order ${timestamp}-${deviceId}-${random}`;
        }
        
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }

    console.error('❌ Failed to generate order reference after all attempts');
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `Order ${timestamp}-FALLBACK-${random}`;
  }

  private static async getDaySequence(today: Date): Promise<string> {
    try {
      const daySequenceKey = 'order_reference_day_sequence';
      const lastDateKey = 'order_reference_last_date';
      const storedSequence = await AsyncStorage.getItem(daySequenceKey);
      const storedLastDate = await AsyncStorage.getItem(lastDateKey);

      const todayStr = today.toISOString().split('T')[0];

      let daySequence = 1;

      if (storedLastDate && storedSequence) {
        if (storedLastDate === todayStr) {
          daySequence = parseInt(storedSequence, 10);
        } else {
          daySequence = parseInt(storedSequence, 10) + 1;
        }
      }
      await AsyncStorage.setItem(daySequenceKey, daySequence.toString());
      await AsyncStorage.setItem(lastDateKey, todayStr);

      return String(daySequence).padStart(3, '0');

    } catch (error) {
      console.error('❌ Error getting day sequence:', error);
      return '001';
    }
  }

  private static async getTodayOrderSequence(today: Date, tomorrow: Date): Promise<string> {
    try {
      const todayOrders = await database
        .get<Order>('orders')
        .query(
          Q.where('created_at', Q.gte(today.getTime())),
          Q.where('created_at', Q.lt(tomorrow.getTime()))
        )
        .fetchCount();
      const orderSequence = todayOrders + 1;

      return String(orderSequence).padStart(4, '0');

    } catch (error) {
      console.error('❌ Error getting today order sequence:', error);
      const fallbackSequence = Math.floor(Date.now() / 1000) % 10000;
      return String(fallbackSequence).padStart(4, '0');
    }
  }
  static parseOrderReference(reference: string): {
    sessionNumber: string;
    daySequence: string;
    orderSequence: string;
    uniqueId?: string;
  } | null {
    try {
      let match = reference.match(/^Order (\d{5})-(\d{3})-(\d{4})-([A-Z0-9]{6})$/);

      if (match) {
        return {
          sessionNumber: match[1],
          daySequence: match[2],
          orderSequence: match[3],
          uniqueId: match[4],
        };
      }
      match = reference.match(/^Order (\d{5})-(\d{3})-(\d{4})$/);

      if (match) {
        return {
          sessionNumber: match[1],
          daySequence: match[2],
          orderSequence: match[3],
        };
      }

      return null;
    } catch (error) {
      console.error('❌ Error parsing order reference:', error);
      return null;
    }
  }
  static isCustomFormat(reference: string): boolean {
    return /^Order \d{5}-\d{3}-\d{4}(-[A-Z0-9]{6})?$/.test(reference);
  }

  static async resetDaySequence(): Promise<void> {
    try {
      await AsyncStorage.removeItem('order_reference_day_sequence');
      await AsyncStorage.removeItem('order_reference_last_date');
      console.log('✅ Order reference day sequence reset');
    } catch (error) {
      console.error('❌ Error resetting day sequence:', error);
    }
  }

  static async getReferenceStats(): Promise<{
    daySequence: number;
    lastDate: string | null;
    todayOrderCount: number;
  }> {
    try {
      const daySequence = await AsyncStorage.getItem('order_reference_day_sequence');
      const lastDate = await AsyncStorage.getItem('order_reference_last_date');

      const today = new Date();
      const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);

      const todayOrderCount = await database
        .get<Order>('orders')
        .query(
          Q.where('created_at', Q.gte(todayStart.getTime())),
          Q.where('created_at', Q.lt(todayEnd.getTime()))
        )
        .fetchCount();

      return {
        daySequence: daySequence ? parseInt(daySequence, 10) : 0,
        lastDate,
        todayOrderCount,
      };
    } catch (error) {
      console.error('❌ Error getting reference stats:', error);
      return {
        daySequence: 0,
        lastDate: null,
        todayOrderCount: 0,
      };
    }
  }
}

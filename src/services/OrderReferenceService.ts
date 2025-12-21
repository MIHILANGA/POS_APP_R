import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import { Q } from '@nozbe/watermelondb';

export class OrderReferenceService {
  /**
   * Get or create a unique device identifier
   */
  private static async getDeviceId(): Promise<string> {
    try {
      const deviceIdKey = 'device_unique_id';
      let deviceId = await AsyncStorage.getItem(deviceIdKey);

      if (!deviceId) {
        // Generate a unique device ID (4 alphanumeric characters)
        deviceId = Math.random().toString(36).substring(2, 6).toUpperCase();
        await AsyncStorage.setItem(deviceIdKey, deviceId);
        console.log('📱 Generated new device ID:', deviceId);
      }

      return deviceId;
    } catch (error) {
      console.error('❌ Error getting device ID:', error);
      return 'XXXX'; // Fallback
    }
  }

  /**
   * 🛡️ Check if a reference exists in the database
   */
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

  /**
   * Generate a custom order reference in the format: "Order 00043-001-0001-A3F2"
   * Format breakdown:
   * - "Order" prefix
   * - 5-digit session/register number (padded with zeros)
   * - 3-digit day sequence (001, 002, etc.)
   * - 4-digit order sequence for that day (0001, 0002, etc.)
   * - 4-character unique device/random ID (for offline uniqueness)
   * 
   * 🛡️ Includes retry logic (up to 5 attempts) to ensure uniqueness
   */
  static async generateOrderReference(sessionId: number, configId: number): Promise<string> {
    const maxAttempts = 5;
    const retryDelay = 50; // 50ms delay between retries
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        console.log(`🔢 Generating custom order reference (attempt ${attempt}/${maxAttempts}) for session:`, sessionId, 'config:', configId);

        // Get current date components
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

        // Part 1: Session/Register number (5 digits, padded with zeros)
        const sessionNumber = String(sessionId).padStart(5, '0');

        // Part 2: Day sequence (3 digits) - how many days since app started using this format
        const daySequence = await this.getDaySequence(today);

        // Part 3: Order sequence for today (4 digits) - orders created today
        const orderSequence = await this.getTodayOrderSequence(today, tomorrow);

        // Part 4: Device ID (4 alphanumeric) + timestamp component (prevents duplicates in offline mode)
        // Add attempt number to ensure different IDs on retry
        const deviceId = await this.getDeviceId();
        const timeComponent = (Date.now() % 10000 + attempt).toString(36).toUpperCase().padStart(2, '0');
        const randomComponent = Math.random().toString(36).substring(2, 4).toUpperCase();
        const uniqueId = `${deviceId}${timeComponent}${randomComponent}`.substring(0, 6);

        // Generate the final reference with unique identifier
        const orderReference = `Order ${sessionNumber}-${daySequence}-${orderSequence}-${uniqueId}`;

        // 🛡️ Check if reference already exists in database
        const exists = await this.checkReferenceExists(orderReference);
        
        if (exists) {
          console.log(`⚠️ Reference ${orderReference} already exists, retrying... (attempt ${attempt}/${maxAttempts})`);
          
          // Add delay before retry
          if (attempt < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, retryDelay));
          }
          continue;
        }

        console.log('✅ Generated unique order reference:', orderReference);
        return orderReference;

      } catch (error) {
        console.error(`❌ Error generating order reference (attempt ${attempt}):`, error);
        
        // If this was the last attempt, use fallback
        if (attempt === maxAttempts) {
          console.log('⚠️ All attempts failed, using timestamp-based fallback');
          const timestamp = Date.now();
          const random = Math.random().toString(36).substring(2, 8).toUpperCase();
          const deviceId = await this.getDeviceId();
          return `Order ${timestamp}-${deviceId}-${random}`;
        }
        
        // Add delay before retry
        await new Promise(resolve => setTimeout(resolve, retryDelay));
      }
    }
    
    // Fallback (should never reach here, but just in case)
    console.error('❌ Failed to generate order reference after all attempts');
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `Order ${timestamp}-FALLBACK-${random}`;
  }

  /**
   * Get the day sequence number (how many days since we started using this format)
   */
  private static async getDaySequence(today: Date): Promise<string> {
    try {
      const daySequenceKey = 'order_reference_day_sequence';
      const lastDateKey = 'order_reference_last_date';

      // Get stored values
      const storedSequence = await AsyncStorage.getItem(daySequenceKey);
      const storedLastDate = await AsyncStorage.getItem(lastDateKey);

      const todayStr = today.toISOString().split('T')[0]; // YYYY-MM-DD format

      let daySequence = 1;

      if (storedLastDate && storedSequence) {
        if (storedLastDate === todayStr) {
          // Same day, use existing sequence
          daySequence = parseInt(storedSequence, 10);
        } else {
          // New day, increment sequence
          daySequence = parseInt(storedSequence, 10) + 1;
        }
      }

      // Store updated values
      await AsyncStorage.setItem(daySequenceKey, daySequence.toString());
      await AsyncStorage.setItem(lastDateKey, todayStr);

      return String(daySequence).padStart(3, '0');

    } catch (error) {
      console.error('❌ Error getting day sequence:', error);
      return '001'; // Default fallback
    }
  }

  /**
   * Get the order sequence for today (how many orders created today)
   */
  private static async getTodayOrderSequence(today: Date, tomorrow: Date): Promise<string> {
    try {
      // Count orders created today from the database
      const todayOrders = await database
        .get<Order>('orders')
        .query(
          Q.where('created_at', Q.gte(today.getTime())),
          Q.where('created_at', Q.lt(tomorrow.getTime()))
        )
        .fetchCount();

      // Next order number for today (1-based)
      const orderSequence = todayOrders + 1;

      return String(orderSequence).padStart(4, '0');

    } catch (error) {
      console.error('❌ Error getting today order sequence:', error);
      // Fallback: use current timestamp seconds
      const fallbackSequence = Math.floor(Date.now() / 1000) % 10000;
      return String(fallbackSequence).padStart(4, '0');
    }
  }

  /**
   * Parse an order reference to extract components
   * Returns null if the reference doesn't match our format
   */
  static parseOrderReference(reference: string): {
    sessionNumber: string;
    daySequence: string;
    orderSequence: string;
    uniqueId?: string;
  } | null {
    try {
      // Match new format: "Order 00043-001-0001-A3F2X1" (with unique ID)
      let match = reference.match(/^Order (\d{5})-(\d{3})-(\d{4})-([A-Z0-9]{6})$/);

      if (match) {
        return {
          sessionNumber: match[1],
          daySequence: match[2],
          orderSequence: match[3],
          uniqueId: match[4],
        };
      }

      // Also support old format: "Order 00043-001-0001" (without unique ID)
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

  /**
   * Validate if a reference follows our custom format
   */
  static isCustomFormat(reference: string): boolean {
    // Support both new format (with unique ID) and old format (without unique ID)
    return /^Order \d{5}-\d{3}-\d{4}(-[A-Z0-9]{6})?$/.test(reference);
  }

  /**
   * Reset day sequence (useful for testing or manual reset)
   */
  static async resetDaySequence(): Promise<void> {
    try {
      await AsyncStorage.removeItem('order_reference_day_sequence');
      await AsyncStorage.removeItem('order_reference_last_date');
      console.log('✅ Order reference day sequence reset');
    } catch (error) {
      console.error('❌ Error resetting day sequence:', error);
    }
  }

  /**
   * Get current reference statistics for debugging
   */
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

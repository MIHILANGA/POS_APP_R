import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import {Q} from '@nozbe/watermelondb';
import {PaymentMethodService} from './PaymentMethodService';

interface OrderData {
  sessionId: number;
  configId: number;
  userId: number;
  cashierName: string;
  items: any[];
  paymentDetails: any[];
  totalAmount: number;
  partnerId?: number | null;
  note?: string;
}

export class PosOrderService {
  static async createOrder(orderData: {
    sessionId: number;
    configId: number;
    userId: number;
    cashierName: string;
    items: any[];
    paymentDetails: Array<{
      methodId: number;
      methodName: string;
      methodType: string;
      amount: number;
      journalId?: number; // 🆕 Optional journal ID
    }>;
    totalAmount: number;
    partnerId?: number | null;
    note?: string;
  }): Promise<Order | null> {
    try {
      // Use the imported database instance directly

      console.log('💾 Creating order with payment details:', {
        paymentsCount: orderData.paymentDetails.length,
        paymentBreakdown: orderData.paymentDetails.map(p => ({
          method: p.methodName,
          amount: p.amount,
          journalId: p.journalId || 'not set',
        })),
      });

      let createdOrder: Order | null = null;

      await database.write(async () => {
        // Create the order
        createdOrder = await database.collections
          .get<Order>('orders')
          .create(order => {
            order.sessionId = orderData.sessionId;
            order.configId = orderData.configId;
            order.userId = orderData.userId;
            order.partnerId = orderData.partnerId || null;
            order.amountTotal = orderData.totalAmount;
            order.amountPaid = orderData.totalAmount;
            order.amountTax = 0;
            order.amountReturn = 0;
            order.dateOrder = new Date();
            order.state = 'draft';
            order.note = orderData.note || '';
            order.companyId = 1;
            order.needsSync = true;
            order.isSynced = false;
            order.posReference = `Order ${Date.now()}-${Math.floor(
              Math.random() * 1000,
            )}`;
          });

        if (!createdOrder) {
          throw new Error('Failed to create order');
        }

        console.log(`💾 Order created with ID: ${createdOrder.id}`);

        // Create order lines
        for (const item of orderData.items) {
          await database.collections.get<OrderLine>('order_lines').create(line => {
            line.orderId = createdOrder!.id;
            line.productId = item.productId;
            line.fullProductName = item.name;
            line.qty = item.quantity;
            line.priceUnit = item.price;
            line.priceSubtotal = item.total;
            line.priceSubtotalIncl = item.total;
            line.discount = item.discount || 0;
            line.taxIds = item.taxIds || '[]';
          });

          console.log(`💾 Order line created: ${item.name} x ${item.quantity}`);
        }

        // Create payment lines with journal IDs
        for (const payment of orderData.paymentDetails) {
          // 🆕 Get journal ID from payment method if not provided
          let journalId = payment.journalId;

          if (!journalId) {
            try {
              journalId = await PaymentMethodService.getJournalIdForPaymentMethod(
                payment.methodId,
                orderData.sessionId,
              );
              console.log(
                `💳 Retrieved journal ID ${journalId} for payment method ${payment.methodId}`,
              );
            } catch (error) {
              console.warn(
                `⚠️ Could not get journal ID for payment method ${payment.methodId}, using default`,
              );
              journalId = 1; // Default fallback
            }
          }

          await database.collections.get<PaymentLine>('payment_lines').create(
            paymentLine => {
              paymentLine.orderId = createdOrder!.id;
              paymentLine.paymentMethodId = payment.methodId;
              paymentLine.paymentMethodName = payment.methodName;
              paymentLine.amount = payment.amount;
              paymentLine.paymentDate = new Date().toISOString();
              paymentLine.cardType = null;
              paymentLine.cardholderName = null;
              paymentLine.transactionId = null;
              paymentLine.paymentStatus = 'pending';
              // 🆕 Store journal ID in the PaymentLine (if you decide to add this field back)
              // paymentLine.journalId = journalId;
            },
          );

          console.log(
            `💳 Payment line created: ${payment.methodName} - Rs. ${payment.amount} (Journal ID: ${journalId})`,
          );
        }
      });

      if (createdOrder) {
        console.log('✅ Order creation completed successfully');
        return createdOrder;
      } else {
        throw new Error('Order creation failed');
      }
    } catch (error) {
      console.error('❌ Error creating order:', error);
      return null;
    }
  }

  // Generate unique POS reference with format: Order 00022-001-0001
  static async generatePosReference(
    sessionId: number,
    configId: number,
  ): Promise<string> {
    try {
      const currentDate = new Date();
      const year = currentDate.getFullYear();
      const month = String(currentDate.getMonth() + 1).padStart(2, '0');
      const day = String(currentDate.getDate()).padStart(2, '0');

      // Get daily sequence number for this config and date
      const dailySequence = await this.getDailySequenceNumber(
        configId,
        currentDate,
      );

      // Format: Order YYMM-DDD-NNNN
      // YY = last 2 digits of year
      // MM = month
      // DDD = day of year (001-366)
      // NNNN = daily sequence (0001-9999)

      const yearShort = String(year).slice(-2);
      const dayOfYear = this.getDayOfYear(currentDate);
      const dayOfYearPadded = String(dayOfYear).padStart(3, '0');
      const sequencePadded = String(dailySequence).padStart(4, '0');

      const posReference = `Order ${yearShort}${month}-${dayOfYearPadded}-${sequencePadded}`;

      console.log('📝 Generated POS reference:', {
        posReference: posReference,
        sessionId: sessionId,
        configId: configId,
        date: currentDate.toISOString(),
        dayOfYear: dayOfYear,
        dailySequence: dailySequence,
      });

      return posReference;
    } catch (error) {
      console.error('❌ Error generating POS reference:', error);
      // Fallback to timestamp-based reference
      const timestamp = Date.now();
      return `Order ${String(configId).padStart(3, '0')}-${timestamp}`;
    }
  }

  // Get day of year (1-366)
  static getDayOfYear(date: Date): number {
    const start = new Date(date.getFullYear(), 0, 0);
    const diff = date.getTime() - start.getTime();
    const oneDay = 1000 * 60 * 60 * 24;
    return Math.floor(diff / oneDay);
  }

  // Get daily sequence number for unique reference
  static async getDailySequenceNumber(
    configId: number,
    date: Date,
  ): Promise<number> {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const key = `dailySequence-${configId}-${year}${month}${day}`;

    try {
      const lastSeq = await AsyncStorage.getItem(key);
      const nextSeq = lastSeq ? parseInt(lastSeq, 10) + 1 : 1;
      await AsyncStorage.setItem(key, nextSeq.toString());
      return nextSeq;
    } catch (error) {
      console.error('❌ Error getting daily sequence number:', error);
      // Fallback to current minute of day for uniqueness
      const hours = date.getHours();
      const minutes = date.getMinutes();
      return hours * 60 + minutes;
    }
  }

  // Validate product data before creating order
  static validateOrderData(orderData: OrderData): boolean {
    console.log('🔍 Validating order data...');

    if (!orderData.items || orderData.items.length === 0) {
      console.error('❌ Order must have at least one item');
      return false;
    }

    if (!orderData.paymentDetails || orderData.paymentDetails.length === 0) {
      console.error('❌ Order must have at least one payment');
      return false;
    }

    // Validate payment total matches order total
    const paymentTotal = orderData.paymentDetails.reduce(
      (total, payment) => total + payment.amount,
      0,
    );
    const difference = Math.abs(orderData.totalAmount - paymentTotal);

    if (difference > 0.01) {
      // Allow for small floating point differences
      console.error('❌ Payment total does not match order total:', {
        orderTotal: orderData.totalAmount,
        paymentTotal: paymentTotal,
        difference: difference,
      });
      return false;
    }

    for (const item of orderData.items) {
      const productId = item.productId || item.id;

      if (!productId || isNaN(Number(productId))) {
        console.error('❌ Invalid product ID for item:', {
          item: item.name,
          productId: productId,
          type: typeof productId,
        });
        return false;
      }

      if (!item.quantity || item.quantity <= 0) {
        console.error('❌ Invalid quantity for item:', item.name);
        return false;
      }

      // 🆕 Updated price validation to allow free items (price = 0)
      const itemPrice =
        item.price || item.lst_price || item.unit_price || item.priceUnit || 0;

      if (itemPrice < 0) {
        // Only fail if price is negative, allow 0 for free items
        console.error('❌ Negative price for item:', {
          itemName: item.name,
          price: item.price,
          lst_price: item.lst_price,
          unit_price: item.unit_price,
          priceUnit: item.priceUnit,
          total: item.total,
        });
        return false;
      }

      // 🆕 Updated total validation to allow 0 for free items
      if (item.total < 0) {
        // Only fail if total is negative, allow 0 for free items
        console.error('❌ Negative total for item:', {
          itemName: item.name,
          total: item.total,
          quantity: item.quantity,
          price: itemPrice,
        });
        return false;
      }

      // 🆕 Add logic validation for free items
      if (itemPrice === 0 && item.total !== 0) {
        console.warn('⚠️ Free item with non-zero total:', {
          itemName: item.name,
          price: itemPrice,
          total: item.total,
          quantity: item.quantity,
        });
        // Don't fail validation, just warn
      }

      // 🆕 Log free items for debugging
      if (itemPrice === 0) {
        console.log('🎁 Free item detected:', {
          itemName: item.name,
          quantity: item.quantity,
          price: itemPrice,
          total: item.total,
        });
      }
    }

    console.log('✅ Order data validation passed');
    return true;
  }

  // Get orders ready for sync
  static async getOrdersToSync(): Promise<Order[]> {
    try {
      const orders = await database.collections
        .get<Order>('orders')
        .query(Q.where('needs_sync', true), Q.where('is_synced', false))
        .fetch();

      console.log(`📊 Found ${orders.length} orders ready for sync`);
      return orders;
    } catch (error) {
      console.error('❌ Error getting orders to sync:', error);
      return [];
    }
  }

  // Mark order as synced
  static async markOrderAsSynced(
    orderId: string,
    odooId: number,
  ): Promise<void> {
    try {
      await database.write(async () => {
        const order = await database.collections
          .get<Order>('orders')
          .find(orderId);

        await order.update(order => {
          order.odooId = odooId;
          order.isSynced = true;
          order.needsSync = false;
        });
      });

      console.log(
        `✅ Order marked as synced: ${orderId} -> Odoo ID: ${odooId}`,
      );
    } catch (error) {
      console.error('❌ Error marking order as synced:', error);
    }
  }

  // Get order lines for an order
  static async getOrderLines(orderId: string): Promise<OrderLine[]> {
    try {
      const orderLines = await database.collections
        .get<OrderLine>('order_lines')
        .query(Q.where('order_id', orderId))
        .fetch();

      return orderLines;
    } catch (error) {
      console.error('❌ Error getting order lines:', error);
      return [];
    }
  }

  // Get payment lines for an order
  static async getPaymentLines(orderId: string): Promise<PaymentLine[]> {
    try {
      const paymentLines = await database.collections
        .get<PaymentLine>('payment_lines')
        .query(Q.where('order_id', orderId))
        .fetch();

      return paymentLines;
    } catch (error) {
      console.error('❌ Error getting payment lines:', error);
      return [];
    }
  }

  // Get unsynced orders count
  static async getUnsyncedOrdersCount(): Promise<number> {
    try {
      const count = await database.collections
        .get<Order>('orders')
        .query(Q.where('needs_sync', true))
        .fetchCount();

      return count;
    } catch (error) {
      console.error('❌ Error getting unsynced orders count:', error);
      return 0;
    }
  }

  // Get all orders (for debugging)
  static async getAllOrders(): Promise<Order[]> {
    try {
      const orders = await database.collections
        .get<Order>('orders')
        .query(Q.sortBy('created_at', Q.desc))
        .fetch();

      return orders;
    } catch (error) {
      console.error('❌ Error getting all orders:', error);
      return [];
    }
  }

  // Get order with all related data
  static async getOrderWithDetails(orderId: string): Promise<{
    order: Order | null;
    orderLines: OrderLine[];
    paymentLines: PaymentLine[];
  }> {
    try {
      const order = await database.collections
        .get<Order>('orders')
        .find(orderId);

      const orderLines = await this.getOrderLines(orderId);
      const paymentLines = await this.getPaymentLines(orderId);

      return {
        order,
        orderLines,
        paymentLines,
      };
    } catch (error) {
      console.error('❌ Error getting order with details:', error);
      return {
        order: null,
        orderLines: [],
        paymentLines: [],
      };
    }
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import SessionOrder from '../database/models/SessionOrder';
import SessionOrderLine from '../database/models/SessionOrderLine';

interface SessionOrderData {
  id: number;
  name: string;
  partner_id: [number, string] | false;
  session_id: number;
  config_id: number;
  user_id: number;
  amount_total: number;
  amount_tax: number;
  amount_paid: number;
  amount_return: number;
  state: string;
  date_order: string;
  sequence_number: number;
  lines: Array<{
    id: number;
    product_id: number;
    display_name: string;
    qty: number;
    price_unit: number;
    price_subtotal: number;
    price_subtotal_incl: number;
    discount: number;
    full_product_name: string;
  }>;
}

class SessionOrderService {
  // Fetch orders from Odoo for current session
  static async fetchSessionOrders(sessionId: number): Promise<void> {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        throw new Error('Server address or session ID not found');
      }

      console.log(`📋 Fetching orders for session: ${sessionId}`);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [[['session_id', '=', sessionId]]],
          kwargs: {
            fields: [
              'id',
              'name',
              'partner_id',
              'session_id',
              'config_id',
              'user_id',
              'amount_total',
              'amount_tax',
              'amount_paid',
              'amount_return',
              'state',
              'date_order',
              'sequence_number',
            ],
          },
        },
        id: Date.now(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();

      if (data.error) {
        throw new Error(data.error.data?.message || 'Failed to fetch orders');
      }

      const orders = data.result || [];
      console.log(`📋 Found ${orders.length} orders for session`);

      // Fetch order lines for each order
      const ordersWithLines = await Promise.all(
        orders.map(async (order: any) => {
          const lines = await this.fetchOrderLines(
            order.id,
            serverAddress,
            session_id,
          );
          return {...order, lines};
        }),
      );

      // Store orders locally
      await this.storeOrdersLocally(ordersWithLines);
    } catch (error) {
      console.error('❌ Error fetching session orders:', error);
      throw error;
    }
  }

  // Fetch order lines for a specific order
  private static async fetchOrderLines(
    orderId: number,
    serverAddress: string,
    sessionId: string,
  ) {
    try {
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order.line',
          method: 'search_read',
          args: [[['order_id', '=', orderId]]],
          kwargs: {
            fields: [
              'id',
              'product_id',
              'qty',
              'price_unit',
              'price_subtotal',
              'price_subtotal_incl',
              'discount',
              'full_product_name',
            ],
          },
        },
        id: Date.now(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session_id=${sessionId}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      return data.result || [];
    } catch (error) {
      console.error(`❌ Error fetching lines for order ${orderId}:`, error);
      return [];
    }
  }

  // Store orders in local WatermelonDB
  private static async storeOrdersLocally(
    orders: SessionOrderData[],
  ): Promise<void> {
    await database.write(async () => {
      const sessionOrdersCollection =
        database.collections.get<SessionOrder>('session_orders');
      const sessionOrderLinesCollection =
        database.collections.get<SessionOrderLine>('session_order_lines');

      // Clear existing session orders
      const existingOrders = await sessionOrdersCollection.query().fetch();
      for (const order of existingOrders) {
        await order.destroyPermanently();
      }

      // Create new orders
      for (const orderData of orders) {
        const sessionOrder = await sessionOrdersCollection.create(order => {
          order.odooId = orderData.id;
          order.posReference = orderData.name;
          order.partnerId = orderData.partner_id
            ? orderData.partner_id[0]
            : null;
          order.partnerName = orderData.partner_id
            ? orderData.partner_id[1]
            : null;
          order.sessionId = orderData.session_id;
          order.configId = orderData.config_id;
          order.userId = orderData.user_id;
          order.cashierName = ''; // Will be populated if needed
          order.amountTotal = orderData.amount_total;
          order.amountTax = orderData.amount_tax;
          order.amountPaid = orderData.amount_paid;
          order.amountReturn = orderData.amount_return;
          order.state = orderData.state;
          order.dateOrder = new Date(orderData.date_order);
          order.sequenceNumber = orderData.sequence_number;
          order.note = null; // Set to null since field doesn't exist in Odoo
        });

        // Create order lines
        for (const lineData of orderData.lines) {
          await sessionOrderLinesCollection.create(line => {
            line.sessionOrderId = sessionOrder.id;
            line.odooId = lineData.id;
            line.productId = lineData.product_id;
            line.productName =
              lineData.full_product_name || `Product ${lineData.product_id}`;
            line.qty = lineData.qty;
            line.priceUnit = lineData.price_unit;
            line.priceSubtotal = lineData.price_subtotal;
            line.priceSubtotalIncl = lineData.price_subtotal_incl;
            line.discount = lineData.discount;
            line.fullProductName = lineData.full_product_name;
          });
        }
      }

      console.log(`✅ Stored ${orders.length} session orders locally`);
    });
  }

  // Get stored session orders
  static async getStoredSessionOrders(): Promise<SessionOrder[]> {
    const sessionOrdersCollection =
      database.collections.get<SessionOrder>('session_orders');
    return await sessionOrdersCollection.query().fetch();
  }
}

export default SessionOrderService;

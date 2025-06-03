import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import {Q} from '@nozbe/watermelondb';

export class PosOrderService {
  static async createOrder(orderData: any): Promise<Order | null> {
    try {
      console.log('💾 Creating order with lot information:', orderData);

      // Log the complete order data structure
      console.log('📊 Complete Order Data Structure:', {
        sessionId: orderData.sessionId,
        configId: orderData.configId,
        userId: orderData.userId,
        cashierName: orderData.cashierName,
        totalAmount: orderData.totalAmount,
        partnerId: orderData.partnerId,
        note: orderData.note,
        itemsCount: orderData.items?.length || 0,
        paymentsCount: orderData.paymentDetails?.length || 0,

        // Detailed items analysis
        items:
          orderData.items?.map((item: any, index: number) => ({
            index,
            productId: item.productId || item.id,
            name: item.name,
            quantity: item.quantity,
            price: item.price || item.lst_price,
            total: item.total,
            lot_id: item.lot_id,
            lot_name: item.lot_name,
            has_lot: item.has_lot,
            pack_lot_ids: item.pack_lot_ids,
          })) || [],

        // Payment details analysis
        payments:
          orderData.paymentDetails?.map((payment: any, index: number) => ({
            index,
            methodId: payment.methodId,
            methodName: payment.methodName,
            methodType: payment.methodType,
            amount: payment.amount,
            journalId: payment.journalId,
          })) || [],
      });

      const order = await database.write(async () => {
        // Generate POS reference
        const posReference = `POS${Date.now()}`;

        console.log(
          '📝 Creating main order record with reference:',
          posReference,
        );

        // Create the main order
        const newOrder = await database.get<Order>('orders').create(order => {
          order.posReference = posReference;
          order.partnerId = orderData.partnerId;
          order.sessionId = orderData.sessionId;
          order.configId = orderData.configId;
          order.userId = orderData.userId;
          order.cashierName = orderData.cashierName;
          order.amountTotal = orderData.totalAmount;
          order.amountTax = orderData.amountTax || 0;
          order.amountPaid = orderData.totalAmount;
          order.amountReturn = 0;
          order.state = 'paid';
          order.fiscalPositionId = null;
          order.pricelistId = 1;
          order.companyId = 1;
          order.dateOrder = new Date();
          order.sequenceNumber = Date.now();
          order.note = orderData.note;
          order.isSynced = false;
          order.needsSync = true;
          order.createdAt = new Date();
          order.updatedAt = new Date();
        });

        console.log('✅ Main order created:', {
          id: newOrder.id,
          posReference: newOrder.posReference,
          dateOrder: newOrder.dateOrder,
          partnerId: newOrder.partnerId,
          sessionId: newOrder.sessionId,
        });

        // Create order lines with lot information
        const orderLines = [];
        for (const [index, item] of (orderData.items || []).entries()) {
          console.log(
            `📦 Creating order line ${index + 1}/${orderData.items.length}:`,
            {
              productId: item.id || item.productId,
              name: item.name,
              quantity: item.quantity,
              price: item.price || item.lst_price,
              total: item.total,
              lotId: item.lot_id,
              lotName: item.lot_name,
              hasLot: item.has_lot,
              packLotIds: item.pack_lot_ids,
            },
          );

          const orderLine = await database
            .get<OrderLine>('order_lines')
            .create(line => {
              line.orderId = newOrder.id;
              line.productId = item.id || item.productId;
              line.productName = item.name;
              line.productUomId = item.product_uom_id || 1;
              line.qty = item.quantity;
              line.priceUnit = item.price || item.lst_price || 0;
              line.priceSubtotal =
                item.total ||
                item.quantity * (item.price || item.lst_price || 0);
              line.priceSubtotalIncl =
                item.total ||
                item.quantity * (item.price || item.lst_price || 0);
              line.discount = item.discount || 0;
              line.fullProductName = item.name;
              line.taxIds = item.taxIds || '[]';

              // 🆕 Lot/Serial information
              line.lotId = item.lot_id || null;
              line.lotName = item.lot_name || null;
              line.lotQtyAvailable = item.lot_qty_available || null;
              line.hasLot = item.has_lot || false;
              line.tracking = item.tracking || 'none';
              line.packLotIds = item.pack_lot_ids
                ? JSON.stringify(item.pack_lot_ids)
                : null;
            });

          orderLines.push(orderLine);

          console.log(`✅ Order line ${index + 1} created:`, {
            id: orderLine.id,
            productId: orderLine.productId,
            productName: orderLine.productName,
            qty: orderLine.qty,
            priceUnit: orderLine.priceUnit,
            lotId: orderLine.lotId,
            lotName: orderLine.lotName,
            hasLot: orderLine.hasLot,
          });
        }

        // Create payment lines with journal information
        const paymentLines = [];
        for (const [index, payment] of (
          orderData.paymentDetails || []
        ).entries()) {
          console.log(
            `💳 Creating payment line ${index + 1}/${
              orderData.paymentDetails.length
            }:`,
            {
              methodId: payment.methodId,
              methodName: payment.methodName,
              methodType: payment.methodType,
              amount: payment.amount,
              journalId: payment.journalId,
            },
          );

          const paymentLine = await database
            .get<PaymentLine>('payment_lines')
            .create(payment_line => {
              payment_line.orderId = newOrder.id;
              payment_line.paymentMethodId = payment.methodId;
              payment_line.paymentMethodName = payment.methodName;
              payment_line.paymentMethodType = payment.methodType; // 🆕 Store payment type
              payment_line.amount = payment.amount;
              payment_line.paymentDate = new Date().toISOString();
              payment_line.paymentStatus = 'done';
              payment_line.journalId = payment.journalId; // 🆕 Store journal ID for Odoo sync
            });

          paymentLines.push(paymentLine);

          console.log(`✅ Payment line ${index + 1} created:`, {
            id: paymentLine.id,
            methodId: paymentLine.paymentMethodId,
            methodName: paymentLine.paymentMethodName,
            amount: paymentLine.amount,
            journalId: paymentLine.journalId,
          });
        }

        console.log('🎉 Order creation completed successfully:', {
          orderId: newOrder.id,
          posReference: newOrder.posReference,
          itemsCount: orderLines.length,
          paymentsCount: paymentLines.length,
          hasLotInfo: orderLines.some(line => line.lotId !== null),
          totalAmount: newOrder.amountTotal,
          partnerId: newOrder.partnerId,
          needsSync: newOrder.needsSync,
          isSynced: newOrder.isSynced,
        });

        return newOrder;
      });

      // 🆕 Log final order summary for debugging
      console.log('📋 Final Order Summary for WatermelonDB:', {
        success: true,
        orderId: order.id,
        posReference: order.posReference,
        dateOrder: order.dateOrder.toISOString(),
        sessionId: order.sessionId,
        configId: order.configId,
        partnerId: order.partnerId,
        totalAmount: order.amountTotal,
        needsSync: order.needsSync,
        isSynced: order.isSynced,
      });

      return order;
    } catch (error) {
      console.error('❌ Error creating order:', error);
      console.error('❌ Order data that failed:', {
        sessionId: orderData?.sessionId,
        configId: orderData?.configId,
        itemsCount: orderData?.items?.length,
        paymentsCount: orderData?.paymentDetails?.length,
      });
      return null;
    }
  }

  static async getOrderWithDetails(orderId: string) {
    try {
      const order = await database.get<Order>('orders').find(orderId);
      const orderLines = await database
        .get<OrderLine>('order_lines')
        .query(Q.where('order_id', orderId))
        .fetch();
      const paymentLines = await database
        .get<PaymentLine>('payment_lines')
        .query(Q.where('order_id', orderId))
        .fetch();

      return {
        order,
        orderLines,
        paymentLines,
      };
    } catch (error) {
      console.error('❌ Error fetching order details:', error);
      return {
        order: null,
        orderLines: [],
        paymentLines: [],
      };
    }
  }

  static async getUnsyncedOrders(): Promise<Order[]> {
    try {
      return await database
        .get<Order>('orders')
        .query(Q.where('needs_sync', true), Q.where('is_synced', false))
        .fetch();
    } catch (error) {
      console.error('❌ Error fetching unsynced orders:', error);
      return [];
    }
  }

  static async markOrderAsSynced(
    orderId: string,
    odooId: number,
  ): Promise<void> {
    try {
      await database.write(async () => {
        const order = await database.get<Order>('orders').find(orderId);
        await order.update(order => {
          order.isSynced = true;
          order.needsSync = false;
          order.odooId = odooId;
          order.updatedAt = new Date();
        });
      });
      console.log(
        `✅ Order ${orderId} marked as synced with Odoo ID: ${odooId}`,
      );
    } catch (error) {
      console.error('❌ Error marking order as synced:', error);
      throw error;
    }
  }

  // 🆕 Add method to get all orders for debugging
  static async getOrders(): Promise<Order[]> {
    try {
      const orders = await database.get<Order>('orders').query().fetch();

      console.log(`📊 Retrieved ${orders.length} orders from WatermelonDB`);

      orders.forEach((order, index) => {
        console.log(`Order ${index + 1}:`, {
          id: order.id,
          posReference: order.posReference,
          dateOrder: order.dateOrder.toISOString(),
          sessionId: order.sessionId,
          partnerId: order.partnerId,
          amountTotal: order.amountTotal,
          needsSync: order.needsSync,
          isSynced: order.isSynced,
          odooId: order.odooId,
        });
      });

      return orders;
    } catch (error) {
      console.error('❌ Error fetching orders:', error);
      return [];
    }
  }
}

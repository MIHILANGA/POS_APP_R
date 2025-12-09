import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import Customer from '../database/models/Customer';
import { OrderReferenceService } from './OrderReferenceService';
import CustomerService from './CustomerService';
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
            isFreeItem: item.isFreeItem,
            ruleId: item.ruleId,
            ruleDescription: item.ruleDescription,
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
        // Generate custom POS reference using new format: "Order 00043-001-0001"
        const posReference = await OrderReferenceService.generateOrderReference(
          orderData.sessionId,
          orderData.configId
        );

        console.log(
          '📝 Creating main order record with custom reference:',
          posReference,
        );

        // 🚀 Calculate customer outstanding amount if partnerId exists
        let dayOutstanding = 0;
        if (orderData.partnerId) {
          try {
            // Get customer's current outstanding amount from local customer data
            const customer = await database.get<Customer>('customers').find(orderData.partnerId);
            dayOutstanding = customer?.credit || 0;
            console.log(`💰 Customer outstanding at order time: ${dayOutstanding} for customer ${orderData.partnerId}`);
          } catch (error) {
            console.log(`⚠️ Could not get customer outstanding for customer ${orderData.partnerId}, using 0`);
            dayOutstanding = 0;
          }
        }

        // Create the main order
        const newOrder = await database.get<Order>('orders').create(orderRecord => {
          orderRecord.posReference = posReference;
          orderRecord.partnerId = orderData.partnerId;
          orderRecord.sessionId = orderData.sessionId;
          orderRecord.configId = orderData.configId;
          orderRecord.userId = orderData.userId;
          orderRecord.cashierName = orderData.cashierName;
          orderRecord.amountTotal = orderData.totalAmount;
          orderRecord.amountTax = orderData.amountTax || 0;
          orderRecord.amountPaid = orderData.totalAmount;
          orderRecord.amountReturn = 0;
          orderRecord.state = 'paid';
          orderRecord.fiscalPositionId = null;
          orderRecord.pricelistId = 1;
          orderRecord.companyId = 1;
          orderRecord.dateOrder = new Date();
          orderRecord.sequenceNumber = Date.now();
          orderRecord.note = orderData.note;
          orderRecord.isSynced = false;
          orderRecord.needsSync = true;
          orderRecord.dayOutstanding = dayOutstanding; // 🚀 Store outstanding amount at order time
          // 💰 Store manual discount fields (for pos_order_discount addon)
          orderRecord.discountType = orderData.discount_type || null;
          orderRecord.discountPercentage = orderData.discount_percentage || 0;
          orderRecord.discountAmount = orderData.discount_amount || 0;
          orderRecord.subtotalBeforeDiscount = orderData.subtotal_before_discount || 0;
          orderRecord.createdAt = new Date();
          orderRecord.updatedAt = new Date();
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
              isFreeItem: item.isFreeItem,
              finalPrice: item.isFreeItem ? 0 : (item.price || item.lst_price),
              ruleId: item.ruleId,
              ruleDescription: item.ruleDescription,
              refund_reason: item.refund_reason, // 🔄 Log refund reason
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
              // 🆕 CRITICAL FIX: Set price to 0 for free items (consistent with Odoo logic)
              line.priceUnit = item.isFreeItem ? 0 : (item.price || item.lst_price || 0);
              line.priceSubtotal = item.isFreeItem ? 0 : (
                item.total ||
                item.quantity * (item.price || item.lst_price || 0)
              );
              line.priceSubtotalIncl = item.isFreeItem ? 0 : (
                item.total ||
                item.quantity * (item.price || item.lst_price || 0)
              );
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

              // 🆕 Free item information
              line.isFreeItem = item.isFreeItem || false;
              line.ruleId = item.ruleId || null;
              line.ruleDescription = item.ruleDescription || null;

              // 🔄 Refund reason information
              line.refundReason = item.refund_reason || null;
            });

          orderLines.push(orderLine);

          console.log(`✅ Order line ${index + 1} created:`, {
            id: orderLine.id,
            productId: orderLine.productId,
            productName: orderLine.productName,
            qty: orderLine.qty,
            priceUnit: orderLine.priceUnit,
            priceSubtotal: orderLine.priceSubtotal,
            lotId: orderLine.lotId,
            lotName: orderLine.lotName,
            hasLot: orderLine.hasLot,
            isFreeItem: orderLine.isFreeItem,
            ruleId: orderLine.ruleId,
            ruleDescription: orderLine.ruleDescription,
            refundReason: orderLine.refundReason, // 🔄 Log refund reason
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
          hasFreeItems: orderLines.some(line => line.isFreeItem),
          freeItemsCount: orderLines.filter(line => line.isFreeItem).length,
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
      // 🚀 OPTIMIZATION: Use single database read operation to fetch all related data
      const result = await database.read(async () => {
        const order = await database.get<Order>('orders').find(orderId);
        
        // Use batch queries for better performance
        const [orderLines, paymentLines] = await Promise.all([
          database
            .get<OrderLine>('order_lines')
            .query(Q.where('order_id', orderId))
            .fetch(),
          database
            .get<PaymentLine>('payment_lines')
            .query(Q.where('order_id', orderId))
            .fetch()
        ]);

        return {
          order,
          orderLines,
          paymentLines,
        };
      });

      return result;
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
      // 🚀 OPTIMIZATION: Use more efficient query with combined conditions
      const orders = await database.read(async () => {
        return await database
          .get<Order>('orders')
          .query(
            Q.where('needs_sync', true), 
            Q.where('is_synced', false),
            // 🆕 Additional safety check: exclude orders that already have Odoo IDs
            Q.or(
              Q.where('odoo_id', null),
              Q.where('odoo_id', 0)
            ),
            // 🚀 OPTIMIZATION: Order by creation date for consistent processing
            Q.sortBy('created_at', Q.asc)
          )
          .fetch();
      });
      
      console.log(`📊 Found ${orders.length} unsynced orders (excluding already synced)`);
      
      // 🆕 Additional verification: filter out any orders that somehow have Odoo IDs
      const trulyUnsyncedOrders = orders.filter(order => !order.odooId || order.odooId === 0);
      
      if (trulyUnsyncedOrders.length !== orders.length) {
        console.warn(`⚠️ Filtered out ${orders.length - trulyUnsyncedOrders.length} orders that had Odoo IDs but were marked as unsynced`);
      }
      
      return trulyUnsyncedOrders;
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
        
        // 🆕 Additional safety check: only update if not already synced
        if (order.isSynced && order.odooId && order.odooId !== 0) {
          console.warn(`⚠️ Order ${orderId} is already synced with Odoo ID ${order.odooId}, skipping update`);
          return;
        }
        
        await order.update(orderRecord => {
          orderRecord.isSynced = true;
          orderRecord.needsSync = false;
          orderRecord.odooId = odooId;
          orderRecord.updatedAt = new Date();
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

import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import Customer from '../database/models/Customer';
import { OrderReferenceService } from './OrderReferenceService';
import CustomerService from './CustomerService';
import {Q} from '@nozbe/watermelondb';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { generateAppOrderId } from '../utils/generateUUID';

export class PosOrderService {
  // 🛡️ Memory-based lock for immediate duplicate prevention
  private static orderCreationLocks: Set<string> = new Set();
  private static readonly LOCK_TIMEOUT = 10000; // 10 seconds
  
  static async createOrder(orderData: any): Promise<Order | null> {
    // 🛡️ PROTECTION LAYER 1: Generate lock key based on session and amount
    const lockKey = `${orderData.sessionId}_${orderData.totalAmount}_${Date.now()}`;
    
    // 🛡️ PROTECTION LAYER 2: Check memory-based lock
    if (this.orderCreationLocks.has(lockKey)) {
      console.error('❌ ORDER_CREATION_IN_PROGRESS: Duplicate order creation attempt blocked (memory lock)');
      throw new Error('ORDER_CREATION_IN_PROGRESS');
    }
    
    // 🛡️ PROTECTION LAYER 3: Check AsyncStorage-based distributed lock
    const storageLockKey = `order_creation_lock_${orderData.sessionId}`;
    try {
      const existingLock = await AsyncStorage.getItem(storageLockKey);
      if (existingLock) {
        const lockTime = parseInt(existingLock, 10);
        const lockAge = Date.now() - lockTime;
        
        if (lockAge < this.LOCK_TIMEOUT) {
          console.error(`❌ ORDER_CREATION_IN_PROGRESS: Duplicate order creation attempt blocked (storage lock, ${lockAge}ms old)`);
          throw new Error('ORDER_CREATION_IN_PROGRESS');
        } else {
          console.warn(`⚠️ Stale lock detected (${lockAge}ms old), removing...`);
          await AsyncStorage.removeItem(storageLockKey);
        }
      }
    } catch (error) {
      console.error('❌ Error checking storage lock:', error);
    }
    
    // 🛡️ PROTECTION LAYER 4: Acquire both locks
    this.orderCreationLocks.add(lockKey);
    await AsyncStorage.setItem(storageLockKey, Date.now().toString());
    console.log('🔒 Double lock acquired for order creation');
    
    try {
      console.log('💾 Creating order with lot information:', orderData);
      
      // 🛡️ PROTECTION LAYER 5: Check for duplicate orders in last 5 seconds
      const fiveSecondsAgo = Date.now() - 5000;
      const recentOrders = await database.read(async () => {
        return await database
          .get<Order>('orders')
          .query(
            Q.where('session_id', orderData.sessionId),
            Q.where('amount_total', orderData.totalAmount),
            Q.where('created_at', Q.gte(fiveSecondsAgo))
          )
          .fetch();
      });
      
      if (recentOrders.length > 0) {
        console.error('❌ DUPLICATE_ORDER: Recent order with same session and amount found:', {
          existingOrders: recentOrders.map(o => ({ id: o.id, reference: o.posReference, time: o.createdAt })),
          attemptedAmount: orderData.totalAmount,
          sessionId: orderData.sessionId
        });
        throw new Error('DUPLICATE_ORDER');
      }
      
      console.log('✅ No duplicate orders found, proceeding with creation');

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

        // 🛡️ PROTECTION LAYER 6: Enhanced duplicate check - check by reference AND by session/amount/time
        const existingOrderWithRef = await database
          .get<Order>('orders')
          .query(Q.where('pos_reference', posReference))
          .fetch();
        
        if (existingOrderWithRef.length > 0) {
          console.error('❌ DUPLICATE_POS_REFERENCE: Order with same reference already exists:', {
            existingReference: posReference,
            existingOrderIds: existingOrderWithRef.map(o => o.id),
            existingStates: existingOrderWithRef.map(o => ({ id: o.id, synced: o.isSynced, odooId: o.odooId }))
          });
          throw new Error('DUPLICATE_POS_REFERENCE');
        }
        
        // 🛡️ PROTECTION LAYER 7: Check for potential duplicate by amount and timestamp (within 30 seconds)
        const thirtySecondsAgo = Date.now() - 30000;
        const similarOrders = await database
          .get<Order>('orders')
          .query(
            Q.where('session_id', orderData.sessionId),
            Q.where('amount_total', orderData.totalAmount),
            Q.where('created_at', Q.gte(thirtySecondsAgo))
          )
          .fetch();
        
        if (similarOrders.length > 0) {
          console.error('❌ POTENTIAL_DUPLICATE: Similar order found within 30 seconds:', {
            existingOrders: similarOrders.map(o => ({
              id: o.id,
              reference: o.posReference,
              amount: o.amountTotal,
              createdAt: o.createdAt,
              synced: o.isSynced
            })),
            attemptedAmount: orderData.totalAmount,
            sessionId: orderData.sessionId
          });
          throw new Error('POTENTIAL_DUPLICATE_ORDER');
        }

        console.log(
          '📝 Creating main order record with custom reference:',
          posReference,
        );

        // 🆔 Generate unique app_order_id for duplicate prevention in Odoo
        const appOrderId = generateAppOrderId(orderData.sessionId, posReference);
        console.log('🆔 Generated app_order_id:', appOrderId);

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
          orderRecord.appOrderId = appOrderId; // 🆔 Store app_order_id for duplicate prevention
          orderRecord.refundedOrderId = orderData.refundedOrderId || null; // 🔄 Store refunded order ID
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
          refundedOrderId: newOrder.refundedOrderId, // 🔄 Log refunded order ID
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

              // 🔄 Refund reason for refund items
              line.refundReason = item.refund_reason || null;
              
              // � Refunded order line tracking for proper Odoo refunds
              line.refundedOrderlineId = item.refunded_orderline_id || null;
              
              // �💰 Line discount percentage for line-wise discounts
              line.lineDiscountPercentage = item.line_discount_percentage || null;
              line.originalPrice = item.original_price || null;
              
              // 💰 Log if line discount is present
              if (item.line_discount_percentage > 0) {
                console.log(`💰 Line discount saved: ${item.name} - ${item.line_discount_percentage}%`);
              }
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
            refundedOrderlineId: orderLine.refundedOrderlineId, // 🔄 Log refunded order line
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
              // 💳 Store cheque data if available
              payment_line.chequeNumber = payment.chequeNumber || null;
              payment_line.chequeDate = payment.chequeDate || null;
              payment_line.chequeImage = payment.chequeImage || null;
            });

          paymentLines.push(paymentLine);

          console.log(`✅ Payment line ${index + 1} created:`, {
            id: paymentLine.id,
            methodId: paymentLine.paymentMethodId,
            methodName: paymentLine.paymentMethodName,
            amount: paymentLine.amount,
            journalId: paymentLine.journalId,
            // 💳 Log cheque details if present
            chequeNumber: paymentLine.chequeNumber,
            chequeDate: paymentLine.chequeDate,
            hasChequeImage: !!paymentLine.chequeImage,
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
    } finally {
      // 🛡️ PROTECTION LAYER 7: Always release locks in finally block
      try {
        this.orderCreationLocks.delete(lockKey);
        const storageLockKey = `order_creation_lock_${orderData.sessionId}`;
        await AsyncStorage.removeItem(storageLockKey);
        console.log('🔓 Double lock released for order creation');
      } catch (unlockError) {
        console.error('❌ Error releasing locks:', unlockError);
      }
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
        
        // 🛡️ CRITICAL: Check if already synced with this exact Odoo ID to prevent duplicate marking
        if (order.isSynced && order.odooId === odooId) {
          console.log(`✅ Order ${orderId} already synced with Odoo ID ${odooId}, no update needed`);
          return;
        }
        
        // 🛡️ CRITICAL: Warn if order has DIFFERENT Odoo ID (potential duplicate!)
        if (order.odooId && order.odooId !== 0 && order.odooId !== odooId) {
          console.error(`🚨 DUPLICATE ALERT: Order ${orderId} already has Odoo ID ${order.odooId}, attempting to update to ${odooId}`);
          console.error(`🚨 This may indicate duplicate order creation in Odoo!`);
          // Don't update - keep original Odoo ID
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

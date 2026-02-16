import { Q } from '@nozbe/watermelondb';
import database from '../index';
import Order from '../models/Order';
import OrderLine from '../models/OrderLine';
import PaymentLine from '../models/PaymentLine';

export interface OrderWithDetails {
  order: Order;
  orderLines: OrderLine[];
  paymentLines: PaymentLine[];
}

export class OrderRepository {
  private database = database;

  async saveOrderWithDetails(orderData: {
    id?: number;
    odoo_id?: number;
    pos_reference: string;
    partner_id?: number;
    session_id: number;
    config_id: number;
    user_id: number;
    cashier_name: string;
    amount_total: number;
    amount_tax: number;
    amount_paid: number;
    amount_return: number;
    state: string;
    fiscal_position_id?: number;
    pricelist_id?: number;
    company_id: number;
    date_order: Date;
    sequence_number: number;
    note?: string;
    orderLines: Array<{
      id?: number;
      odoo_id?: number;
      product_id: number;
      product_name: string;
      product_uom_id?: number;
      qty: number;
      price_unit: number;
      price_subtotal: number;
      price_subtotal_incl: number;
      discount: number;
      full_product_name: string;
      tax_ids: string;
      pack_lot_ids?: string;
      lot_id?: number;
      lot_name?: string;
      lot_qty_available?: number;
      has_lot: boolean;
      tracking?: string;
      is_free_item?: boolean; // 🆕 Add free item flag
      rule_id?: number; // 🆕 Add rule ID for free items
      rule_description?: string; // 🆕 Add rule description
      refund_reason?: string; // 🔄 Add refund reason
    }>;
    paymentLines: Array<{
      id?: number;
      odoo_id?: number;
      payment_method_id: number;
      payment_method_name: string;
      payment_method_type: string;
      amount: number;
      payment_date: string;
      card_type?: string;
      cardholder_name?: string;
      transaction_id?: string;
      payment_status: string;
      journal_id: number;
    }>;
  }): Promise<OrderWithDetails> {
    return await this.database.write(async () => {
      // Check if order already exists by odoo_id or pos_reference
      let existingOrder: Order | null = null;
      if (orderData.odoo_id) {
        existingOrder = await this.database
          .get<Order>('orders')
          .query(Q.where('odoo_id', orderData.odoo_id))
          .fetch()
          .then(orders => orders[0] || null);
      }

      if (!existingOrder && orderData.pos_reference) {
        existingOrder = await this.database
          .get<Order>('orders')
          .query(Q.where('pos_reference', orderData.pos_reference))
          .fetch()
          .then(orders => orders[0] || null);
      }

      let order: Order;

      if (existingOrder) {
        // Update existing order
        order = await existingOrder.update(record => {
          if (orderData.odoo_id) {
            record.odooId = orderData.odoo_id;
          }
          record.posReference = orderData.pos_reference;
          record.partnerId = orderData.partner_id || null;
          record.sessionId = orderData.session_id;
          record.configId = orderData.config_id;
          record.userId = orderData.user_id;
          record.cashierName = orderData.cashier_name;
          record.amountTotal = orderData.amount_total;
          record.amountTax = orderData.amount_tax;
          record.amountPaid = orderData.amount_paid;
          record.amountReturn = orderData.amount_return;
          record.state = orderData.state;
          record.fiscalPositionId = orderData.fiscal_position_id || null;
          record.pricelistId = orderData.pricelist_id || null;
          record.companyId = orderData.company_id;
          record.dateOrder = orderData.date_order;
          record.sequenceNumber = orderData.sequence_number;
          record.note = orderData.note || null;
          record.isSynced = true;
          record.needsSync = false;
        });

        // Delete existing order lines and payment lines
        const existingOrderLines = await this.database
          .get<OrderLine>('order_lines')
          .query(Q.where('order_id', order.id))
          .fetch();
        const existingPaymentLines = await this.database
          .get<PaymentLine>('payment_lines')
          .query(Q.where('order_id', order.id))
          .fetch();

        for (const line of existingOrderLines) {
          await line.markAsDeleted();
        }
        for (const line of existingPaymentLines) {
          await line.markAsDeleted();
        }
      } else {
        // Create new order
        order = await this.database.get<Order>('orders').create(record => {
          if (orderData.odoo_id) {
            record.odooId = orderData.odoo_id;
          }
          record.posReference = orderData.pos_reference;
          record.partnerId = orderData.partner_id || null;
          record.sessionId = orderData.session_id;
          record.configId = orderData.config_id;
          record.userId = orderData.user_id;
          record.cashierName = orderData.cashier_name;
          record.amountTotal = orderData.amount_total;
          record.amountTax = orderData.amount_tax;
          record.amountPaid = orderData.amount_paid;
          record.amountReturn = orderData.amount_return;
          record.state = orderData.state;
          record.fiscalPositionId = orderData.fiscal_position_id || null;
          record.pricelistId = orderData.pricelist_id || null;
          record.companyId = orderData.company_id;
          record.dateOrder = orderData.date_order;
          record.sequenceNumber = orderData.sequence_number;
          record.note = orderData.note || null;
          record.isSynced = true;
          record.needsSync = false;
        });
      }

      // Create order lines
      const orderLines: OrderLine[] = [];
      for (const lineData of orderData.orderLines) {
        const orderLine = await this.database.get<OrderLine>('order_lines').create(record => {
          record.orderId = order.id;
          if (lineData.odoo_id) {
            record.odooId = lineData.odoo_id;
          }
          record.productId = lineData.product_id;
          record.productName = lineData.product_name;
          record.productUomId = lineData.product_uom_id || null;
          record.qty = lineData.qty;
          record.priceUnit = lineData.price_unit;
          record.priceSubtotal = lineData.price_subtotal;
          record.priceSubtotalIncl = lineData.price_subtotal_incl;
          record.discount = lineData.discount;
          record.fullProductName = lineData.full_product_name;
          record.taxIds = lineData.tax_ids;
          record.packLotIds = lineData.pack_lot_ids || null;
          record.lotId = lineData.lot_id || null;
          record.lotName = lineData.lot_name || null;
          record.lotQtyAvailable = lineData.lot_qty_available || null;
          record.hasLot = lineData.has_lot;
          record.tracking = lineData.tracking || null;
          record.isFreeItem = lineData.is_free_item || null; // 🆕 Save free item flag
          record.ruleId = lineData.rule_id || null; // 🆕 Save rule ID
          record.ruleDescription = lineData.rule_description || null; // 🆕 Save rule description
          record.refundReason = lineData.refund_reason || null; // 🔄 Save refund reason
          record.refundedOrderlineId = lineData.refunded_orderline_id || null; // 🔄 Save refunded order line ID
          record.refundedQty = lineData.refunded_qty || null; // 🔄 Save refunded quantity
          record.lineDiscountPercentage = lineData.line_discount_percentage || null; // 💰 Save line discount percentage
          record.originalPrice = lineData.original_price || null; // 💰 Save original price before discount
        });
        orderLines.push(orderLine);
      }

      // Create payment lines
      const paymentLines: PaymentLine[] = [];
      for (const paymentData of orderData.paymentLines) {
        const paymentLine = await this.database.get<PaymentLine>('payment_lines').create(record => {
          record.orderId = order.id;
          if (paymentData.odoo_id) {
            record.odooId = paymentData.odoo_id;
          }
          record.paymentMethodId = paymentData.payment_method_id;
          record.paymentMethodName = paymentData.payment_method_name;
          record.paymentMethodType = paymentData.payment_method_type;
          record.amount = paymentData.amount;
          record.paymentDate = paymentData.payment_date;
          record.cardType = paymentData.card_type || null;
          record.cardholderName = paymentData.cardholder_name || null;
          record.transactionId = paymentData.transaction_id || null;
          record.paymentStatus = paymentData.payment_status;
          record.journalId = paymentData.journal_id;
        });
        paymentLines.push(paymentLine);
      }

      return { order, orderLines, paymentLines };
    });
  }

  async getOrderWithDetails(orderId: string): Promise<OrderWithDetails | null> {
    try {
      const order = await this.database.get<Order>('orders').find(orderId);
      const orderLines = await this.database
        .get<OrderLine>('order_lines')
        .query(Q.where('order_id', orderId))
        .fetch();
      const paymentLines = await this.database
        .get<PaymentLine>('payment_lines')
        .query(Q.where('order_id', orderId))
        .fetch();

      return { order, orderLines, paymentLines };
    } catch (error) {
      console.error('Error fetching order:', error);
      return null;
    }
  }

  async getOrderByOdooId(odooId: number): Promise<OrderWithDetails | null> {
    try {
      const orders = await this.database
        .get<Order>('orders')
        .query(Q.where('odoo_id', odooId))
        .fetch();

      if (orders.length === 0) {
        return null;
      }

      const order = orders[0];
      const orderLines = await this.database
        .get<OrderLine>('order_lines')
        .query(Q.where('order_id', order.id))
        .fetch();
      const paymentLines = await this.database
        .get<PaymentLine>('payment_lines')
        .query(Q.where('order_id', order.id))
        .fetch();

      return { order, orderLines, paymentLines };
    } catch (error) {
      console.error('Error fetching order by Odoo ID:', error);
      return null;
    }
  }

  async getOrderByReference(posReference: string): Promise<OrderWithDetails | null> {
    try {
      const orders = await this.database
        .get<Order>('orders')
        .query(Q.where('pos_reference', posReference))
        .fetch();

      if (orders.length === 0) {
        return null;
      }

      const order = orders[0];
      const orderLines = await this.database
        .get<OrderLine>('order_lines')
        .query(Q.where('order_id', order.id))
        .fetch();
      const paymentLines = await this.database
        .get<PaymentLine>('payment_lines')
        .query(Q.where('order_id', order.id))
        .fetch();

      return { order, orderLines, paymentLines };
    } catch (error) {
      console.error('Error fetching order by reference:', error);
      return null;
    }
  }

  async getAllOrders(): Promise<Order[]> {
    return await this.database
      .get<Order>('orders')
      .query(Q.sortBy('date_order', Q.desc))
      .fetch();
  }

  async deleteOrder(orderId: string): Promise<void> {
    await this.database.write(async () => {
      const order = await this.database.get<Order>('orders').find(orderId);

      // Delete related order lines and payment lines
      const orderLines = await this.database
        .get<OrderLine>('order_lines')
        .query(Q.where('order_id', orderId))
        .fetch();
      const paymentLines = await this.database
        .get<PaymentLine>('payment_lines')
        .query(Q.where('order_id', orderId))
        .fetch();

      for (const line of orderLines) {
        await line.markAsDeleted();
      }
      for (const line of paymentLines) {
        await line.markAsDeleted();
      }

      await order.markAsDeleted();
    });
  }
}

export default new OrderRepository();

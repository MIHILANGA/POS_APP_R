import AsyncStorage from '@react-native-async-storage/async-storage';
import {PosOrderService} from './PosOrderService';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import {PaymentMethodService} from './PaymentMethodService';

interface OdooOrderData {
  session_id: number;
  config_id: number;
  user_id: number;
  partner_id: number | null;
  amount_total: number;
  amount_paid: number;
  amount_tax: number;
  amount_return: number;
  date_order: string;
  state: string;
  note: string | null;
  company_id: number;
  pos_reference: string;
  lines: Array<{
    product_id: number;
    qty: number;
    price_unit: number;
    price_subtotal: number;
    price_subtotal_incl: number;
    discount: number;
    full_product_name: string;
  }>;
  statement_ids: Array<{
    journal_id: number;
    amount: number;
    name: string;
    payment_date: string;
  }>;
}

interface OdooInvoiceData {
  partner_id: number | null;
  move_type: 'out_invoice';
  invoice_date: string;
  invoice_line_ids: Array<{
    product_id: number;
    quantity: number;
    price_unit: number;
    name: string;
  }>;
  pos_order_ref: string;
}

export class OdooSyncService {
  private static baseUrl: string = '';

  // Initialize the service with Odoo base URL
  static async initialize() {
    try {
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      if (serverAddress) {
        this.baseUrl = serverAddress;
        console.log(
          '🔗 SyncService initialized with server address:',
          this.baseUrl,
        );
      } else {
        console.warn('⚠️ No server address found in storage');
      }
    } catch (error) {
      console.error('❌ Error initializing SyncService:', error);
    }
  }

  // Get session information
  private static async getSessionInfo(): Promise<{
    serverAddress: string;
    session_id: string;
  }> {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');

    console.log('🔍 Getting session info:', {
      hasServerAddress: !!serverAddress,
      hasSessionId: !!session_id,
      serverAddress: serverAddress,
      sessionIdLength: session_id ? session_id.length : 0,
    });

    if (!serverAddress || !session_id) {
      throw new Error(
        'Missing server address or session ID. Please login again.',
      );
    }

    return {serverAddress, session_id};
  }

  // Get authentication headers
  private static async getAuthHeaders(): Promise<{[key: string]: string}> {
    try {
      console.log('🔍 Getting authentication headers...');

      const {session_id} = await this.getSessionInfo();

      console.log('✅ Using session-based authentication');
      return {
        'Content-Type': 'application/json',
        Cookie: `session_id=${session_id}`,
      };
    } catch (error) {
      console.error('❌ Error getting auth headers:', error);
      throw error;
    }
  }

  // Sync all unsynced orders to Odoo
  static async syncUnsyncedOrders(): Promise<{
    success: number;
    failed: number;
    errors: string[];
  }> {
    console.log('🔄 Starting sync of unsynced orders...');

    const result = {
      success: 0,
      failed: 0,
      errors: [] as string[],
    };

    try {
      // Initialize if not done
      if (!this.baseUrl) {
        await this.initialize();
      }

      // Get all unsynced orders
      const unsyncedOrders = await PosOrderService.getOrdersToSync();

      console.log(`📊 Found ${unsyncedOrders.length} orders to sync`);

      if (unsyncedOrders.length === 0) {
        console.log('✅ No orders to sync');
        return result;
      }

      // Process each order
      for (const order of unsyncedOrders) {
        try {
          console.log(`🔄 Syncing order: ${order.posReference}`);

          // Sync order to Odoo
          const odooOrderId = await this.syncOrderToOdoo(order);

          if (odooOrderId) {
            // Mark order as synced
            await PosOrderService.markOrderAsSynced(order.id, odooOrderId);

            // Create invoice for the order
            await this.createInvoiceForOrder(order, odooOrderId);

            result.success++;
            console.log(
              `✅ Successfully synced order: ${order.posReference} (Odoo ID: ${odooOrderId})`,
            );
          } else {
            result.failed++;
            result.errors.push(`Failed to sync order: ${order.posReference}`);
          }
        } catch (error) {
          console.error(`❌ Error syncing order ${order.posReference}:`, error);
          result.failed++;
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          result.errors.push(
            `Error syncing ${order.posReference}: ${errorMsg}`,
          );
        }
      }

      console.log(
        `🏁 Sync completed: ${result.success} success, ${result.failed} failed`,
      );
      return result;
    } catch (error) {
      console.error('❌ Error in syncUnsyncedOrders:', error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      result.errors.push(`Sync service error: ${errorMsg}`);
      return result;
    }
  }

  // Sync a single order to Odoo
  private static async syncOrderToOdoo(order: Order): Promise<number | null> {
    try {
      // Get order lines and payment lines
      const orderLines = await PosOrderService.getOrderLines(order.id);
      const paymentLines = await PosOrderService.getPaymentLines(order.id);

      console.log(`📦 Order ${order.posReference} details:`, {
        orderLinesCount: orderLines.length,
        paymentLinesCount: paymentLines.length,
        partnerId: order.partnerId,
        amountTotal: order.amountTotal,
      });

      // Format datetime properly for Odoo
      const orderDate = new Date(order.dateOrder);
      const formattedDate = orderDate
        .toISOString()
        .replace('T', ' ')
        .split('.')[0]; // YYYY-MM-DD HH:MM:SS format

      console.log('📅 Date formatting:', {
        original: order.dateOrder,
        parsed: orderDate.toISOString(),
        formatted: formattedDate,
      });

      // Prepare basic order data (minimal required fields only)
      const orderData: any = {
        session_id: order.sessionId,
        config_id: order.configId,
        user_id: order.userId,
        amount_total: order.amountTotal,
        amount_paid: order.amountPaid,
        amount_tax: order.amountTax,
        amount_return: order.amountReturn,
        date_order: formattedDate, // Use properly formatted date
        state: order.state || 'draft',
        company_id: order.companyId,
        pos_reference: order.posReference,
        lines: orderLines.map(line => [
          0,
          0,
          {
            product_id: line.productId,
            qty: line.qty,
            price_unit: line.priceUnit,
            price_subtotal: line.priceSubtotal,
            price_subtotal_incl: line.priceSubtotalIncl,
            discount: line.discount || 0,
            full_product_name: line.fullProductName,
          },
        ]),
      };

      // Add optional fields only if they have values
      if (order.partnerId && order.partnerId > 0) {
        orderData.partner_id = order.partnerId;
      }

      // Don't include statement_ids in the initial order creation
      // We'll handle payments separately after order creation

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'create',
          args: [orderData],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      console.log('📤 Sending order to Odoo (without payments):', {
        posReference: orderData.pos_reference,
        linesCount: orderData.lines.length,
        amountTotal: orderData.amount_total,
        partnerId: orderData.partner_id || 'None',
        state: orderData.state,
        dateOrder: orderData.date_order,
      });

      // Send to Odoo using JSON-RPC
      const {serverAddress, session_id} = await this.getSessionInfo();
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      if (!response.ok) {
        const errorData = await response.text();
        console.error('❌ Odoo API error:', {
          status: response.status,
          statusText: response.statusText,
          error: errorData,
        });
        throw new Error(`Odoo API error: ${response.status} - ${errorData}`);
      }

      const responseData = await response.json();

      if (responseData.error) {
        console.error('❌ Odoo JSON-RPC error:', responseData.error);

        // Check if it's a field validation error
        if (responseData.error.data?.message?.includes('Invalid field')) {
          const errorMsg = responseData.error.data.message;
          console.error('❌ Field validation error:', errorMsg);
          throw new Error(`Field validation error: ${errorMsg}`);
        }

        // Check if it's a date format error
        if (
          responseData.error.data?.message?.includes('time data') ||
          responseData.error.data?.message?.includes('does not match format')
        ) {
          const errorMsg = responseData.error.data.message;
          console.error('❌ Date format error:', errorMsg);
          throw new Error(`Date format error: ${errorMsg}`);
        }

        throw new Error(
          responseData.error.data?.message || 'Odoo server error',
        );
      }

      console.log('✅ Order synced to Odoo:', responseData);
      const odooOrderId = responseData.result;

      // Now try to add payments separately
      if (paymentLines.length > 0) {
        await this.addPaymentsToOrder(odooOrderId, paymentLines);
      }

      return odooOrderId;
    } catch (error) {
      console.error('❌ Error syncing order to Odoo:', error);
      throw error;
    }
  }

  // Create invoice for a POS order
  private static async createInvoiceForOrder(
    order: Order,
    odooOrderId: number,
  ): Promise<number | null> {
    try {
      console.log(
        `📄 Creating invoice for order: ${order.posReference} (Odoo ID: ${odooOrderId})`,
      );

      // Get order lines and payment lines for invoice
      const orderLines = await PosOrderService.getOrderLines(order.id);
      const paymentLines = await PosOrderService.getPaymentLines(order.id);

      // Filter out free items (price = 0) from invoice
      const invoiceLines = orderLines.filter(line => line.priceUnit > 0);

      if (invoiceLines.length === 0) {
        console.log('⚠️ No billable items found, skipping invoice creation');
        return null;
      }

      // Prepare invoice data using JSON-RPC format
      const invoiceData: any = {
        partner_id: order.partnerId,
        move_type: 'out_invoice',
        invoice_date: new Date(order.dateOrder).toISOString().split('T')[0], // YYYY-MM-DD for invoice_date
        ref: order.posReference, // 🆕 Reference to POS order number
        invoice_origin: order.posReference, // 🆕 Source document reference
        invoice_line_ids: invoiceLines.map(line => [
          0,
          0,
          {
            product_id: line.productId,
            quantity: line.qty,
            price_unit: line.priceUnit,
            name: line.fullProductName,
          },
        ]),
      };

      // 🆕 Add payment information if payments exist
      if (paymentLines.length > 0) {
        // Create payment term or payment reference
        const paymentMethods = paymentLines
          .map(payment => payment.paymentMethodName)
          .join(', ');
        const totalPaid = paymentLines.reduce(
          (sum, payment) => sum + payment.amount,
          0,
        );

        console.log('💳 Invoice payments:', {
          methods: paymentMethods,
          totalPaid: totalPaid,
          paymentsCount: paymentLines.length,
        });

        // Add payment reference to invoice
        invoiceData.payment_reference = `${order.posReference} - ${paymentMethods}`;

        // Add narration/internal note about payments
        const paymentDetails = paymentLines
          .map(payment => `${payment.paymentMethodName}: ${payment.amount}`)
          .join('\n');

        invoiceData.narration = `POS Order: ${order.posReference}\nPayments:\n${paymentDetails}`;
      }

      // Don't set invoice number - let Odoo auto-generate it
      // Remove any 'name' or 'number' field to allow auto-generation

      console.log('📤 Sending invoice to Odoo:', {
        posReference: order.posReference,
        partnerId: invoiceData.partner_id,
        linesCount: invoiceData.invoice_line_ids.length,
        invoiceDate: invoiceData.invoice_date,
        reference: invoiceData.ref,
        paymentReference: invoiceData.payment_reference || 'No payments',
        totalAmount: invoiceLines.reduce(
          (sum, line) => sum + line.qty * line.priceUnit,
          0,
        ),
      });

      // Create the payload for invoice creation
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.move',
          method: 'create',
          args: [invoiceData],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      // Send invoice to Odoo
      const {serverAddress, session_id} = await this.getSessionInfo();
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.move/create`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      if (!response.ok) {
        const errorData = await response.text();
        console.error('❌ Invoice creation error:', {
          status: response.status,
          statusText: response.statusText,
          error: errorData,
        });
        console.warn(
          `⚠️ Failed to create invoice for ${order.posReference}, but order sync succeeded`,
        );
        return null;
      }

      const responseData = await response.json();

      if (responseData.error) {
        console.error('❌ Invoice JSON-RPC error:', responseData.error);
        console.warn(
          `⚠️ Failed to create invoice for ${order.posReference}, but order sync succeeded`,
        );
        return null;
      }

      console.log(
        `✅ Invoice created for order ${order.posReference}:`,
        responseData,
      );

      const invoiceId = responseData.result;

      // Auto-validate the invoice (post it to accounting)
      if (invoiceId) {
        const validated = await this.validateInvoice(invoiceId);

        if (validated) {
          // 🆕 Register payments on the invoice after validation
          await this.registerInvoicePayments(invoiceId, order, paymentLines);
        }
      }

      return invoiceId;
    } catch (error) {
      console.error('❌ Error creating invoice:', error);
      console.warn(
        `⚠️ Invoice creation failed for ${order.posReference}, but order sync succeeded`,
      );
      return null;
    }
  }

  // Validate (post) an invoice to make it hit accounting
  private static async validateInvoice(invoiceId: number): Promise<boolean> {
    try {
      console.log(`📋 Validating invoice ID: ${invoiceId}`);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.move',
          method: 'action_post',
          args: [invoiceId],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const {serverAddress, session_id} = await this.getSessionInfo();
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.move/action_post`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      if (!response.ok) {
        const errorData = await response.text();
        console.error('❌ Invoice validation error:', {
          status: response.status,
          error: errorData,
        });
        return false;
      }

      const responseData = await response.json();

      if (responseData.error) {
        console.error(
          '❌ Invoice validation JSON-RPC error:',
          responseData.error,
        );
        return false;
      }

      console.log(`✅ Invoice ${invoiceId} validated successfully`);
      return true;
    } catch (error) {
      console.error('❌ Error validating invoice:', error);
      return false;
    }
  }

  // Get sync status
  static async getSyncStatus(): Promise<{
    totalOrders: number;
    syncedOrders: number;
    unsyncedOrders: number;
    lastSyncTime: string | null;
  }> {
    try {
      const allOrders = await PosOrderService.getAllOrders();
      const unsyncedCount = await PosOrderService.getUnsyncedOrdersCount();
      const lastSyncTime = await AsyncStorage.getItem('last_sync_time');

      return {
        totalOrders: allOrders.length,
        syncedOrders: allOrders.length - unsyncedCount,
        unsyncedOrders: unsyncedCount,
        lastSyncTime: lastSyncTime,
      };
    } catch (error) {
      console.error('❌ Error getting sync status:', error);
      return {
        totalOrders: 0,
        syncedOrders: 0,
        unsyncedOrders: 0,
        lastSyncTime: null,
      };
    }
  }

  // Manual sync trigger
  static async performManualSync(): Promise<{
    success: boolean;
    message: string;
    details: any;
  }> {
    try {
      console.log('🔄 Starting manual sync...');

      const startTime = new Date();
      const result = await this.syncUnsyncedOrders();

      // Update last sync time
      await AsyncStorage.setItem('last_sync_time', startTime.toISOString());

      const message = `Sync completed: ${result.success} orders synced, ${result.failed} failed`;

      return {
        success: result.failed === 0,
        message: message,
        details: result,
      };
    } catch (error) {
      console.error('❌ Manual sync failed:', error);
      return {
        success: false,
        message: `Sync failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        details: {
          errors: [error instanceof Error ? error.message : String(error)],
        },
      };
    }
  }

  // Test connection to Odoo
  static async testConnection(): Promise<boolean> {
    try {
      const {serverAddress, session_id} = await this.getSessionInfo();

      // Test connection by making a simple request
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.config',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name'],
            limit: 1,
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.config/search_read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      const responseData = await response.json();
      return response.ok && !responseData.error;
    } catch (error) {
      console.error('❌ Connection test failed:', error);
      return false;
    }
  }

  // Add this function to check available fields:

  static async checkPosOrderFields(): Promise<string[]> {
    try {
      const {serverAddress, session_id} = await this.getSessionInfo();

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'fields_get',
          args: [],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/pos.order/fields_get`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      if (!response.ok) {
        console.error('❌ Failed to get pos.order fields');
        return [];
      }

      const responseData = await response.json();

      if (responseData.error) {
        console.error('❌ Error getting fields:', responseData.error);
        return [];
      }

      const fields = Object.keys(responseData.result || {});
      console.log('📋 Available pos.order fields:', fields);
      return fields;
    } catch (error) {
      console.error('❌ Error checking pos.order fields:', error);
      return [];
    }
  }

  // Add this utility function after the class declaration:

  private static formatDateForOdoo(dateInput: string | Date): string {
    try {
      const date = new Date(dateInput);

      // Check if date is valid
      if (isNaN(date.getTime())) {
        console.warn('⚠️ Invalid date input:', dateInput);
        return new Date().toISOString().replace('T', ' ').split('.')[0];
      }

      // Format as YYYY-MM-DD HH:MM:SS (Odoo's expected format)
      const formatted = date.toISOString().replace('T', ' ').split('.')[0];

      console.log('📅 Date formatted for Odoo:', {
        input: dateInput,
        output: formatted,
      });

      return formatted;
    } catch (error) {
      console.error('❌ Error formatting date:', error);
      // Fallback to current date
      return new Date().toISOString().replace('T', ' ').split('.')[0];
    }
  }

  // Add this function after the syncOrderToOdoo function (around line 320):

  private static async addPaymentsToOrder(
    orderId: number,
    paymentLines: PaymentLine[],
  ): Promise<void> {
    try {
      console.log(
        `💳 Adding ${paymentLines.length} payments to order ${orderId}`,
      );

      for (const payment of paymentLines) {
        try {
          // Format payment date properly
          const formattedPaymentDate = this.formatDateForOdoo(
            payment.paymentDate,
          );

          // Try to create payment using pos.payment model
          const paymentData = {
            pos_order_id: orderId,
            payment_method_id: payment.paymentMethodId,
            amount: payment.amount,
            payment_date: formattedPaymentDate,
            name: payment.paymentMethodName,
          };

          console.log('💳 Creating payment:', {
            amount: paymentData.amount,
            method: paymentData.name,
            date: paymentData.payment_date,
          });

          const payload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'pos.payment',
              method: 'create',
              args: [paymentData],
              kwargs: {},
            },
            id: new Date().getTime(),
          };

          const {serverAddress, session_id} = await this.getSessionInfo();
          const response = await fetch(
            `${serverAddress}/web/dataset/call_kw/pos.payment/create`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${session_id}`,
              },
              body: JSON.stringify(payload),
              credentials: 'include',
            },
          );

          if (response.ok) {
            const responseData = await response.json();
            if (!responseData.error) {
              console.log(
                `✅ Payment added: ${payment.paymentMethodName} - ${payment.amount}`,
              );
              continue;
            } else {
              console.warn(`⚠️ Payment creation failed:`, responseData.error);
            }
          }

          // If pos.payment doesn't work, log and continue
          console.warn(
            `⚠️ Could not add payment ${payment.paymentMethodName} to order ${orderId}`,
          );
        } catch (error) {
          console.warn(
            `⚠️ Error adding payment ${payment.paymentMethodName}:`,
            error,
          );
        }
      }
    } catch (error) {
      console.warn('⚠️ Error adding payments to order:', error);
      // Don't throw error - order creation succeeded, payment addition is optional
    }
  }

  // Register payments on the invoice after validation
  private static async registerInvoicePayments(
    invoiceId: number,
    order: Order,
    paymentLines: PaymentLine[],
  ): Promise<void> {
    try {
      console.log(
        `💰 Registering payments for invoice ${invoiceId} using payment register`,
      );

      if (!paymentLines || paymentLines.length === 0) {
        console.log('ℹ️ No payments to register for invoice', invoiceId);
        return;
      }

      for (const payment of paymentLines) {
        try {
          // Get journal ID from PaymentMethod using sessionId
          let journalId: number;

          try {
            journalId = await PaymentMethodService.getJournalIdForPaymentMethod(
              payment.paymentMethodId,
              order.sessionId,
            );
            console.log(
              `💳 Found journal ID ${journalId} for payment method ${payment.paymentMethodId} (${payment.paymentMethodName})`,
            );
          } catch (error) {
            console.warn(
              `⚠️ Could not get journal ID for payment method ${payment.paymentMethodId}, using default`,
            );
            journalId = 1; // Default to cash journal
          }

          // 🆕 Step 1: Create payment register wizard with communication field
          const paymentRegisterData = {
            payment_date: new Date(order.dateOrder).toISOString().split('T')[0],
            journal_id: journalId,
            amount: payment.amount,
            communication: `${order.posReference} - ${payment.paymentMethodName}`, // 🆕 Use 'communication' instead of 'memo'
          };

          console.log('💰 Creating payment register wizard:', {
            amount: paymentRegisterData.amount,
            date: paymentRegisterData.payment_date,
            method: payment.paymentMethodName,
            journalId: journalId,
            communication: paymentRegisterData.communication, // 🆕 Updated field name
            invoiceId: invoiceId,
          });

          // Create payment register wizard
          const wizardPayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'account.payment.register',
              method: 'create',
              args: [paymentRegisterData],
              kwargs: {
                context: {
                  active_ids: [invoiceId],
                  active_model: 'account.move',
                  active_id: invoiceId,
                },
              },
            },
            id: new Date().getTime(),
          };

          const {serverAddress, session_id} = await this.getSessionInfo();
          const wizardResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/account.payment.register/create`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${session_id}`,
              },
              body: JSON.stringify(wizardPayload),
              credentials: 'include',
            },
          );

          if (!wizardResponse.ok) {
            const errorData = await wizardResponse.text();
            console.warn(
              `⚠️ Failed to create payment register wizard for invoice ${invoiceId}:`,
              errorData,
            );
            continue;
          }

          const wizardResponseData = await wizardResponse.json();

          if (wizardResponseData.error) {
            console.warn(
              `⚠️ Payment register wizard creation error for invoice ${invoiceId}:`,
              wizardResponseData.error,
            );
            continue;
          }

          const wizardId = wizardResponseData.result;
          console.log(`✅ Payment register wizard created: ${wizardId}`);

          // 🆕 Step 2: Execute the payment creation
          const executePayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'account.payment.register',
              method: 'action_create_payments',
              args: [wizardId],
              kwargs: {
                context: {
                  active_ids: [invoiceId],
                  active_model: 'account.move',
                  active_id: invoiceId,
                },
              },
            },
            id: new Date().getTime(),
          };

          const executeResponse = await fetch(
            `${serverAddress}/web/dataset/call_kw/account.payment.register/action_create_payments`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${session_id}`,
              },
              body: JSON.stringify(executePayload),
              credentials: 'include',
            },
          );

          if (!executeResponse.ok) {
            const errorData = await executeResponse.text();
            console.warn(
              `⚠️ Failed to execute payment for invoice ${invoiceId}:`,
              errorData,
            );
            continue;
          }

          const executeResponseData = await executeResponse.json();

          if (executeResponseData.error) {
            console.warn(
              `⚠️ Payment execution error for invoice ${invoiceId}:`,
              executeResponseData.error,
            );
            continue;
          }

          console.log(
            `✅ Payment registered successfully for ${payment.paymentMethodName} - ${payment.amount} (Journal: ${journalId})`,
            executeResponseData.result,
          );
        } catch (error) {
          console.warn(
            `⚠️ Error registering payment for invoice ${invoiceId}:`,
            error,
          );
        }
      }
    } catch (error) {
      console.warn(
        `⚠️ Error in registerInvoicePayments for invoice ${invoiceId}:`,
        error,
      );
    }
  }

  // Confirm (post) a payment
  private static async confirmPayment(paymentId: number): Promise<boolean> {
    try {
      console.log(`💰 Confirming payment ID: ${paymentId}`);

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'account.payment',
          method: 'action_post',
          args: [paymentId],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const {serverAddress, session_id} = await this.getSessionInfo();
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw/account.payment/action_post`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        },
      );

      if (!response.ok) {
        console.error('❌ Payment confirmation error:', response.status);
        return false;
      }

      const responseData = await response.json();

      if (responseData.error) {
        console.error(
          '❌ Payment confirmation JSON-RPC error:',
          responseData.error,
        );
        return false;
      }

      console.log(`✅ Payment ${paymentId} confirmed successfully`);
      return true;
    } catch (error) {
      console.error('❌ Error confirming payment:', error);
      return false;
    }
  }
}

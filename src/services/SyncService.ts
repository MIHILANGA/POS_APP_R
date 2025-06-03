import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import {PosOrderService} from './PosOrderService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Q} from '@nozbe/watermelondb';

export class OdooSyncService {
  static async syncUnsyncedOrders() {
    try {
      console.log(
        '🔄 Starting sync of unsynced orders with lot information...',
      );

      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();

      if (unsyncedOrders.length === 0) {
        console.log('✅ No orders to sync');
        return {success: 0, failed: 0, errors: []};
      }

      console.log(`📊 Found ${unsyncedOrders.length} orders to sync`);

      const results = {
        success: 0,
        failed: 0,
        errors: [] as string[],
      };

      // Get session info for API calls
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !sessionId) {
        throw new Error('Missing server or session information');
      }

      for (const order of unsyncedOrders) {
        try {
          console.log(`🔄 Syncing order: ${order.posReference}`);

          // Get order details with lot information
          const orderDetails = await PosOrderService.getOrderWithDetails(
            order.id,
          );

          // Prepare order data for Odoo with lot information
          const odooOrderData = await this.prepareOrderDataForOdoo(
            order,
            orderDetails,
          );

          console.log('📦 Order data prepared for Odoo:', {
            posReference: odooOrderData.data.name,
            itemsCount: odooOrderData.data.lines.length,
            paymentsCount: odooOrderData.data.statement_ids.length,
            hasLotInfo: odooOrderData.data.lines.some(
              (line: any) =>
                line[2].pack_lot_ids && line[2].pack_lot_ids.length > 0,
            ),
          });

          // Send to Odoo
          const response = await fetch(
            `${serverAddress}/web/dataset/call_kw/pos.order/create_from_ui`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie: `session_id=${sessionId}`,
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: {
                  model: 'pos.order',
                  method: 'create_from_ui',
                  args: [[odooOrderData]],
                },
              }),
            },
          );

          const result = await response.json();

          if (result.error) {
            console.error(
              `❌ Odoo API error for order ${order.posReference}:`,
              result.error,
            );
            results.failed++;
            results.errors.push(
              `${order.posReference}: ${
                result.error.message || 'Unknown error'
              }`,
            );
          } else {
            console.log(
              `✅ Order ${order.posReference} synced successfully with Odoo ID:`,
              result.result,
            );

            // Mark order as synced
            await PosOrderService.markOrderAsSynced(order.id, result.result);
            results.success++;
          }
        } catch (error) {
          console.error(`❌ Error syncing order ${order.posReference}:`, error);
          results.failed++;
          results.errors.push(
            `${order.posReference}: ${
              error instanceof Error ? error.message : 'Unknown error'
            }`,
          );
        }
      }

      console.log('🏁 Sync completed:', results);
      return results;
    } catch (error) {
      console.error('❌ Error in sync process:', error);
      throw error;
    }
  }

  private static async prepareOrderDataForOdoo(
    order: Order,
    orderDetails: any,
  ) {
    console.log('📦 Preparing order data with lot information for Odoo...');

    // Prepare order lines with lot information
    const lines = orderDetails.orderLines.map((line: OrderLine) => {
      const lineData: any = {
        product_id: line.productId,
        qty: line.qty,
        price_unit: line.priceUnit,
        discount: line.discount,
        pack_lot_ids: [],
      };

      // 🆕 Add lot/serial information if available
      if (line.hasLot && line.packLotIds) {
        try {
          const packLotIds = JSON.parse(line.packLotIds);
          lineData.pack_lot_ids = packLotIds.map((lot: any) => [
            0,
            0,
            {
              lot_name: lot.lot_name,
              quantity: lot.quantity,
            },
          ]);

          console.log(`📦 Line ${line.productName} has lot info:`, {
            lotId: line.lotId,
            lotName: line.lotName,
            packLotIds: lineData.pack_lot_ids,
          });
        } catch (error) {
          console.error('❌ Error parsing lot data:', error);
          lineData.pack_lot_ids = [];
        }
      }

      return [0, 0, lineData];
    });

    // Prepare payment statements with journal information
    const statementIds = orderDetails.paymentLines.map(
      (payment: PaymentLine) => {
        return [
          0,
          0,
          {
            name: payment.paymentMethodName,
            payment_method_id: payment.paymentMethodId,
            amount: payment.amount,
            journal_id: payment.journalId, // 🆕 Include journal ID
          },
        ];
      },
    );

    return {
      data: {
        name: order.posReference,
        partner_id: order.partnerId,
        session_id: order.sessionId,
        user_id: order.userId,
        amount_total: order.amountTotal,
        amount_tax: order.amountTax,
        amount_paid: order.amountPaid,
        amount_return: order.amountReturn,
        date_order: order.dateOrder
          .toISOString()
          .replace('T', ' ')
          .slice(0, 19),
        fiscal_position_id: order.fiscalPositionId,
        pricelist_id: order.pricelistId,
        sequence_number: order.sequenceNumber,
        note: order.note,
        lines: lines, // 🆕 Includes lot information
        statement_ids: statementIds, // 🆕 Includes journal IDs
        pos_session_id: order.sessionId,
        config_id: order.configId,
      },
    };
  }

  static async getSyncStatus() {
    try {
      const totalOrders = await database
        .get<Order>('orders')
        .query()
        .fetchCount();
      const syncedOrders = await database
        .get<Order>('orders')
        .query(Q.where('is_synced', true))
        .fetchCount();
      const unsyncedOrders = await database
        .get<Order>('orders')
        .query(Q.where('needs_sync', true), Q.where('is_synced', false))
        .fetchCount();

      return {
        totalOrders,
        syncedOrders,
        unsyncedOrders,
      };
    } catch (error) {
      console.error('❌ Error getting sync status:', error);
      return {
        totalOrders: 0,
        syncedOrders: 0,
        unsyncedOrders: 0,
      };
    }
  }

  static async performManualSync() {
    try {
      const result = await this.syncUnsyncedOrders();

      if (result.success > 0 && result.failed === 0) {
        return {
          success: true,
          message: `Successfully synced ${result.success} orders to Odoo`,
          details: result,
        };
      } else if (result.success > 0 && result.failed > 0) {
        return {
          success: false,
          message: `Partially synced: ${result.success} successful, ${result.failed} failed`,
          details: result,
        };
      } else {
        return {
          success: false,
          message: `Sync failed: ${result.failed} orders failed to sync`,
          details: result,
        };
      }
    } catch (error) {
      console.error('❌ Manual sync error:', error);
      return {
        success: false,
        message:
          'Sync failed with error: ' +
          (error instanceof Error ? error.message : 'Unknown error'),
        details: {
          success: 0,
          failed: 1,
          errors: [error instanceof Error ? error.message : 'Unknown error'],
        },
      };
    }
  }
}

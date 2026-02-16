import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
  TextInput,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import { Q } from '@nozbe/watermelondb';
import { ArrowLeftIcon, SearchIcon } from './common/SvgIcons';
import OrderService from '../services/OrderService';

interface OrderItem {
  id: string;
  odooId: number | null;
  posReference: string;
  partnerId: number | null;
  partnerName: string;
  amountTotal: number;
  dateOrder: Date;
  orderLines: any[];
  // 💰 Customer discount info from original order
  customerDiscount?: number;
  discountPercentage?: number;
  discountAmount?: number;
  discountType?: string;
}

interface OrderSelectionModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectOrder: (order: OrderItem) => void;
  currentSessionId: number;
}

const OrderSelectionModal: React.FC<OrderSelectionModalProps> = ({
  visible,
  onClose,
  onSelectOrder,
  currentSessionId,
}) => {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [filteredOrders, setFilteredOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (visible) {
      loadOrders();
    }
  }, [visible, currentSessionId]);

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setFilteredOrders(orders);
    } else {
      const filtered = orders.filter(order =>
        order.posReference.toLowerCase().includes(searchQuery.toLowerCase()) ||
        order.partnerName.toLowerCase().includes(searchQuery.toLowerCase())
      );
      setFilteredOrders(filtered);
    }
  }, [searchQuery, orders]);

  const syncOrdersFromServer = async () => {
    try {
      setSyncing(true);
      console.log('📥 Fetching orders from Odoo server...');
      
      // Get current session info
      const sessionId = await AsyncStorage.getItem('session_id');
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      
      if (!sessionId || !serverAddress) {
        Alert.alert('Error', 'Session not found. Please login again.');
        setSyncing(false);
        return;
      }
      
      console.log('� Fetching orders from Odoo API...');
      console.log('⚙️ Server:', serverAddress);
      console.log('⚙️ Session ID:', sessionId ? 'Present' : 'Missing');
      
      // Fetch orders from Odoo - REMOVED STATE FILTER to get ALL orders
      const requestBody = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'search_read',
          args: [
            [], // No domain filter - get ALL orders
            ['id', 'name', 'pos_reference', 'partner_id', 'amount_total', 
             'date_order', 'state', 'lines', 'session_id', 'discount_percentage',
             'discount_amount', 'discount_type']
          ],
          kwargs: {
            limit: 100, // Get last 100 orders
            order: 'date_order desc',
          },
        },
        id: Date.now(),
      };
      
      console.log('� Request body:', JSON.stringify(requestBody, null, 2));
      
      const response = await fetch(
        `${serverAddress}/web/dataset/call_kw`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session_id=${sessionId}`,
          },
          body: JSON.stringify(requestBody),
        }
      );
      
      const result = await response.json();
      
      console.log('📥 Response status:', response.status);
      console.log('📥 Response result:', JSON.stringify(result, null, 2));
      
      if (result.error) {
        console.error('❌ Odoo API error:', result.error);
        Alert.alert('Error', 'Failed to fetch orders from Odoo: ' + (result.error.data?.message || result.error.message));
        setSyncing(false);
        return;
      }
      
      const odooOrders = result.result || [];
      console.log(`✅ Fetched ${odooOrders.length} orders from Odoo`);
      
      if (odooOrders.length > 0) {
        console.log('📊 Sample order states:', odooOrders.slice(0, 5).map((o: any) => ({
          id: o.id,
          reference: o.pos_reference || o.name,
          state: o.state,
          date: o.date_order
        })));
      }
      
      // Now fetch order lines for each order
      console.log('📦 Fetching order lines...');
      const ordersWithLines = await Promise.all(
        odooOrders.map(async (order: any) => {
          try {
            const linesResponse = await fetch(
              `${serverAddress}/web/dataset/call_kw`,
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
                    model: 'pos.order.line',
                    method: 'search_read',
                    args: [
                      [['order_id', '=', order.id]],
                      ['id', 'product_id', 'qty', 'price_unit', 'price_subtotal', 
                       'full_product_name', 'refunded_qty', 'refunded_orderline_id']
                    ],
                  },
                  id: Date.now(),
                }),
              }
            );
            
            const linesResult = await linesResponse.json();
            return {
              ...order,
              lines: linesResult.result || [],
            };
          } catch (error) {
            console.error(`Error fetching lines for order ${order.id}:`, error);
            return order;
          }
        })
      );
      
      console.log(`✅ Fetched lines for ${ordersWithLines.length} orders`);
      console.log('📊 Sample order:', ordersWithLines[0]);
      
      // Store orders in WatermelonDB
      console.log('💾 Storing orders in WatermelonDB...');
      const ordersCollection = database.collections.get('orders');
      const orderLinesCollection = database.collections.get('order_lines');
      
      await database.write(async () => {
        for (const odooOrder of ordersWithLines) {
          try {
            // Check if order already exists in database
            const existingOrders = await ordersCollection
              .query(Q.where('odoo_id', odooOrder.id))
              .fetch();
            
            let orderRecord;
            if (existingOrders.length > 0) {
              // Update existing order
              orderRecord = existingOrders[0];
              await orderRecord.update((order: any) => {
                order.pos_reference = odooOrder.pos_reference || odooOrder.name;
                order.partner_id = odooOrder.partner_id ? odooOrder.partner_id[0] : null;
                order.partner_name = odooOrder.partner_id ? odooOrder.partner_id[1] : null;
                order.amount_total = odooOrder.amount_total || 0;
                order.date_order = new Date(odooOrder.date_order).getTime();
                order.state = odooOrder.state || 'draft';
                order.is_synced = true;
                order.discount_percentage = odooOrder.discount_percentage || 0;
                order.discount_amount = odooOrder.discount_amount || 0;
                order.discount_type = odooOrder.discount_type || null;
              });
              console.log(`✅ Updated order: ${odooOrder.pos_reference || odooOrder.name}`);
            } else {
              // Create new order
              orderRecord = await ordersCollection.create((order: any) => {
                order.odoo_id = odooOrder.id;
                order.pos_reference = odooOrder.pos_reference || odooOrder.name;
                order.partner_id = odooOrder.partner_id ? odooOrder.partner_id[0] : null;
                order.partner_name = odooOrder.partner_id ? odooOrder.partner_id[1] : null;
                order.amount_total = odooOrder.amount_total || 0;
                order.date_order = new Date(odooOrder.date_order).getTime();
                order.state = odooOrder.state || 'draft';
                order.is_synced = true;
                order.discount_percentage = odooOrder.discount_percentage || 0;
                order.discount_amount = odooOrder.discount_amount || 0;
                order.discount_type = odooOrder.discount_type || null;
                order.session_id = odooOrder.session_id ? odooOrder.session_id[0] : null;
              });
              console.log(`✅ Created order: ${odooOrder.pos_reference || odooOrder.name}`);
            }
            
            // Store order lines
            if (odooOrder.lines && odooOrder.lines.length > 0) {
              for (const line of odooOrder.lines) {
                const existingLines = await orderLinesCollection
                  .query(Q.where('odoo_id', line.id))
                  .fetch();
                
                if (existingLines.length > 0) {
                  // Update existing line
                  await existingLines[0].update((orderLine: any) => {
                    orderLine.order = orderRecord;
                    orderLine.product_id = line.product_id ? line.product_id[0] : null;
                    orderLine.product_name = line.full_product_name || (line.product_id ? line.product_id[1] : '');
                    orderLine.quantity = line.qty || 0;
                    orderLine.price = line.price_unit || 0;
                    orderLine.subtotal = line.price_subtotal || 0;
                    orderLine.refunded_qty = line.refunded_qty || 0;
                    orderLine.refunded_orderline_id = line.refunded_orderline_id || null;
                  });
                } else {
                  // Create new line
                  await orderLinesCollection.create((orderLine: any) => {
                    orderLine.odoo_id = line.id;
                    orderLine.order.set(orderRecord);
                    orderLine.product_id = line.product_id ? line.product_id[0] : null;
                    orderLine.product_name = line.full_product_name || (line.product_id ? line.product_id[1] : '');
                    orderLine.quantity = line.qty || 0;
                    orderLine.price = line.price_unit || 0;
                    orderLine.subtotal = line.price_subtotal || 0;
                    orderLine.refunded_qty = line.refunded_qty || 0;
                    orderLine.refunded_orderline_id = line.refunded_orderline_id || null;
                  });
                }
              }
              console.log(`  ✅ Stored ${odooOrder.lines.length} lines for order ${odooOrder.pos_reference || odooOrder.name}`);
            }
          } catch (error) {
            console.error(`❌ Error storing order ${odooOrder.id}:`, error);
          }
        }
      });
      
      console.log(`✅ Successfully stored ${ordersWithLines.length} orders in WatermelonDB`);
      
      // Reload orders from database (they should now be visible)
      await loadOrders();
      
      Alert.alert('Success', `Fetched and stored ${ordersWithLines.length} orders from Odoo server!`);
    } catch (error) {
      console.error('❌ Error syncing orders from server:', error);
      Alert.alert(
        'Sync Failed',
        'Failed to fetch orders from server. Please check your connection and try again.\n\n' + 
        (error instanceof Error ? error.message : String(error))
      );
    } finally {
      setSyncing(false);
    }
  };

  const loadOrders = async () => {
    try {
      setLoading(true);
      console.log('🔍 Loading orders for refund selection...');
      
      // 🔄 Load ALL orders from WatermelonDB (we'll filter by odoo_id later)
      const ordersCollection = database.collections.get('orders');
      
      // First, check total orders in database
      const allOrders = await ordersCollection.query().fetch();
      console.log(`📊 Total orders in database: ${allOrders.length}`);
      
      // Log sample of orders for debugging
      if (allOrders.length > 0) {
        console.log('🔍 Sample order data:', {
          first: {
            id: allOrders[0].id,
            odoo_id: allOrders[0]._raw.odoo_id,
            pos_reference: allOrders[0]._raw.pos_reference,
            is_synced: allOrders[0]._raw.is_synced,
            state: allOrders[0]._raw.state,
          }
        });
      }
      
      // Load orders with Odoo ID (synced orders) - try both paid and done states
      const dbOrders = await ordersCollection
        .query(
          Q.where('odoo_id', Q.notEq(null)), // Must have Odoo ID
          Q.sortBy('date_order', Q.desc) // Sort by date descending
        )
        .fetch();
      
      console.log(`📊 Found ${dbOrders.length} orders with odoo_id from local database`);

      if (dbOrders.length === 0) {
        console.log('⚠️ No orders with odoo_id found. Checking if any orders exist at all...');
        console.log(`📊 Total orders in DB: ${allOrders.length}`);
        
        // Show message to user
        setOrders([]);
        setFilteredOrders([]);
        setLoading(false);
        return;
      }

      // Convert to OrderItem format
      const orderItems: OrderItem[] = await Promise.all(
        dbOrders.map(async (orderRecord: any) => {
          const order = orderRecord._raw;
          
          // Extract customer name
          let partnerName = 'Walk-in Customer';
          let partnerId = order.partner_id || null;
          
          if (partnerId) {
            try {
              const customersCollection = database.collections.get('customers');
              const customers = await customersCollection
                .query(Q.where('odoo_id', partnerId))
                .fetch();
              
              if (customers.length > 0) {
                partnerName = customers[0]._raw.name;
              }
            } catch (error) {
              console.error('Error loading customer:', error);
            }
          }

          // Extract order lines with refund tracking
          let orderLines = [];
          try {
            const orderLinesCollection = database.collections.get('order_lines');
            const lines = await orderLinesCollection
              .query(Q.where('order_id', orderRecord.id))
              .fetch();
            
            orderLines = lines.map((line: any) => ({
              id: line.id,
              odoo_id: line._raw.odoo_id,
              product_id: line._raw.product_id,
              product_name: line._raw.product_name || line._raw.full_product_name,
              qty: line._raw.qty || 0,
              price_unit: line._raw.price_unit || 0,
              price_subtotal: line._raw.price_subtotal || 0,
              refunded_qty: line._raw.refunded_qty || 0,
            }));
          } catch (error) {
            console.error('Error loading order lines:', error);
          }

          return {
            id: orderRecord.id,
            odooId: order.odoo_id,
            posReference: order.pos_reference || '',
            partnerId,
            partnerName,
            amountTotal: order.amount_total || 0,
            dateOrder: new Date(order.date_order),
            orderLines,
            // 💰 Include discount information from order
            customerDiscount: 0, // Will be fetched from partner
            discountPercentage: order.discount_percentage || 0,
            discountAmount: order.discount_amount || 0,
            discountType: order.discount_type || null,
          };
        })
      );

      // Filter out orders with no Odoo ID (safety check)
      const validOrders = orderItems.filter(o => o.odooId);

      setOrders(validOrders);
      setFilteredOrders(validOrders);
      
      console.log('✅ Orders loaded successfully:', {
        total: validOrders.length,
        withOdooId: validOrders.length,
      });
    } catch (error) {
      console.error('❌ Error loading orders for refund:', error);
      Alert.alert('Error', 'Failed to load orders. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleOrderSelect = (order: OrderItem) => {
    if (!order.odooId) {
      Alert.alert(
        'Cannot Refund',
        'This order is not synced to Odoo yet. Please sync the order first before creating a refund.'
      );
      return;
    }

    onSelectOrder(order);
    onClose();
    setSearchQuery('');
  };

  const formatDate = (date: Date) => {
    return new Date(date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const renderOrderItem = ({ item }: { item: OrderItem }) => (
    <TouchableOpacity
      style={styles.orderItem}
      onPress={() => handleOrderSelect(item)}
    >
      <View style={styles.orderHeader}>
        <Text style={styles.orderReference}>{item.posReference}</Text>
        {!item.odooId && (
          <View style={styles.notSyncedBadge}>
            <Text style={styles.notSyncedText}>Not Synced</Text>
          </View>
        )}
      </View>
      
      <View style={styles.orderDetails}>
        <Text style={styles.orderCustomer}>👤 {item.partnerName}</Text>
        <Text style={styles.orderDate}>📅 {formatDate(item.dateOrder)}</Text>
        <Text style={styles.orderAmount}>
          💰 Rs.{item.amountTotal.toFixed(2)}
        </Text>
        <Text style={styles.orderLines}>
          📦 {item.orderLines.length} item(s)
        </Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.backButton}>
            <ArrowLeftIcon width={24} height={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Select Order to Refund</Text>
          <View style={styles.headerSpacer} />
        </View>

        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <SearchIcon width={20} height={20} color="#666" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by order reference or customer..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
            />
          </View>
        </View>

        {/* Stats Bar */}
        {orders.length > 0 && (
          <View style={styles.statsBar}>
            <Text style={styles.statsText}>
              📋 Total: {orders.length} | ✅ Synced: {orders.filter(o => o.odooId).length} | ⏳ Pending: {orders.filter(o => !o.odooId).length}
            </Text>
          </View>
        )}
        {/* Info Banner */}
        <View style={styles.infoBanner}>
          <Text style={styles.infoText}>
            ℹ️ Select an order to create a refund. Only synced orders can be refunded.
          </Text>
        </View>

        {/* Orders List */}
        <View style={styles.content}>
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
              <Text style={styles.loadingText}>Loading orders...</Text>
            </View>
          ) : filteredOrders.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyTitle}>📦 No Orders Found</Text>
              <Text style={styles.emptyText}>
                {searchQuery
                  ? 'No orders match your search criteria'
                  : 'No past orders available for refund.\n\nClick "Sync from Server" to load your previous orders from Odoo.'}
              </Text>
              {!searchQuery && (
                <View style={styles.emptyButtonContainer}>
                  <TouchableOpacity 
                    style={[styles.refreshButton, styles.primaryButton]}
                    onPress={syncOrdersFromServer}
                    disabled={syncing}
                  >
                    {syncing ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.refreshButtonText}>
                        � Sync from Server
                      </Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.refreshButton, styles.secondaryButton]}
                    onPress={loadOrders}
                    disabled={syncing}
                  >
                    <Text style={styles.secondaryButtonText}>🔄 Refresh</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ) : (
            <FlatList
              data={filteredOrders}
              keyExtractor={(item) => item.id}
              renderItem={renderOrderItem}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#875A7B',
    paddingHorizontal: 15,
    paddingVertical: 15,
    paddingTop: 50,
  },
  backButton: {
    padding: 5,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 34,
  },
  content: {
    flex: 1,
    backgroundColor: '#f8f8f8',
  },
  searchContainer: {
    padding: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: 16,
    color: '#333',
  },
  statsBar: {
    backgroundColor: '#F5F5F5',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  statsText: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    fontWeight: '500',
  },
  infoBanner: {
    backgroundColor: '#E3F2FD',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#BBDEFB',
  },
  infoText: {
    fontSize: 13,
    color: '#1976D2',
    paddingHorizontal: 20,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 50,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#666',
    marginBottom: 10,
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
    lineHeight: 24,
  },
  emptyButtonContainer: {
    flexDirection: 'column',
    gap: 12,
    marginTop: 20,
    width: '80%',
  },
  refreshButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  primaryButton: {
    backgroundColor: '#875A7B',
  },
  secondaryButton: {
    backgroundColor: '#6c757d',
  },
  refreshButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
  },
  orderItem: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 15,
    marginBottom: 10,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  orderReference: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  notSyncedBadge: {
    backgroundColor: '#FFF3E0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  notSyncedText: {
    fontSize: 11,
    color: '#F57C00',
    fontWeight: '600',
  },
  orderDetails: {
    gap: 5,
  },
  orderCustomer: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  orderDate: {
    fontSize: 13,
    color: '#666',
  },
  orderAmount: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: '600',
  },
  orderLines: {
    fontSize: 13,
    color: '#666',
  },
});

export default OrderSelectionModal;

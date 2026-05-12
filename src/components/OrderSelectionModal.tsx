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

interface OrderItem {
  id: string;
  odooId: number | null;
  posReference: string;
  partnerId: number | null;
  partnerName: string;
  amountTotal: number;
  dateOrder: Date;
  orderLines: any[];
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

  const loadOrders = async () => {
    try {
      setLoading(true);
      console.log('🔍 Loading orders for refund selection...');
      
      const ordersCollection = database.collections.get('orders');
      
      // Load orders with Odoo ID (synced orders)
      const dbOrders = await ordersCollection
        .query(
          Q.where('odoo_id', Q.notEq(null)),
          Q.sortBy('date_order', Q.desc)
        )
        .fetch();
      
      console.log(`📊 Found ${dbOrders.length} orders from local database`);

      if (dbOrders.length === 0) {
        setOrders([]);
        setFilteredOrders([]);
        setLoading(false);
        return;
      }

      // Convert to OrderItem format
      const orderItems: OrderItem[] = await Promise.all(
        dbOrders.map(async (orderRecord: any) => {
          const order = orderRecord._raw;
          
          let partnerName = 'Walk-in Customer';
          let partnerId = order.partner_id || null;
          
          if (partnerId) {
            try {
              const customersCollection = database.collections.get('customers');
              const customers = await customersCollection
                .query(Q.where('odoo_id', partnerId))
                .fetch();
              
              if (customers.length > 0) {
                partnerName = (customers[0]._raw as any).name;
              }
            } catch (error) {
              console.error('Error loading customer:', error);
            }
          }

          // Extract order lines
          let orderLines: any[] = [];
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
              discount: line._raw.discount || 0,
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
            discountPercentage: order.discount_percentage || 0,
            discountAmount: order.discount_amount || 0,
            discountType: order.discount_type || null,
          };
        })
      );

      const validOrders = orderItems.filter(o => o.odooId);

      setOrders(validOrders);
      setFilteredOrders(validOrders);
      
      console.log('✅ Orders loaded successfully:', validOrders.length);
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
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.backButton}>
            <ArrowLeftIcon width={24} height={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Select Order to Refund</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <SearchIcon width={20} height={20} color="#6B7280" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search orders..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
            />
          </View>
        </View>

        <View style={styles.content}>
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
              <Text style={styles.loadingText}>Loading orders...</Text>
            </View>
          ) : (
            <FlatList
              data={filteredOrders}
              keyExtractor={(item) => item.id}
              renderItem={renderOrderItem}
              showsVerticalScrollIndicator={false}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>
                    {searchQuery ? 'No orders found' : 'No orders available for refund'}
                  </Text>
                  <Text style={styles.emptySubText}>
                    Only synced orders can be refunded
                  </Text>
                </View>
              }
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
    backgroundColor: '#F7F5F8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#875A7B',
    paddingTop: 50,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 40,
  },
  searchContainer: {
    padding: 16,
    backgroundColor: '#fff',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF9FB',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 16,
    color: '#2F2F2F',
  },
  content: {
    flex: 1,
    backgroundColor: '#F7F5F8',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#6B7280',
  },
  orderItem: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginVertical: 8,
    padding: 16,
    borderRadius: 14,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  orderReference: {
    fontSize: 18,
    fontWeight: '600',
    color: '#875A7B',
  },
  notSyncedBadge: {
    backgroundColor: '#ffc107',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
  },
  notSyncedText: {
    fontSize: 12,
    color: '#fff',
    fontWeight: '600',
  },
  orderDetails: {
    gap: 6,
  },
  orderCustomer: {
    fontSize: 14,
    color: '#2F2F2F',
  },
  orderDate: {
    fontSize: 13,
    color: '#6B7280',
  },
  orderAmount: {
    fontSize: 16,
    fontWeight: '600',
    color: '#4F9D69',
  },
  orderLines: {
    fontSize: 13,
    color: '#6B7280',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 16,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  emptySubText: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 8,
  },
});

export default OrderSelectionModal;



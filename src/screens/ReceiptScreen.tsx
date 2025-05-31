import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  ActivityIndicator,
  BackHandler
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { clearOrder } from '../store/orderSlice';
import { RootState } from '../store/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../App';
import {
  CheckCircleIcon,
  PrinterIcon,
  MailIcon,
  ShoppingCartIcon,
  ReceiptIcon,
  LoaderIcon,
  SyncIcon,
  AlertCircleIcon,
  WifiOffIcon
} from '../components/common/SvgIcons';
import { useFocusEffect } from '@react-navigation/native';
import { PosOrderService } from '../services/PosOrderService';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import { OdooSyncService } from '../services/SyncService';
import NetInfo from '@react-native-community/netinfo';

type Props = StackScreenProps<RootStackParamList, 'Receipt'>;

interface OrderDetails {
  order: Order | null;
  orderLines: OrderLine[];
  paymentLines: PaymentLine[];
}

type RouteOrderDetails = {
  orderId: string;
  total: number;
  items: { id: number; name: string; quantity: number; price: number; total: number; }[];
  cashierName: string;
  timestamp: string;
  partnerId?: string | number | null;
  note?: string | null;
  paymentDetails?: { methodName: string; methodType?: string; amount: number }[];
};

const ReceiptScreen: React.FC<Props> = ({ route, navigation }) => {
  const { orderDetails, register, sessionId } = route.params as {
    orderDetails: RouteOrderDetails;
    register: any;
    sessionId: any;
  };
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dbOrderDetails, setDbOrderDetails] = useState<OrderDetails>({
    order: null,
    orderLines: [],
    paymentLines: []
  });
  const [autoSyncStatus, setAutoSyncStatus] = useState<{
    isChecking: boolean;
    isSyncing: boolean;
    syncResult: {
      success: number;
      failed: number;
      errors: string[];
    } | null;
  }>({
    isChecking: false,
    isSyncing: false,
    syncResult: null
  });
  const dispatch = useDispatch();

  // Load complete order details from WatermelonDB
  useEffect(() => {
    loadOrderFromDatabase();
  }, [orderDetails]);

  const loadOrderFromDatabase = async () => {
    try {
      setLoading(true);

      if (orderDetails?.orderId) {
        console.log('📋 Loading order details from WatermelonDB:', orderDetails.orderId);

        const orderWithDetails = await PosOrderService.getOrderWithDetails(orderDetails.orderId);

        console.log('📊 Order details loaded:', {
          order: orderWithDetails.order ? {
            id: orderWithDetails.order.id,
            posReference: orderWithDetails.order.posReference,
            partnerId: orderWithDetails.order.partnerId,
            needsSync: orderWithDetails.order.needsSync,
            isSynced: orderWithDetails.order.isSynced
          } : null,
          orderLinesCount: orderWithDetails.orderLines.length,
          paymentLinesCount: orderWithDetails.paymentLines.length
        });

        setDbOrderDetails(orderWithDetails);
      } else {
        console.log('⚠️ No orderId provided, using route params');
        setDbOrderDetails({
          order: null,
          orderLines: [],
          paymentLines: []
        });
      }
    } catch (error) {
      console.error('❌ Error loading order from database:', error);
    } finally {
      setLoading(false);
    }
  };

  // Get display data (prefer database, fallback to route params)
  const getDisplayData = () => {
    if (dbOrderDetails.order) {
      return {
        posReference: dbOrderDetails.order.posReference,
        dateOrder: dbOrderDetails.order.dateOrder,
        cashierName: dbOrderDetails.order.cashierName,
        amountTotal: dbOrderDetails.order.amountTotal,
        amountPaid: dbOrderDetails.order.amountPaid,
        amountTax: dbOrderDetails.order.amountTax,
        partnerId: dbOrderDetails.order.partnerId,
        note: dbOrderDetails.order.note,
        needsSync: dbOrderDetails.order.needsSync,
        isSynced: dbOrderDetails.order.isSynced,
        odooId: dbOrderDetails.order.odooId,
        items: dbOrderDetails.orderLines.map(line => ({
          name: line.productName,
          quantity: line.qty,
          price: line.priceUnit,
          total: line.priceSubtotal,
          discount: line.discount
        })),
        payments: dbOrderDetails.paymentLines.map(payment => ({
          methodName: payment.paymentMethodName,
          methodType: payment.paymentMethodId,
          amount: payment.amount
        }))
      };
    } else {
      // Fallback to route params
      return {
        posReference: orderDetails?.orderId || 'N/A',
        dateOrder: orderDetails?.timestamp || new Date(),
        cashierName: orderDetails?.cashierName || 'Unknown',
        amountTotal: orderDetails?.total || 0,
        amountPaid: orderDetails?.total || 0,
        amountTax: 0,
        partnerId: orderDetails?.partnerId || null,
        note: orderDetails?.note || null,
        needsSync: true,
        isSynced: false,
        odooId: null,
        items: orderDetails?.items || [],
        payments: orderDetails?.paymentDetails || []
      };
    }
  };

  const displayData = getDisplayData();

  // Validate required data
  useEffect(() => {
    if (!orderDetails && !dbOrderDetails.order) {
      Alert.alert(
        'Error',
        'No order data found',
        [
          {
            text: 'OK',
            onPress: () => navigation.replace('Dashboard')
          }
        ]
      );
      return;
    }

    if (!register || !sessionId) {
      Alert.alert(
        'Error',
        'Missing register or session information',
        [
          {
            text: 'OK',
            onPress: () => navigation.replace('Dashboard')
          }
        ]
      );
      return;
    }
  }, [orderDetails, dbOrderDetails, register, sessionId, navigation]);

  const handlePrintReceipt = async () => {
    // TODO: Implement printer integration
    Alert.alert('Print Receipt', 'Printing functionality will be implemented');
  };

  const handleSendEmail = async () => {
    if (!email) {
      Alert.alert('Error', 'Please enter an email address');
      return;
    }

    setSending(true);
    try {
      // TODO: Implement email sending
      Alert.alert('Email Receipt', 'Email functionality will be implemented');
    } catch (error) {
      Alert.alert('Error', 'Failed to send receipt email');
    } finally {
      setSending(false);
    }
  };

  const handleNewOrder = () => {
    dispatch(clearOrder());
    navigation.replace('Product', {
      register,
      sessionId
    });
  };

  // Auto-sync when receipt screen loads
  useEffect(() => {
    performAutoSync();
  }, []);

  const performAutoSync = async () => {
    try {
      setAutoSyncStatus(prev => ({ ...prev, isChecking: true }));

      console.log('🔍 Receipt screen loaded - checking for orders to sync...');

      // Check if there are orders to sync
      const syncStatus = await OdooSyncService.getSyncStatus();

      console.log('📊 Sync status check:', {
        totalOrders: syncStatus.totalOrders,
        unsyncedOrders: syncStatus.unsyncedOrders
      });

      if (syncStatus.unsyncedOrders === 0) {
        console.log('✅ No orders to sync');
        setAutoSyncStatus(prev => ({
          ...prev,
          isChecking: false,
          syncResult: { success: 0, failed: 0, errors: [] }
        }));
        return;
      }

      // Check internet connection
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        console.log('❌ No internet connection - skipping auto sync');
        setAutoSyncStatus(prev => ({
          ...prev,
          isChecking: false,
          syncResult: { success: 0, failed: 0, errors: ['No internet connection'] }
        }));
        return;
      }

      // Perform auto sync
      console.log(`🔄 Auto-syncing ${syncStatus.unsyncedOrders} orders...`);
      setAutoSyncStatus(prev => ({ ...prev, isChecking: false, isSyncing: true }));

      const syncResult = await OdooSyncService.syncUnsyncedOrders();

      console.log('🏁 Auto-sync completed:', syncResult);

      setAutoSyncStatus(prev => ({
        ...prev,
        isSyncing: false,
        syncResult: syncResult
      }));

      // Show sync result notification
      if (syncResult.success > 0) {
        console.log(`✅ Auto-sync successful: ${syncResult.success} orders synced`);

        // Optional: Show a subtle notification
        // You can uncomment this if you want to show an alert
        // Alert.alert(
        //   'Sync Complete',
        //   `Successfully synced ${syncResult.success} orders to Odoo`,
        //   [{ text: 'OK' }]
        // );
      }

      if (syncResult.failed > 0) {
        console.warn(`⚠️ Auto-sync had failures: ${syncResult.failed} orders failed`);
        console.log('Sync errors:', syncResult.errors);
      }

    } catch (error) {
      console.error('❌ Error during auto-sync:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      setAutoSyncStatus(prev => ({
        ...prev,
        isChecking: false,
        isSyncing: false,
        syncResult: { success: 0, failed: 1, errors: [errorMessage] }
      }));
    }
  };

  const handleManualSync = async () => {
    try {
      console.log('🔄 Manual sync triggered from receipt screen...');

      // Check internet connection
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        Alert.alert('No Internet', 'Please check your internet connection and try again.');
        return;
      }

      setAutoSyncStatus(prev => ({ ...prev, isSyncing: true }));

      const result = await OdooSyncService.performManualSync();

      setAutoSyncStatus(prev => ({
        ...prev,
        isSyncing: false,
        syncResult: result.details
      }));

      if (result.success) {
        Alert.alert(
          'Sync Successful',
          result.message,
          [{ text: 'OK' }]
        );
      } else {
        Alert.alert(
          'Sync Failed',
          result.message + '\n\nErrors:\n' + result.details.errors?.slice(0, 3).join('\n'),
          [
            {
              text: 'Retry',
              onPress: () => handleManualSync()
            },
            {
              text: 'Cancel',
              style: 'cancel'
            }
          ]
        );
      }

    } catch (error) {
      console.error('❌ Manual sync error:', error);
      setAutoSyncStatus(prev => ({ ...prev, isSyncing: false }));
      Alert.alert('Sync Error', 'An unexpected error occurred during sync.');
    }
  };

  const handleTestSync = async () => {
    try {
      console.log('🧪 Testing sync functionality...');

      // Check internet connection first
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        Alert.alert('No Internet', 'Please check your internet connection and try again.');
        return;
      }

      // Get sync status
      const syncStatus = await OdooSyncService.getSyncStatus();
      console.log('📊 Current sync status:', syncStatus);

      if (syncStatus.unsyncedOrders === 0) {
        Alert.alert(
          'Sync Test',
          `No orders to sync.\n\nTotal Orders: ${syncStatus.totalOrders}\nSynced: ${syncStatus.syncedOrders}\nPending: ${syncStatus.unsyncedOrders}`,
          [{ text: 'OK' }]
        );
        return;
      }

      // Confirm sync action
      Alert.alert(
        'Test Sync',
        `Found ${syncStatus.unsyncedOrders} orders to sync.\n\nDo you want to proceed?`,
        [
          {
            text: 'Cancel',
            style: 'cancel'
          },
          {
            text: 'Sync Now',
            onPress: async () => {
              try {
                console.log('🔄 Starting test sync...');

                const result = await OdooSyncService.performManualSync();

                console.log('🏁 Test sync completed:', result);

                if (result.success) {
                  Alert.alert(
                    'Sync Successful ✅',
                    `${result.message}\n\nDetails:\n• Success: ${result.details.success}\n• Failed: ${result.details.failed}`,
                    [{ text: 'OK' }]
                  );
                } else {
                  Alert.alert(
                    'Sync Failed ❌',
                    `${result.message}\n\nErrors:\n${result.details.errors?.slice(0, 3).join('\n')}`,
                    [
                      {
                        text: 'Retry',
                        onPress: () => handleTestSync()
                      },
                      {
                        text: 'Cancel',
                        style: 'cancel'
                      }
                    ]
                  );
                }
              } catch (error) {
                console.error('❌ Test sync error:', error);
                const errorMessage = error instanceof Error ? error.message : String(error);
                Alert.alert('Sync Error', `Failed to sync: ${errorMessage}`);
              }
            }
          }
        ]
      );

    } catch (error) {
      console.error('❌ Error in test sync:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to check sync status: ${errorMessage}`);
    }
  };

  // Restrict back button
  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => {
        Alert.alert(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
        return true;
      };
      const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      const unsubscribe = navigation.addListener('beforeRemove', (e) => {
        if (e.data.action.type !== 'GO_BACK') {
          return;
        }
        e.preventDefault();
        Alert.alert(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
      });
      return () => {
        backHandler.remove();
        unsubscribe();
      };
    }, [navigation])
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#875A7B" />
        <Text style={styles.loadingText}>Loading order details...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Success Message */}
      <View style={styles.successContainer}>
        <CheckCircleIcon width={32} height={32} color="#28a745" />
        <Text style={styles.successText}>Payment Successful</Text>
        <Text style={styles.amountText}>Rs. {displayData.amountTotal.toFixed(2)}</Text>
      </View>

      {/* Receipt */}
      <ScrollView style={styles.receiptContainer}>
        <View style={styles.receipt}>
          {/* Receipt Header */}
          <View style={styles.receiptHeader}>
            <ReceiptIcon width={32} height={32} color="#875A7B" />
            <Text style={styles.headerTitle}>Malindu Dairy (Pvt) Ltd</Text>
            <Text style={styles.headerSubtitle}>POS Receipt</Text>
            <Text style={styles.companyInfo}>Tel: 0601 102 5000</Text>
            <Text style={styles.companyInfo}>http://www.malindudairy.com/</Text>
          </View>

          {/* Order Details */}
          <View style={styles.orderInfo}>
            <View style={styles.orderInfoRow}>
              <Text style={styles.orderInfoLabel}>Order Reference:</Text>
              <Text style={styles.orderInfoValue}>{displayData.posReference}</Text>
            </View>
            <View style={styles.orderInfoRow}>
              <Text style={styles.orderInfoLabel}>Sales Person:</Text>
              <Text style={styles.orderInfoValue}>{displayData.cashierName}</Text>
            </View>
            <View style={styles.orderInfoRow}>
              <Text style={styles.orderInfoLabel}>Date:</Text>
              <Text style={styles.orderInfoValue}>
                {new Date(displayData.dateOrder).toLocaleString()}
              </Text>
            </View>
            {displayData.partnerId && (
              <View style={styles.orderInfoRow}>
                <Text style={styles.orderInfoLabel}>Customer ID:</Text>
                <Text style={styles.orderInfoValue}>{displayData.partnerId}</Text>
              </View>
            )}
            {displayData.note && (
              <View style={styles.orderInfoRow}>
                <Text style={styles.orderInfoLabel}>Note:</Text>
                <Text style={styles.orderInfoValue}>{displayData.note}</Text>
              </View>
            )}
          </View>

          {/* Order Items */}
          <View style={styles.itemsContainer}>
            <View style={styles.itemsHeader}>
              <Text style={styles.itemHeaderText}>Product</Text>
              <Text style={styles.itemHeaderText}>Qty × Price</Text>
              <Text style={styles.itemHeaderText}>Total</Text>
            </View>
            {displayData.items.map((item, index) => (
              <View key={index} style={styles.item}>
                <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
                <View style={styles.itemDetails}>
                  <Text style={styles.itemQuantity}>
                    {item.quantity} × Rs. {item.price.toFixed(2)}
                  </Text>
                  {'discount' in item && item.discount > 0 && (
                    <Text style={styles.itemDiscount}>(-{item.discount}%)</Text>
                  )}
                </View>
                <Text style={styles.itemTotal}>Rs. {item.total.toFixed(2)}</Text>
              </View>
            ))}
          </View>

          {/* Payment Details */}
          {displayData.payments.length > 0 && (
            <View style={styles.paymentContainer}>
              <Text style={styles.sectionTitle}>Payment Details</Text>
              {displayData.payments.map((payment, index) => (
                <View key={index} style={styles.paymentRow}>
                  <Text style={styles.paymentMethod}>{payment.methodName}</Text>
                  <Text style={styles.paymentAmount}>Rs. {payment.amount.toFixed(2)}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Total */}
          <View style={styles.totalContainer}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Subtotal:</Text>
              <Text style={styles.totalValue}>Rs. {(displayData.amountTotal - displayData.amountTax).toFixed(2)}</Text>
            </View>
            {displayData.amountTax > 0 && (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Tax:</Text>
                <Text style={styles.totalValue}>Rs. {displayData.amountTax.toFixed(2)}</Text>
              </View>
            )}
            <View style={styles.totalRowFinal}>
              <Text style={styles.totalLabelFinal}>Total:</Text>
              <Text style={styles.totalAmountFinal}>Rs. {displayData.amountTotal.toFixed(2)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Paid:</Text>
              <Text style={styles.totalValue}>Rs. {displayData.amountPaid.toFixed(2)}</Text>
            </View>
          </View>

          {/* Database Info (for debugging) */}
          {dbOrderDetails.order && (
            <View style={styles.debugInfo}>
              <Text style={styles.debugTitle}>Order Details</Text>
              <Text style={styles.debugText}>Database ID: {dbOrderDetails.order.id}</Text>
              <Text style={styles.debugText}>Session ID: {dbOrderDetails.order.sessionId}</Text>
              <Text style={styles.debugText}>Config ID: {dbOrderDetails.order.configId}</Text>
              <Text style={styles.debugText}>Items Count: {displayData.items.length}</Text>
              <Text style={styles.debugText}>Payments Count: {displayData.payments.length}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Actions */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.printButton} onPress={handlePrintReceipt}>
          <PrinterIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>Print Receipt</Text>
        </TouchableOpacity>

        {/* 🆕 Temporary Test Sync Button */}
        <TouchableOpacity style={styles.testSyncButton} onPress={handleTestSync}>
          <SyncIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>Test Sync</Text>
        </TouchableOpacity>

        <View style={styles.emailContainer}>
          <TextInput
            style={styles.emailInput}
            placeholder="Enter email address"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={styles.sendButton}
            onPress={handleSendEmail}
            disabled={sending}
          >
            {sending ? (
              <LoaderIcon width={20} height={20} color="#fff" />
            ) : (
              <MailIcon width={20} height={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.newOrderButton} onPress={handleNewOrder}>
          <ShoppingCartIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>New Order</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#666',
  },
  successContainer: {
    backgroundColor: '#d4edda',
    padding: 16,
    alignItems: 'center',
    borderRadius: 8,
    margin: 16,
    marginBottom: 8,
  },
  successText: {
    color: '#28a745',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 8,
  },
  amountText: {
    color: '#28a745',
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 4,
  },
  receiptContainer: {
    flex: 1,
    margin: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
  },
  receipt: {
    padding: 16,
  },
  receiptHeader: {
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 8,
  },
  headerSubtitle: {
    fontSize: 16,
    color: '#666',
    marginTop: 4,
  },
  companyInfo: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  orderInfo: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  orderInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  orderInfoLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  orderInfoValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 1,
    textAlign: 'right',
  },
  itemsContainer: {
    marginBottom: 16,
  },
  itemsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#ddd',
    marginBottom: 8,
  },
  itemHeaderText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#666',
    flex: 1,
    textAlign: 'center',
  },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingVertical: 4,
  },
  itemName: {
    flex: 2,
    fontSize: 14,
    color: '#333',
  },
  itemDetails: {
    flex: 1.5,
    alignItems: 'center',
  },
  itemQuantity: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
  },
  itemDiscount: {
    fontSize: 10,
    color: '#dc3545',
    textAlign: 'center',
  },
  itemTotal: {
    flex: 1,
    fontSize: 14,
    textAlign: 'right',
    fontWeight: '500',
    color: '#333',
  },
  paymentContainer: {
    marginBottom: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  paymentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  paymentMethod: {
    fontSize: 14,
    color: '#666',
  },
  paymentAmount: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  totalContainer: {
    paddingTop: 16,
    borderTopWidth: 2,
    borderTopColor: '#ddd',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  totalRowFinal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#ddd',
  },
  totalLabel: {
    fontSize: 14,
    color: '#666',
  },
  totalValue: {
    fontSize: 14,
    color: '#333',
  },
  totalLabelFinal: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  totalAmountFinal: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  debugInfo: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#f8f9fa',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#e9ecef',
  },
  debugTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#666',
    marginBottom: 4,
  },
  debugText: {
    fontSize: 10,
    color: '#666',
    marginBottom: 2,
  },
  actions: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    backgroundColor: '#fff',
  },
  printButton: {
    backgroundColor: '#875A7B',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
  },
  testSyncButton: {
    backgroundColor: '#007bff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
  },
  emailContainer: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  emailInput: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#dee2e6',
    borderRadius: 8,
    padding: 12,
    marginRight: 8,
  },
  sendButton: {
    backgroundColor: '#875A7B',
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  newOrderButton: {
    backgroundColor: '#28a745',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
});

export default ReceiptScreen;
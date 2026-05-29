import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
  Alert,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import AsyncStorage from '@react-native-async-storage/async-storage';
import bluetoothPrinterService from '../services/BluetoothPrinterService';
import DirectPaymentService from '../services/DirectPaymentService';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentService from '../services/PaymentService';
import { NetworkService } from '../services/NetworkService';
import {
  ArrowLeftIcon,
  DollarSignIcon,
  CreditCardIcon,
  CalendarIcon,
  PrintIcon,
  RefreshIcon,
} from '../components/common/SvgIcons';

interface PaymentSummary {
  paymentMethodName: string;
  paymentMethodType: string;
  totalAmount: number;
  count: number;
  orders: OrderPaymentInfo[];
}

interface OrderPaymentInfo {
  orderReference: string;
  customerName: string;
  orderDate: Date;
  amount: number;
}

interface PaymentsPreviewScreenProps {
  navigation: any;
  route: {
    params: {
      sessionId: number;
    };
  };
}

const PaymentsPreviewScreen: React.FC<PaymentsPreviewScreenProps> = ({
  navigation,
  route,
}) => {
  const { sessionId } = route.params;
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [paymentSummaries, setPaymentSummaries] = useState<PaymentSummary[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalOrders, setTotalOrders] = useState(0);
  const [expandedMethods, setExpandedMethods] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadPaymentsData();
  }, [sessionId]);

  const toggleExpanded = (methodName: string) => {
    setExpandedMethods(prev => {
      const newSet = new Set(prev);
      if (newSet.has(methodName)) {
        newSet.delete(methodName);
      } else {
        newSet.add(methodName);
      }
      return newSet;
    });
  };

  const handlePrintStockReport = async () => {
    setIsPrinting(true);
    try {
      const status = await bluetoothPrinterService.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert('Printer Not Connected', 'Please connect to a Bluetooth printer first.');
        return;
      }

      const ProductReportService = (await import('../services/ProductReportService')).default;
      const reportService = ProductReportService.getInstance();
      const reportData = await (reportService as any).fetchProductReportData();
      const availableProducts = reportData.filter(
        (p: any) => p.qty_available > 0 || p.sold_quantity > 0 || p.free_issue_quantity > 0
      );

      if (availableProducts.length === 0) {
        Alert.alert('No Data', 'No stock data available to print.');
        return;
      }

      const salesRepName = await AsyncStorage.getItem('username') || 'Sales Representative';
      const totalOnHand = availableProducts.reduce((s: number, p: any) => s + p.qty_available, 0);
      const totalReturned = availableProducts.reduce((s: number, p: any) => s + p.returned_quantity, 0);
      const totalFreeIssue = availableProducts.reduce((s: number, p: any) => s + p.free_issue_quantity, 0);

      // Bill count from local DB
      let billCount = 0;
      try {
        const allOrders = await database.get<Order>('orders')
          .query(Q.where('session_id', sessionId))
          .fetch();
        billCount = allOrders.filter(
          (o: any) => o.state !== 'cancel' && !o.refundedOrderId
        ).length;
      } catch (e) {
        console.warn('Could not fetch bill count:', e);
      }

      // Print count
      const printCountKey = `stock_report_print_count_${sessionId}`;
      const prev = parseInt(await AsyncStorage.getItem(printCountKey) || '0', 10);
      const printCount = prev + 1;
      await AsyncStorage.setItem(printCountKey, String(printCount));

      const success = await bluetoothPrinterService.printStockReport({
        products: availableProducts.map((p: any) => ({
          name: p.name,
          default_code: p.default_code,
          qty_available: p.qty_available,
          sold_quantity: p.sold_quantity,
          returned_quantity: p.returned_quantity,
          free_issue_quantity: p.free_issue_quantity,
        })),
        salesRepName,
        totalOnHand,
        totalReturned,
        totalFreeIssue,
        billCount,
        printCount,
        // POS bill payments — already in paymentSummaries state, reuse directly
        paymentSummaries: paymentSummaries.map(ps => ({
          paymentMethodName: ps.paymentMethodName,
          totalAmount: ps.totalAmount,
          count: ps.count,
        })),
        // Customer direct payments — separate section
        directPaymentSummaries: await (async () => {
          const directMap: Record<string, { totalAmount: number; count: number }> = {};
          try {
            const allPM = await DirectPaymentService.getAvailablePaymentMethods();
            const pmToJournal: Record<number, string> = {};
            for (const pm of allPM) {
              const jId = (pm as any).journalId;
              if (jId) {
                const journal = await DirectPaymentService.getJournalById(jId);
                if (journal) pmToJournal[(pm as any).odooId] = (journal as any).name;
              }
            }
            const userId = await AsyncStorage.getItem('user_id');
            const currentUserId = userId ? parseInt(userId, 10) : null;
            const nowMs = Date.now();

            // Fetch session start_at from Odoo backend
            let sessionStartMs: number = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
            try {
              const serverAddress = await AsyncStorage.getItem('lastServerAddress');
              const odooSessionId = await AsyncStorage.getItem('session_id');
              const posSessionId = await AsyncStorage.getItem('pos_session_id');
              if (serverAddress && odooSessionId && posSessionId) {
                const resp = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Cookie: `session_id=${odooSessionId}` },
                  body: JSON.stringify({
                    jsonrpc: '2.0', method: 'call',
                    params: {
                      model: 'pos.session', method: 'read',
                      args: [[parseInt(posSessionId, 10)], ['start_at']],
                      kwargs: {},
                    },
                    id: Date.now(),
                  }),
                });
                const json = await resp.json();
                const startAt: string | undefined = json?.result?.[0]?.start_at;
                if (startAt) {
                  sessionStartMs = new Date(startAt.replace(' ', 'T') + 'Z').getTime();
                  console.log('📅 Session start_at (UTC):', startAt, '→', sessionStartMs);
                }
              }
            } catch (sessionErr) {
              console.warn('⚠️ Could not fetch session start_at, using start of today:', sessionErr);
            }

            const { default: db } = await import('../database');
            const allCPs = await db.collections.get('customer_payments').query().fetch();
            for (const cp of allCPs) {
              const ts: number = (cp as any)._raw?.payment_date ?? 0;
              const tsMs = ts > 1e10 ? ts : ts * 1000;
              const status: string = (cp as any)._raw?.status ?? '';
              const cpUserId: number = (cp as any)._raw?.user_id;
              if (
                tsMs >= sessionStartMs &&
                tsMs <= nowMs &&
                status !== 'cancelled' &&
                (!currentUserId || cpUserId === currentUserId)
              ) {
                const pmId: number = (cp as any)._raw?.payment_method_id ?? 0;
                const name: string = (pmId && pmToJournal[pmId])
                  ? pmToJournal[pmId]
                  : ((cp as any)._raw?.payment_method_name ?? 'Unknown');
                const amount: number = (cp as any)._raw?.amount ?? 0;
                if (!directMap[name]) directMap[name] = { totalAmount: 0, count: 0 };
                directMap[name].totalAmount += amount;
                directMap[name].count += 1;
              }
            }
          } catch (cpErr) {
            console.warn('⚠️ Could not load direct payments:', cpErr);
          }
          return Object.entries(directMap)
            .map(([name, val]) => ({ paymentMethodName: name, totalAmount: val.totalAmount, count: val.count }))
            .sort((a, b) => b.totalAmount - a.totalAmount);
        })(),
      });

      if (success) {
        Alert.alert('Success', 'Stock report printed successfully!');
      }
    } catch (error) {
      console.error('❌ Print error:', error);
      Alert.alert('Print Error', `Failed to print: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsPrinting(false);
    }
  };

  const loadPaymentsData = async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      console.log('🔍 Loading payments for session:', sessionId);

      const networkService = NetworkService.getInstance();
      const isOnline = await networkService.isConnected();
      const cacheKey = `odoo_payments_cache_${sessionId}`;

      if (isOnline) {
        try {
          console.log('🌐 Online: Fetching payments from Odoo backend...');
          const odooPayments = await PaymentService.fetchSessionPayments(sessionId);

          if (odooPayments.length > 0) {
            const paymentMap = new Map<string, PaymentSummary>();
            let grandTotal = 0;

            for (const p of odooPayments) {
              const methodName = Array.isArray(p.payment_method_id) ? p.payment_method_id[1] : 'Unknown';
              const amount = p.amount || 0;
              const orderRef = Array.isArray(p.pos_order_id) ? p.pos_order_id[1] : 'Unknown Order';
              const customerName = Array.isArray(p.partner_id) ? p.partner_id[1] : 'Walk-in Customer';

              let methodType = 'other';
              const nameLower = methodName.toLowerCase();
              if (nameLower.includes('cash')) methodType = 'cash';
              else if (nameLower.includes('bank')) methodType = 'bank';
              else if (nameLower.includes('card') || nameLower.includes('credit')) methodType = 'card';
              else if (nameLower.includes('cheque')) methodType = 'cheque';

              const orderInfo: OrderPaymentInfo = {
                orderReference: orderRef,
                customerName: customerName,
                orderDate: new Date(p.payment_date + 'Z'),
                amount,
              };

              if (paymentMap.has(methodName)) {
                const existing = paymentMap.get(methodName)!;
                existing.totalAmount += amount;
                existing.count += 1;
                existing.orders.push(orderInfo);
              } else {
                paymentMap.set(methodName, {
                  paymentMethodName: methodName,
                  paymentMethodType: methodType,
                  totalAmount: amount,
                  count: 1,
                  orders: [orderInfo],
                });
              }
              grandTotal += amount;
            }

            const summaries = Array.from(paymentMap.values()).sort(
              (a, b) => b.totalAmount - a.totalAmount
            );

            // Cache the results for offline use
            const uniqueOrders = new Set(odooPayments.map(p => p.pos_order_id[0]));
            const totalOrdersCount = uniqueOrders.size;

            try {
              const cacheData = {
                summaries,
                totalAmount: grandTotal,
                totalOrders: totalOrdersCount,
                timestamp: new Date().toISOString(),
              };
              await AsyncStorage.setItem(cacheKey, JSON.stringify(cacheData));
              console.log('💾 Cached Odoo payment data for offline use');
            } catch (cacheError) {
              console.warn('⚠️ Failed to cache Odoo payment data:', cacheError);
            }

            setPaymentSummaries(summaries);
            setTotalAmount(grandTotal);
            setTotalOrders(totalOrdersCount);

            console.log('✅ Payment summaries loaded from Odoo and cached:', {
              methods: summaries.length,
              totalAmount: grandTotal,
              totalOrders: totalOrdersCount,
            });
            setLoading(false);
            setRefreshing(false);
            return;
          } else {
            console.log('ℹ️ No payments found in Odoo for this session.');
          }
        } catch (serverError) {
          console.warn('⚠️ Error fetching from Odoo, checking cache...', serverError);
        }
      }

      // If offline or Odoo fetch failed, check cache first
      try {
        const cachedDataRaw = await AsyncStorage.getItem(cacheKey);
        if (cachedDataRaw) {
          const cachedData = JSON.parse(cachedDataRaw);
          // Restore Date objects in summaries
          cachedData.summaries.forEach((s: any) => {
            s.orders.forEach((o: any) => {
              o.orderDate = new Date(o.orderDate);
            });
          });

          setPaymentSummaries(cachedData.summaries);
          setTotalAmount(cachedData.totalAmount);
          setTotalOrders(cachedData.totalOrders);
          console.log(`📱 Loaded Odoo data from local cache (fetched at: ${cachedData.timestamp})`);
          setLoading(false);
          setRefreshing(false);
          return;
        }
      } catch (cacheError) {
        console.warn('⚠️ Error reading payment cache:', cacheError);
      }

      // Final Fallback: Local WatermelonDB Logic (Existing Logic)
      console.log('📱 No cache found, using local database orders...');
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayStart = today.getTime();

      const todayEnd = new Date();
      todayEnd.setHours(23, 59, 59, 999);
      const todayEndTimestamp = todayEnd.getTime();
      const orders = await database.read(async () => {
        const ordersCollection = database.collections.get('orders');
        return await ordersCollection
          .query(
            Q.where('session_id', sessionId),
            Q.where('date_order', Q.gte(todayStart)),
            Q.where('date_order', Q.lte(todayEndTimestamp)),
            Q.where('state', Q.oneOf(['paid', 'done', 'invoiced']))
          )
          .fetch();
      });

      console.log(`📊 Found ${orders.length} orders for today's session locally`);

      if (orders.length === 0) {
        setPaymentSummaries([]);
        setTotalAmount(0);
        setTotalOrders(0);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const paymentLinesCollection = database.collections.get('payment_lines');
      const allPaymentLines = await database.read(async () => {
        const lines = [];
        for (const order of orders) {
          const orderPaymentLines = await paymentLinesCollection
            .query(Q.where('order_id', order.id))
            .fetch();
          lines.push(...orderPaymentLines);
        }
        return lines;
      });

      console.log(`💳 Found ${allPaymentLines.length} payment lines locally`);
      const paymentMap = new Map<string, PaymentSummary>();
      let grandTotal = 0;

      for (const paymentLine of allPaymentLines) {
        const paymentData = paymentLine._raw;
        const methodName = paymentData.payment_method_name || 'Unknown';
        const methodType = paymentData.payment_method_type || 'other';
        const amount = paymentData.amount || 0;
        const order = orders.find(o => o.id === paymentData.order_id);
        if (!order) continue;

        const orderData = order._raw;
        const orderReference = orderData.pos_reference || `Order-${orderData.odoo_id || orderData.sequence_number}`;
        let customerName = 'Walk-in Customer';
        if (orderData.partner_id && orderData.partner_id > 0) {
          try {
            const customer = await database.collections
              .get('customers')
              .query(Q.where('odoo_id', orderData.partner_id))
              .fetch();
            if (customer.length > 0) {
              customerName = customer[0]._raw.name || customerName;
            }
          } catch (err) {
            console.warn('Could not fetch customer:', err);
          }
        }

        const orderInfo: OrderPaymentInfo = {
          orderReference,
          customerName,
          orderDate: new Date(orderData.date_order),
          amount,
        };

        if (paymentMap.has(methodName)) {
          const existing = paymentMap.get(methodName)!;
          existing.totalAmount += amount;
          existing.count += 1;
          existing.orders.push(orderInfo);
        } else {
          paymentMap.set(methodName, {
            paymentMethodName: methodName,
            paymentMethodType: methodType,
            totalAmount: amount,
            count: 1,
            orders: [orderInfo],
          });
        }

        grandTotal += amount;
      }

      const summaries = Array.from(paymentMap.values()).sort(
        (a, b) => b.totalAmount - a.totalAmount
      );

      setPaymentSummaries(summaries);
      setTotalAmount(grandTotal);
      setTotalOrders(orders.length);

      console.log('✅ Payment summaries loaded from local database:', {
        methods: summaries.length,
        totalAmount: grandTotal,
        totalOrders: orders.length,
      });
    } catch (error) {
      console.error('❌ Error loading payments data:', error);
      Alert.alert('Error', 'Failed to load payments data. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    loadPaymentsData(true);
  };

  const getPaymentMethodIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case 'cash':
        return '💵';
      case 'bank':
        return '🏦';
      case 'card':
      case 'credit':
        return '💳';
      case 'cheque':
      case 'check':
        return '📝';
      default:
        return '💰';
    }
  };

  const formatCurrency = (amount: number) => {
    return `Rs ${amount.toFixed(2)}`;
  };

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const renderPaymentMethod = ({ item }: { item: PaymentSummary }) => {
    const expanded = expandedMethods.has(item.paymentMethodName);

    return (
      <View style={styles.paymentCard}>
        <TouchableOpacity
          style={styles.paymentHeader}
          onPress={() => toggleExpanded(item.paymentMethodName)}
          activeOpacity={0.7}
        >
          <View style={styles.paymentHeaderLeft}>
            <Text style={styles.paymentIcon}>
              {getPaymentMethodIcon(item.paymentMethodType)}
            </Text>
            <View style={styles.paymentInfo}>
              <Text style={styles.paymentMethodName}>{item.paymentMethodName}</Text>
              <Text style={styles.paymentCount}>{item.count} transaction(s)</Text>
            </View>
          </View>
          <View style={styles.paymentHeaderRight}>
            <Text style={styles.paymentAmount}>{formatCurrency(item.totalAmount)}</Text>
            <Text style={styles.expandIcon}>{expanded ? '▼' : '▶'}</Text>
          </View>
        </TouchableOpacity>

        {expanded && (
          <View style={styles.ordersContainer}>
            <Text style={styles.ordersHeader}>Orders:</Text>
            {item.orders.map((order, index) => (
              <View key={index} style={styles.orderItem}>
                <View style={styles.orderInfo}>
                  <Text style={styles.orderReference}>{order.orderReference}</Text>
                  <Text style={styles.orderCustomer}>{order.customerName}</Text>
                  <Text style={styles.orderTime}>{formatTime(order.orderDate)}</Text>
                </View>
                <Text style={styles.orderAmount}>{formatCurrency(order.amount)}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#875A7B" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#875A7B" />
          <Text style={styles.loadingText}>Loading payments...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#875A7B" />

      <View
        style={[
          styles.header,
          {
            paddingTop: Math.max(insets.top, 15),
          },
        ]}
      >
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <ArrowLeftIcon width={24} height={24} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.title}>Payments Preview</Text>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={onRefresh}
          disabled={loading || refreshing}
        >
          <RefreshIcon width={20} height={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.printButton, isPrinting && styles.printButtonDisabled]}
          onPress={handlePrintStockReport}
          disabled={isPrinting}
        >
          {isPrinting
            ? <ActivityIndicator size="small" color="#fff" />
            : <PrintIcon width={20} height={20} color="#fff" />}
          <Text style={styles.printButtonText}>{isPrinting ? 'Printing...' : 'Print'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.summaryContainer}>
        <View style={styles.summaryCard}>
          <DollarSignIcon width={28} height={28} color="#875A7B" />
          <View style={styles.summaryInfo}>
            <Text style={styles.summaryLabel}>Total Amount</Text>
            <Text style={styles.summaryValue}>{formatCurrency(totalAmount)}</Text>
          </View>
        </View>



        <View style={styles.summaryCard}>
          <CalendarIcon width={28} height={28} color="#875A7B" />
          <View style={styles.summaryInfo}>
            <Text style={styles.summaryLabel}>Orders</Text>
            <Text style={styles.summaryValue}>{totalOrders}</Text>
          </View>
        </View>
      </View>

      {paymentSummaries.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyIcon}>💳</Text>
          <Text style={styles.emptyText}>No payments found{'\n'}for today's session</Text>
          <Text style={styles.emptySubtext}>Orders with payments will appear here</Text>
        </View>
      ) : (
        <FlatList
          data={paymentSummaries}
          keyExtractor={(item) => item.paymentMethodName}
          renderItem={renderPaymentMethod}
          contentContainerStyle={[
            styles.listContainer,
            {
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#875A7B']}
              tintColor="#875A7B"
            />
          }
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
  },
  header: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 20,
    paddingBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  backButton: {
    marginRight: 15,
    padding: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#fff',
    flex: 1,
    letterSpacing: 0.5,
  },
  refreshButton: {
    padding: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginRight: 10,
  },
  printButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  printButtonDisabled: {
    opacity: 0.5,
  },
  printButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  headerRight: {
    width: 40,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
  },
  loadingText: {
    marginTop: 15,
    fontSize: 16,
    color: '#6B7280',
    fontWeight: '500',
  },
  summaryContainer: {
    flexDirection: 'row',
    padding: 20,
    gap: 12,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#875A7B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    borderWidth: 1,
    borderColor: '#F3E8F0',
  },
  summaryInfo: {
    alignItems: 'center',
    marginTop: 8,
  },
  summaryLabel: {
    fontSize: 11,
    color: '#6B7280',
    marginBottom: 6,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summaryValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#875A7B',
  },
  listContainer: {
    padding: 20,
    paddingTop: 5,
  },
  paymentCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    borderWidth: 1,
    borderColor: '#F3E8F0',
  },
  paymentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 18,
    backgroundColor: '#FAFBFC',
  },
  paymentHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 14,
  },
  paymentIcon: {
    fontSize: 36,
  },
  paymentInfo: {
    flex: 1,
  },
  paymentMethodName: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 5,
    letterSpacing: 0.3,
  },
  paymentCount: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '500',
  },
  paymentHeaderRight: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  paymentAmount: {
    fontSize: 20,
    fontWeight: '800',
    color: '#875A7B',
    letterSpacing: 0.3,
  },
  expandIcon: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  ordersContainer: {
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderTopWidth: 2,
    borderTopColor: '#F3E8F0',
  },
  ordersHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#875A7B',
    marginBottom: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  orderItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#875A7B',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
  },
  orderInfo: {
    flex: 1,
  },
  orderReference: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 4,
    letterSpacing: 0.2,
  },
  orderCustomer: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 3,
    fontWeight: '500',
  },
  orderTime: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '500',
  },
  orderAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: '#875A7B',
    marginLeft: 12,
    letterSpacing: 0.3,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyIcon: {
    fontSize: 72,
    marginBottom: 24,
  },
  emptyText: {
    fontSize: 17,
    color: '#6B7280',
    textAlign: 'center',
    fontWeight: '500',
    lineHeight: 24,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 8,
    fontWeight: '400',
  },
});

export default PaymentsPreviewScreen;


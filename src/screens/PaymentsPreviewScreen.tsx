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

import {
  appColors,
  appRadii,
  appShadows,
  appSpacing,
  appTypography,
} from '../theme/appTheme';
import { scale, moderateScale, verticalScale } from '../utils/responsive';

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
  const [directPaymentSummaries, setDirectPaymentSummaries] = useState<PaymentSummary[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalDirectAmount, setTotalDirectAmount] = useState(0);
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
          load_quantity: p.load_quantity ?? 0,
          sold_quantity: p.sold_quantity,
          returned_quantity: p.returned_quantity,
          good_returned_quantity: p.good_returned_quantity ?? 0,
          free_issue_quantity: p.free_issue_quantity,
        })),
        salesRepName,
        totalAvailable: totalOnHand,
        totalReturned,
        totalFreeIssue,
        billCount,
        printCount,
        paymentSummaries: paymentSummaries.map(ps => ({
          paymentMethodName: ps.paymentMethodName,
          totalAmount: ps.totalAmount,
          count: ps.count,
        })),
        directPaymentSummaries: directPaymentSummaries.map(ps => ({
          paymentMethodName: ps.paymentMethodName,
          totalAmount: ps.totalAmount,
          count: ps.count,
        })),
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
          const [odooPayments, sessionStartMs] = await Promise.all([
            PaymentService.fetchSessionPayments(sessionId),
            DirectPaymentService.getSessionStartTime(sessionId),
          ]);

          const odooDirectPayments = await DirectPaymentService.fetchSessionDirectPaymentDetails(sessionStartMs);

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

            // Group Direct Payments
            const directMap = new Map<string, PaymentSummary>();
            let directGrandTotal = 0;
            for (const p of odooDirectPayments) {
              const orderInfo: OrderPaymentInfo = {
                orderReference: p.reference,
                customerName: p.customerName,
                orderDate: p.date,
                amount: p.amount,
              };

              if (directMap.has(p.journalName)) {
                const existing = directMap.get(p.journalName)!;
                existing.totalAmount += p.amount;
                existing.count += 1;
                existing.orders.push(orderInfo);
              } else {
                directMap.set(p.journalName, {
                  paymentMethodName: p.journalName,
                  paymentMethodType: p.journalName.toLowerCase().includes('cash') ? 'cash' : 'bank',
                  totalAmount: p.amount,
                  count: 1,
                  orders: [orderInfo],
                });
              }
              directGrandTotal += p.amount;
            }

            const summaries = Array.from(paymentMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);
            const directSummaries = Array.from(directMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);

            // Cache the results for offline use
            const uniqueOrders = new Set(odooPayments.map(p => p.pos_order_id[0]));
            const totalOrdersCount = uniqueOrders.size;

            try {
              const cacheData = {
                summaries,
                directSummaries,
                totalAmount: grandTotal,
                totalDirectAmount: directGrandTotal,
                totalOrders: totalOrdersCount,
                timestamp: new Date().toISOString(),
              };
              await AsyncStorage.setItem(cacheKey, JSON.stringify(cacheData));
              console.log('💾 Cached Odoo payment data for offline use');
            } catch (cacheError) {
              console.warn('⚠️ Failed to cache Odoo payment data:', cacheError);
            }

            setPaymentSummaries(summaries);
            setDirectPaymentSummaries(directSummaries);
            setTotalAmount(grandTotal);
            setTotalDirectAmount(directGrandTotal);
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
          const restoreDates = (sums: any[]) => {
            sums.forEach((s: any) => {
              s.orders.forEach((o: any) => {
                o.orderDate = new Date(o.orderDate);
              });
            });
          };
          restoreDates(cachedData.summaries || []);
          restoreDates(cachedData.directSummaries || []);

          setPaymentSummaries(cachedData.summaries || []);
          setDirectPaymentSummaries(cachedData.directSummaries || []);
          setTotalAmount(cachedData.totalAmount || 0);
          setTotalDirectAmount(cachedData.totalDirectAmount || 0);
          setTotalOrders(cachedData.totalOrders || 0);
          console.log(`📱 Loaded Odoo data from local cache (fetched at: ${cachedData.timestamp})`);
          setLoading(false);
          setRefreshing(false);
          return;
        }
      } catch (cacheError) {
        console.warn('⚠️ Error reading payment cache:', cacheError);
      }

      // Final Fallback: Local WatermelonDB Logic
      console.log('📱 No cache found, using local database...');
      const sessionStartMs = await DirectPaymentService.getSessionStartTime(sessionId);
      const localDirectPayments = await DirectPaymentService.fetchLocalDirectPaymentDetails(sessionStartMs);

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
        const paymentData = paymentLine._raw as any;
        const methodName = paymentData.payment_method_name || 'Unknown';
        const methodType = paymentData.payment_method_type || 'other';
        const amount = paymentData.amount || 0;
        const order = orders.find(o => o.id === paymentData.order_id);
        if (!order) continue;

        const orderData = order._raw;
        const orderReference = (orderData as any).pos_reference || `Order-${(orderData as any).odoo_id || (orderData as any).sequence_number}`;
        let customerName = 'Walk-in Customer';
        if ((orderData as any).partner_id && (orderData as any).partner_id > 0) {
          try {
            const customer = await database.collections
              .get('customers')
              .query(Q.where('odoo_id', (orderData as any).partner_id))
              .fetch();
            if (customer.length > 0) {
              customerName = (customer[0]._raw as any).name || customerName;
            }
          } catch (err) {
            console.warn('Could not fetch customer:', err);
          }
        }

        const orderInfo: OrderPaymentInfo = {
          orderReference,
          customerName,
          orderDate: new Date((orderData as any).date_order),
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

      // Group Local Direct Payments
      const directMap = new Map<string, PaymentSummary>();
      let directGrandTotal = 0;
      for (const p of localDirectPayments) {
        const orderInfo: OrderPaymentInfo = {
          orderReference: p.reference,
          customerName: p.customerName,
          orderDate: p.date,
          amount: p.amount,
        };

        if (directMap.has(p.journalName)) {
          const existing = directMap.get(p.journalName)!;
          existing.totalAmount += p.amount;
          existing.count += 1;
          existing.orders.push(orderInfo);
        } else {
          directMap.set(p.journalName, {
            paymentMethodName: p.journalName,
            paymentMethodType: p.journalName.toLowerCase().includes('cash') ? 'cash' : 'bank',
            totalAmount: p.amount,
            count: 1,
            orders: [orderInfo],
          });
        }
        directGrandTotal += p.amount;
      }

      const summaries = Array.from(paymentMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);
      const directSummaries = Array.from(directMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);

      setPaymentSummaries(summaries);
      setDirectPaymentSummaries(directSummaries);
      setTotalAmount(grandTotal);
      setTotalDirectAmount(directGrandTotal);
      setTotalOrders(orders.length);

      console.log('✅ Local payment summaries loaded:', {
        posMethods: summaries.length,
        directMethods: directSummaries.length,
        totalAmount: grandTotal + directGrandTotal,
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
              <Text style={styles.paymentMethodName} numberOfLines={2} ellipsizeMode="tail">
                {item.paymentMethodName}
              </Text>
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
                  <Text style={styles.orderCustomer} numberOfLines={1} ellipsizeMode="tail">
                    {order.customerName}
                  </Text>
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
        <StatusBar barStyle="light-content" backgroundColor="#7E4A75" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#7E4A75" />
          <Text style={styles.loadingText}>Loading payments...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#7E4A75" />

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
        {/*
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
        */}
      </View>

      <View style={styles.summaryContainer}>
        <View style={styles.summaryCard}>
          <DollarSignIcon width={28} height={28} color="#7E4A75" />
          <View style={styles.summaryInfo}>
            <Text style={styles.summaryLabel}>POS Total</Text>
            <Text style={styles.summaryValue}>{formatCurrency(totalAmount)}</Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <CreditCardIcon width={28} height={28} color="#7E4A75" />
          <View style={styles.summaryInfo}>
            <Text style={styles.summaryLabel}>Direct Total</Text>
            <Text style={styles.summaryValue}>{formatCurrency(totalDirectAmount)}</Text>
          </View>
        </View>



        <View style={styles.summaryCard}>
          <CalendarIcon width={28} height={28} color="#7E4A75" />
          <View style={styles.summaryInfo}>
            <Text style={styles.summaryLabel}>Orders</Text>
            <Text style={styles.summaryValue}>{totalOrders}</Text>
          </View>
        </View>
      </View>

      {paymentSummaries.length === 0 && directPaymentSummaries.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyIcon}>💳</Text>
          <Text style={styles.emptyText}>No payments found{'\n'}for today's session</Text>
          <Text style={styles.emptySubtext}>Orders or direct payments will appear here</Text>
        </View>
      ) : (
        <FlatList
          data={[
            ...(paymentSummaries.length > 0 ? [{ type: 'header', title: 'POS Bill Payments' }] : []),
            ...paymentSummaries.map(p => ({ ...p, type: 'payment', section: 'pos' })),
            ...(directPaymentSummaries.length > 0 ? [{ type: 'header', title: 'Direct Customer Payments' }] : []),
            ...directPaymentSummaries.map(p => ({ ...p, type: 'payment', section: 'direct' }))
          ] as any[]}
          keyExtractor={(item, index) => item.type === 'header' ? `header-${index}` : `${item.section}-${item.paymentMethodName}`}
          renderItem={({ item }: { item: any }) => {
            if (item.type === 'header') {
              return <Text style={styles.sectionHeader}>{item.title}</Text>;
            }
            return renderPaymentMethod({ item });
          }}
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
              colors={['#7E4A75']}
              tintColor="#7E4A75"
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
    backgroundColor: appColors.background,
  },
  sectionHeader: {
    fontSize: 16,
    fontWeight: '800',
    color: '#374151',
    marginTop: 20,
    marginBottom: 10,
    marginLeft: 4,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  header: {
    backgroundColor: '#7E4A75',
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    elevation: 4,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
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
    backgroundColor: appColors.surface,
    borderRadius: appRadii.lg,
    padding: appSpacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    ...appShadows.card,
    borderWidth: 1,
    borderColor: appColors.border,
    minHeight: verticalScale(90),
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
    fontSize: moderateScale(13),
    fontWeight: '800',
    color: appColors.primary,
    textAlign: 'center',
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
    minWidth: 0,
    marginRight: 8,
    gap: 12,
  },
  paymentIcon: {
    fontSize: 32,
  },
  paymentInfo: {
    flex: 1,
    minWidth: 0,
  },
  paymentMethodName: {
    fontSize: moderateScale(15),
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 4,
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  paymentCount: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '500',
  },
  paymentHeaderRight: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    flexShrink: 0,
  },
  paymentAmount: {
    fontSize: moderateScale(16),
    fontWeight: '800',
    color: '#7E4A75',
    letterSpacing: 0.2,
    textAlign: 'right',
  },
  expandIcon: {
    fontSize: 14,
    color: '#7E4A75',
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
    color: '#7E4A75',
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
    borderLeftColor: '#7E4A75',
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
    color: '#7E4A75',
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


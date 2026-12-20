import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  Alert,
  SafeAreaView,
  StatusBar,
  Image,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import CustomerPayment from '../database/models/CustomerPayment';
import PaymentLine from '../database/models/PaymentLine';
import Order from '../database/models/Order';
import CustomerService, { Customer } from '../services/CustomerService';
import DirectPaymentService from '../services/DirectPaymentService';
import NetInfo from '@react-native-community/netinfo';
import {
  ArrowLeftIcon,
  SearchIcon,
  RefreshIcon,
  UserIcon,
  ChevronDownIcon,
  CloseIcon,
} from '../components/common/SvgIcons';
import CustomerListModal from '../components/CustomerListModal';
import { format, isAfter, startOfDay } from 'date-fns';

export interface UnifiedChequePayment {
  id: string;
  sourceType: 'direct' | 'pos_order';
  sourceTitle: string;
  customerId?: number | null;
  customerName: string;
  amount: number;
  paymentDate: Date;
  chequeNumber?: string | null;
  chequeDate?: string | null;
  chequeImage?: string | null;
  status?: string;
  isRealized: boolean; // true if chequeDate <= today, false if chequeDate > today (PDC)
}

interface ChequePaymentsScreenProps {
  navigation: any;
}

export const ChequePaymentsScreen: React.FC<ChequePaymentsScreenProps> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [chequePayments, setChequePayments] = useState<UnifiedChequePayment[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [selectedTab, setSelectedTab] = useState<'all' | 'realized' | 'unrealized'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsOnline(state.isConnected ?? false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    loadAndRefreshChequePayments();
  }, []);

  const loadAndRefreshChequePayments = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch local DB records
      await fetchLocalChequePayments();
      setLoading(false);

      // 2. Auto-sync with Odoo server if online
      const netState = await NetInfo.fetch();
      if (netState.isConnected) {
        setIsSyncing(true);
        try {
          await DirectPaymentService.fetchPaymentsFromServer();
          await fetchLocalChequePayments();
        } catch (syncError) {
          console.warn('⚠️ Auto-refresh cheque payments failed:', syncError);
        } finally {
          setIsSyncing(false);
        }
      }
    } catch (error) {
      console.error('Error loading cheque payments:', error);
      Alert.alert('Error', 'Failed to load cheque payments list');
      setLoading(false);
    }
  }, []);

  const parseChequeDate = (dateStr?: string | null): Date | null => {
    if (!dateStr) return null;
    try {
      const str = dateStr.trim();
      // Handle YYYY-MM-DD format (e.g. 2026-06-30 or 2026-07-30)
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        const parts = str.split('T')[0].split('-');
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        return new Date(year, month, day);
      }
      // Handle MM/DD/YYYY format (e.g. 06/30/2026)
      if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(str)) {
        const parts = str.split('/');
        const month = parseInt(parts[0], 10) - 1;
        const day = parseInt(parts[1], 10);
        const year = parseInt(parts[2], 10);
        return new Date(year, month, day);
      }
      const parsed = new Date(str);
      if (!isNaN(parsed.getTime())) {
        return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
      }
    } catch (e) {
      console.warn('Error parsing cheque date:', dateStr, e);
    }
    return null;
  };

  const checkIfRealized = (chequeDateStr?: string | null, paymentDate?: Date): boolean => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const cDate = parseChequeDate(chequeDateStr);
    if (!cDate) {
      if (paymentDate) {
        const pDate = new Date(paymentDate);
        pDate.setHours(0, 0, 0, 0);
        return pDate.getTime() <= today.getTime();
      }
      return true;
    }

    cDate.setHours(0, 0, 0, 0);
    // Realized: check_date is on or before today
    // Unrealized (PDC): check_date is after today (future date)
    return cDate.getTime() <= today.getTime();
  };

  const fetchLocalChequePayments = async () => {
    try {
      const today = startOfDay(new Date());

      // A. Load Direct Payments (customer_payments)
      const customerPaymentsColl = database.get<CustomerPayment>('customer_payments');
      const allCustomerPayments = await customerPaymentsColl.query().fetch();

      const directCheques: UnifiedChequePayment[] = allCustomerPayments
        .filter(cp => {
          const raw = (cp as any)._raw || {};
          const pmName = (cp.paymentMethodName || raw.payment_method_name || '').toLowerCase();
          const isChequeMethod = pmName.includes('cheque') || pmName.includes('check');
          const hasChequeInfo = !!(cp.checkNo || cp.checkDate || cp.checkImage || raw.check_no || raw.check_date || raw.check_image);
          return isChequeMethod || hasChequeInfo;
        })
        .map(cp => {
          const raw = (cp as any)._raw || {};
          const checkNo = cp.checkNo || raw.check_no || raw.ref || null;
          const checkDate = cp.checkDate || raw.check_date || null;
          const checkImage = cp.checkImage || raw.check_image || null;

          const pDate = cp.paymentDate ? new Date(cp.paymentDate) : cp.createdAt || new Date();
          const isRealized = checkIfRealized(checkDate, pDate);

          return {
            id: `direct_${cp.id}`,
            sourceType: 'direct',
            sourceTitle: cp.reference || raw.reference || cp.appPaymentId || 'Direct Payment',
            customerId: cp.customerId || (raw.customer_id ? parseInt(raw.customer_id, 10) : null),
            customerName: cp.customerName || raw.customer_name || 'Customer Payment',
            amount: cp.amount || raw.amount || 0,
            paymentDate: pDate,
            chequeNumber: checkNo,
            chequeDate: checkDate,
            chequeImage: checkImage,
            status: cp.status || (cp.isSynced ? 'synced' : 'pending'),
            isRealized,
          };
        });

      // B. Load POS Order Payments (payment_lines + orders)
      const paymentLinesColl = database.get<PaymentLine>('payment_lines');
      const allPaymentLines = await paymentLinesColl.query().fetch();

      const ordersColl = database.get<Order>('orders');
      const allOrders = await ordersColl.query().fetch();
      const orderMap = new Map<string, Order>();
      allOrders.forEach(o => {
        orderMap.set(o.id, o);
        if (o.appOrderId) orderMap.set(o.appOrderId, o);
      });

      const { customers: localCustomers } = await CustomerService.loadLocalData();
      const customerMap = new Map<number, string>();
      localCustomers.forEach(c => customerMap.set(c.id, c.name));

      const posCheques: UnifiedChequePayment[] = [];
      for (const pl of allPaymentLines) {
        const raw = (pl as any)._raw || {};
        const chequeNumber = pl.chequeNumber || raw.cheque_number || raw.card_no || null;
        const chequeDate = pl.chequeDate || raw.cheque_date || null;
        const chequeImage = pl.chequeImage || raw.cheque_image || null;

        const pmName = (pl.paymentMethodName || pl.paymentMethodType || raw.payment_method_name || '').toLowerCase();
        const isChequeMethod = pmName.includes('cheque') || pmName.includes('check');
        const hasChequeInfo = !!(chequeNumber || chequeDate || chequeImage);

        if (isChequeMethod || hasChequeInfo) {
          const parentOrder = orderMap.get(pl.orderId || raw.order_id);
          let custName = 'Walk-in Customer';
          let custId: number | null = null;
          if (parentOrder && parentOrder.partnerId) {
            custId = parentOrder.partnerId;
            if (customerMap.has(parentOrder.partnerId)) {
              custName = customerMap.get(parentOrder.partnerId)!;
            }
          }

          const pDate = pl.paymentDate ? new Date(pl.paymentDate) : (parentOrder?.dateOrder ? new Date(parentOrder.dateOrder) : new Date());
          const isRealized = checkIfRealized(chequeDate, pDate);

          posCheques.push({
            id: `pos_${pl.id}`,
            sourceType: 'pos_order',
            sourceTitle: parentOrder?.posReference || parentOrder?.appOrderId || `Order #${pl.orderId}`,
            customerId: custId,
            customerName: custName,
            amount: pl.amount || raw.amount || 0,
            paymentDate: pDate,
            chequeNumber: chequeNumber,
            chequeDate: chequeDate,
            chequeImage: chequeImage,
            status: pl.paymentStatus || 'completed',
            isRealized,
          });
        }
      }

      // Combine & sort descending by paymentDate
      const combined = [...directCheques, ...posCheques].sort(
        (a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime()
      );

      setChequePayments(combined);
    } catch (err) {
      console.error('Error fetching local cheque payments:', err);
    }
  };

  const handleManualSync = async () => {
    if (!isOnline || isSyncing) return;
    setIsSyncing(true);
    try {
      await DirectPaymentService.fetchPaymentsFromServer();
      await fetchLocalChequePayments();
      Alert.alert('Sync Complete', 'Cheque payments refreshed from server');
    } catch (error) {
      console.error('Manual sync failed:', error);
      Alert.alert('Sync Failed', 'Failed to sync with server');
    } finally {
      setIsSyncing(false);
    }
  };

  // Filter payments by Customer
  const customerFilteredPayments = useMemo(() => {
    if (!selectedCustomer) {
      return chequePayments;
    }
    const targetId = selectedCustomer.id;
    const targetName = (selectedCustomer.name || '').toLowerCase().trim();

    return chequePayments.filter(p => {
      if (p.customerId && p.customerId === targetId) {
        return true;
      }
      if (targetName && p.customerName.toLowerCase().trim().includes(targetName)) {
        return true;
      }
      return false;
    });
  }, [chequePayments, selectedCustomer]);

  // Filter payments by Status Tab (Realized / Unrealized / All) & Search Query
  const finalFilteredPayments = useMemo(() => {
    let result = customerFilteredPayments;

    if (selectedTab === 'realized') {
      result = result.filter(p => p.isRealized);
    } else if (selectedTab === 'unrealized') {
      result = result.filter(p => !p.isRealized);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(p => {
        const name = (p.customerName || '').toLowerCase();
        const ref = (p.sourceTitle || '').toLowerCase();
        const chkNo = (p.chequeNumber || '').toLowerCase();
        return name.includes(q) || ref.includes(q) || chkNo.includes(q);
      });
    }

    return result;
  }, [customerFilteredPayments, selectedTab, searchQuery]);

  // Tab counts & amounts for selected customer
  const realizedCount = useMemo(
    () => customerFilteredPayments.filter(p => p.isRealized).length,
    [customerFilteredPayments]
  );
  const realizedAmount = useMemo(
    () => customerFilteredPayments.filter(p => p.isRealized).reduce((sum, p) => sum + p.amount, 0),
    [customerFilteredPayments]
  );

  const unrealizedCount = useMemo(
    () => customerFilteredPayments.filter(p => !p.isRealized).length,
    [customerFilteredPayments]
  );
  const unrealizedAmount = useMemo(
    () => customerFilteredPayments.filter(p => !p.isRealized).reduce((sum, p) => sum + p.amount, 0),
    [customerFilteredPayments]
  );

  const totalAmount = useMemo(
    () => customerFilteredPayments.reduce((sum, p) => sum + p.amount, 0),
    [customerFilteredPayments]
  );

  const getImageSource = (imgStr?: string | null) => {
    if (!imgStr) return null;
    if (imgStr.startsWith('data:') || imgStr.startsWith('http') || imgStr.startsWith('file:')) {
      return { uri: imgStr };
    }
    return { uri: `data:image/jpeg;base64,${imgStr}` };
  };

  const renderPaymentItem = ({ item }: { item: UnifiedChequePayment }) => {
    const isDirect = item.sourceType === 'direct';
    const imageSrc = getImageSource(item.chequeImage);

    const formattedPaymentDate = item.paymentDate
      ? format(new Date(item.paymentDate), 'yyyy-MM-dd')
      : 'N/A';

    let formattedChequeDate = item.chequeDate || 'N/A';
    const parsedCDate = parseChequeDate(item.chequeDate);
    if (parsedCDate) {
      formattedChequeDate = format(parsedCDate, 'yyyy-MM-dd');
    }

    return (
      <View style={styles.paymentCard}>
        <View style={styles.cardMain}>
          <View style={styles.cardHeader}>
            <View style={[styles.typeBadge, isDirect ? styles.directBadge : styles.posBadge]}>
              <Text style={[styles.typeBadgeText, isDirect ? styles.directBadgeText : styles.posBadgeText]}>
                {isDirect ? 'Direct Payment' : 'POS Order'}
              </Text>
            </View>

            <View style={[styles.statusBadge, item.isRealized ? styles.realizedBadge : styles.unrealizedBadge]}>
              <Text style={[styles.statusBadgeText, item.isRealized ? styles.realizedBadgeText : styles.unrealizedBadgeText]}>
                {item.isRealized ? '✓ Realized' : '⏳ Unrealized (PDC)'}
              </Text>
            </View>
          </View>

          <Text style={styles.sourceTitle}>{item.sourceTitle}</Text>
          <Text style={styles.customerName} numberOfLines={1}>{item.customerName}</Text>

          <View style={styles.detailsRow}>
            {item.chequeNumber ? (
              <Text style={styles.detailText}>Check #: <Text style={styles.boldText}>{item.chequeNumber}</Text></Text>
            ) : null}
            <Text style={styles.detailText}>Payment Date: <Text style={styles.boldText}>{formattedPaymentDate}</Text></Text>
            <Text style={styles.detailText}>Check Date: <Text style={styles.boldText}>{formattedChequeDate}</Text></Text>
          </View>

          <View style={styles.footerRow}>
            <Text style={styles.amountText}>LKR {item.amount.toFixed(2)}</Text>
          </View>
        </View>

        {imageSrc ? (
          <TouchableOpacity
            style={styles.imageThumbnailContainer}
            onPress={() => setPreviewImage(imageSrc.uri)}
          >
            <Image source={imageSrc} style={styles.imageThumbnail} />
            <View style={styles.zoomIconOverlay}>
              <Text style={styles.zoomIconText}>🔍</Text>
            </View>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#7E4A75" />

      {/* Screen Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <ArrowLeftIcon width={24} height={24} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Cheque Payments</Text>
        <TouchableOpacity
          style={[styles.headerSyncButton, !isOnline && styles.disabledButton]}
          onPress={handleManualSync}
          disabled={!isOnline || isSyncing}
        >
          {isSyncing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <RefreshIcon width={20} height={20} color="#fff" />
          )}
        </TouchableOpacity>
      </View>

      {/* Customer Selector Section */}
      <View style={styles.customerSection}>
        <Text style={styles.sectionLabel}>Select Customer</Text>
        <View style={styles.customerSelectorRow}>
          <TouchableOpacity
            style={styles.customerSelector}
            onPress={() => setShowCustomerModal(true)}
          >
            <UserIcon width={20} height={20} color="#7E4A75" />
            <Text style={[styles.customerSelectorText, !selectedCustomer && styles.placeholderText]} numberOfLines={1}>
              {selectedCustomer ? selectedCustomer.name : 'All Customers (Select to filter)'}
            </Text>
            <ChevronDownIcon width={16} height={16} color="#6B7280" />
          </TouchableOpacity>

          {selectedCustomer && (
            <TouchableOpacity
              style={styles.clearCustomerButton}
              onPress={() => setSelectedCustomer(null)}
            >
              <Text style={styles.clearCustomerText}>Clear</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Summary Banner */}
      <View style={styles.summaryBanner}>
        <View style={styles.summaryStat}>
          <Text style={styles.statLabel}>Realized Total</Text>
          <Text style={styles.statValueGreen}>LKR {realizedAmount.toFixed(2)}</Text>
          <Text style={styles.statSubText}>{realizedCount} Cheques</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.summaryStat}>
          <Text style={styles.statLabel}>Unrealized (PDC)</Text>
          <Text style={styles.statValueOrange}>LKR {unrealizedAmount.toFixed(2)}</Text>
          <Text style={styles.statSubText}>{unrealizedCount} Cheques</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.summaryStat}>
          <Text style={styles.statLabel}>Total Cheques</Text>
          <Text style={styles.statValue}>LKR {totalAmount.toFixed(2)}</Text>
          <Text style={styles.statSubText}>{customerFilteredPayments.length} Cheques</Text>
        </View>
      </View>

      {/* Status Filter Tabs */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabButton, selectedTab === 'all' && styles.activeTabButton]}
          onPress={() => setSelectedTab('all')}
        >
          <Text style={[styles.tabText, selectedTab === 'all' && styles.activeTabText]}>
            All ({customerFilteredPayments.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, selectedTab === 'realized' && styles.activeTabButton]}
          onPress={() => setSelectedTab('realized')}
        >
          <Text style={[styles.tabText, selectedTab === 'realized' && styles.activeTabText]}>
            Realized ({realizedCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, selectedTab === 'unrealized' && styles.activeTabButton]}
          onPress={() => setSelectedTab('unrealized')}
        >
          <Text style={[styles.tabText, selectedTab === 'unrealized' && styles.activeTabText]}>
            Unrealized ({unrealizedCount})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Search Input Box */}
      <View style={styles.searchContainer}>
        <SearchIcon width={18} height={18} color="#6B7280" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by customer, check #, or reference..."
          placeholderTextColor="#9CA3AF"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Text style={{ color: '#9CA3AF', fontSize: 16 }}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Content List */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#7E4A75" />
          <Text style={styles.loadingText}>Loading cheque payments...</Text>
        </View>
      ) : (
        <FlatList
          data={finalFilteredPayments}
          keyExtractor={item => item.id}
          renderItem={renderPaymentItem}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>💳</Text>
              <Text style={styles.emptyTitle}>No Cheque Payments Found</Text>
              <Text style={styles.emptySubtitle}>
                {searchQuery
                  ? 'No cheques matching your search query'
                  : selectedCustomer
                    ? `No ${selectedTab !== 'all' ? selectedTab : ''} cheques found for ${selectedCustomer.name}`
                    : 'No cheque payments recorded yet.'}
              </Text>
            </View>
          }
        />
      )}

      {/* Customer Selector Modal */}
      <CustomerListModal
        visible={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelectCustomer={(cust) => {
          setSelectedCustomer(cust);
          setShowCustomerModal(false);
        }}
        skipUnpaidOrderCheck={true}
        skipLocationCheck={true}
      />

      {/* Image Full-Screen Zoom Preview Modal */}
      {previewImage && (
        <Modal
          visible={!!previewImage}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setPreviewImage(null)}
        >
          <View style={styles.imagePreviewOverlay}>
            <TouchableOpacity
              style={styles.imagePreviewClose}
              onPress={() => setPreviewImage(null)}
            >
              <Text style={styles.imagePreviewCloseText}>✕ Close</Text>
            </TouchableOpacity>
            <Image
              source={{ uri: previewImage }}
              style={styles.fullImagePreview}
              resizeMode="contain"
            />
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F4FA',
  },
  header: {
    backgroundColor: '#7E4A75',
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    padding: 6,
    marginRight: 10,
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  headerSyncButton: {
    padding: 6,
  },
  disabledButton: {
    opacity: 0.5,
  },
  customerSection: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 6,
  },
  customerSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customerSelector: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF9FB',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    gap: 8,
  },
  customerSelectorText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  placeholderText: {
    color: '#9CA3AF',
    fontWeight: '400',
  },
  clearCustomerButton: {
    backgroundColor: '#F3EEF2',
    paddingHorizontal: 12,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  clearCustomerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#7E4A75',
  },
  summaryBanner: {
    flexDirection: 'row',
    backgroundColor: '#7E4A75',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 10,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  summaryStat: {
    alignItems: 'center',
    flex: 1,
  },
  statLabel: {
    fontSize: 11,
    color: '#E8D4E1',
    fontWeight: '500',
    marginBottom: 2,
  },
  statValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  statValueGreen: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#A3E635',
  },
  statValueOrange: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#FDE047',
  },
  statSubText: {
    fontSize: 10,
    color: '#E8D4E1',
    marginTop: 1,
  },
  statDivider: {
    width: 1,
    height: 32,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  tabContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 10,
    backgroundColor: '#E3DCE1',
    borderRadius: 12,
    padding: 3,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 10,
  },
  activeTabButton: {
    backgroundColor: '#ffffff',
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  activeTabText: {
    color: '#7E4A75',
    fontWeight: '700',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#2F2F2F',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 8,
  },
  paymentCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
  },
  cardMain: {
    flex: 1,
    marginRight: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  directBadge: {
    backgroundColor: '#E3F2FD',
  },
  posBadge: {
    backgroundColor: '#F3E5F5',
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  directBadgeText: {
    color: '#1976D2',
  },
  posBadgeText: {
    color: '#7B1FA2',
  },
  statusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  realizedBadge: {
    backgroundColor: '#DCFCE7',
  },
  unrealizedBadge: {
    backgroundColor: '#FEF3C7',
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  realizedBadgeText: {
    color: '#166534',
  },
  unrealizedBadgeText: {
    color: '#92400E',
  },
  sourceTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 2,
  },
  customerName: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  detailsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 4,
  },
  detailText: {
    fontSize: 12,
    color: '#495057',
  },
  boldText: {
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  dateText: {
    fontSize: 11,
    color: '#6B7280',
  },
  amountText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#C0394A',
  },
  imageThumbnailContainer: {
    position: 'relative',
    width: 64,
    height: 64,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    backgroundColor: '#FAF9FB',
  },
  imageThumbnail: {
    width: '100%',
    height: '100%',
  },
  zoomIconOverlay: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 8,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  zoomIconText: {
    fontSize: 10,
  },
  loadingContainer: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6B7280',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 50,
    paddingHorizontal: 20,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
  },
  imagePreviewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  imagePreviewClose: {
    position: 'absolute',
    top: 40,
    right: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    zIndex: 10,
  },
  imagePreviewCloseText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  fullImagePreview: {
    width: '95%',
    height: '80%',
    borderRadius: 12,
  },
});

export default ChequePaymentsScreen;

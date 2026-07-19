import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  Alert,
  SafeAreaView,
  Image,
  Dimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import CustomerPayment from '../database/models/CustomerPayment';
import PaymentLine from '../database/models/PaymentLine';
import Order from '../database/models/Order';
import CustomerService from '../services/CustomerService';
import DirectPaymentService from '../services/DirectPaymentService';
import NetInfo from '@react-native-community/netinfo';
import { SearchIcon, RefreshIcon, UserIcon, CalendarIcon } from './common/SvgIcons';
import { format } from 'date-fns';

export interface UnifiedChequePayment {
  id: string;
  sourceType: 'direct' | 'pos_order';
  sourceTitle: string;
  customerName: string;
  amount: number;
  paymentDate: Date;
  chequeNumber?: string | null;
  chequeDate?: string | null;
  chequeImage?: string | null;
  status?: string;
}

interface ChequePaymentsModalProps {
  visible: boolean;
  onClose: () => void;
}

export const ChequePaymentsModal: React.FC<ChequePaymentsModalProps> = ({
  visible,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [chequePayments, setChequePayments] = useState<UnifiedChequePayment[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTab, setSelectedTab] = useState<'all' | 'direct' | 'pos'>('all');
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsOnline(state.isConnected ?? false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (visible) {
      setSearchQuery('');
      loadAndRefreshChequePayments();
    }
  }, [visible]);

  const loadAndRefreshChequePayments = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch local DB cheque payments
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

  const fetchLocalChequePayments = async () => {
    try {
      // A. Load Direct Payments (customer_payments)
      const customerPaymentsColl = database.get<CustomerPayment>('customer_payments');
      const allCustomerPayments = await customerPaymentsColl.query().fetch();

      const directCheques: UnifiedChequePayment[] = allCustomerPayments
        .filter(cp => {
          const pmName = (cp.paymentMethodName || '').toLowerCase();
          const isChequeMethod = pmName.includes('cheque') || pmName.includes('check');
          const hasChequeInfo = !!(cp.checkNo || cp.checkDate || cp.checkImage);
          return isChequeMethod || hasChequeInfo;
        })
        .map(cp => ({
          id: `direct_${cp.id}`,
          sourceType: 'direct',
          sourceTitle: cp.reference || cp.appPaymentId || 'Direct Payment',
          customerName: cp.customerName || 'Customer Payment',
          amount: cp.amount || 0,
          paymentDate: cp.paymentDate ? new Date(cp.paymentDate) : cp.createdAt || new Date(),
          chequeNumber: cp.checkNo || null,
          chequeDate: cp.checkDate || null,
          chequeImage: cp.checkImage || null,
          status: cp.status || (cp.isSynced ? 'synced' : 'pending'),
        }));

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
        const pmName = (pl.paymentMethodName || pl.paymentMethodType || '').toLowerCase();
        const isChequeMethod = pmName.includes('cheque') || pmName.includes('check');
        const hasChequeInfo = !!(pl.chequeNumber || pl.chequeDate || pl.chequeImage);

        if (isChequeMethod || hasChequeInfo) {
          const parentOrder = orderMap.get(pl.orderId);
          let custName = 'Walk-in Customer';
          if (parentOrder && parentOrder.partnerId && customerMap.has(parentOrder.partnerId)) {
            custName = customerMap.get(parentOrder.partnerId)!;
          }

          posCheques.push({
            id: `pos_${pl.id}`,
            sourceType: 'pos_order',
            sourceTitle: parentOrder?.posReference || parentOrder?.appOrderId || `Order #${pl.orderId}`,
            customerName: custName,
            amount: pl.amount || 0,
            paymentDate: pl.paymentDate ? new Date(pl.paymentDate) : parentOrder?.dateOrder || new Date(),
            chequeNumber: pl.chequeNumber || null,
            chequeDate: pl.chequeDate || null,
            chequeImage: pl.chequeImage || null,
            status: pl.paymentStatus || 'completed',
          });
        }
      }

      // Combine & sort descending by date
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

  // Filtered payments by tab & search query
  const filteredPayments = useMemo(() => {
    let result = chequePayments;

    if (selectedTab === 'direct') {
      result = result.filter(p => p.sourceType === 'direct');
    } else if (selectedTab === 'pos') {
      result = result.filter(p => p.sourceType === 'pos_order');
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
  }, [chequePayments, selectedTab, searchQuery]);

  // Metrics
  const totalAmount = useMemo(() => {
    return filteredPayments.reduce((sum, p) => sum + p.amount, 0);
  }, [filteredPayments]);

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
    const formattedPaymentDate = format(new Date(item.paymentDate), 'MMM dd, yyyy');

    return (
      <View style={styles.paymentCard}>
        <View style={styles.cardMain}>
          <View style={styles.cardHeader}>
            <View style={[styles.typeBadge, isDirect ? styles.directBadge : styles.posBadge]}>
              <Text style={[styles.typeBadgeText, isDirect ? styles.directBadgeText : styles.posBadgeText]}>
                {isDirect ? 'Direct Payment' : 'POS Order'}
              </Text>
            </View>
            <Text style={styles.sourceTitle}>{item.sourceTitle}</Text>
          </View>

          <Text style={styles.customerName} numberOfLines={1}>{item.customerName}</Text>

          <View style={styles.detailsRow}>
            {item.chequeNumber ? (
              <Text style={styles.detailText}>Check #: <Text style={styles.boldText}>{item.chequeNumber}</Text></Text>
            ) : null}
            {item.chequeDate ? (
              <Text style={styles.detailText}>Check Date: <Text style={styles.boldText}>{item.chequeDate}</Text></Text>
            ) : null}
          </View>

          <View style={styles.footerRow}>
            <Text style={styles.dateText}>📅 {formattedPaymentDate}</Text>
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
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <SafeAreaView style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>Cheque Payments</Text>
              <Text style={styles.headerSubtitle}>POS Orders & Direct Payments</Text>
            </View>
            <View style={styles.headerActions}>
              <TouchableOpacity
                style={[styles.syncButton, !isOnline && styles.disabledButton]}
                onPress={handleManualSync}
                disabled={!isOnline || isSyncing}
              >
                {isSyncing ? (
                  <ActivityIndicator size="small" color="#875A7B" />
                ) : (
                  <RefreshIcon width={18} height={18} color={isOnline ? '#875A7B' : '#A0A0A0'} />
                )}
              </TouchableOpacity>
              <TouchableOpacity style={styles.closeButton} onPress={onClose}>
                <Text style={styles.closeButtonText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Banner */}
          <View style={styles.summaryBanner}>
            <View style={styles.summaryStat}>
              <Text style={styles.statLabel}>Total Cheque Amount</Text>
              <Text style={styles.statValue}>LKR {totalAmount.toFixed(2)}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.summaryStat}>
              <Text style={styles.statLabel}>Total Cheques</Text>
              <Text style={styles.statValue}>{filteredPayments.length}</Text>
            </View>
          </View>

          {/* Filter Tabs */}
          <View style={styles.tabContainer}>
            <TouchableOpacity
              style={[styles.tabButton, selectedTab === 'all' && styles.activeTabButton]}
              onPress={() => setSelectedTab('all')}
            >
              <Text style={[styles.tabText, selectedTab === 'all' && styles.activeTabText]}>
                All ({chequePayments.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabButton, selectedTab === 'direct' && styles.activeTabButton]}
              onPress={() => setSelectedTab('direct')}
            >
              <Text style={[styles.tabText, selectedTab === 'direct' && styles.activeTabText]}>
                Direct ({chequePayments.filter(p => p.sourceType === 'direct').length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabButton, selectedTab === 'pos' && styles.activeTabButton]}
              onPress={() => setSelectedTab('pos')}
            >
              <Text style={[styles.tabText, selectedTab === 'pos' && styles.activeTabText]}>
                POS Orders ({chequePayments.filter(p => p.sourceType === 'pos_order').length})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Search Box */}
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

          {/* Content */}
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#875A7B" />
              <Text style={styles.loadingText}>Loading cheque payments...</Text>
            </View>
          ) : (
            <FlatList
              data={filteredPayments}
              keyExtractor={item => item.id}
              renderItem={renderPaymentItem}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyIcon}>💳</Text>
                  <Text style={styles.emptyTitle}>No Cheque Payments Found</Text>
                  <Text style={styles.emptySubtitle}>
                    {searchQuery
                      ? 'No cheque payments matching your search query'
                      : 'No cheque payments recorded yet.'}
                  </Text>
                </View>
              }
            />
          )}
        </SafeAreaView>
      </View>

      {/* Image Full-Screen Preview Modal */}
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
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#F7F5F8',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    minHeight: '60%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  syncButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FAF9FB',
    borderWidth: 1,
    borderColor: '#875A7B',
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabledButton: {
    opacity: 0.5,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F3EEF2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButtonText: {
    fontSize: 18,
    color: '#6B7280',
    fontWeight: '600',
  },
  summaryBanner: {
    flexDirection: 'row',
    backgroundColor: '#875A7B',
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 10,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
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
    fontSize: 17,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  tabContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 8,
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
    backgroundColor: '#fff',
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  activeTabText: {
    color: '#875A7B',
    fontWeight: '700',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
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
    backgroundColor: '#fff',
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
    gap: 8,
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
  sourceTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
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

export default ChequePaymentsModal;

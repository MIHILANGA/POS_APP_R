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
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CustomerService, { Customer } from '../services/CustomerService';
import NetInfo from '@react-native-community/netinfo';
import { SearchIcon, RefreshIcon, UserIcon } from './common/SvgIcons';

interface CustomerOutstandingModalProps {
  visible: boolean;
  onClose: () => void;
}

export const CustomerOutstandingModal: React.FC<CustomerOutstandingModalProps> = ({
  visible,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsOnline(state.isConnected ?? false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (visible) {
      setSearchQuery('');
      loadAndRefreshOutstandingCustomers();
    }
  }, [visible]);

  const loadAndRefreshOutstandingCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const storedRouteId = await AsyncStorage.getItem('session_route_id');
      const routeId = storedRouteId ? parseInt(storedRouteId, 10) : null;
      setSessionRouteId(routeId);

      // 1. Load local data immediately for instant display
      const { customers: localCustomers } = await CustomerService.loadLocalData();
      setCustomers(localCustomers || []);
      setLoading(false);

      // 2. Auto sync with server if online to fetch latest fresh balances
      const netState = await NetInfo.fetch();
      if (netState.isConnected) {
        setIsSyncing(true);
        try {
          const { customers: serverCustomers } = await CustomerService.syncWithServer(routeId || undefined);
          if (serverCustomers && serverCustomers.length > 0) {
            setCustomers(serverCustomers);
          }
        } catch (syncError) {
          console.warn('⚠️ Auto-refresh customer balances failed:', syncError);
        } finally {
          setIsSyncing(false);
        }
      }
    } catch (error) {
      console.error('Error loading outstanding customers:', error);
      Alert.alert('Error', 'Failed to load outstanding customer list');
      setLoading(false);
    }
  }, []);

  const handleSync = useCallback(async () => {
    if (!isOnline || isSyncing) { return; }
    setIsSyncing(true);
    try {
      const { customers: serverCustomers } = await CustomerService.syncWithServer(sessionRouteId || undefined);
      setCustomers(serverCustomers || []);
      Alert.alert('Sync Complete', 'Customer balances updated successfully');
    } catch (error) {
      console.error('Error syncing customer balances:', error);
      Alert.alert('Sync Failed', 'Failed to sync with server');
    } finally {
      setIsSyncing(false);
    }
  }, [isOnline, isSyncing, sessionRouteId]);

  // Filter customers by route and outstanding balance
  const routeOutstandingCustomers = useMemo(() => {
    return customers.filter(customer => {
      // 1. Route filter
      if (sessionRouteId) {
        const customerRouteId = Array.isArray(customer.route_id)
          ? customer.route_id[0]
          : customer.route_id;
        if (customerRouteId !== sessionRouteId) {
          return false;
        }
      }

      // 2. Outstanding filter
      const due = customer.total_due || customer.credit || 0;
      const unpaidCount = customer.unpaid_invoices_count || 0;
      return due > 0 || unpaidCount > 0;
    });
  }, [customers, sessionRouteId]);

  // Search filter
  const filteredCustomers = useMemo(() => {
    if (!searchQuery.trim()) {
      return routeOutstandingCustomers;
    }
    const q = searchQuery.toLowerCase().trim();
    return routeOutstandingCustomers.filter(c => {
      const name = (c.name || '').toLowerCase();
      const code = (c.customer_code || c.address_code || '').toLowerCase();
      const phone = (c.phone || c.mobile || '').toLowerCase();
      const route = (c.route_name || '').toLowerCase();
      return name.includes(q) || code.includes(q) || phone.includes(q) || route.includes(q);
    });
  }, [routeOutstandingCustomers, searchQuery]);

  // Summary Metrics
  const totalOutstanding = useMemo(() => {
    return routeOutstandingCustomers.reduce((sum, c) => sum + (c.total_due || c.credit || 0), 0);
  }, [routeOutstandingCustomers]);

  const routeName = useMemo(() => {
    const firstWithRoute = routeOutstandingCustomers.find(c => c.route_name);
    if (firstWithRoute?.route_name) {
      return firstWithRoute.route_name;
    }
    if (sessionRouteId) {
      return `Route #${sessionRouteId}`;
    }
    return 'All Routes';
  }, [routeOutstandingCustomers, sessionRouteId]);

  const renderCustomerItem = ({ item }: { item: Customer }) => {
    const dueAmount = item.total_due || item.credit || 0;
    const unpaidCount = item.unpaid_invoices_count || 0;

    return (
      <View style={styles.customerCard}>
        <View style={styles.customerInfo}>
          <Text style={styles.customerName} numberOfLines={1}>{item.name}</Text>
          {item.customer_code ? (
            <Text style={styles.customerCode}>Code: {item.customer_code}</Text>
          ) : null}
        </View>
        <View style={styles.dueContainer}>
          <Text style={styles.dueAmount}>LKR {dueAmount.toFixed(2)}</Text>
          {unpaidCount > 0 && (
            <Text style={styles.unpaidCountText}>({unpaidCount} unpaid)</Text>
          )}
        </View>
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
            <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
              <Text style={styles.headerTitle} numberOfLines={1}>Customer Outstandings</Text>
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                Route: <Text style={styles.routeHighlight}>{routeName}</Text>
              </Text>
            </View>
            <View style={styles.headerActions}>
              <TouchableOpacity
                style={[styles.syncButton, !isOnline && styles.disabledButton]}
                onPress={handleSync}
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

          {/* Route Summary Banner */}
          <View style={styles.summaryBanner}>
            <View style={styles.summaryStat}>
              <Text style={styles.statLabel}>Total Route Outstanding</Text>
              <Text style={styles.statValue}>LKR {totalOutstanding.toFixed(2)}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.summaryStat}>
              <Text style={styles.statLabel}>Due Customers</Text>
              <Text style={styles.statValue}>{routeOutstandingCustomers.length}</Text>
            </View>
          </View>

          {/* Search Box */}
          <View style={styles.searchContainer}>
            <SearchIcon width={18} height={18} color="#6B7280" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by customer name, code, phone..."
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
              <Text style={styles.loadingText}>Loading route outstanding customers...</Text>
            </View>
          ) : (
            <FlatList
              data={filteredCustomers}
              keyExtractor={item => item.id.toString()}
              renderItem={renderCustomerItem}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyIcon}>🎉</Text>
                  <Text style={styles.emptyTitle}>No Outstanding Balances</Text>
                  <Text style={styles.emptySubtitle}>
                    {searchQuery
                      ? 'No customers matching your search query'
                      : `All customers in ${routeName} have cleared their balances!`}
                  </Text>
                </View>
              }
            />
          )}
        </SafeAreaView>
      </View>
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
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },
  routeHighlight: {
    fontWeight: '700',
    color: '#2F2F2F',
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
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  summaryStat: {
    alignItems: 'center',
    flex: 1,
  },
  statLabel: {
    fontSize: 12,
    color: '#E8D4E1',
    fontWeight: '500',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 14,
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
    paddingBottom: 20,
    gap: 6,
  },
  customerCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 1,
  },
  customerInfo: {
    flex: 1,
    marginRight: 10,
  },
  customerName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  customerCode: {
    fontSize: 11,
    fontWeight: '500',
    color: '#875A7B',
    marginTop: 1,
  },
  dueContainer: {
    alignItems: 'flex-end',
  },
  dueAmount: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#C0394A',
  },
  unpaidCountText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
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
});

export default CustomerOutstandingModal;

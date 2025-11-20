import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  DeviceEventEmitter,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CreateCustomerModal from './CreateCustomerModal';
import CustomerService, { Customer } from '../services/CustomerService';
import { OdooSyncService } from '../services/SyncService';
import NetInfo from '@react-native-community/netinfo';
import { UserIcon, SearchIcon, ArrowLeftIcon } from './common/SvgIcons';

interface CustomerListModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer) => void;
  isDirectPayment?: boolean; // Flag to indicate if this is for direct payment (no blocking)
  refreshKey?: number; // Optional key to force refresh when changed
}
const CustomerListModal = ({ visible, onClose, onSelectCustomer, isDirectPayment = false, refreshKey }: CustomerListModalProps) => {
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [pendingCustomers, setPendingCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);
  const [unpaidOrdersCounts, setUnpaidOrdersCounts] = useState<Record<number, number>>({});
  
  // ⚡ Performance refs
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const dataLoadedRef = useRef(false);
  const lastFilterTimeRef = useRef(0);
  const customerSearchIndexRef = useRef<Map<number, string>>(new Map());

  // ⚡ ULTRA-FAST session route loading with caching
  useEffect(() => {
    if (visible && !dataLoadedRef.current) {
      const loadSessionRoute = async () => {
        try {
          const routeId = await AsyncStorage.getItem('session_route_id');
          setSessionRouteId(routeId ? parseInt(routeId, 10) : null);
        } catch (error) {
          console.error('Error loading session route:', error);
        }
      };
      loadSessionRoute();
    }
  }, [visible]);

  // ⚡ OPTIMIZED data loading - refresh on every modal open for real-time updates
  useEffect(() => {
    if (visible) {
      // Always reload data when modal becomes visible to show real-time updates
      // This ensures customer outstanding balances are updated after payments
      loadData();
      dataLoadedRef.current = true;
    }
  }, [visible, refreshKey, loadData]); // Add refreshKey and loadData to trigger reload when outstanding changes

  // 🔍 Manual search handler - triggered by button click
  const handleSearch = useCallback(() => {
    setSearchQuery(searchInput.trim());
  }, [searchInput]);

  // 🔄 Clear search handler
  const handleClearSearch = useCallback(() => {
    setSearchInput('');
    setSearchQuery('');
  }, []);

  // ⚡ ENHANCED sync function with connection stability checks
  const syncWithServer = useCallback(async () => {
    if (!isOnline || loading) {
      return;
    }

    // 🛡️ Connection stability check before sync
    const connectionState = await NetInfo.fetch();
    if (!connectionState.isConnected || !connectionState.isInternetReachable) {
      console.log('❌ Connection not stable enough for sync');
      return;
    }

    setLoading(true);
    try {
      console.log('🔄 Starting server sync with connection stability checks...');
      
      // 🔄 CRITICAL FIX: Integrate synced customers before refreshing to prevent data loss
      console.log('🔄 Integrating synced customers before refresh...');
      await OdooSyncService.integrateSyncedCustomersPublic();
      
      // 🛡️ Add timeout and retry logic for better reliability
      const syncWithTimeout = async (timeoutMs: number = 60000) => { // Increased to 60 seconds
        return Promise.race([
          CustomerService.syncWithServer(),
          new Promise<never>((_, reject) => 
            setTimeout(() => reject(new Error('Sync timeout')), timeoutMs)
          )
        ]);
      };

      // 🔄 Retry logic for better resilience
      const maxRetries = 3;
      let lastError: any;
      
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          console.log(`🔄 Customer sync attempt ${attempt}/${maxRetries}...`);
          const syncResult = await syncWithTimeout();
          const { customers: serverCustomers, pendingCustomers: serverPending } = syncResult;
          
          // 🛡️ Verify we got valid data before updating state
          if (!Array.isArray(serverCustomers)) {
            throw new Error('Invalid customer data received from server');
          }
          
          // ⚡ Batch state updates with validation
          React.startTransition(() => {
            setCustomers(serverCustomers);
            setPendingCustomers(serverPending.map((p: any) => ({
              ...p,
              id: parseInt(p.tempId.replace('temp_', ''), 10),
            })));
          });

          const lastSync = await CustomerService.getLastSyncTimestamp();
          setLastSyncTime(lastSync);
          
          console.log(`✅ Customer refresh completed: ${serverCustomers.length} customers, ${serverPending.length} pending`);
          return; // Success - exit retry loop
          
        } catch (error) {
          lastError = error;
          console.warn(`⚠️ Sync attempt ${attempt} failed:`, error);
          
          if (attempt < maxRetries) {
            // Wait before retry with exponential backoff
            const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
            console.log(`⏳ Waiting ${delay}ms before retry...`);
            await new Promise(resolve => setTimeout(resolve, delay));
          }
        }
      }
      
      // If all retries failed, throw the last error
      throw lastError;
    } catch (error) {
      console.error('❌ Error syncing customers:', error);
      // Don't throw error to prevent UI crashes - just log it
    } finally {
      setLoading(false);
    }
  }, [isOnline, loading]);

  // ⚡ ENHANCED network monitoring with stability checks
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      const online = Boolean(state.isConnected && state.isInternetReachable);
      const wasOnline = isOnline;
      
      console.log('🌐 Network state changed:', {
        isConnected: state.isConnected,
        isInternetReachable: state.isInternetReachable,
        wasOnline,
        nowOnline: online,
        connectionType: state.type
      });

      if (online !== wasOnline) {
        setIsOnline(online);
        
        // Only sync when coming back online and connection is stable
        if (online && !wasOnline && !loading) {
          console.log('🔄 Connection restored, triggering sync...');
          // Small delay to ensure connection stability
          setTimeout(() => {
            if (!loading) { // Check again after delay
              syncWithServer();
            }
          }, 1000);
        }
      }
    });

    return () => unsubscribe();
  }, [isOnline, loading, syncWithServer]);  // ⚡ FAST data loading with error boundaries
  const loadData = useCallback(async () => {
    if (loading) return; // Prevent concurrent loads
    
    setLoading(true);
    try {
      // ⚡ Load local data first for instant display
      const { customers: localCustomers, pendingCustomers: localPending } = await CustomerService.initialize();

      // ⚡ OPTIMIZATION: Skip unpaid orders count calculation for faster loading
      // Orders count will be calculated only when selecting a customer (on-demand)
      // This dramatically improves loading speed from several seconds to instant

      // ⚡ Batch state updates for better performance
      React.startTransition(() => {
        setCustomers(localCustomers);
        setPendingCustomers(localPending.map(p => ({
          ...p,
          id: parseInt(p.tempId.replace('temp_', ''), 10),
        })));
      });

      // Get last sync time
      const lastSync = await CustomerService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);
    } catch (error) {
      console.error('Error loading customers:', error);
      Alert.alert('Error', 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [loading]);

  // 🚀 REAL-TIME: Listen for customer outstanding updates
  useEffect(() => {
    if (!visible) {
      return;
    }

    const subscription = DeviceEventEmitter.addListener(
      'customerOutstandingUpdated',
      (data: { customerId: number; newOutstanding: number; timestamp: number }) => {
        console.log('📡 CustomerListModal received customerOutstandingUpdated event:', data);
        
        // Immediately reload customer data to show updated outstanding
        loadData();
      },
    );

    return () => {
      subscription.remove();
    };
  }, [visible, loadData]);

  // ⚡ ENHANCED customer creation with connection stability and duplicate prevention
  const handleCustomerCreated = useCallback(async (newCustomer: Omit<Customer, 'id'>) => {
    console.log('🏗️ CustomerListModal - Starting customer creation process...');
    
    try {
      // 🛡️ Connection stability check for online creation
      const connectionState = await NetInfo.fetch();
      const isStableConnection = connectionState.isConnected && connectionState.isInternetReachable;
      
      console.log('🔍 Connection state:', {
        isConnected: connectionState.isConnected,
        isInternetReachable: connectionState.isInternetReachable,
        isStableConnection
      });

      // 🛡️ Pre-creation duplicate check for online mode
      if (isStableConnection) {
        console.log('🔍 Checking for existing customers with same name before creation...');
        const existingCustomer = customers.find(c => 
          c.name.toLowerCase().trim() === newCustomer.name.toLowerCase().trim()
        );
        
        if (existingCustomer) {
          console.log('⚠️ Customer with same name already exists:', existingCustomer);
          throw new Error(`A customer named "${newCustomer.name}" already exists. Please use a different name or select the existing customer.`);
        }
      }

      const createdCustomer = await CustomerService.createCustomer(newCustomer);
      
      if (createdCustomer) {
        console.log('✅ CustomerListModal - Customer created successfully:', {
          id: createdCustomer.id,
          name: createdCustomer.name,
          is_offline_created: createdCustomer.is_offline_created,
          sync_status: createdCustomer.sync_status,
        });
        
        // 🛡️ Verify this is actually a new customer, not an existing one returned by mistake
        const isDuplicateOfExisting = customers.some(existing => 
          existing.id === createdCustomer.id && existing.name === createdCustomer.name
        );
        
        if (isDuplicateOfExisting) {
          console.error('❌ CustomerListModal - Received existing customer instead of new one');
          throw new Error('The server returned an existing customer instead of creating a new one. This may be a duplicate name issue.');
        }
        
        // ⚡ Instant UI update - add to beginning of list
        setCustomers(prev => [createdCustomer, ...prev]);
        
        // ⚡ Auto-select the newly created customer
        onSelectCustomer(createdCustomer);
        
        // Close the create modal
        setShowCreateModal(false);
        
        console.log('✅ CustomerListModal - Customer selected and modal closed');

        // 🔄 If online creation, trigger a background refresh to ensure consistency
        if (isStableConnection && !createdCustomer.is_offline_created) {
          console.log('🔄 Triggering background refresh after online customer creation...');
          setTimeout(() => {
            syncWithServer();
          }, 2000); // Delay to allow server processing
        }
      } else {
        console.error('❌ CustomerListModal - Customer creation returned null');
        throw new Error('Customer creation failed - no customer returned');
      }
    } catch (error) {
      console.error('❌ CustomerListModal - Error in customer creation:', error);
      
      // Don't close the create modal on error, let user retry
      // setShowCreateModal(false); // Commented out to keep modal open
      
      // Re-throw error so CreateCustomerModal can handle it
      throw error;
    }
  }, [customers, onSelectCustomer, syncWithServer]);

  // ⚡ ULTRA-FAST customer selection with lazy order count validation
  const handleCustomerSelect = useCallback(async (customer: Customer) => {
    // ⚡ OPTIMIZATION: Calculate unpaid orders count only when selecting customer
    // This is much faster than calculating for all customers on load
    if (!isDirectPayment) {
      const unpaidCount = await CustomerService.getUnpaidOrdersCount(customer.id);
      const hasMaxOutstandingOrders = unpaidCount >= 2;

      // 🚫 Block customers with 2+ unpaid orders ONLY for new orders (not for direct payments)
      if (hasMaxOutstandingOrders) {
        Alert.alert(
          'Customer Blocked',
          `${customer.name} has ${unpaidCount} unpaid orders. Customer cannot place new orders until existing orders are paid.\n\nYou can still make direct payments for this customer.`,
          [{ text: 'OK' }]
        );
        return;
      }
    }

    onSelectCustomer(customer);
  }, [onSelectCustomer, isDirectPayment]);

  // 🚀 SUPER-OPTIMIZED filtering with aggressive caching and early exit strategies
  const filteredCustomers = useMemo(() => {
    const startTime = performance.now();
    
    // 🚀 OPTIMIZATION 1: Early exit for large datasets with no filters
    if (!searchQuery && !sessionRouteId) {
      const combined = [...customers, ...pendingCustomers];
      // Limit display to first 1000 customers if no filters to prevent UI lag
      return combined.length > 1000 ? combined.slice(0, 1000) : combined;
    }

    // 🚀 OPTIMIZATION 2: Pre-filter by route first (much smaller dataset)
    let baseCustomers = [...customers, ...pendingCustomers];
    if (sessionRouteId) {
      baseCustomers = baseCustomers.filter(customer => {
        const customerRouteId = Array.isArray(customer.route_id) ? customer.route_id[0] : customer.route_id;
        return customerRouteId === sessionRouteId;
      });
    }

    // 🚀 OPTIMIZATION 3: Early exit for route-only filter
    if (!searchQuery) {
      return baseCustomers;
    }

    // 🚀 OPTIMIZATION 4: Limit search to smaller subset for performance
    if (baseCustomers.length > 2000) {
      baseCustomers = baseCustomers.slice(0, 2000);
    }

    // 🚀 OPTIMIZATION 5: Build search index efficiently only for visible customers
    const query = searchQuery.toLowerCase().trim();
    const queryWords = query.split(' ').filter(word => word.length > 0);

    // 🚀 OPTIMIZATION 6: Use more efficient filtering algorithm
    const filtered = [];
    for (let i = 0; i < baseCustomers.length && filtered.length < 500; i++) {
      const customer = baseCustomers[i];
      
      // Build search text on demand (not pre-cached to save memory)
      const searchText = `${customer.name || ''} ${customer.route_name || ''} ${customer.phone || ''} ${customer.street || ''}`.toLowerCase();
      
      // Simple includes check for single word, all-word check for multiple
      const matches = queryWords.length === 1 
        ? searchText.includes(query)
        : queryWords.every(word => searchText.includes(word));
      
      if (matches) {
        filtered.push(customer);
      }
    }

    // ⚡ Performance monitoring
    const endTime = performance.now();
    const duration = endTime - startTime;
    if (duration > 100) { // Only warn if > 100ms
      console.warn(`Customer filtering took ${duration}ms for ${baseCustomers.length} customers -> ${filtered.length} results`);
    }

    return filtered;
  }, [customers.length, pendingCustomers.length, sessionRouteId, searchQuery]); // More stable dependencies

  // ⚡ Memoized customer count
  const customerCount = useMemo(() => filteredCustomers.length, [filteredCustomers.length]);

  // 📊 Load unpaid orders counts for visible customers (debounced)
  useEffect(() => {
    if (!visible || filteredCustomers.length === 0) {
      return;
    }

    const loadUnpaidCounts = async () => {
      // Only load for first 50 customers to avoid performance issues
      const customersToCheck = filteredCustomers.slice(0, 50);
      const counts: Record<number, number> = {};

      for (const customer of customersToCheck) {
        try {
          const count = await CustomerService.getUnpaidOrdersCount(customer.id);
          if (count > 0) {
            counts[customer.id] = count;
          }
        } catch (error) {
          console.error(`Error getting unpaid count for customer ${customer.id}:`, error);
        }
      }

      setUnpaidOrdersCounts(counts);
    };

    // Debounce the loading
    const timer = setTimeout(loadUnpaidCounts, 500);
    return () => clearTimeout(timer);
  }, [filteredCustomers, visible]);

  // ⚡ ULTRA-OPTIMIZED item renderer with React.memo equivalent
  const renderCustomerItem = useCallback(({ item }: { item: Customer }) => {
    const isPending = pendingCustomers.some(p => p.id === item.id);
    const isOfflineCreated = item.is_offline_created;
    const syncStatus = item.sync_status;
    const unpaidOrdersCount = unpaidOrdersCounts[item.id] || 0;
    
    // ⚡ Optimized address building
    const addressParts = [item.street, item.street2, item.city].filter(Boolean);
    const hasAddress = addressParts.length > 0;
    const address = hasAddress ? addressParts.join(', ') : null;

    return (
      <TouchableOpacity
        style={[
          styles.customerItem,
          isPending && styles.pendingCustomerItem,
          isOfflineCreated && syncStatus === 'pending' && styles.offlineCustomerItem,
        ]}
        onPress={() => handleCustomerSelect(item)}
        activeOpacity={0.7}
      >
        <View style={styles.customerHeader}>
          <Text style={styles.customerName}>{item.name}</Text>
          <View style={styles.badgeContainer}>
            {unpaidOrdersCount > 0 && (
              <View style={[styles.unpaidOrdersBadge, unpaidOrdersCount >= 2 && styles.unpaidOrdersBlockedBadge]}>
                <Text style={styles.unpaidOrdersText}>{unpaidOrdersCount} Unpaid</Text>
              </View>
            )}
            {isPending && (
              <View style={styles.pendingBadge}>
                <Text style={styles.pendingText}>Pending</Text>
              </View>
            )}
            {isOfflineCreated && syncStatus === 'pending' && (
              <View style={styles.offlineBadge}>
                <Text style={styles.offlineText}>Offline</Text>
              </View>
            )}
            {isOfflineCreated && syncStatus === 'syncing' && (
              <View style={styles.syncingBadge}>
                <Text style={styles.syncingText}>Syncing</Text>
              </View>
            )}
            {isOfflineCreated && syncStatus === 'error' && (
              <View style={styles.errorBadge}>
                <Text style={styles.errorText}>Sync Error</Text>
              </View>
            )}
          </View>
        </View>
        {address && (
          <Text style={styles.customerAddress}>{address}</Text>
        )}
        {item.route_name && (
          <View style={styles.routeContainer}>
            <Text style={styles.routeLabel}>Route:</Text>
            <Text style={styles.routeName}>{item.route_name}</Text>
          </View>
        )}
        {item.allowed_assortment_name && (
          <View style={styles.assortmentContainer}>
            <Text style={styles.assortmentLabel}>Assortment:</Text>
            <Text style={styles.assortmentName}>{item.allowed_assortment_name}</Text>
          </View>
        )}
        {item.pricelist_name && (
          <View style={styles.pricelistContainer}>
            <Text style={styles.pricelistLabel}>Pricelist:</Text>
            <Text style={styles.pricelistName}>{item.pricelist_name}</Text>
          </View>
        )}
        {(item.total_due || 0) > 0 && (
          <View style={styles.outstandingContainer}>
            <Text style={styles.outstandingLabel}>Outstanding:</Text>
            <Text style={styles.outstandingAmount}>LKR {item.total_due?.toFixed(2)}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  }, [pendingCustomers, handleCustomerSelect, unpaidOrdersCounts]);

  // ⚡ OPTIMIZED key extractor
  const keyExtractor = useCallback((item: Customer) => `customer_${item.id}`, []);

  // ⚡ OPTIMIZED modal close with cleanup
  const handleClose = useCallback(() => {
    // ⚡ Cleanup timeouts
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    
    // ⚡ Reset data loaded flag for next time
    dataLoadedRef.current = false;
    
    onClose();
  }, [onClose]);

  // ⚡ Cleanup search index when customers change
  useEffect(() => {
    // Clear search index when customer data changes to rebuild it
    customerSearchIndexRef.current.clear();
  }, [customers.length, pendingCustomers.length]);

  // ⚡ Cleanup on unmount
  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, []);

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="none"
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.header}>
            <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
              <ArrowLeftIcon width={24} height={24} color="#000" />
            </TouchableOpacity>
            <View style={styles.headerTitleContainer}>
              <View style={styles.iconContainer}>
                <UserIcon width={24} height={24} color="#875A7B" />
              </View>
              <View>
                <Text style={styles.title}>Customers ({customerCount})</Text>
                <View style={styles.connectionStatus}>
                  <View style={[
                    styles.connectionDot,
                    { backgroundColor: isOnline ? '#28a745' : '#dc3545' }
                  ]} />
                  <Text style={styles.connectionText}>
                    {isOnline ? 'Online' : 'Offline'}
                  </Text>
                </View>
              </View>
            </View>
            <TouchableOpacity
              style={styles.createButton}
              onPress={() => setShowCreateModal(true)}
            >
              <Text style={styles.createButtonText}>Create</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchContainer}>
            <View style={styles.searchIcon}>
              <SearchIcon width={24} height={24} color="#666" />
            </View>
            <TextInput
              style={styles.searchInput}
              placeholder="Search by name, route, assortment, address..."
              value={searchInput}
              onChangeText={setSearchInput}
              onSubmitEditing={handleSearch}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
            />
            {searchInput.length > 0 && (
              <TouchableOpacity
                style={styles.clearButton}
                onPress={handleClearSearch}
              >
                <Icon name="close" size={20} color="#666" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.searchButton, !searchInput.trim() && styles.searchButtonDisabled]}
              onPress={handleSearch}
              disabled={!searchInput.trim()}
            >
              <Icon name="search" size={20} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.refreshButton, loading && styles.refreshButtonDisabled]}
              onPress={() => !loading && syncWithServer()}
              disabled={loading}
            >
              <Icon
                name="refresh"
                size={20}
                color={loading ? '#ccc' : (isOnline ? '#875A7B' : '#999')}
              />
            </TouchableOpacity>
            {!isOnline && (
              <View style={styles.offlineIndicator}>
                <Icon name="cloud-off" size={16} color="#fff" />
                <Text style={styles.offlineText}>Offline</Text>
              </View>
            )}
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#875A7B" style={styles.loader} />
          ) : (
            <FlatList
              data={filteredCustomers}
              renderItem={renderCustomerItem}
              keyExtractor={keyExtractor}
              contentContainerStyle={styles.listContainer}
              removeClippedSubviews={true}
              maxToRenderPerBatch={10}
              initialNumToRender={10}
              windowSize={15}
              updateCellsBatchingPeriod={50}
              getItemLayout={(_, index) => ({
                length: 85,
                offset: 85 * index,
                index,
              })}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            />
          )}

          <CreateCustomerModal
            visible={showCreateModal}
            onClose={() => setShowCreateModal(false)}
            onCustomerCreated={handleCustomerCreated}
          />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '90%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  closeButton: {
    padding: 8,
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: '600',
    marginLeft: 8,
    color: '#2c3e50',
  },
  createButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 5,
  },
  createButtonText: {
    color: 'white',
    fontWeight: '500',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#f5f5f5',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: 40,
    backgroundColor: 'white',
    borderRadius: 20,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  clearButton: {
    padding: 8,
    marginLeft: 4,
  },
  searchButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchButtonDisabled: {
    backgroundColor: '#ccc',
    opacity: 0.6,
  },
  listContainer: {
    paddingTop: 8,
  },
  customerItem: {
    backgroundColor: 'white',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  customerName: {
    fontSize: 16,
    color: '#2c3e50',
    marginBottom: 4,
  },
  customerAddress: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  routeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  routeLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginRight: 4,
  },
  routeName: {
    fontSize: 14,
    color: '#3498db',
    fontWeight: '500',
  },
  assortmentContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  assortmentLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginRight: 4,
  },
  assortmentName: {
    fontSize: 14,
    color: '#9b59b6',
    fontWeight: '500',
  },
  pricelistContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  pricelistLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginRight: 4,
  },
  pricelistName: {
    fontSize: 14,
    color: '#e67e22',
    fontWeight: '500',
  },
  outstandingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  outstandingLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginRight: 4,
  },
  outstandingAmount: {
    fontSize: 14,
    color: '#e74c3c',
    fontWeight: '500',
  },
  loader: {
    marginTop: 20,
  },
  pendingCustomerItem: {
    backgroundColor: '#fff9e6',
  },
  offlineCustomerItem: {
    backgroundColor: '#ffeef0',
    borderLeftWidth: 3,
    borderLeftColor: '#ff6b7a',
  },
  customerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeContainer: {
    flexDirection: 'row',
    gap: 8,
  },
  pendingBadge: {
    backgroundColor: '#ffd700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pendingText: {
    color: '#856404',
    fontSize: 12,
    fontWeight: '500',
  },
  offlineBadge: {
    backgroundColor: '#ff6b7a',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  syncingBadge: {
    backgroundColor: '#17a2b8',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  syncingText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  errorBadge: {
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  errorText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  blockedBadge: {
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  blockedText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  blockedCustomerItem: {
    backgroundColor: '#ffe6e6',
    opacity: 0.6,
  },
  unpaidOrdersBadge: {
    backgroundColor: '#ffc107',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  unpaidOrdersBlockedBadge: {
    backgroundColor: '#dc3545',
  },
  unpaidOrdersText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  offlineText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  lastSyncText: {
    fontSize: 12,
    color: '#666',
    marginLeft: 8,
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconContainer: {
    marginRight: 8,
  },
  customerCount: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  gridButton: {
    marginLeft: 8,
  },
  refreshButton: {
    marginLeft: 8,
    padding: 8,
    borderRadius: 20,
    backgroundColor: '#f0f0f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshButtonDisabled: {
    backgroundColor: '#f5f5f5',
  },
  connectionStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  connectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 4,
  },
  connectionText: {
    fontSize: 12,
    color: '#666',
  },
});

export default CustomerListModal;

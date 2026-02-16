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
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CreateCustomerModal from './CreateCustomerModal';
import CustomerService, { Customer } from '../services/CustomerService';
import { OdooSyncService } from '../services/SyncService';
import NetInfo from '@react-native-community/netinfo';
import { UserIcon, SearchIcon, GridIcon, ArrowLeftIcon } from './common/SvgIcons';
import { validateCustomerLocation, showLocationValidationAlert } from '../utils/LocationValidator';

interface CustomerListModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer) => void;
  skipOutstandingCheck?: boolean; // Skip outstanding balance check (for direct payments)
}

const CustomerListModal = ({ visible, onClose, onSelectCustomer, skipOutstandingCheck = false }: CustomerListModalProps) => {
  const [searchInput, setSearchInput] = useState(''); // User's input text
  const [searchQuery, setSearchQuery] = useState(''); // Actual search query applied
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [pendingCustomers, setPendingCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);
  const [sessionRouteName, setSessionRouteName] = useState<string | null>(null);
  const [customerNotVisitReasons, setCustomerNotVisitReasons] = useState<Map<number, { reason: string; details?: string }>>(new Map());
  
  // ⚡ Performance refs
  const dataLoadedRef = useRef(false);
  const customerSearchIndexRef = useRef<Map<number, string>>(new Map());

  // ⚡ ULTRA-FAST session route loading with caching
  useEffect(() => {
    if (visible && !dataLoadedRef.current) {
      const loadSessionRoute = async () => {
        try {
          const routeId = await AsyncStorage.getItem('session_route_id');
          const routeName = await AsyncStorage.getItem('session_route_name');
          const parsedRouteId = routeId ? parseInt(routeId, 10) : null;
          console.log('🔍 [CustomerListModal] Loading session route:', {
            rawRouteId: routeId,
            parsedRouteId,
            routeName,
            type: typeof parsedRouteId,
          });
          setSessionRouteId(parsedRouteId);
          setSessionRouteName(routeName);
          
          if (!parsedRouteId) {
            console.warn('⚠️ [CustomerListModal] No session route found in AsyncStorage');
          }
        } catch (error) {
          console.error('❌ [CustomerListModal] Error loading session route:', error);
        }
      };
      loadSessionRoute();
    }
  }, [visible]);

  // ⚡ Load not visit reasons for customers
  const loadNotVisitReasons = useCallback(async () => {
    try {
      const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
      // Use session storage for display (persists until session close)
      const sessionReasons = await AsyncStorage.getItem('session_not_visit_reasons');
      
      if (sessionReasons) {
        const reasons = JSON.parse(sessionReasons);
        const reasonsMap = new Map<number, { reason: string; details?: string }>();
        
        // Get all not visit reasons to map IDs to names
        const allReasons = await NotVisitReasonsService.getNotVisitingReasons();
        const reasonIdToName = new Map(allReasons.map(r => [r.id, r.name]));
        
        reasons.forEach((entry: any) => {
          const reasonName = reasonIdToName.get(entry.reason_id) || 'Unknown Reason';
          reasonsMap.set(entry.customer_id, {
            reason: reasonName,
            details: entry.addtional_details,
          });
        });
        
        setCustomerNotVisitReasons(reasonsMap);
      }
    } catch (error) {
      console.error('Error loading not visit reasons:', error);
    }
  }, []);

  // ⚡ OPTIMIZED data loading - refresh on every modal open for real-time updates
  useEffect(() => {
    if (visible) {
      console.log('👁️ [CustomerListModal] Modal opened - reloading customer data for real-time updates');
      // Always reload data when modal becomes visible to show real-time updates
      // This ensures customer outstanding balances are updated after credit orders/payments
      // Force reload by resetting loading state if needed
      setLoading(false);
      loadData();
      loadNotVisitReasons();
    }
  }, [visible, loadNotVisitReasons]); // Remove loadData from dependencies to prevent infinite loop

  // ⚡ INSTANT search for better responsiveness
  const handleSearchPress = useCallback(() => {
    setSearchQuery(searchInput);
  }, [searchInput]);

  // Clear search
  const handleClearSearch = useCallback(() => {
    setSearchInput('');
    setSearchQuery('');
  }, []);

  // ⚡ MEMOIZED sync function with smart caching
  const syncWithServer = useCallback(async () => {
    if (!isOnline || loading) {
      console.log('⚠️ [CustomerListModal] Sync skipped - offline or already loading');
      return;
    }

    console.log('🔄 [CustomerListModal] Starting server sync...');
    setLoading(true);
    try {
      // 🔄 CRITICAL FIX: Integrate synced customers before refreshing to prevent data loss
      console.log('🔄 Integrating synced customers before refresh...');
      await OdooSyncService.integrateSyncedCustomersPublic();
      
      const { customers: serverCustomers, pendingCustomers: serverPending } = await CustomerService.syncWithServer();
      
      console.log(`📥 [CustomerListModal] Received from server: ${serverCustomers.length} customers`);
      
      // Log outstanding balances from server
      const serverOutstanding = serverCustomers.filter(c => (c.credit || 0) > 0);
      if (serverOutstanding.length > 0) {
        console.log(`💰 [CustomerListModal] Server outstanding balances (credit):`);
        serverOutstanding.forEach(c => {
          console.log(`  - ${c.name} (ID: ${c.id}): LKR ${c.credit?.toFixed(2)}`);
        });
      }
      
      // Clean up any synced customers after sync
      await CustomerService.handleSyncedCustomers();
      
      // Get fresh data after cleanup
      const { customers: cleanedCustomers, pendingCustomers: cleanedPending } = await CustomerService.loadLocalData();
      
      console.log(`📊 [CustomerListModal] After cleanup: ${cleanedCustomers.length} customers in local storage`);
      
      // ⚡ Batch state updates
      React.startTransition(() => {
        setCustomers(cleanedCustomers);
        setPendingCustomers(cleanedPending.map(p => ({
          ...p,
          id: parseInt(p.tempId.replace('temp_', ''), 10),
        })));
      });

      const lastSync = await CustomerService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);
      
      console.log(`✅ [CustomerListModal] Sync completed: ${serverCustomers.length} customers, ${serverPending.length} pending. Last sync: ${lastSync}`);
    } catch (error) {
      console.error('❌ [CustomerListModal] Error syncing customers:', error);
    } finally {
      setLoading(false);
    }
  }, [isOnline, loading]);

  // ⚡ OPTIMIZED network monitoring
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      const online = state.isConnected ?? false;
      if (online !== isOnline) {
        setIsOnline(online);
        if (online && !loading) {
          syncWithServer();
        }
      }
    });

    return () => unsubscribe();
  }, [isOnline, loading, syncWithServer]);  // ⚡ FAST data loading with error boundaries
  const loadData = useCallback(async () => {
    if (loading) {
      return; // Prevent concurrent loads
    }
    
    setLoading(true);
    try {
      console.log('🔄 [CustomerListModal] Loading customer data...');
      
      // ⚡ Check data integrity first to prevent CursorWindow errors
      await CustomerService.checkAndRepairLocalData();
      
      // ⚡ Clean up synced customers first, then load data
      const { customers: localCustomers, pendingCustomers: localPending } = await CustomerService.cleanupSyncedCustomers();

      console.log(`📊 [CustomerListModal] Loaded ${localCustomers.length} customers from local storage`);
      
      // Debug: Log outstanding balances for all customers with credit > 0
      const customersWithOutstanding = localCustomers.filter(c => (c.credit || 0) > 0);
      if (customersWithOutstanding.length > 0) {
        console.log(`💰 [CustomerListModal] Customers with outstanding balances (credit):`);
        customersWithOutstanding.forEach(c => {
          console.log(`  - ${c.name} (ID: ${c.id}): LKR ${c.credit?.toFixed(2)}`);
        });
      } else {
        console.log(`ℹ️ [CustomerListModal] No customers with outstanding balances found`);
      }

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
      
      console.log(`✅ [CustomerListModal] Data loaded successfully. Last sync: ${lastSync || 'Never'}`);
    } catch (error) {
      console.error('Error loading customers:', error);
      Alert.alert('Error', 'Failed to load customers. The app will refresh the data.');
      
      // Try to recover by clearing corrupted data
      try {
        await CustomerService.checkAndRepairLocalData();
        const { customers: recoveredCustomers, pendingCustomers: recoveredPending } = await CustomerService.loadLocalData();
        setCustomers(recoveredCustomers);
        setPendingCustomers(recoveredPending.map(p => ({
          ...p,
          id: parseInt(p.tempId.replace('temp_', ''), 10),
        })));
      } catch (recoveryError) {
        console.error('Failed to recover data:', recoveryError);
        setCustomers([]);
        setPendingCustomers([]);
      }
    } finally {
      setLoading(false);
    }
  }, [loading]);

  // ⚡ OPTIMIZED customer creation with instant UI update
  const handleCustomerCreated = useCallback(async (newCustomer: Omit<Customer, 'id'>) => {
    console.log('🏗️ CustomerListModal - Starting customer creation process...');
    
    try {
      const createdCustomer = await CustomerService.createCustomer(newCustomer);
      
      if (createdCustomer) {
        console.log('✅ CustomerListModal - Customer created successfully:', {
          id: createdCustomer.id,
          name: createdCustomer.name,
          is_offline_created: createdCustomer.is_offline_created,
          sync_status: createdCustomer.sync_status,
        });
        
        // ⚡ Instant UI update - add to beginning of list
        setCustomers(prev => [createdCustomer, ...prev]);
        
        // ⚡ Auto-select the newly created customer
        onSelectCustomer(createdCustomer);
        
        // Close the create modal
        setShowCreateModal(false);
        
        console.log('✅ CustomerListModal - Customer selected and modal closed');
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
  }, [onSelectCustomer]);

  // ⚡ ULTRA-FAST customer selection with not visit reason check only
  const handleCustomerSelect = useCallback(async (customer: Customer) => {
    try {
      console.log('🔍 STARTING CHECK - Customer:', customer.name, 'ID:', customer.id);
      
      // Check if customer has a not visit reason from SESSION storage
      // This storage persists until session close (not removed after sync)
      const sessionReasonsData = await AsyncStorage.getItem('session_not_visit_reasons');
      console.log('📦 Session reasons RAW data:', sessionReasonsData);
      
      if (sessionReasonsData) {
        const sessionReasons = JSON.parse(sessionReasonsData);
        console.log('📋 Parsed session reasons:', JSON.stringify(sessionReasons, null, 2));
        console.log('🔎 Looking for customer ID:', customer.id, 'Type:', typeof customer.id);
        
        // Check each entry
        for (const entry of sessionReasons) {
          console.log(`Checking entry - customer_id: ${entry.customer_id} (${typeof entry.customer_id}) vs ${customer.id} (${typeof customer.id})`);
        }
        
        const hasNotVisitReason = sessionReasons.some((entry: any) => {
          const match = entry.customer_id === customer.id;
          console.log(`  Comparing ${entry.customer_id} === ${customer.id} = ${match}`);
          return match;
        });
        
        console.log('✅ Has not visit reason?', hasNotVisitReason);
        
        if (hasNotVisitReason) {
          console.log('🚫 BLOCKING CUSTOMER SELECTION - Has not visit reason');
          // Find the reason details
          const reasonEntry = sessionReasons.find((entry: any) => entry.customer_id === customer.id);
          console.log('📄 Reason entry found:', reasonEntry);
          
          const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
          const allReasons = await NotVisitReasonsService.getNotVisitingReasons();
          const reasonName = allReasons.find(r => r.id === reasonEntry.reason_id)?.name || 'Unknown Reason';
          
          Alert.alert(
            'Customer Not Available',
            `Cannot bill this customer. They were marked as not visited during this session.\n\nReason: ${reasonName}${reasonEntry.addtional_details ? `\nDetails: ${reasonEntry.addtional_details}` : ''}`,
            [{ text: 'OK' }]
          );
          return; // Stop here, customer cannot be selected
        } else {
          console.log('✅ No not visit reason found - allowing customer selection');
        }
      } else {
        console.log('ℹ️ No session reasons found in storage');
      }

      // Check for outstanding balance (skip if skipOutstandingCheck is true)
      // DISABLED: Outstanding balance restriction commented out
      // if (!skipOutstandingCheck && customer.credit && customer.credit > 0) {
      //   console.log('🚫 BLOCKING CUSTOMER SELECTION - Has outstanding balance:', customer.credit);
      //   Alert.alert(
      //     'Outstanding Balance',
      //     `Cannot proceed with this customer. They have an outstanding balance of LKR ${customer.credit.toFixed(2)}.\n\nPlease clear the outstanding amount before creating new orders.`,
      //     [{ text: 'OK' }]
      //   );
      //   return; // Stop here, customer cannot be selected
      // } else {
      //   console.log('✅ No outstanding balance issue - allowing customer selection');
      // }

      // Allow customer selection (geo-location validation removed)
      console.log('✅ Customer selection allowed:', customer.name);
      onSelectCustomer(customer);
    } catch (error) {
      console.error('❌ Error during customer selection:', error);
      
      Alert.alert(
        'Selection Error',
        'An error occurred while checking customer availability. Please try again.',
        [
          { text: 'Retry', onPress: () => handleCustomerSelect(customer) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    }
  }, [onSelectCustomer]);

  // 🚀 SUPER-OPTIMIZED filtering with aggressive caching and early exit strategies
  const filteredCustomers = useMemo(() => {
    const startTime = performance.now();
    
    // 🚀 CRITICAL: Always combine customers first
    let baseCustomers = [...customers, ...pendingCustomers];
    
    console.log('🔍 [CustomerListModal] Filtering customers:', {
      totalCustomers: baseCustomers.length,
      sessionRouteId,
      hasSearchQuery: !!searchQuery,
    });
    
    // 🚀 OPTIMIZATION 1: Pre-filter by route FIRST (required filter)
    if (sessionRouteId) {
      const beforeFilter = baseCustomers.length;
      baseCustomers = baseCustomers.filter(customer => {
        const customerRouteId = Array.isArray(customer.route_id) ? customer.route_id[0] : customer.route_id;
        const matches = customerRouteId === sessionRouteId;
        if (!matches && customer.name) {
          console.log(`  ❌ Filtered out: ${customer.name} (route: ${customerRouteId})`);
        }
        return matches;
      });
      console.log(`✅ [CustomerListModal] Route filter: ${beforeFilter} -> ${baseCustomers.length} customers`);
    } else {
      console.warn('⚠️ [CustomerListModal] No session route ID - showing ALL customers');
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

  // ⚡ ULTRA-OPTIMIZED item renderer with React.memo equivalent
  const renderCustomerItem = useCallback(({ item }: { item: Customer }) => {
    const isPending = pendingCustomers.some(p => p.id === item.id);
    const isOfflineCreated = item.is_offline_created;
    const syncStatus = item.sync_status;
    const notVisitReason = customerNotVisitReasons.get(item.id);
    
    // Don't show any badges for successfully synced customers
    const showOfflineBadge = isOfflineCreated && syncStatus === 'pending';
    const showSyncingBadge = isOfflineCreated && syncStatus === 'syncing';
    const showErrorBadge = isOfflineCreated && syncStatus === 'error';
    
    // ⚡ Optimized address building with custom fields
    const standardAddress = [item.street, item.street2, item.city].filter(Boolean);
    const customAddress = [
      item.address_code,
      item.street_custom,
      item.village_name,
      item.city_custom,
    ].filter(Boolean);
    
    // Use custom address if available, otherwise fall back to standard address
    const addressParts = customAddress.length > 0 ? customAddress : standardAddress;
    const hasAddress = addressParts.length > 0;
    const address = hasAddress ? addressParts.join(', ') : null;
    
    // Build phone display
    const phoneNumbers = [item.phone, item.mobile].filter(Boolean);
    const phoneDisplay = phoneNumbers.length > 0 ? phoneNumbers.join(' / ') : null;

    return (
      <TouchableOpacity
        style={[
          styles.customerItem,
          isPending && styles.pendingCustomerItem,
          showOfflineBadge && styles.offlineCustomerItem,
        ]}
        onPress={() => handleCustomerSelect(item)}
        activeOpacity={0.7}
      >
        <View style={styles.customerHeader}>
          <View style={styles.nameContainer}>
            <Text style={styles.customerName}>{item.name}</Text>
            {item.is_company !== undefined && (
              <Text style={styles.customerType}>
                {item.is_company ? '🏢 Company' : '👤 Individual'}
              </Text>
            )}
          </View>
          <View style={styles.badgeContainer}>
            {isPending && (
              <View style={styles.pendingBadge}>
                <Text style={styles.pendingText}>Pending</Text>
              </View>
            )}
            {showOfflineBadge && (
              <View style={styles.offlineBadge}>
                <Text style={styles.offlineText}>Offline</Text>
              </View>
            )}
            {showSyncingBadge && (
              <View style={styles.syncingBadge}>
                <Text style={styles.syncingText}>Syncing</Text>
              </View>
            )}
            {showErrorBadge && (
              <View style={styles.errorBadge}>
                <Text style={styles.errorText}>Sync Error</Text>
              </View>
            )}
          </View>
        </View>
        {address && (
          <Text style={styles.customerAddress}>📍 {address}</Text>
        )}
        {phoneDisplay && (
          <Text style={styles.customerPhone}>📞 {phoneDisplay}</Text>
        )}
        {item.customer_code && (
          <Text style={styles.customerCode}>🏷️ Code: {item.customer_code}</Text>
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
        {(item.credit || 0) > 0 && (
          <View style={styles.outstandingContainer}>
            <Text style={styles.outstandingLabel}>Outstanding:</Text>
            <Text style={styles.outstandingAmount}>LKR {item.credit?.toFixed(2)}</Text>
          </View>
        )}
        {(item.customer_discount || 0) > 0 && (
          <View style={styles.customerDiscountContainer}>
            <Text style={styles.customerDiscountLabel}>💰 Customer Discount:</Text>
            <Text style={styles.customerDiscountValue}>
              {item.customer_discount < 1 
                ? (item.customer_discount * 100).toFixed(0) 
                : item.customer_discount.toFixed(0)}%
            </Text>
          </View>
        )}
        {notVisitReason && (
          <View style={styles.notVisitContainer}>
            <View style={styles.notVisitHeader}>
              <Text style={styles.notVisitIcon}>🚫</Text>
              <Text style={styles.notVisitLabel}>Not Visited:</Text>
              <Text style={styles.notVisitReason}>{notVisitReason.reason}</Text>
            </View>
            {notVisitReason.details && (
              <Text style={styles.notVisitDetails}>📝 {notVisitReason.details}</Text>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  }, [pendingCustomers, handleCustomerSelect, customerNotVisitReasons]);

  // ⚡ OPTIMIZED key extractor
  const keyExtractor = useCallback((item: Customer) => `customer_${item.id}`, []);

  // ⚡ OPTIMIZED modal close with cleanup
  const handleClose = useCallback(() => {
    // ⚡ Reset data loaded flag for next time
    dataLoadedRef.current = false;
    
    onClose();
  }, [onClose]);

  // ⚡ Cleanup search index when customers change
  useEffect(() => {
    // Clear search index when customer data changes to rebuild it
    customerSearchIndexRef.current.clear();
  }, [customers.length, pendingCustomers.length]);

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
                {sessionRouteId && (
                  <Text style={styles.routeFilterLabel}> {sessionRouteName || `Route ${sessionRouteId}`}</Text>
                )}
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
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              onSubmitEditing={handleSearchPress}
            />
            {searchInput.length > 0 && (
              <TouchableOpacity
                style={styles.clearButton}
                onPress={handleClearSearch}
              >
                <Icon name="clear" size={20} color="#666" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.searchButton}
              onPress={handleSearchPress}
            >
              <Text style={styles.searchButtonText}>Search</Text>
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
  routeFilterLabel: {
    fontSize: 11,
    color: '#875A7B',
    marginLeft: 8,
    marginTop: 2,
    fontWeight: '500',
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
  listContainer: {
    paddingTop: 8,
  },
  customerItem: {
    backgroundColor: 'white',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  nameContainer: {
    flex: 1,
  },
  customerName: {
    fontSize: 16,
    color: '#2c3e50',
    fontWeight: '600',
  },
  customerType: {
    fontSize: 12,
    color: '#875A7B',
    marginTop: 2,
    fontWeight: '500',
  },
  customerAddress: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  customerPhone: {
    fontSize: 14,
    color: '#3498db',
    marginBottom: 4,
    fontWeight: '500',
  },
  customerCode: {
    fontSize: 12,
    color: '#95a5a6',
    marginBottom: 4,
    fontStyle: 'italic',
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
  customerDiscountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  customerDiscountLabel: {
    fontSize: 14,
    color: '#27ae60',
    marginRight: 4,
    fontWeight: '600',
  },
  customerDiscountValue: {
    fontSize: 14,
    color: '#27ae60',
    fontWeight: 'bold',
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
  clearButton: {
    padding: 8,
    marginLeft: 4,
  },
  searchButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginLeft: 8,
  },
  searchButtonText: {
    color: 'white',
    fontWeight: '500',
    fontSize: 14,
  },
  notVisitContainer: {
    backgroundColor: '#fff3cd',
    borderLeftWidth: 3,
    borderLeftColor: '#ffc107',
    padding: 8,
    marginTop: 8,
    borderRadius: 4,
  },
  notVisitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  notVisitIcon: {
    fontSize: 14,
    marginRight: 4,
  },
  notVisitLabel: {
    fontSize: 13,
    color: '#856404',
    fontWeight: '600',
    marginRight: 4,
  },
  notVisitReason: {
    fontSize: 13,
    color: '#856404',
    fontWeight: '500',
    flex: 1,
  },
  notVisitDetails: {
    fontSize: 12,
    color: '#856404',
    marginTop: 4,
    fontStyle: 'italic',
  },
});

export default CustomerListModal;

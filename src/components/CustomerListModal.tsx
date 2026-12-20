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
  Animated,
  Image,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CreateCustomerModal from './CreateCustomerModal';
import EditCustomerModal from './EditCustomerModal';
import CustomerService, { Customer } from '../services/CustomerService';
import { OdooSyncService } from '../services/SyncService';
import NetInfo from '@react-native-community/netinfo';
import { UserIcon, SearchIcon, GridIcon, ArrowLeftIcon } from './common/SvgIcons';
import { validateCustomerLocation, showLocationValidationAlert } from '../utils/LocationValidator';
import MobileFeatureConfigService, { DEFAULT_FEATURE_CONFIG, MobileFeatureConfig } from '../services/MobileFeatureConfigService';

interface CustomerListModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer) => void;
  skipUnpaidOrderCheck?: boolean;
  skipLocationCheck?: boolean;
  isUpdateMode?: boolean;
}

const CustomerListModal = ({
  visible,
  onClose,
  onSelectCustomer,
  skipUnpaidOrderCheck = false,
  skipLocationCheck = false,
  isUpdateMode = false
}: CustomerListModalProps) => {
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [pendingCustomers, setPendingCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [sessionRouteId, setSessionRouteId] = useState<number | null>(null);
  const [imageServerAddress, setImageServerAddress] = useState<string | null>(null);
  const [imageSessionId, setImageSessionId] = useState<string | null>(null);
  const [customerNotVisitReasons, setCustomerNotVisitReasons] = useState<Map<number, { reason: string; details?: string }>>(new Map());
  const [showGPSLoading, setShowGPSLoading] = useState(false);
  const [gpsLoadingMessage, setGpsLoadingMessage] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedCustomerForEdit, setSelectedCustomerForEdit] = useState<Customer | null>(null);
  const [tagMap, setTagMap] = useState<{ [id: number]: string }>({});
  const [featureConfig, setFeatureConfig] = useState<MobileFeatureConfig>(DEFAULT_FEATURE_CONFIG);

  useEffect(() => {
    if (visible) {
      MobileFeatureConfigService.getConfig().then(cfg => {
        setFeatureConfig(cfg);
      }).catch(err => {
        console.warn('⚠️ CustomerListModal - Failed to load feature config:', err);
      });
    }
  }, [visible]);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const syncRotateAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (showGPSLoading) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.2,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 800,
            useNativeDriver: true,
          }),
        ])
      ).start();

      Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 2000,
          useNativeDriver: true,
        })
      ).start();
    } else {
      pulseAnim.setValue(1);
      rotateAnim.setValue(0);
    }
  }, [showGPSLoading, pulseAnim, rotateAnim]);

  useEffect(() => {
    if (isSyncing) {
      Animated.loop(
        Animated.timing(syncRotateAnim, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        })
      ).start();
    } else {
      syncRotateAnim.stopAnimation();
      syncRotateAnim.setValue(0);
    }
  }, [isSyncing, syncRotateAnim]);

  const spin = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const syncSpin = syncRotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const dataLoadedRef = useRef(false);
  const customerSearchIndexRef = useRef<Map<number, string>>(new Map());

  useEffect(() => {
    if (visible && !dataLoadedRef.current) {
      const loadSessionRoute = async () => {
        try {
          const routeId = await AsyncStorage.getItem('session_route_id');
          setSessionRouteId(routeId ? parseInt(routeId, 10) : null);

          const [serverAddress, sessionId] = await Promise.all([
            AsyncStorage.getItem('lastServerAddress'),
            AsyncStorage.getItem('session_id'),
          ]);

          setImageServerAddress(serverAddress);
          setImageSessionId(sessionId);
        } catch (error) {
          console.error('Error loading session route:', error);
        }
      };
      loadSessionRoute();
    }
  }, [visible]);

  const loadNotVisitReasons = useCallback(async () => {
    try {
      const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
      const sessionReasons = await AsyncStorage.getItem('session_not_visit_reasons');

      if (sessionReasons) {
        const reasons = JSON.parse(sessionReasons);
        const reasonsMap = new Map<number, { reason: string; details?: string }>();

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


  const handleSearchPress = useCallback(() => {
    setSearchQuery(searchInput);
  }, [searchInput]);

  const handleClearSearch = useCallback(() => {
    setSearchInput('');
    setSearchQuery('');
  }, []);

  const syncWithServer = useCallback(async () => {
    if (!isOnline || isSyncing) {
      return;
    }

    setIsSyncing(true);
    try {
      console.log(`🔄 Quick sync starting${sessionRouteId ? ` for route ${sessionRouteId}` : ''}...`);

      const { customers: serverCustomers, pendingCustomers: serverPending } = await CustomerService.syncWithServer(sessionRouteId || undefined);

      console.log(`✅ Quick sync completed: ${serverCustomers.length} customers, ${serverPending.length} pending`);
      console.log('📊 Sample customer data after sync:', serverCustomers.slice(0, 2).map(c => ({
        id: c.id,
        name: c.name,
        total_due: c.total_due,
        unpaid_invoices_count: c.unpaid_invoices_count,
      })));

      React.startTransition(() => {
        setCustomers(serverCustomers);
        setPendingCustomers(serverPending.map(p => ({
          ...p,
          id: parseInt(p.tempId.replace('temp_', ''), 10),
        })));
      });

      const lastSync = await CustomerService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);

      const routeInfo = sessionRouteId ? ' for current route' : '';
      Alert.alert('Sync Complete', `Successfully synced ${serverCustomers.length} customers${routeInfo}`, [{ text: 'OK' }]);
    } catch (error) {
      console.error('Error syncing customers:', error);
      Alert.alert('Sync Failed', 'Failed to sync customers. Please try again.', [{ text: 'OK' }]);
    } finally {
      setIsSyncing(false);
    }
  }, [isOnline, isSyncing, sessionRouteId]);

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
  }, [isOnline, loading, syncWithServer]);

  const isLoadingRef = useRef(false);

  const loadData = useCallback(async (isRefreshing = false) => {
    if (isLoadingRef.current) {
      return;
    }

    isLoadingRef.current = true;
    setLoading(true);
    try {
      await CustomerService.checkAndRepairLocalData();

      const { customers: localCustomers, pendingCustomers: localPending } = await CustomerService.cleanupSyncedCustomers();

      React.startTransition(() => {
        setCustomers(localCustomers);
        setPendingCustomers(localPending.map(p => ({
          ...p,
          id: parseInt(p.tempId.replace('temp_', ''), 10),
        })));
      });

      const lastSync = await CustomerService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);
    } catch (error) {
      console.error('Error loading customers:', error);
      Alert.alert('Error', 'Failed to load customers. The app will refresh the data.');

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
      isLoadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadData();
      loadNotVisitReasons();
      dataLoadedRef.current = true;
    }
  }, [visible, loadData, loadNotVisitReasons]);

  useEffect(() => {
    const fetchTags = async () => {
      // Load from cache first to show names quickly
      const cachedMap = await CustomerService.getTagMap();
      if (Object.keys(cachedMap).length > 0) {
        setTagMap(cachedMap);
        console.log('✅ CustomerListModal - Loaded cached tags:', Object.keys(cachedMap).length);
      }

      // Refresh tags from server if online
      if (isOnline) {
        try {
          await CustomerService.syncTags();
          const freshMap = await CustomerService.getTagMap();
          setTagMap(freshMap);
          console.log('✅ CustomerListModal - Updated tags from server');
        } catch (syncError) {
          console.warn('⚠️ CustomerListModal - Background tag sync failed:', syncError);
        }
      }
    };
    fetchTags();
  }, [isOnline]);



  const handleCustomerCreated = useCallback(async (newCustomer: Omit<Customer, 'id'>) => {
    console.log('🏗️ CustomerListModal - Starting customer creation process...');
    console.log('📦 Incoming customer payload preview:', {
      name: newCustomer.name,
      client_id: (newCustomer as any).client_id,
      hasPhotoRef: !!(newCustomer as any).shop_front_photo_ref,
      hasInlinePhoto: !!newCustomer.shop_front_photo,
      hasLocation: !!newCustomer.google_location,
    });

    try {
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();

        if (networkService.getManualOfflineMode()) {
          console.log('🔧 Manual offline mode: Customer will be created locally only');
        }
      } catch (error) {
        console.error('❌ Error checking manual offline mode:', error);
      }

      const createdCustomer = await CustomerService.createCustomer(newCustomer);

      if (createdCustomer) {
        console.log('✅ CustomerListModal - Customer created successfully:', {
          id: createdCustomer.id,
          name: createdCustomer.name,
          is_offline_created: createdCustomer.is_offline_created,
          sync_status: createdCustomer.sync_status,
        });

        setCustomers(prev => [createdCustomer, ...prev]);

        onSelectCustomer(createdCustomer);

        setShowCreateModal(false);

        console.log('✅ CustomerListModal - Customer selected and modal closed');
      } else {
        console.error('❌ CustomerListModal - Customer creation returned null');
        throw new Error('Customer creation failed - no customer returned');
      }
    } catch (error) {
      console.error('❌ CustomerListModal - Error in customer creation:', error);

      throw error;
    }
  }, [onSelectCustomer]);

  const handleCustomerUpdated = useCallback(async (updatedCustomer: Customer) => {
    setCustomers(prev => prev.map(c => c.id === updatedCustomer.id ? updatedCustomer : c));
    setPendingCustomers(prev => prev.map(c => (c.id === updatedCustomer.id || (c as any).tempId === updatedCustomer.id) ? updatedCustomer : c));
    setShowEditModal(false);
    setSelectedCustomerForEdit(null);
  }, []);

  const selectionGuardRef = useRef(false);

  const handleCustomerSelect = useCallback(async (customer: Customer) => {
    if (selectionGuardRef.current) {
      console.log('🚫 CustomerListModal - Selection already in progress, ignoring...');
      return;
    }

    try {
      selectionGuardRef.current = true;
      if (isUpdateMode) {
        console.log('📝 CustomerListModal - Update mode active, skipping location and unpaid checks');
        onSelectCustomer(customer);
        return;
      }

      console.log('🔍 STARTING CHECK - Customer:', customer.name, 'ID:', customer.id);

      const sessionReasonsData = await AsyncStorage.getItem('session_not_visit_reasons');
      console.log('📦 Session reasons RAW data:', sessionReasonsData);

      if (sessionReasonsData) {
        const sessionReasons = JSON.parse(sessionReasonsData);
        console.log('📋 Parsed session reasons:', JSON.stringify(sessionReasons, null, 2));
        console.log('🔎 Looking for customer ID:', customer.id, 'Type:', typeof customer.id);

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
          return;
        } else {
          console.log('✅ No not visit reason found - proceeding to customer selection');
        }
      } else {
        console.log('ℹ️ No session reasons found in storage');
      }

      if (!skipUnpaidOrderCheck) {
        // Updated logic: 7 for "Hotels" tag, 2 for others
        const isHotel = await CustomerService.isHotel(customer);
        const limit = isHotel ? 7 : 2;
        const unpaidOrdersCount = customer.unpaid_invoices_count ?? 0;

        if (unpaidOrdersCount >= limit) {
          Alert.alert(
            'Customer Blocked',
            `Cannot bill this customer because they have ${unpaidOrdersCount} unpaid order${unpaidOrdersCount !== 1 ? 's' : ''}.\n\n` +
            (isHotel ? `Hotels are allowed up to 7 unpaid orders.` : `Limit is 2 unpaid orders.`) +
            ` Please collect payment or clear the unpaid orders first.`,
            [{ text: 'OK' }]
          );
          return;
        }
      }

      const shouldCheckLocation = featureConfig.app_check_customer_selection_geolocation;
      if (!shouldCheckLocation || skipLocationCheck) {
        console.log('📍 Skipping location check for customer selection');
        onSelectCustomer(customer);
        return;
      }

      // GEO LOCATION CHECKING
      const maxDistance = featureConfig.app_max_customer_distance_meters || 50;

      console.log('📍 Validating customer location before selection:', customer.name);
      setGpsLoadingMessage('🛰️ Acquiring A-GPS satellites...');
      setShowGPSLoading(true);
      setTimeout(() => { setGpsLoadingMessage('📡 Connecting GPS + WiFi + Cell Towers...'); }, 2000);
      setTimeout(() => { setGpsLoadingMessage('📍 Calculating accurate distance...'); }, 5000);
      const validation = await validateCustomerLocation(customer.google_location, maxDistance);
      setShowGPSLoading(false);
      if (validation.isValid) {
        const modeText = validation.isOffline ? 'offline (GPS only)' : 'online';
        console.log(`✅ Location validated in ${modeText} mode, customer within range`);
        showLocationValidationAlert(validation, customer.name);
        onSelectCustomer(customer);
      } else {
        const modeText = validation.isOffline ? 'offline (GPS only)' : 'online';
        console.warn(`❌ Location validation failed in ${modeText} mode:`, validation.error);
        showLocationValidationAlert(validation, customer.name, () => handleCustomerSelect(customer));
      }
    } catch (error) {
      setLoading(false);
      console.error('❌ Error during customer selection:', error);

      Alert.alert(
        'Selection Error',
        'An error occurred while selecting the customer. Please try again.',
        [
          { text: 'Retry', onPress: () => handleCustomerSelect(customer) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    } finally {
      selectionGuardRef.current = false;
    }
  }, [onSelectCustomer, skipUnpaidOrderCheck]);

  const filteredCustomers = useMemo(() => {
    const startTime = performance.now();

    if (!searchQuery && !sessionRouteId) {
      const combined = [...customers, ...pendingCustomers];
      return combined.length > 1000 ? combined.slice(0, 1000) : combined;
    }

    let baseCustomers = [...customers, ...pendingCustomers];
    if (sessionRouteId) {
      baseCustomers = baseCustomers.filter(customer => {
        const customerRouteId = Array.isArray(customer.route_id) ? customer.route_id[0] : customer.route_id;
        return customerRouteId === sessionRouteId;
      });
    }

    if (!searchQuery) {
      return baseCustomers;
    }

    if (baseCustomers.length > 2000) {
      baseCustomers = baseCustomers.slice(0, 2000);
    }

    const query = searchQuery.toLowerCase().trim();
    const queryWords = query.split(' ').filter(word => word.length > 0);

    const filtered = [];
    for (let i = 0; i < baseCustomers.length && filtered.length < 500; i++) {
      const customer = baseCustomers[i];

      const searchText = `${customer.name || ''} ${customer.route_name || ''} ${customer.phone || ''} ${customer.street || ''}`.toLowerCase();

      const matches = queryWords.length === 1
        ? searchText.includes(query)
        : queryWords.every(word => searchText.includes(word));

      if (matches) {
        filtered.push(customer);
      }
    }

    const endTime = performance.now();
    const duration = endTime - startTime;
    if (duration > 100) {
      console.warn(`Customer filtering took ${duration}ms for ${baseCustomers.length} customers -> ${filtered.length} results`);
    }

    return filtered;
  }, [customers.length, pendingCustomers.length, sessionRouteId, searchQuery]);

  const customerCount = useMemo(() => filteredCustomers.length, [filteredCustomers.length]);

  const getImageSource = useCallback((customer: Customer) => {
    // 1. Prefer local base64 image if available (not the placeholder 'STORED_SEPARATELY')
    // This allows immediate feedback after an edit
    if (customer.shop_front_photo &&
      customer.shop_front_photo !== 'STORED_SEPARATELY' &&
      customer.shop_front_photo.length > 100) {
      return { uri: `data:image/jpeg;base64,${customer.shop_front_photo}` };
    }

    if (!imageServerAddress || !imageSessionId) {
      return null;
    }

    const hasImage128 = !!customer.image_128;
    const hasLegacyImage = !!customer.shop_front_photo;
    if (!hasImage128 && !hasLegacyImage) {
      return null;
    }

    // 2. Fallback to server URL
    const field = hasImage128 ? 'image_128' : 'shop_front_photo';

    // Use write_date or a timestamp as a cache buster to force refresh when image changes
    const cacheBuster = customer.write_date || Date.now();

    return {
      uri: `${imageServerAddress}/web/image?model=res.partner&id=${customer.id}&field=${field}&unique=${cacheBuster}`,
      headers: {
        Cookie: `session_id=${imageSessionId}`,
      },
    };
  }, [imageServerAddress, imageSessionId]);

  const renderCustomerItem = useCallback(({ item }: { item: Customer }) => {
    const isPending = pendingCustomers.some(p => p.id === item.id);
    const isOfflineCreated = item.is_offline_created;
    const syncStatus = item.sync_status;
    const notVisitReason = customerNotVisitReasons.get(item.id);
    const showOfflineBadge = isOfflineCreated && syncStatus === 'pending';
    const showSyncingBadge = isOfflineCreated && syncStatus === 'syncing';
    const showErrorBadge = isOfflineCreated && syncStatus === 'error';
    const standardAddress = [item.street, item.street2, item.city].filter(Boolean);
    const customAddress = [
      item.address_code,
      item.street_custom,
      item.village_name,
      item.city_custom,
    ].filter(Boolean);

    const addressParts = customAddress.length > 0 ? customAddress : standardAddress;
    const hasAddress = addressParts.length > 0;
    const address = hasAddress ? addressParts.join(', ') : null;
    const imageSource = getImageSource(item);

    const phoneNumbers = [item.phone, item.mobile].filter(Boolean);
    const phoneDisplay = phoneNumbers.length > 0 ? phoneNumbers.join(' / ') : null;

    return (
      <TouchableOpacity
        style={[
          styles.customerItem,
          isPending && styles.pendingCustomerItem,
          showOfflineBadge && styles.offlineCustomerItem,
          imageSource && styles.customerItemWithImage,
        ]}
        onPress={() => handleCustomerSelect(item)}
        activeOpacity={0.7}
      >
        {imageSource && (
          <Image source={imageSource} style={styles.customerThumb} />
        )}
        <View style={styles.customerHeader}>
          <View style={styles.nameContainer}>
            <Text style={styles.customerName}>{item.name}</Text>
            {item.is_company !== undefined && (
              <Text style={styles.customerType}>
                {item.is_company ? '🏢 Company' : '👤 Individual'}
              </Text>
            )}
            {item.category_id && Array.isArray(item.category_id) && item.category_id.length > 0 && (
              <View style={styles.tagContainer}>
                {item.category_id.map((tag: any, index: number) => {
                  const tagId = Array.isArray(tag) ? tag[0] : tag;
                  const tagName = Array.isArray(tag) ? tag[1] : (tagMap[tagId] || `Tag ${tagId}`);
                  return (
                    <View key={index} style={styles.tagChip}>
                      <Text style={styles.tagText}>{tagName}</Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
          <View style={styles.headerActions}>
            {/* Customer Update disabled as requested - Uncomment to re-enable
            {isUpdateMode && (
              <TouchableOpacity
                style={styles.editButton}
                onPress={() => {
                  setSelectedCustomerForEdit(item);
                  setShowEditModal(true);
                }}
              >
                <Icon name="edit" size={20} color="#875A7B" />
              </TouchableOpacity>
            )}
            */}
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
        {(item.total_due || 0) > 0 && (
          <View style={styles.outstandingContainer}>
            <View style={styles.outstandingRow}>
              <Text style={styles.outstandingLabel}>Outstanding:</Text>
              <Text style={styles.outstandingAmount}>LKR {item.total_due?.toFixed(2)}</Text>
            </View>
            {(item.unpaid_invoices_count || 0) > 0 && (
              <Text style={styles.unpaidOrdersCount}>
                📋 {item.unpaid_invoices_count} unpaid order{item.unpaid_invoices_count !== 1 ? 's' : ''}
              </Text>
            )}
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
  }, [pendingCustomers, handleCustomerSelect, customerNotVisitReasons, getImageSource]);


  const keyExtractor = useCallback((item: Customer) => `customer_${item.id}`, []);

  const handleClose = useCallback(() => {

    dataLoadedRef.current = false;

    onClose();
  }, [onClose]);

  useEffect(() => {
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
              <ArrowLeftIcon width={22} height={22} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={[styles.headerTitleContainer, { flex: 1, minWidth: 0, marginRight: 8 }]}>
              <View style={styles.iconContainer}>
                <UserIcon width={20} height={20} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title} numberOfLines={1}>Customers ({customerCount})</Text>
              </View>
            </View>
            {featureConfig.app_allow_create_customer && (
              <TouchableOpacity
                style={styles.createButton}
                onPress={() => setShowCreateModal(true)}
              >
                <Text style={styles.createButtonText}>Create</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.searchContainer}>
            <View style={styles.searchIcon}>
              <SearchIcon width={24} height={24} color="#6B7280" />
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
                <Icon name="clear" size={20} color="#6B7280" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.searchButton}
              onPress={handleSearchPress}
            >
              <Text style={styles.searchButtonText}>Search</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.refreshButton}
              onPress={syncWithServer}
              disabled={isSyncing || !isOnline}
            >
              <Animated.View style={{ transform: [{ rotate: syncSpin }] }}>
                <Icon
                  name="refresh"
                  size={24}
                  color={isSyncing || !isOnline ? '#D0C6CC' : '#875A7B'}
                />
              </Animated.View>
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

          {showGPSLoading && (
            <View style={styles.gpsLoadingOverlay}>
              <View style={styles.gpsLoadingModal}>
                <Animated.View
                  style={[
                    styles.gpsIconContainer,
                    {
                      transform: [
                        { scale: pulseAnim },
                        { rotate: spin },
                      ],
                    },
                  ]}
                >
                  <Text style={styles.gpsIcon}>📡</Text>
                </Animated.View>

                <Text style={styles.gpsLoadingText}>
                  🎯 Validating Customer Location
                </Text>

                <Text style={styles.gpsLoadingSubtext}>
                  {gpsLoadingMessage}
                  {'\n'}
                  {'\n'}📡 Using A-GPS Technology:
                  {'\n'}• GPS Satellites
                  {'\n'}• WiFi Networks
                  {'\n'}• Cell Towers
                  {'\n'}
                  {'\n'}⏱️ Wait 10-20 seconds for best accuracy
                </Text>

                <ActivityIndicator
                  size="large"
                  color="#875A7B"
                  style={styles.gpsSpinner}
                />
              </View>
            </View>
          )}

          <CreateCustomerModal
            visible={showCreateModal}
            onClose={() => setShowCreateModal(false)}
            onCustomerCreated={handleCustomerCreated}
            existingCustomers={[...customers, ...pendingCustomers]}
          />

          <EditCustomerModal
            visible={showEditModal}
            onClose={() => {
              setShowEditModal(false);
              setSelectedCustomerForEdit(null);
            }}
            onCustomerUpdated={handleCustomerUpdated}
            customer={selectedCustomerForEdit}
          />
        </View>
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
  modalContent: {
    backgroundColor: '#F5F4FA',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    height: '92%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#7E4A75',
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  closeButton: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    marginLeft: 8,
    color: '#FFFFFF',
  },
  refreshButton: {
    padding: 8,
    marginRight: 8,
  },
  createButton: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    flexShrink: 0,
  },
  createButtonText: {
    color: 'white',
    fontWeight: '500',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#F7F5F8',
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
    paddingTop: 10,
    paddingBottom: 24,
    backgroundColor: '#F5F4FA',
  },
  customerItem: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 12,
    marginBottom: 10,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    borderLeftWidth: 4,
    borderLeftColor: '#7E4A75',
    elevation: 2,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    position: 'relative',
  },
  customerItemWithImage: {
    paddingRight: 138,
  },
  nameContainer: {
    flex: 1,
  },
  customerName: {
    fontSize: 16,
    color: '#2F2F2F',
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
    color: '#875A7B',
    marginBottom: 4,
    fontWeight: '500',
  },
  customerCode: {
    fontSize: 12,
    color: '#95a5a6',
    marginBottom: 4,
    fontStyle: 'italic',
  },
  customerThumb: {
    width: 112,
    height: 96,
    borderRadius: 16,
    position: 'absolute',
    top: 14,
    right: 12,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    backgroundColor: '#F5F4FA',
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
    color: '#875A7B',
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
  tagContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
    gap: 4,
  },
  tagChip: {
    backgroundColor: '#875A7B20', // Light Odoo purple
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#875A7B',
  },
  tagText: {
    fontSize: 11,
    color: '#875A7B',
    fontWeight: '500',
  },
  outstandingContainer: {
    marginBottom: 4,
  },
  outstandingRow: {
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
  unpaidOrdersCount: {
    fontSize: 12,
    color: '#95a5a6',
    marginTop: 2,
    fontStyle: 'italic',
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
    borderLeftColor: '#C0394A',
  },
  customerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editButton: {
    padding: 8,
    marginRight: 8,
    backgroundColor: '#FAF9FB',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  badgeContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 4,
  },
  pendingBadge: {
    backgroundColor: '#D69E2E',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
  },
  pendingText: {
    color: '#856404',
    fontSize: 12,
    fontWeight: '500',
  },
  offlineBadge: {
    backgroundColor: '#C0394A',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
  },
  syncingBadge: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
  },
  syncingText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  errorBadge: {
    backgroundColor: '#C0394A',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
  },
  errorText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#C0394A',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
    marginLeft: 8,
  },
  offlineText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  lastSyncText: {
    fontSize: 12,
    color: '#6B7280',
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
    color: '#6B7280',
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
    borderRadius: 16,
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
  gpsLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },
  gpsLoadingModal: {
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 30,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
    minWidth: 280,
  },
  gpsIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#875A7B',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  gpsIcon: {
    fontSize: 40,
  },
  gpsLoadingText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
    textAlign: 'center',
    marginBottom: 10,
  },
  gpsLoadingSubtext: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 20,
  },
  gpsSpinner: {
    marginTop: 15,
  },
});

export default CustomerListModal;



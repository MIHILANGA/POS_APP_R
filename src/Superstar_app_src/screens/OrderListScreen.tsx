import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    TextInput,
    FlatList,
    ActivityIndicator,
    SafeAreaView,
    RefreshControl,
    Alert,
    StatusBar,
    Platform,
    Modal,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RootStackParamList } from '../../App';
import OrderService from '../services/OrderService';
import { POSOrder } from '../@types/pos';
import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import { OdooSyncService } from '../services/SyncService';
import {
    SearchIcon,
    ReceiptIcon,
    ArrowLeftIcon,
    RefreshIcon,
    UserIcon,
    SyncIcon,
    CloseIcon,
    FilterIcon,
} from '../components/common/SvgIcons';

type Props = StackScreenProps<RootStackParamList, 'OrderList'>;

// Custom hook for debounced search
const useDebounce = (value: string, delay: number) => {
    const [debouncedValue, setDebouncedValue] = useState(value);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);

        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);

    return debouncedValue;
};

const FilterButton = React.memo(({
    type,
    label,
    filterType,
    onPress,
}: {
    type: 'all' | 'today' | 'week' | 'month';
    label: string;
    filterType: 'all' | 'today' | 'week' | 'month';
    onPress: (type: 'all' | 'today' | 'week' | 'month') => void;
}) => (
    <TouchableOpacity
        style={[
            styles.filterButton,
            filterType === type && styles.activeFilterButton,
        ]}
        onPress={() => onPress(type)}
    >
        <Text style={[
            styles.filterButtonText,
            filterType === type && styles.activeFilterButtonText,
        ]}>
            {label}
        </Text>
    </TouchableOpacity>
));

const OrderListScreen: React.FC<Props> = ({ navigation }) => {
    const [orders, setOrders] = useState<POSOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [filterType, setFilterType] = useState<'all' | 'today' | 'week' | 'month'>('all');
    const [currentConfigId, setCurrentConfigId] = useState<number | null>(null);
    const [syncingOrderIds, setSyncingOrderIds] = useState<Set<string>>(new Set());
    const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<number>>(new Set());
    const [showCustomerModal, setShowCustomerModal] = useState(false);
    
    // Debounce search query to improve performance
    const debouncedSearchQuery = useDebounce(searchQuery, 300);
    
    // Memoized filter setter to prevent unnecessary re-renders
    const handleFilterTypeChange = useCallback((type: 'all' | 'today' | 'week' | 'month') => {
        setFilterType(type);
    }, []);
    
    // Get safe area insets
    const insets = useSafeAreaInsets();

    // Get current config ID
    const getCurrentConfigId = async (): Promise<number | null> => {
        try {
            // Try to get config_id from AsyncStorage
            const configId = await AsyncStorage.getItem('config_id');
            return configId ? parseInt(configId, 10) : null;
        } catch (error) {
            console.error('Error getting current config ID:', error);
            return null;
        }
    };

    // Load orders from both OrderService (synced) and WatermelonDB (unsynced)
    const loadOrders = useCallback(async () => {
        try {
            const configId = await getCurrentConfigId();
            setCurrentConfigId(configId);

            // 1. Load synced orders from OrderService
            let syncedOrders: POSOrder[] = [];
            if (configId) {
                console.log(`📋 Loading synced orders for POS config ${configId}...`);
                syncedOrders = await OrderService.getInstance().loadConfigOrders(configId);
                console.log(`✅ Loaded ${syncedOrders.length} synced orders for config ${configId}`);
                
                // 🔍 Debug: Log unique users in synced orders
                const uniqueUsers = new Set(syncedOrders.map(o => (o.create_uid || o.user_id)?.[1] || 'Unknown'));
                console.log(`👥 Unique users in synced orders:`, Array.from(uniqueUsers));
            } else {
                console.log('📋 No config found, loading all synced orders...');
                syncedOrders = await OrderService.getInstance().getOrders();
                console.log(`✅ Loaded ${syncedOrders.length} total synced orders`);
            }

            // 2. Load unsynced orders from WatermelonDB
            console.log('📋 Loading unsynced orders from local database...');
            const { Q } = await import('@nozbe/watermelondb');
            const unsyncedOrders: POSOrder[] = await database.read(async () => {
                const unsyncedOrdersQuery = configId 
                    ? await database.collections.get<Order>('orders')
                        .query(
                            Q.where('config_id', configId),
                            Q.where('is_synced', false)
                        )
                        .fetch()
                    : await database.collections.get<Order>('orders')
                        .query(Q.where('is_synced', false))
                        .fetch();

                // Convert WatermelonDB Order objects to POSOrder format
                return unsyncedOrdersQuery.map((order: Order) => {
                    // Parse the ID safely, defaulting to 0 if invalid
                    let orderId = 0;
                    if (order.odooId) {
                        orderId = order.odooId;
                    } else {
                        const parsedId = parseInt(order.id, 10);
                        orderId = isNaN(parsedId) ? 0 : parsedId;
                    }
                    
                    return {
                    id: orderId,
                    name: order.posReference,
                    pos_reference: order.posReference,
                    app_order_id: order.appOrderId,
                    partner_id: order.partnerId ? [order.partnerId, `Customer ${order.partnerId}`] : null,
                    session_id: [order.sessionId, `Session ${order.sessionId}`],
                    config_id: [order.configId, `Config ${order.configId}`],
                    user_id: [order.userId, order.cashierName],
                    create_uid: [order.userId, order.cashierName],
                    amount_total: order.amountTotal,
                    amount_tax: order.amountTax || 0,
                    amount_paid: order.amountPaid || 0,
                    amount_return: order.amountReturn || 0,
                    state: order.isSynced ? 'paid' : 'draft',
                    date_order: order.dateOrder.toISOString(),
                    sequence_number: order.sequenceNumber,
                    note: order.note,
                    lines: [], // We can load these if needed
                    statement_ids: [],
                    // Mark as unsynced for UI differentiation
                    _isUnsynced: true,
                    _needsSync: order.needsSync,
                    // Store the WatermelonDB ID for syncing
                    _watermelonId: order.id,
                } as POSOrder & { _isUnsynced?: boolean; _needsSync?: boolean; _watermelonId?: string };
                });
            });

            console.log(`✅ Loaded ${unsyncedOrders.length} unsynced orders from local database`);

            // 3. Combine synced and unsynced orders, avoiding duplicates
            const allOrders = [...syncedOrders];
            
            // Add unsynced orders that don't already exist in synced orders
            unsyncedOrders.forEach(unsyncedOrder => {
                const existsInSynced = syncedOrders.some(syncedOrder => 
                    syncedOrder.pos_reference === unsyncedOrder.pos_reference ||
                    (unsyncedOrder.id && syncedOrder.id === unsyncedOrder.id)
                );
                
                if (!existsInSynced) {
                    allOrders.push(unsyncedOrder);
                }
            });

            console.log(`✅ Combined total: ${allOrders.length} orders (${syncedOrders.length} synced + ${unsyncedOrders.length} unsynced)`);

            // Sort by date descending (newest first)
            allOrders.sort((a, b) => new Date(b.date_order).getTime() - new Date(a.date_order).getTime());
            setOrders(allOrders);
        } catch (error) {
            console.error('Error loading orders:', error);
            Alert.alert('Error', 'Failed to load orders');
        } finally {
            setLoading(false);
        }
    }, []);

    // Initial load
    useEffect(() => {
        loadOrders();
    }, [loadOrders]);

    // Refresh handler
    const onRefresh = async () => {
        setRefreshing(true);
        try {
            // Try to sync with server if online
            await OrderService.getInstance().syncWithServer();
            await loadOrders();
        } catch (error) {
            console.error('Error refreshing orders:', error);
            // Still load local orders even if sync fails
            await loadOrders();
        } finally {
            setRefreshing(false);
        }
    };

    // Memoized date boundaries for filtering (only recalculate when filterType changes)
    const dateBoundaries = useMemo(() => {
        const now = new Date();
        
        // Sri Lankan timezone offset (UTC+5:30)
        const SL_OFFSET = 5.5 * 60 * 60 * 1000;
        
        // Get current date/time in Sri Lankan timezone
        const nowUtcMs = now.getTime();
        const nowSlMs = nowUtcMs + SL_OFFSET;
        const nowSl = new Date(nowSlMs);
        
        // Get start of today in Sri Lankan time (midnight 00:00 SLT)
        // This represents the UTC timestamp for when "today" starts in Sri Lanka
        const todayStartSl = new Date(Date.UTC(
            nowSl.getUTCFullYear(),
            nowSl.getUTCMonth(),
            nowSl.getUTCDate(),
            0, 0, 0, 0
        ));
        
        // Convert back to UTC: subtract the SL offset
        const todayStart = new Date(todayStartSl.getTime() - SL_OFFSET);
        const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000 - 1);
        
        const weekStart = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000);
        
        // Start of current month in Sri Lankan time
        const monthStartSl = new Date(Date.UTC(
            nowSl.getUTCFullYear(),
            nowSl.getUTCMonth(),
            1,
            0, 0, 0, 0
        ));
        const monthStart = new Date(monthStartSl.getTime() - SL_OFFSET);

        return {
            todayStart,
            todayEnd,
            weekStart,
            monthStart
        };
    }, [filterType]);

    // Memoized search function for better performance
    const searchInOrder = useCallback((order: POSOrder, query: string): boolean => {
        // Search by order name/reference
        if (order.name?.toLowerCase().includes(query)) {
            return true;
        }
        if (order.pos_reference?.toLowerCase().includes(query)) {
            return true;
        }

        // Search by customer name
        if (order.partner_id && Array.isArray(order.partner_id) &&
            order.partner_id[1]?.toLowerCase().includes(query)) {
            return true;
        }

        // Search by cashier name (use create_uid first, fallback to user_id)
        const cashierField = order.create_uid || order.user_id;
        if (cashierField && Array.isArray(cashierField) &&
            cashierField[1]?.toLowerCase().includes(query)) {
            return true;
        }

        // Search by date (formatted same as ReceiptScreen)
        const dateStr = `${new Date(order.date_order).toLocaleDateString()} ${new Date(order.date_order).toLocaleTimeString()}`;
        if (dateStr.toLowerCase().includes(query)) {
            return true;
        }

        // Search by amount
        if (order.amount_total.toString().includes(query)) {
            return true;
        }

        return false;
    }, []);

    // Get unique customers from orders
    const uniqueCustomers = useMemo(() => {
        const customerMap = new Map<number, string>();
        orders.forEach(order => {
            if (order.partner_id && Array.isArray(order.partner_id)) {
                const [id, name] = order.partner_id;
                if (id && name) {
                    customerMap.set(id, name);
                }
            }
        });
        return Array.from(customerMap.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [orders]);

    // Filter and search orders
    const filteredOrders = useMemo(() => {
        let filtered = orders;

        // Apply customer filter
        if (selectedCustomerIds.size > 0) {
            filtered = filtered.filter(order => {
                if (!order.partner_id || !Array.isArray(order.partner_id)) {
                    return false;
                }
                return selectedCustomerIds.has(order.partner_id[0]);
            });
        }

        // Apply date filter using Sri Lankan timezone
        if (filterType !== 'all') {
            filtered = filtered.filter(order => {
                const orderDate = new Date(order.date_order);
                const orderDateMs = orderDate.getTime();
                
                switch (filterType) {
                    case 'today':
                        return orderDateMs >= dateBoundaries.todayStart.getTime() && 
                               orderDateMs <= dateBoundaries.todayEnd.getTime();
                    case 'week':
                        return orderDateMs >= dateBoundaries.weekStart.getTime();
                    case 'month':
                        return orderDateMs >= dateBoundaries.monthStart.getTime();
                    default:
                        return true;
                }
            });
        }

        // Apply search filter with debounced query
        if (debouncedSearchQuery.trim()) {
            const query = debouncedSearchQuery.toLowerCase().trim();
            filtered = filtered.filter(order => searchInOrder(order, query));
        }

        return filtered;
    }, [orders, debouncedSearchQuery, filterType, dateBoundaries, searchInOrder, selectedCustomerIds]);

    // Calculate total amount for filtered orders
    const totalAmount = useMemo(() => {
        return filteredOrders.reduce((sum, order) => sum + order.amount_total, 0);
    }, [filteredOrders]);

    // Handle order press - navigate to reprint receipt screen
    const handleOrderPress = useCallback((order: POSOrder) => {
        navigation.navigate('ReprintReceipt', {
            order,
        });
    }, [navigation]);

    // Handle sync individual order
    const handleSyncOrder = useCallback(async (order: POSOrder) => {
        const orderKey = order.pos_reference || order.id?.toString() || 'unknown';
        
        // Prevent multiple sync attempts for the same order
        if (syncingOrderIds.has(orderKey)) {
            return;
        }

        // 🔧 Check if manual offline mode is active
        try {
            const { NetworkService } = require('../services/NetworkService');
            const networkService = NetworkService.getInstance();
            await networkService.ensureInitialized();
            
            if (networkService.getManualOfflineMode()) {
                Alert.alert(
                    'Offline Mode Active',
                    'Cannot sync orders while in offline mode. Please switch to Auto mode first.',
                    [{ text: 'OK' }]
                );
                return;
            }
        } catch (error) {
            console.error('❌ Error checking offline mode:', error);
        }

        try {
            setSyncingOrderIds(prev => new Set(prev).add(orderKey));
            
            console.log(`🔄 Starting sync for order: ${order.pos_reference}`);
            
            // Determine the correct order ID to use
            // For unsynced orders from WatermelonDB, use the _watermelonId
            const orderIdToSync = (order as any)._watermelonId || order.id?.toString();
            
            // Validate the order ID before attempting sync
            if (!orderIdToSync || orderIdToSync === 'NaN' || orderIdToSync === '0') {
                Alert.alert(
                    'Invalid Order',
                    'This order has an invalid ID and cannot be synced. Please contact support.',
                    [{ text: 'OK' }]
                );
                return;
            }
            
            // Use the enhanced syncSingleOrder method with better error handling
            const result = await OdooSyncService.syncSingleOrder(orderIdToSync);
            
            if (result.success) {
                Alert.alert(
                    'Sync Successful',
                    result.message,
                    [{ text: 'OK' }]
                );
                
                // Reload orders to update the UI
                await loadOrders();
            } else {
                Alert.alert(
                    'Sync Failed',
                    result.message,
                    [{ text: 'OK' }]
                );
            }
        } catch (error) {
            console.error('Error syncing order:', error);
            Alert.alert(
                'Sync Error',
                'An unexpected error occurred during sync. Please try again.',
                [{ text: 'OK' }]
            );
        } finally {
            setSyncingOrderIds(prev => {
                const newSet = new Set(prev);
                newSet.delete(orderKey);
                return newSet;
            });
        }
    }, [syncingOrderIds, loadOrders]);

    // Handle customer selection
    const toggleCustomerSelection = useCallback((customerId: number) => {
        setSelectedCustomerIds(prev => {
            const newSet = new Set(prev);
            if (newSet.has(customerId)) {
                newSet.delete(customerId);
            } else {
                newSet.add(customerId);
            }
            return newSet;
        });
    }, []);

    const clearCustomerFilter = useCallback(() => {
        setSelectedCustomerIds(new Set());
        setShowCustomerModal(false);
    }, []);

    // Optimized keyExtractor - use pos_reference as fallback to avoid duplicate keys
    const keyExtractor = useCallback((item: POSOrder) => {
        // Use pos_reference as primary key since it's always unique
        // Fall back to id only if pos_reference is not available
        return `order-${item.pos_reference || item.id || Math.random()}`;
    }, []);

    // Render order item with React.memo optimization
    const renderOrderItem = useCallback(({ item }: { item: POSOrder }) => {
        const isUnsynced = (item as any)._isUnsynced;
        const needsSync = (item as any)._needsSync;
        
        return (
            <TouchableOpacity
                style={[
                    styles.orderCard,
                    isUnsynced && styles.unsyncedOrderCard
                ]}
                onPress={() => handleOrderPress(item)}
                activeOpacity={0.7}
            >
                <View style={styles.orderHeader}>
                    <View style={styles.orderInfo}>
                        <View style={styles.orderTitleRow}>
                            <Text style={styles.orderReference}>{item.pos_reference || item.name}</Text>
                            {isUnsynced && (
                                <View style={styles.unsyncedBadge}>
                                    <Text style={styles.unsyncedText}>OFFLINE</Text>
                                </View>
                            )}
                        </View>
                        {(item as any).app_order_id && (
                            <Text style={styles.appOrderId}>ID: {(item as any).app_order_id}</Text>
                        )}
                        <Text style={styles.orderDate}>
                            {new Date(item.date_order).toLocaleDateString()} {new Date(item.date_order).toLocaleTimeString()}
                        </Text>
                    </View>
                    <View style={styles.orderAmount}>
                        <Text style={styles.amountText}>LKR {item.amount_total.toFixed(2)}</Text>
                        <View style={[
                            styles.statusBadge,
                            { backgroundColor: getStatusColor(item.state) },
                        ]}>
                            <Text style={styles.statusText}>
                                {isUnsynced ? 'UNSYNCED' : item.state.toUpperCase()}
                            </Text>
                        </View>
                    </View>
                </View>

                <View style={styles.orderDetails}>
                    {item.partner_id && Array.isArray(item.partner_id) && (
                        <View style={styles.detailRow}>
                            <UserIcon width={16} height={16} color="#666" />
                            <Text style={styles.detailText}>Customer: {item.partner_id[1]}</Text>
                        </View>
                    )}

                    {(item.create_uid || item.user_id) && Array.isArray(item.create_uid || item.user_id) && (
                        <View style={styles.detailRow}>
                            <UserIcon width={16} height={16} color="#666" />
                            <Text style={styles.detailText}>Cashier: {(item.create_uid || item.user_id)[1]}</Text>
                        </View>
                    )}

                    {item.lines && Array.isArray(item.lines) && item.lines.length > 0 && (
                        <Text style={styles.itemsText}>
                            {item.lines.length} item{item.lines.length > 1 ? 's' : ''}
                        </Text>
                    )}
                </View>

                <View style={styles.orderFooter}>
                    {isUnsynced ? (
                        <TouchableOpacity
                            style={styles.syncButton}
                            onPress={(e) => {
                                e.stopPropagation();
                                handleSyncOrder(item);
                            }}
                            disabled={syncingOrderIds.has(item.pos_reference || item.id?.toString() || 'unknown')}
                        >
                            {syncingOrderIds.has(item.pos_reference || item.id?.toString() || 'unknown') ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <SyncIcon width={16} height={16} color="#fff" />
                            )}
                            <Text style={styles.syncButtonText}>
                                {syncingOrderIds.has(item.pos_reference || item.id?.toString() || 'unknown') ? 'Syncing...' : 'Sync to Server'}
                            </Text>
                        </TouchableOpacity>
                    ) : (
                        <>
                            <ReceiptIcon width={16} height={16} color="#875A7B" />
                            <Text style={styles.reprintText}>Tap to reprint receipt</Text>
                        </>
                    )}
                </View>
            </TouchableOpacity>
        );
    }, [handleOrderPress]);

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar 
                barStyle="dark-content" 
                backgroundColor="#fff" 
                translucent={false}
            />
            {/* Header */}
            <View style={[styles.header, {
                paddingTop: Math.max(insets.top, 15),
            }]}>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => navigation.goBack()}
                >
                    <ArrowLeftIcon width={24} height={24} color="#875A7B" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>
                    {currentConfigId ? 'POS Orders' : 'Order History'}
                </Text>
                <TouchableOpacity
                    style={styles.refreshButton}
                    onPress={onRefresh}
                    disabled={refreshing}
                >
                    <RefreshIcon
                        width={24}
                        height={24}
                        color={refreshing ? '#ccc' : '#875A7B'}
                    />
                </TouchableOpacity>
            </View>

            {/* Search Bar */}
            <View style={styles.searchContainer}>
                <View style={styles.searchBar}>
                    <SearchIcon width={20} height={20} color="#666" />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search by order ref, customer, date..."
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        returnKeyType="search"
                    />
                </View>
                <TouchableOpacity
                    style={[
                        styles.customerFilterButton,
                        selectedCustomerIds.size > 0 && styles.customerFilterButtonActive,
                    ]}
                    onPress={() => setShowCustomerModal(true)}
                >
                    <FilterIcon 
                        width={20} 
                        height={20} 
                        color={selectedCustomerIds.size > 0 ? '#fff' : '#875A7B'} 
                    />
                    {selectedCustomerIds.size > 0 && (
                        <View style={styles.filterBadge}>
                            <Text style={styles.filterBadgeText}>{selectedCustomerIds.size}</Text>
                        </View>
                    )}
                </TouchableOpacity>
            </View>

            {/* Filter Buttons */}
            <View style={styles.filtersContainer}>
                <FilterButton
                    type="all"
                    label="All"
                    filterType={filterType}
                    onPress={handleFilterTypeChange}
                />
                <FilterButton
                    type="today"
                    label="Today"
                    filterType={filterType}
                    onPress={handleFilterTypeChange}
                />
                <FilterButton
                    type="week"
                    label="This Week"
                    filterType={filterType}
                    onPress={handleFilterTypeChange}
                />
                <FilterButton
                    type="month"
                    label="This Month"
                    filterType={filterType}
                    onPress={handleFilterTypeChange}
                />
            </View>

            {/* Results Summary */}
            <View style={styles.summaryContainer}>
                <View style={styles.summaryRow}>
                    <Text style={styles.summaryText}>
                        {filteredOrders.length} order{filteredOrders.length !== 1 ? 's' : ''} found
                        {debouncedSearchQuery ? ` for "${debouncedSearchQuery}"` : ''}
                    </Text>
                    <Text style={styles.totalAmountText}>
                        LKR {totalAmount.toFixed(2)}
                    </Text>
                </View>
            </View>

            {/* Orders List */}
            {loading ? (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#875A7B" />
                    <Text style={styles.loadingText}>Loading orders...</Text>
                </View>
            ) : filteredOrders.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <ReceiptIcon width={48} height={48} color="#ccc" />
                    <Text style={styles.emptyText}>
                        {debouncedSearchQuery ? 'No orders found matching your search' : 'No orders found'}
                    </Text>
                    {!debouncedSearchQuery && (
                        <TouchableOpacity style={styles.retryButton} onPress={onRefresh}>
                            <RefreshIcon width={20} height={20} color="#875A7B" />
                            <Text style={styles.retryText}>Refresh</Text>
                        </TouchableOpacity>
                    )}
                </View>
            ) : (
                <FlatList
                    data={filteredOrders}
                    keyExtractor={keyExtractor}
                    renderItem={renderOrderItem}
                    contentContainerStyle={[styles.listContainer, {
                        paddingBottom: Math.max(insets.bottom, 20),
                    }]}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={onRefresh}
                            colors={['#875A7B']}
                        />
                    }
                    showsVerticalScrollIndicator={false}
                    // Performance optimizations
                    removeClippedSubviews={true}
                    maxToRenderPerBatch={10}
                    updateCellsBatchingPeriod={50}
                    initialNumToRender={15}
                    windowSize={10}
                    getItemLayout={undefined} // Let FlatList estimate since our items have variable height
                />
            )}

            {/* Customer Filter Modal */}
            <Modal
                visible={showCustomerModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowCustomerModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Filter by Customer</Text>
                            <TouchableOpacity
                                onPress={() => setShowCustomerModal(false)}
                                style={styles.modalCloseButton}
                            >
                                <CloseIcon width={24} height={24} color="#666" />
                            </TouchableOpacity>
                        </View>

                        {selectedCustomerIds.size > 0 && (
                            <View style={styles.modalActions}>
                                <Text style={styles.selectedCountText}>
                                    {selectedCustomerIds.size} customer{selectedCustomerIds.size > 1 ? 's' : ''} selected
                                </Text>
                                <TouchableOpacity
                                    onPress={clearCustomerFilter}
                                    style={styles.clearButton}
                                >
                                    <Text style={styles.clearButtonText}>Clear All</Text>
                                </TouchableOpacity>
                            </View>
                        )}

                        <FlatList
                            data={uniqueCustomers}
                            keyExtractor={(item) => `customer-${item.id}`}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.customerItem}
                                    onPress={() => toggleCustomerSelection(item.id)}
                                >
                                    <View style={styles.customerInfo}>
                                        <UserIcon width={20} height={20} color="#875A7B" />
                                        <Text style={styles.customerName}>{item.name}</Text>
                                    </View>
                                    <View style={[
                                        styles.checkbox,
                                        selectedCustomerIds.has(item.id) && styles.checkboxChecked,
                                    ]}>
                                        {selectedCustomerIds.has(item.id) && (
                                            <Text style={styles.checkmark}>✓</Text>
                                        )}
                                    </View>
                                </TouchableOpacity>
                            )}
                            contentContainerStyle={styles.customerList}
                            ListEmptyComponent={
                                <View style={styles.emptyCustomerList}>
                                    <UserIcon width={48} height={48} color="#ccc" />
                                    <Text style={styles.emptyCustomerText}>No customers found</Text>
                                </View>
                            }
                        />

                        <View style={styles.modalFooter}>
                            <TouchableOpacity
                                style={styles.applyButton}
                                onPress={() => setShowCustomerModal(false)}
                            >
                                <Text style={styles.applyButtonText}>Apply Filter</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
};

// Helper function to get status color
const getStatusColor = (status: string): string => {
    switch (status.toLowerCase()) {
        case 'paid':
            return '#28a745';
        case 'draft':
            return '#6c757d';
        case 'invoiced':
            return '#007bff';
        case 'cancel':
            return '#dc3545';
        default:
            return '#875A7B';
    }
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f8f9fa',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingBottom: 12,
        backgroundColor: '#fff',
        borderBottomWidth: 1,
        borderBottomColor: '#e9ecef',
        elevation: 2,
        minHeight: 60,
    },
    backButton: {
        padding: 8,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#212529',
        flex: 1,
        textAlign: 'center',
    },
    refreshButton: {
        padding: 8,
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: '#fff',
        gap: 12,
    },
    searchBar: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#f8f9fa',
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderWidth: 1,
        borderColor: '#e9ecef',
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 14,
        color: '#212529',
    },
    customerFilterButton: {
        width: 44,
        height: 44,
        borderRadius: 8,
        backgroundColor: '#f8f9fa',
        borderWidth: 1,
        borderColor: '#e9ecef',
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
    },
    customerFilterButtonActive: {
        backgroundColor: '#875A7B',
        borderColor: '#875A7B',
    },
    filterBadge: {
        position: 'absolute',
        top: -6,
        right: -6,
        backgroundColor: '#dc3545',
        borderRadius: 10,
        minWidth: 20,
        height: 20,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: '#fff',
    },
    filterBadgeText: {
        color: '#fff',
        fontSize: 11,
        fontWeight: 'bold',
    },
    filtersContainer: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: '#fff',
        borderBottomWidth: 1,
        borderBottomColor: '#e9ecef',
    },
    filterButton: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        marginRight: 8,
        borderRadius: 20,
        backgroundColor: '#f8f9fa',
        borderWidth: 1,
        borderColor: '#e9ecef',
    },
    activeFilterButton: {
        backgroundColor: '#875A7B',
        borderColor: '#875A7B',
    },
    filterButtonText: {
        fontSize: 14,
        color: '#6c757d',
        fontWeight: '500',
    },
    activeFilterButtonText: {
        color: '#fff',
    },
    summaryContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: '#fff',
    },
    summaryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    summaryText: {
        fontSize: 14,
        color: '#6c757d',
        flex: 1,
    },
    totalAmountText: {
        fontSize: 14,
        color: '#6c757d',
        fontWeight: '500',
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: 12,
        fontSize: 16,
        color: '#666',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 32,
    },
    emptyText: {
        marginTop: 16,
        fontSize: 16,
        color: '#666',
        textAlign: 'center',
    },
    retryButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#fff',
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 20,
        marginTop: 16,
        borderWidth: 1,
        borderColor: '#875A7B',
    },
    retryText: {
        marginLeft: 8,
        color: '#875A7B',
        fontSize: 14,
        fontWeight: '500',
    },
    listContainer: {
        paddingBottom: 20,
    },
    orderCard: {
        backgroundColor: '#fff',
        marginHorizontal: 16,
        marginVertical: 6,
        borderRadius: 12,
        padding: 16,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    orderHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 12,
    },
    orderInfo: {
        flex: 1,
    },
    orderReference: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#212529',
        marginBottom: 4,
    },
    appOrderId: {
        fontSize: 11,
        color: '#875A7B',
        fontWeight: '600',
        marginBottom: 2,
    },
    orderDate: {
        fontSize: 14,
        color: '#6c757d',
    },
    orderAmount: {
        alignItems: 'flex-end',
    },
    amountText: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#875A7B',
        marginBottom: 4,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 12,
    },
    statusText: {
        fontSize: 10,
        fontWeight: 'bold',
        color: '#fff',
    },
    orderDetails: {
        marginBottom: 12,
    },
    detailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 4,
    },
    detailText: {
        marginLeft: 6,
        fontSize: 14,
        color: '#666',
    },
    itemsText: {
        fontSize: 14,
        color: '#666',
        fontStyle: 'italic',
    },
    orderFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: '#f8f9fa',
    },
    reprintText: {
        marginLeft: 6,
        fontSize: 14,
        color: '#875A7B',
        fontWeight: '500',
    },
    // New styles for unsynced orders
    unsyncedOrderCard: {
        borderLeftWidth: 4,
        borderLeftColor: '#ff9500',
        backgroundColor: '#fff9f0',
    },
    orderTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 4,
    },
    unsyncedBadge: {
        backgroundColor: '#ff9500',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 10,
        marginLeft: 8,
    },
    unsyncedText: {
        fontSize: 10,
        fontWeight: 'bold',
        color: '#fff',
    },
    syncButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#007bff',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 6,
        minWidth: 120,
        justifyContent: 'center',
    },
    syncButtonText: {
        marginLeft: 6,
        fontSize: 14,
        color: '#fff',
        fontWeight: '600',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        backgroundColor: '#fff',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        maxHeight: '80%',
        paddingBottom: 20,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#e9ecef',
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#212529',
    },
    modalCloseButton: {
        padding: 4,
    },
    modalActions: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: '#f8f9fa',
    },
    selectedCountText: {
        fontSize: 14,
        color: '#875A7B',
        fontWeight: '600',
    },
    clearButton: {
        paddingHorizontal: 12,
        paddingVertical: 6,
    },
    clearButtonText: {
        fontSize: 14,
        color: '#dc3545',
        fontWeight: '600',
    },
    customerList: {
        paddingHorizontal: 16,
    },
    customerItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#f8f9fa',
    },
    customerInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    customerName: {
        marginLeft: 12,
        fontSize: 16,
        color: '#212529',
    },
    checkbox: {
        width: 24,
        height: 24,
        borderRadius: 4,
        borderWidth: 2,
        borderColor: '#e9ecef',
        justifyContent: 'center',
        alignItems: 'center',
    },
    checkboxChecked: {
        backgroundColor: '#875A7B',
        borderColor: '#875A7B',
    },
    checkmark: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    emptyCustomerList: {
        paddingVertical: 40,
        alignItems: 'center',
    },
    emptyCustomerText: {
        marginTop: 12,
        fontSize: 16,
        color: '#666',
    },
    modalFooter: {
        paddingHorizontal: 16,
        paddingTop: 16,
    },
    applyButton: {
        backgroundColor: '#875A7B',
        paddingVertical: 14,
        borderRadius: 8,
        alignItems: 'center',
    },
    applyButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
});

export default OrderListScreen;

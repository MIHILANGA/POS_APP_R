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
    ScrollView,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RootStackParamList } from '../../App';
import OrderService from '../services/OrderService';
import { POSOrder } from '../@types/pos';
import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import Customer from '../database/models/Customer';
import { OdooSyncService } from '../services/SyncService';
import {
    SearchIcon,
    ReceiptIcon,
    ArrowLeftIcon,
    RefreshIcon,
    UserIcon,
    SyncIcon,
    CalendarIcon,
    CloseIcon,
} from '../components/common/SvgIcons';

type Props = StackScreenProps<RootStackParamList, 'OrderList'>;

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

import { formatSriLankanDateTime } from '../utils/dateUtils';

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

type StatusFilterType = 'all' | 'paid' | 'inv_paid' | 'inv_partial' | 'inv_not_paid' | 'inv_in_payment' | 'draft';

const StatusFilterButton = React.memo(({
    type,
    label,
    activeType,
    badgeColor,
    onPress,
}: {
    type: StatusFilterType;
    label: string;
    activeType: StatusFilterType;
    badgeColor?: string;
    onPress: (type: StatusFilterType) => void;
}) => {
    const isActive = activeType === type;
    return (
        <TouchableOpacity
            style={[
                styles.statusFilterChip,
                isActive && { backgroundColor: badgeColor || '#875A7B', borderColor: badgeColor || '#875A7B' },
            ]}
            onPress={() => onPress(type)}
            activeOpacity={0.7}
        >
            <Text style={[
                styles.statusFilterChipText,
                isActive && styles.activeStatusFilterChipText,
            ]}>
                {label}
            </Text>
        </TouchableOpacity>
    );
});

const OrderListScreen: React.FC<Props> = ({ navigation }) => {
    const [orders, setOrders] = useState<POSOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [filterType, setFilterType] = useState<'all' | 'today' | 'week' | 'month'>('all');
    const [statusFilter, setStatusFilter] = useState<StatusFilterType>('all');
    const [currentConfigId, setCurrentConfigId] = useState<number | null>(null);
    const [syncingOrderIds, setSyncingOrderIds] = useState<Set<string>>(new Set());
    const [showSummaryModal, setShowSummaryModal] = useState(false);
    const debouncedSearchQuery = useDebounce(searchQuery, 300);

    const handleFilterTypeChange = useCallback((type: 'all' | 'today' | 'week' | 'month') => {
        setFilterType(type);
    }, []);

    const handleStatusFilterChange = useCallback((status: StatusFilterType) => {
        setStatusFilter(status);
    }, []);

    const insets = useSafeAreaInsets();
    const getCurrentConfigId = async (): Promise<number | null> => {
        try {
            const configId = await AsyncStorage.getItem('config_id');
            return configId ? parseInt(configId, 10) : null;
        } catch (error) {
            console.error('Error getting current config ID:', error);
            return null;
        }
    };

    const loadOrders = useCallback(async () => {
        try {
            const configId = await getCurrentConfigId();
            setCurrentConfigId(configId);

            let syncedOrders: POSOrder[] = [];
            if (configId) {
                console.log(`📋 Loading synced orders for POS config ${configId}...`);
                syncedOrders = await OrderService.getInstance().loadConfigOrders(configId);
                console.log(`✅ Loaded ${syncedOrders.length} synced orders for config ${configId}`);
            } else {
                console.log('📋 No config found, loading all synced orders...');
                syncedOrders = await OrderService.getInstance().getOrders();
                console.log(`✅ Loaded ${syncedOrders.length} total synced orders`);
            }

            console.log('📋 Loading unsynced orders from local database...');
            const { Q } = await import('@nozbe/watermelondb');
            const unsyncedOrders: POSOrder[] = await database.read(async () => {
                const customerCollection = database.collections.get<Customer>('customers');
                const allCustomers = await customerCollection.query().fetch();
                const customerNameMap = new Map<number | string, string>();
                allCustomers.forEach((c: Customer) => {
                    if (c.odoo_id) {
                        customerNameMap.set(c.odoo_id, c.name || 'Unknown');
                    }
                    if (c.id) {
                        customerNameMap.set(c.id, c.name || 'Unknown');
                    }
                });

                const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
                const localOrdersQuery = configId
                    ? await database.collections.get<Order>('orders')
                        .query(
                            Q.where('config_id', configId),
                            Q.or(
                                Q.where('is_synced', false),
                                Q.where('date_order', Q.gte(sevenDaysAgoMs))
                            )
                        )
                        .fetch()
                    : await database.collections.get<Order>('orders')
                        .query(
                            Q.or(
                                Q.where('is_synced', false),
                                Q.where('date_order', Q.gte(sevenDaysAgoMs))
                            )
                        )
                        .fetch();

                const orderLinesCollection = database.collections.get<OrderLine>('order_lines');
                return Promise.all(localOrdersQuery.map(async (order: Order) => {
                    let orderId = 0;
                    if (order.odooId) {
                        orderId = order.odooId;
                    } else {
                        const parsedId = parseInt(order.id, 10);
                        orderId = isNaN(parsedId) ? 0 : parsedId;
                    }

                    let customerName: string | null = null;
                    if (order.partnerId) {
                        customerName = customerNameMap.get(order.partnerId) || null;
                    }
                    if (!customerName && order.note) {
                        const noteMatch = order.note.match(/Customer:\s*([^,\n]+)/);
                        if (noteMatch && noteMatch[1]) {
                            customerName = noteMatch[1].trim();
                        }
                    }
                    if (!customerName && order.partnerId) {
                        customerName = `Customer ${order.partnerId}`;
                    }

                    const localOrderLines = await orderLinesCollection.query(Q.where('order_id', order.id)).fetch();

                    const mappedLines = localOrderLines.map((line: OrderLine) => ({
                        id: line.odooId || line.id,
                        product_id: [line.productId, line.fullProductName || line.productName],
                        full_product_name: line.fullProductName || line.productName,
                        qty: line.qty,
                        price_unit: line.priceUnit,
                        price_subtotal: line.priceSubtotal,
                        price_subtotal_incl: line.priceSubtotalIncl,
                        discount: line.discount,
                        pack_lot_ids: line.packLotIds ? (typeof line.packLotIds === 'string' ? JSON.parse(line.packLotIds) : line.packLotIds) : [],
                        isFreeItem: line.isFreeItem || false,
                        refund_reason: line.refundReason,
                        refund_type: line.refundType,
                    }));

                    return {
                        id: orderId,
                        name: order.posReference,
                        pos_reference: order.posReference,
                        app_order_id: order.appOrderId,
                        partner_id: order.partnerId ? [order.partnerId, customerName || `Customer ${order.partnerId}`] : null,
                        session_id: [order.sessionId, `Session ${order.sessionId}`],
                        config_id: [order.configId, `Config ${order.configId}`],
                        user_id: [order.userId, order.cashierName],
                        create_uid: [order.userId, order.cashierName],
                        amount_total: order.amountTotal,
                        amount_tax: order.amountTax || 0,
                        amount_paid: order.amountPaid || 0,
                        amount_return: order.amountReturn || 0,
                        state: order.isSynced ? 'paid' : 'draft',
                        date_order: order.dateOrder.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''),
                        sequence_number: order.sequenceNumber,
                        note: order.note,
                        lines: mappedLines,
                        statement_ids: [],
                        _isUnsynced: !order.isSynced,
                        _needsSync: order.needsSync,
                        _watermelonId: order.id,
                        _localOdooId: order.odooId || 0,
                        _canSync: !order.isSynced && order.needsSync && (!order.odooId || order.odooId === 0),
                    } as POSOrder & {
                        _isUnsynced?: boolean;
                        _needsSync?: boolean;
                        _watermelonId?: string;
                        _localOdooId?: number;
                        _canSync?: boolean;
                    };
                }));
            });

            console.log(`✅ Loaded ${unsyncedOrders.length} unsynced orders from local database`);
            const allOrders = [...syncedOrders];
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
            allOrders.sort((a, b) => {
                try {
                    const dateA = new Date(a.date_order.replace(' ', 'T') + (a.date_order.includes('Z') ? '' : 'Z'));
                    const dateB = new Date(b.date_order.replace(' ', 'T') + (b.date_order.includes('Z') ? '' : 'Z'));
                    return dateB.getTime() - dateA.getTime();
                } catch (error) {
                    console.error('Error sorting orders by date:', error);
                    return 0;
                }
            });
            setOrders(allOrders);
        } catch (error) {
            console.error('Error loading orders:', error);
            Alert.alert('Error', 'Failed to load orders');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadOrders();
    }, [loadOrders]);

    const onRefresh = async () => {
        console.log('🔄 Triggering explicit refresh to fetch orders...');
        setRefreshing(true);
        try {
            const configId = await getCurrentConfigId();
            if (!configId) {
                await OrderService.getInstance().syncWithServer();
            }
            await loadOrders();
        } catch (error) {
            console.error('Error refreshing orders:', error);
            await loadOrders();
        } finally {
            setRefreshing(false);
        }
    };

    const dateBoundaries = useMemo(() => {
        const now = new Date();
        const SL_OFFSET = 5.5 * 60 * 60 * 1000;
        const nowUtcMs = now.getTime();
        const nowSlMs = nowUtcMs + SL_OFFSET;
        const nowSl = new Date(nowSlMs);

        const todayStartSl = new Date(Date.UTC(
            nowSl.getUTCFullYear(),
            nowSl.getUTCMonth(),
            nowSl.getUTCDate(),
            0, 0, 0, 0
        ));

        const todayStart = new Date(todayStartSl.getTime() - SL_OFFSET);
        const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000 - 1);
        const weekStart = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000);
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

    const searchInOrder = useCallback((order: POSOrder, query: string): boolean => {
        if (order.name?.toLowerCase().includes(query)) {
            return true;
        }
        if (order.pos_reference?.toLowerCase().includes(query)) {
            return true;
        }
        if (order.partner_id && Array.isArray(order.partner_id) &&
            order.partner_id[1]?.toLowerCase().includes(query)) {
            return true;
        }
        const cashierField = order.create_uid || order.user_id;
        if (cashierField && Array.isArray(cashierField) &&
            cashierField[1]?.toLowerCase().includes(query)) {
            return true;
        }
        const dateStr = formatSriLankanDateTime(order.date_order);
        if (dateStr.toLowerCase().includes(query)) {
            return true;
        }
        if (order.amount_total.toString().includes(query)) {
            return true;
        }
        if (order.account_move) {
            if (Array.isArray(order.account_move) && order.account_move[1]?.toLowerCase().includes(query)) {
                return true;
            }
            if (typeof order.account_move === 'string' && (order.account_move as string).toLowerCase().includes(query)) {
                return true;
            }
        }
        if (order.invoice_payment_state && String(order.invoice_payment_state).toLowerCase().includes(query)) {
            return true;
        }
        const statusInfo = getOrderStatusInfo(order, (order as any)._isUnsynced);
        if (statusInfo.label.toLowerCase().includes(query)) {
            return true;
        }

        return false;
    }, []);

    const filteredOrders = useMemo(() => {
        let filtered = orders;
        if (filterType !== 'all') {
            filtered = filtered.filter(order => {
                try {
                    let dateStr = order.date_order;
                    if (dateStr.includes(' ') && !dateStr.includes('T')) {
                        dateStr = dateStr.replace(' ', 'T') + 'Z';
                    }
                    else if (dateStr.includes('T') && !dateStr.endsWith('Z')) {
                        dateStr = dateStr + 'Z';
                    }

                    const orderDate = new Date(dateStr);
                    const orderDateMs = orderDate.getTime();

                    if (isNaN(orderDateMs)) {
                        console.warn(`Invalid date for order ${order.pos_reference}: ${order.date_order}`);
                        return true;
                    }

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
                } catch (error) {
                    console.error(`Error parsing date for order ${order.pos_reference}:`, error);
                    return true;
                }
            });
        }

        if (statusFilter !== 'all') {
            filtered = filtered.filter(order => {
                const isUnsynced = (order as any)._isUnsynced;
                const statusInfo = getOrderStatusInfo(order, isUnsynced);
                const label = statusInfo.label;
                const invState = order.invoice_payment_state ? String(order.invoice_payment_state).toLowerCase() : '';

                switch (statusFilter) {
                    case 'paid':
                        return label.includes('PAID') || order.state === 'paid' || order.state === 'done';
                    case 'inv_paid':
                        return label === 'INVOICED (PAID)' || (order.state === 'invoiced' && invState === 'paid');
                    case 'inv_partial':
                        return label === 'INVOICED (PARTIAL)' || (order.state === 'invoiced' && (invState === 'partial' || invState === 'partially_paid'));
                    case 'inv_not_paid':
                        return label === 'INVOICED (UNPAID)' || (order.state === 'invoiced' && invState === 'not_paid');
                    case 'inv_in_payment':
                        return label === 'INVOICED (IN PAYMENT)' || (order.state === 'invoiced' && invState === 'in_payment');
                    case 'draft':
                        return isUnsynced || order.state === 'draft' || label === 'DRAFT' || label === 'UNSYNCED';
                    default:
                        return true;
                }
            });
        }

        if (debouncedSearchQuery.trim()) {
            const query = debouncedSearchQuery.toLowerCase().trim();
            filtered = filtered.filter(order => searchInOrder(order, query));
        }

        return filtered;
    }, [orders, debouncedSearchQuery, filterType, statusFilter, dateBoundaries, searchInOrder]);

    const totalAmount = useMemo(() => {
        return filteredOrders.reduce((sum, order) => sum + order.amount_total, 0);
    }, [filteredOrders]);

    const monthWiseSummary = useMemo(() => {
        const summary: Record<string, { count: number, total: number, dateValue: number }> = {};
        const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

        orders.forEach(order => {
            try {
                let dateStr = order.date_order;
                if (dateStr.includes(' ') && !dateStr.includes('T')) {
                    dateStr = dateStr.replace(' ', 'T') + 'Z';
                } else if (dateStr.includes('T') && !dateStr.endsWith('Z')) {
                    dateStr = dateStr + 'Z';
                }
                const orderDate = new Date(dateStr);
                if (isNaN(orderDate.getTime())) return;

                const monthYear = `${months[orderDate.getMonth()]} ${orderDate.getFullYear()}`;

                if (!summary[monthYear]) {
                    summary[monthYear] = { count: 0, total: 0, dateValue: orderDate.getFullYear() * 100 + orderDate.getMonth() };
                }
                summary[monthYear].count += 1;
                summary[monthYear].total += order.amount_total;
            } catch (error) {
                // Ignore parsing errors
            }
        });

        // Sort by date descending (newest month first)
        return Object.entries(summary)
            .map(([monthYear, data]) => ({
                monthYear,
                count: data.count,
                total: data.total,
                dateValue: data.dateValue
            }))
            .sort((a, b) => b.dateValue - a.dateValue);
    }, [orders]);

    const handleOrderPress = useCallback((order: POSOrder) => {
        navigation.navigate('ReprintReceipt', {
            order,
        });
    }, [navigation]);

    const handleSyncOrder = useCallback(async (order: POSOrder) => {
        const orderKey = order.pos_reference || order.id?.toString() || 'unknown';

        if (syncingOrderIds.has(orderKey)) {
            return;
        }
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
            const orderIdToSync = (order as any)._watermelonId || order.id?.toString();
            if (!orderIdToSync || orderIdToSync === 'NaN' || orderIdToSync === '0') {
                Alert.alert(
                    'Invalid Order',
                    'This order has an invalid ID and cannot be synced. Please contact support.',
                    [{ text: 'OK' }]
                );
                return;
            }

            const localOrder = await database.get<Order>('orders').find(orderIdToSync);
            if (localOrder.isSynced && localOrder.odooId && localOrder.odooId > 0) {
                Alert.alert(
                    'Already Synced',
                    `Order ${localOrder.posReference} is already synced to the server.`,
                    [{ text: 'OK' }]
                );
                await loadOrders();
                return;
            }

            const result = await OdooSyncService.syncSingleOrder(orderIdToSync);

            if (result.success) {
                Alert.alert(
                    'Sync Successful',
                    result.message,
                    [{ text: 'OK' }]
                );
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
    const keyExtractor = useCallback((item: POSOrder) => {
        return `order-${item.pos_reference || item.id || Math.random()}`;
    }, []);

    const renderOrderItem = useCallback(({ item }: { item: POSOrder }) => {
        const isUnsynced = (item as any)._isUnsynced;
        const canSync = (item as any)._canSync ?? isUnsynced;
        const statusInfo = getOrderStatusInfo(item, isUnsynced);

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
                            {formatSriLankanDateTime(item.date_order)}
                        </Text>
                    </View>
                    <View style={styles.orderAmount}>
                        <Text style={styles.amountText}>LKR {item.amount_total.toFixed(2)}</Text>
                        <View style={[
                            styles.statusBadge,
                            { backgroundColor: statusInfo.color },
                        ]}>
                            <Text style={styles.statusText}>
                                {statusInfo.label}
                            </Text>
                        </View>
                    </View>
                </View>

                <View style={styles.orderDetails}>
                    {item.partner_id && Array.isArray(item.partner_id) && (
                        <View style={styles.detailRow}>
                            <UserIcon width={16} height={16} color="#6B7280" />
                            <Text style={styles.detailText}>Customer: {item.partner_id[1]}</Text>
                        </View>
                    )}

                    {(item.create_uid || item.user_id) && Array.isArray(item.create_uid || item.user_id) && (
                        <View style={styles.detailRow}>
                            <UserIcon width={16} height={16} color="#6B7280" />
                            <Text style={styles.detailText}>Cashier: {(item.create_uid || item.user_id)[1]}</Text>
                        </View>
                    )}

                    {item.account_move && Array.isArray(item.account_move) && item.account_move[1] && (
                        <View style={styles.detailRow}>
                            <ReceiptIcon width={16} height={16} color="#875A7B" />
                            <Text style={styles.detailText}>Invoice: {item.account_move[1]}</Text>
                        </View>
                    )}

                    {item.lines && Array.isArray(item.lines) && item.lines.length > 0 && (
                        <Text style={styles.itemsText}>
                            {item.lines.length} item{item.lines.length > 1 ? 's' : ''}
                        </Text>
                    )}
                </View>

                <View style={styles.orderFooter}>
                    {canSync ? (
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
                barStyle="light-content"
                backgroundColor="#7E4A75"
                translucent={false}
            />
            <View style={[styles.header, {
                paddingTop: Math.max(insets.top, 15),
            }]}>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => navigation.goBack()}
                >
                    <ArrowLeftIcon width={24} height={24} color="#FFFFFF" />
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
                        color={refreshing ? 'rgba(255,255,255,0.4)' : '#FFFFFF'}
                    />
                </TouchableOpacity>
            </View>

            <View style={styles.searchContainer}>
                <View style={styles.searchBar}>
                    <SearchIcon width={20} height={20} color="#6B7280" />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search by order ref, customer, date..."
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        returnKeyType="search"
                    />
                </View>
            </View>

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

            <View style={styles.statusFilterContainer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.statusFilterScrollContent}>
                    <StatusFilterButton
                        type="all"
                        label="All Statuses"
                        activeType={statusFilter}
                        badgeColor="#875A7B"
                        onPress={handleStatusFilterChange}
                    />
                    <StatusFilterButton
                        type="paid"
                        label="Paid"
                        activeType={statusFilter}
                        badgeColor="#4F9D69"
                        onPress={handleStatusFilterChange}
                    />
                    <StatusFilterButton
                        type="inv_paid"
                        label="Invoiced (Paid)"
                        activeType={statusFilter}
                        badgeColor="#2E7D32"
                        onPress={handleStatusFilterChange}
                    />
                    <StatusFilterButton
                        type="inv_partial"
                        label="Invoiced (Partial)"
                        activeType={statusFilter}
                        badgeColor="#D97706"
                        onPress={handleStatusFilterChange}
                    />
                    <StatusFilterButton
                        type="inv_not_paid"
                        label="Invoiced (Unpaid)"
                        activeType={statusFilter}
                        badgeColor="#DC2626"
                        onPress={handleStatusFilterChange}
                    />
                    <StatusFilterButton
                        type="inv_in_payment"
                        label="Invoiced (In Payment)"
                        activeType={statusFilter}
                        badgeColor="#0288D1"
                        onPress={handleStatusFilterChange}
                    />
                    <StatusFilterButton
                        type="draft"
                        label="Draft / Offline"
                        activeType={statusFilter}
                        badgeColor="#6c757d"
                        onPress={handleStatusFilterChange}
                    />
                </ScrollView>
            </View>

            <View style={styles.summaryContainer}>
                <View style={styles.summaryRow}>
                    <Text style={styles.summaryText}>
                        {filteredOrders.length} order{filteredOrders.length !== 1 ? 's' : ''} found
                        {debouncedSearchQuery ? ` for "${debouncedSearchQuery}"` : ''}
                    </Text>
                    <View style={styles.summaryRightSection}>
                        <Text style={styles.totalAmountText}>
                            LKR {totalAmount.toFixed(2)}
                        </Text>
                        <TouchableOpacity
                            style={styles.summaryPopupButton}
                            onPress={() => setShowSummaryModal(true)}
                        >
                            <CalendarIcon width={16} height={16} color="#875A7B" />
                            <Text style={styles.summaryPopupButtonText}>Summary</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>

            {loading ? (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#875A7B" />
                    <Text style={styles.loadingText}>Loading orders...</Text>
                </View>
            ) : filteredOrders.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <ReceiptIcon width={48} height={48} color="#D0C6CC" />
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
                    removeClippedSubviews={true}
                    maxToRenderPerBatch={10}
                    updateCellsBatchingPeriod={50}
                    initialNumToRender={15}
                    windowSize={10}
                    getItemLayout={undefined}
                />
            )}

            <Modal
                visible={showSummaryModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowSummaryModal(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setShowSummaryModal(false)}
                >
                    <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Month-wise Summary</Text>
                            <TouchableOpacity onPress={() => setShowSummaryModal(false)}>
                                <CloseIcon height={24} width={24} color="#6B7280" />
                            </TouchableOpacity>
                        </View>

                        <ScrollView style={styles.modalBody}>
                            {monthWiseSummary.length === 0 ? (
                                <Text style={styles.noDataText}>No orders available</Text>
                            ) : (
                                monthWiseSummary.map((item, index) => (
                                    <View key={index} style={styles.summaryItemRow}>
                                        <View style={styles.summaryItemLeft}>
                                            <Text style={styles.summaryMonthText}>{item.monthYear}</Text>
                                            <Text style={styles.summaryCountText}>{item.count} orders</Text>
                                        </View>
                                        <Text style={styles.summaryItemTotal}>
                                            LKR {item.total.toFixed(2)}
                                        </Text>
                                    </View>
                                ))
                            )}
                        </ScrollView>
                    </View>
                </TouchableOpacity>
            </Modal>
        </SafeAreaView>
    );
};

const getOrderStatusInfo = (order: POSOrder, isUnsynced?: boolean): { label: string; color: string } => {
    if (isUnsynced) {
        return { label: 'UNSYNCED', color: '#6c757d' };
    }

    const state = (order.state || '').toLowerCase();
    const invState = order.invoice_payment_state ? String(order.invoice_payment_state).toLowerCase() : null;

    if (state === 'invoiced' || order.account_move) {
        if (invState === 'paid') {
            return { label: 'INVOICED (PAID)', color: '#2E7D32' };
        } else if (invState === 'in_payment') {
            return { label: 'INVOICED (IN PAYMENT)', color: '#0288D1' };
        } else if (invState === 'partial' || invState === 'partially_paid') {
            return { label: 'INVOICED (PARTIAL)', color: '#D97706' };
        } else if (invState === 'not_paid') {
            return { label: 'INVOICED (UNPAID)', color: '#DC2626' };
        } else if (invState === 'reversed') {
            return { label: 'INVOICED (REVERSED)', color: '#6B7280' };
        } else {
            return { label: 'INVOICED', color: '#875A7B' };
        }
    }

    switch (state) {
        case 'paid':
            return { label: 'PAID', color: '#4F9D69' };
        case 'done':
            return { label: 'POSTED', color: '#4F9D69' };
        case 'draft':
            return { label: 'DRAFT', color: '#6c757d' };
        case 'cancel':
            return { label: 'CANCELLED', color: '#C0394A' };
        default:
            return { label: state.toUpperCase() || 'UNKNOWN', color: '#875A7B' };
    }
};

const getStatusColor = (status: string): string => {
    switch (status.toLowerCase()) {
        case 'paid':
            return '#4F9D69';
        case 'draft':
            return '#6c757d';
        case 'invoiced':
            return '#875A7B';
        case 'cancel':
            return '#C0394A';
        default:
            return '#875A7B';
    }
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F5F4FA',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingBottom: 14,
        backgroundColor: '#7E4A75',
        borderBottomLeftRadius: 22,
        borderBottomRightRadius: 22,
        elevation: 4,
        minHeight: 62,
    },
    backButton: {
        padding: 8,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.12)',
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: '#FFFFFF',
        flex: 1,
        textAlign: 'center',
        letterSpacing: 0.3,
    },
    refreshButton: {
        padding: 8,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.12)',
    },
    searchContainer: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: '#fff',
    },
    searchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#F5F4FA',
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderWidth: 1,
        borderColor: '#E6E1F0',
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 16,
        color: '#212529',
    },
    filtersContainer: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: '#fff',
        borderBottomWidth: 1,
        borderBottomColor: '#E3DCE1',
    },
    filterButton: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        marginRight: 8,
        borderRadius: 20,
        backgroundColor: '#FAF9FB',
        borderWidth: 1,
        borderColor: '#E3DCE1',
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
    statusFilterContainer: {
        backgroundColor: '#fff',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#E3DCE1',
    },
    statusFilterScrollContent: {
        paddingHorizontal: 16,
    },
    statusFilterChip: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        marginRight: 8,
        borderRadius: 20,
        backgroundColor: '#FAF9FB',
        borderWidth: 1,
        borderColor: '#E3DCE1',
    },
    statusFilterChipText: {
        fontSize: 13,
        color: '#4B5563',
        fontWeight: '500',
    },
    activeStatusFilterChipText: {
        color: '#fff',
        fontWeight: '600',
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
    summaryRightSection: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    summaryPopupButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FAF9FB',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
        marginLeft: 10,
        borderWidth: 1,
        borderColor: '#E3DCE1',
    },
    summaryPopupButtonText: {
        fontSize: 12,
        color: '#875A7B',
        fontWeight: 'bold',
        marginLeft: 4,
    },
    totalAmountText: {
        fontSize: 14,
        color: '#875A7B',
        fontWeight: 'bold',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalContent: {
        width: '85%',
        maxHeight: '70%',
        backgroundColor: '#fff',
        borderRadius: 16,
        overflow: 'hidden',
        elevation: 5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#E3DCE1',
        backgroundColor: '#FAF9FB',
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#212529',
    },
    modalBody: {
        padding: 16,
    },
    noDataText: {
        textAlign: 'center',
        fontSize: 16,
        color: '#6c757d',
        padding: 20,
    },
    summaryItemRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f1f1',
    },
    summaryItemLeft: {
        flex: 1,
    },
    summaryMonthText: {
        fontSize: 16,
        fontWeight: '600',
        color: '#212529',
        marginBottom: 4,
    },
    summaryCountText: {
        fontSize: 13,
        color: '#6c757d',
    },
    summaryItemTotal: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#875A7B',
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: 12,
        fontSize: 16,
        color: '#6B7280',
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
        color: '#6B7280',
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
        backgroundColor: '#FFFFFF',
        marginHorizontal: 14,
        marginVertical: 6,
        borderRadius: 18,
        padding: 16,
        borderWidth: 1,
        borderColor: '#E6E1F0',
        borderTopWidth: 3,
        borderTopColor: '#7E4A75',
        elevation: 2,
        shadowColor: '#1E1B4B',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
    },
    orderHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 12,
    },
    orderInfo: {
        flex: 1,
        minWidth: 0,
        marginRight: 10,
    },
    orderReference: {
        fontSize: 15,
        fontWeight: 'bold',
        color: '#212529',
        marginBottom: 4,
        flexShrink: 1,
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
        flexShrink: 0,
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
        borderRadius: 18,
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
        color: '#6B7280',
    },
    itemsText: {
        fontSize: 14,
        color: '#6B7280',
        fontStyle: 'italic',
    },
    orderFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: '#FAF9FB',
    },
    reprintText: {
        marginLeft: 6,
        fontSize: 14,
        color: '#875A7B',
        fontWeight: '500',
    },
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
        borderRadius: 16,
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
        backgroundColor: '#875A7B',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 18,
        minWidth: 120,
        justifyContent: 'center',
    },
    syncButtonText: {
        marginLeft: 6,
        fontSize: 14,
        color: '#fff',
        fontWeight: '600',
    },
});

export default OrderListScreen;




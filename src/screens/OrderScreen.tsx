import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    RefreshControl,
    ActivityIndicator,
    Alert,
} from 'react-native';
import {
    ArrowLeftIcon,
    RefreshIcon,
    ShoppingCartIcon,
    ChevronUpIcon,
    ChevronDownIcon,
} from '../components/common/SvgIcons';
import SessionOrderService from '../services/SessionOrderService';
import SessionOrder from '../database/models/SessionOrder';
import SessionOrderLine from '../database/models/SessionOrderLine';

interface SessionOrdersScreenProps {
    navigation: any;
    route: any;
}

const SessionOrdersScreen: React.FC<SessionOrdersScreenProps> = ({ navigation, route }) => {
    const [orders, setOrders] = useState<SessionOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());

    const sessionId = route.params?.sessionId;

    useEffect(() => {
        loadOrders();
    }, []);

    const loadOrders = async () => {
        try {
            setLoading(true);
            const storedOrders = await SessionOrderService.getStoredSessionOrders();
            setOrders(storedOrders);
        } catch (error) {
            console.error('Error loading orders:', error);
            Alert.alert('Error', 'Failed to load orders');
        } finally {
            setLoading(false);
        }
    };

    const refreshOrders = async () => {
        if (!sessionId) {
            return;
        }

        try {
            setRefreshing(true);
            await SessionOrderService.fetchSessionOrders(sessionId);
            await loadOrders();
        } catch (error) {
            console.error('Error refreshing orders:', error);
            Alert.alert('Error', 'Failed to refresh orders');
        } finally {
            setRefreshing(false);
        }
    };

    const toggleOrderExpansion = (orderId: string) => {
        const newExpanded = new Set(expandedOrders);
        if (newExpanded.has(orderId)) {
            newExpanded.delete(orderId);
        } else {
            newExpanded.add(orderId);
        }
        setExpandedOrders(newExpanded);
    };

    const formatCurrency = (amount: number) => {
        return `$${amount.toFixed(2)}`;
    };

    const formatDate = (date: Date) => {
        return date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
    };

    const renderOrderItem = ({ item }: { item: SessionOrder }) => {
        const isExpanded = expandedOrders.has(item.id);

        return (
            <View style={styles.orderCard}>
                <TouchableOpacity
                    style={styles.orderHeader}
                    onPress={() => toggleOrderExpansion(item.id)}
                >
                    <View style={styles.orderInfo}>
                        <Text style={styles.orderReference}>{item.posReference}</Text>
                        <Text style={styles.orderDate}>{formatDate(item.dateOrder)}</Text>
                        {item.partnerName && (
                            <Text style={styles.customerName}>Customer: {item.partnerName}</Text>
                        )}
                    </View>
                    <View style={styles.orderAmount}>
                        <Text style={styles.amountText}>{formatCurrency(item.amountTotal)}</Text>
                        <View style={[styles.statusBadge, getStatusStyle(item.state)]}>
                            <Text style={styles.statusText}>{item.state.toUpperCase()}</Text>
                        </View>
                    </View>
                    {isExpanded ? (
                        <ChevronUpIcon width={24} height={24} color="#666" />
                    ) : (
                        <ChevronDownIcon width={24} height={24} color="#666" />
                    )}
                </TouchableOpacity>

                {isExpanded && (
                    <OrderDetails order={item} />
                )}
            </View>
        );
    };

    const getStatusStyle = (state: string) => {
        switch (state) {
            case 'paid':
                return { backgroundColor: '#28a745' };
            case 'draft':
                return { backgroundColor: '#6c757d' };
            case 'cancel':
                return { backgroundColor: '#dc3545' };
            default:
                return { backgroundColor: '#17a2b8' };
        }
    };

    if (loading) {
        return (
            <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color="#875A7B" />
                <Text style={styles.loadingText}>Loading orders...</Text>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => navigation.goBack()}
                >
                    <ArrowLeftIcon width={24} height={24} color="#fff" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Session Orders</Text>
                <TouchableOpacity
                    style={styles.refreshButton}
                    onPress={refreshOrders}
                >
                    <RefreshIcon width={24} height={24} color="#fff" />
                </TouchableOpacity>
            </View>

            <View style={styles.summary}>
                <Text style={styles.summaryText}>Total Orders: {orders.length}</Text>
            </View>

            <FlatList
                data={orders}
                keyExtractor={(item) => item.id}
                renderItem={renderOrderItem}
                contentContainerStyle={styles.listContainer}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={refreshOrders}
                        colors={['#875A7B']}
                    />
                }
                ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                        <ShoppingCartIcon width={64} height={64} color="#ccc" />
                        <Text style={styles.emptyText}>No orders found</Text>
                        <Text style={styles.emptySubtext}>Pull to refresh or check your connection</Text>
                    </View>
                }
            />
        </View>
    );
};

const OrderDetails: React.FC<{ order: SessionOrder }> = ({ order }) => {
    const [orderLines, setOrderLines] = useState<SessionOrderLine[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        loadOrderLines();
    }, []);

    const loadOrderLines = async () => {
        try {
            // Access the related order lines directly
            const lines = order.orderLinesRelation || [];
            setOrderLines(lines); // Ensure it's always an array
        } catch (error) {
            console.error('Error loading order lines:', error);
            setOrderLines([]); // Set empty array as fallback
        } finally {
            setLoading(false);
        }
    };

    if (loading) {
        return (
            <View style={styles.detailsLoading}>
                <ActivityIndicator size="small" color="#875A7B" />
            </View>
        );
    }

    return (
        <View style={styles.orderDetails}>
            <Text style={styles.detailsTitle}>Order Items:</Text>
            {orderLines && orderLines.length > 0 ? (
                orderLines.map((line) => (
                    <View key={line.id} style={styles.orderLineItem}>
                        <View style={styles.lineInfo}>
                            <Text style={styles.productName}>{line.productName}</Text>
                            <Text style={styles.lineDetails}>
                                Qty: {line.qty} × ${line.priceUnit.toFixed(2)}
                                {line.discount > 0 && ` (${line.discount}% off)`}
                            </Text>
                        </View>
                        <Text style={styles.lineTotal}>
                            ${line.priceSubtotalIncl.toFixed(2)}
                        </Text>
                    </View>
                ))
            ) : (
                <View style={styles.emptyLinesContainer}>
                    <Text style={styles.emptyLinesText}>No order items found</Text>
                </View>
            )}

            <View style={styles.orderTotals}>
                <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Subtotal:</Text>
                    <Text style={styles.totalValue}>
                        ${(order.amountTotal - order.amountTax).toFixed(2)}
                    </Text>
                </View>
                <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Tax:</Text>
                    <Text style={styles.totalValue}>${order.amountTax.toFixed(2)}</Text>
                </View>
                <View style={[styles.totalRow, styles.finalTotal]}>
                    <Text style={styles.finalTotalLabel}>Total:</Text>
                    <Text style={styles.finalTotalValue}>${order.amountTotal.toFixed(2)}</Text>
                </View>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f8f9fa',
    },
    header: {
        backgroundColor: '#875A7B',
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 16,
        paddingHorizontal: 16,
        paddingTop: 40,
    },
    backButton: {
        marginRight: 16,
    },
    headerTitle: {
        flex: 1,
        fontSize: 18,
        fontWeight: '600',
        color: '#fff',
    },
    refreshButton: {
        marginLeft: 16,
    },
    summary: {
        backgroundColor: '#fff',
        padding: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#e9ecef',
    },
    summaryText: {
        fontSize: 16,
        fontWeight: '500',
        color: '#333',
    },
    listContainer: {
        padding: 16,
    },
    orderCard: {
        backgroundColor: '#fff',
        borderRadius: 8,
        marginBottom: 12,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
    },
    orderHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
    },
    orderInfo: {
        flex: 1,
    },
    orderReference: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
        marginBottom: 4,
    },
    orderDate: {
        fontSize: 14,
        color: '#666',
        marginBottom: 2,
    },
    customerName: {
        fontSize: 14,
        color: '#875A7B',
    },
    orderAmount: {
        alignItems: 'flex-end',
        marginRight: 8,
    },
    amountText: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
        marginBottom: 4,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12,
    },
    statusText: {
        color: '#fff',
        fontSize: 12,
        fontWeight: '500',
    },
    orderDetails: {
        borderTopWidth: 1,
        borderTopColor: '#e9ecef',
        padding: 16,
    },
    detailsTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
        marginBottom: 12,
    },
    orderLineItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#f1f1f1',
    },
    lineInfo: {
        flex: 1,
    },
    productName: {
        fontSize: 14,
        fontWeight: '500',
        color: '#333',
    },
    lineDetails: {
        fontSize: 12,
        color: '#666',
        marginTop: 2,
    },
    lineTotal: {
        fontSize: 14,
        fontWeight: '500',
        color: '#333',
    },
    orderTotals: {
        marginTop: 12,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: '#e9ecef',
    },
    totalRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 4,
    },
    totalLabel: {
        fontSize: 14,
        color: '#666',
    },
    totalValue: {
        fontSize: 14,
        color: '#333',
    },
    finalTotal: {
        marginTop: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: '#e9ecef',
    },
    finalTotalLabel: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
    },
    finalTotalValue: {
        fontSize: 16,
        fontWeight: '600',
        color: '#875A7B',
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: 16,
        fontSize: 16,
        color: '#666',
    },
    detailsLoading: {
        padding: 16,
        alignItems: 'center',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 60,
    },
    emptyText: {
        fontSize: 18,
        fontWeight: '500',
        color: '#666',
        marginTop: 16,
    },
    emptySubtext: {
        fontSize: 14,
        color: '#999',
        marginTop: 4,
    },
    emptyLinesContainer: {
        padding: 16,
        alignItems: 'center',
    },
    emptyLinesText: {
        fontSize: 14,
        color: '#999',
        fontStyle: 'italic',
    },
});

export default SessionOrdersScreen;

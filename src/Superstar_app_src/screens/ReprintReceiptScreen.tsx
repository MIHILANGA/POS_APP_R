import React, { useState, useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Alert,
    ActivityIndicator,
    Image,
    SafeAreaView,
    TextInput,
    StatusBar,
    Platform,
    Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../App';
import {
    ArrowLeftIcon,
    PrintIcon,
    MailIcon,
    ShareIcon,
    RefundIcon,
} from '../components/common/SvgIcons';
import { CompanyService } from '../services/CompanyService';
import { NetworkService } from '../services/NetworkService';
import { captureRef } from 'react-native-view-shot';
import RNPrint from 'react-native-print';
import OrderRepository from '../database/repo/OrderRepository';

type Props = StackScreenProps<RootStackParamList, 'ReprintReceipt'>;

interface CompanyData {
    name: string;
    address: string[];
    phone: string | null;
    email: string | null;
    website: string | null;
    vat: string | null;
    logo: string | null;
    currencySymbol: string;
}

const ReprintReceiptScreen: React.FC<Props> = ({ route, navigation }) => {
    const { order } = route.params;
    const [loading, setLoading] = useState(true);
    const [printing, setPrinting] = useState(false);
    const [sending, setSending] = useState(false);
    const [email, setEmail] = useState('');
    const [companyData, setCompanyData] = useState<CompanyData | null>(null);
    const [fetchedOrderData, setFetchedOrderData] = useState<any>(null);
    const [orderLines, setOrderLines] = useState<any[]>([]);
    const [rawOrderLines, setRawOrderLines] = useState<any[]>([]); // Store raw line data for refund
    const [paymentLines, setPaymentLines] = useState<any[]>([]);
    const [showRefundTypeModal, setShowRefundTypeModal] = useState(false);
    const [isOnline, setIsOnline] = useState(false);
    const receiptRef = useRef<View>(null);
    
    // Get safe area insets
    const insets = useSafeAreaInsets();

    // Load complete order data including lines
    useEffect(() => {
        // Fetch complete order details from server
        const fetchOrderDetails = async (orderId: number) => {
            try {
                const networkService = NetworkService.getInstance();

                // Check if connected to server
                if (!(await networkService.isConnected())) {
                    throw new Error('No internet connection');
                }

                // Get session info
                const sessionInfo = await (networkService as any).getSessionInfo();
                const { serverAddress, session_id } = sessionInfo;

                // Create payload to fetch order with lines
                const payload = {
                    jsonrpc: '2.0',
                    method: 'call',
                    params: {
                        model: 'pos.order',
                        method: 'read',
                        args: [orderId],
                        kwargs: {
                            fields: [
                                'id', 'name', 'date_order', 'amount_total', 'state', 'partner_id',
                                'user_id', 'create_uid', 'session_id', 'config_id', 'amount_tax', 'amount_paid',
                                'amount_return', 'pos_reference', 'lines',
                            ],
                        },
                    },
                    id: new Date().getTime(),
                };

                const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/read`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Cookie': `session_id=${session_id}`,
                    },
                    body: JSON.stringify(payload),
                    credentials: 'include',
                });

                const data = await response.json();
                if (data.error) {
                    throw new Error(data.error.data?.message || 'Failed to fetch order details');
                }

                const orderData = data.result[0];

                // If order has lines, fetch line details
                let fetchedOrderLines = [];
                if (orderData.lines && orderData.lines.length > 0) {
                    console.log('🔍 Attempting to fetch line details for IDs:', orderData.lines);

                    const linePayload = {
                        jsonrpc: '2.0',
                        method: 'call',
                        params: {
                            model: 'pos.order.line',
                            method: 'read',
                            args: [orderData.lines],
                            kwargs: {
                                fields: [
                                    'id', 'product_id', 'qty', 'price_unit', 'price_subtotal',
                                    'price_subtotal_incl', 'pack_lot_ids', 'full_product_name',
                                    'product_uom_id', 'discount', 'tax_ids', 'order_id',
                                    'create_date', 'write_date',
                                ],
                            },
                        },
                        id: new Date().getTime(),
                    };

                    console.log('📤 Sending line fetch request:', JSON.stringify(linePayload, null, 2));

                    const lineResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order.line/read`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Cookie': `session_id=${session_id}`,
                        },
                        body: JSON.stringify(linePayload),
                        credentials: 'include',
                    });

                    const lineData = await lineResponse.json();
                    console.log('📥 Line fetch response:', JSON.stringify(lineData, null, 2));

                    if (lineData.error) {
                        console.error('❌ Error fetching lines:', lineData.error);
                        // Try alternative method - search_read instead of read
                        console.log('🔄 Trying search_read method for lines...');

                        const alternativePayload = {
                            jsonrpc: '2.0',
                            method: 'call',
                            params: {
                                model: 'pos.order.line',
                                method: 'search_read',
                                args: [
                                    [['id', 'in', orderData.lines]],
                                ],
                                kwargs: {
                                    fields: [
                                        'id', 'product_id', 'qty', 'price_unit', 'price_subtotal',
                                        'price_subtotal_incl', 'pack_lot_ids', 'full_product_name',
                                        'product_uom_id', 'discount', 'tax_ids', 'order_id',
                                        'create_date', 'write_date',
                                    ],
                                },
                            },
                            id: new Date().getTime(),
                        };

                        const altResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Cookie': `session_id=${session_id}`,
                            },
                            body: JSON.stringify(alternativePayload),
                            credentials: 'include',
                        });

                        const altData = await altResponse.json();
                        console.log('📥 Alternative line fetch response:', JSON.stringify(altData, null, 2));

                        if (!altData.error && altData.result) {
                            fetchedOrderLines = altData.result;
                            console.log('✅ Successfully fetched lines using search_read method');
                        }
                    } else if (lineData.result) {
                        fetchedOrderLines = lineData.result;
                        console.log('✅ Successfully fetched lines using read method');
                    }

                    if (fetchedOrderLines.length === 0) {
                        console.warn('⚠️ Still no lines found. Trying to fetch by order_id...');

                        // Try fetching by order_id as last resort
                        const orderIdPayload = {
                            jsonrpc: '2.0',
                            method: 'call',
                            params: {
                                model: 'pos.order.line',
                                method: 'search_read',
                                args: [
                                    [['order_id', '=', orderId]],
                                ],
                                kwargs: {
                                    fields: [
                                        'id', 'product_id', 'qty', 'price_unit', 'price_subtotal',
                                        'price_subtotal_incl', 'pack_lot_ids', 'full_product_name',
                                        'product_uom_id', 'discount', 'tax_ids', 'order_id',
                                        'create_date', 'write_date',
                                    ],
                                },
                            },
                            id: new Date().getTime(),
                        };

                        const orderIdResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order.line/search_read`, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Cookie': `session_id=${session_id}`,
                            },
                            body: JSON.stringify(orderIdPayload),
                            credentials: 'include',
                        });

                        const orderIdData = await orderIdResponse.json();
                        console.log('📥 Order ID line fetch response:', JSON.stringify(orderIdData, null, 2));

                        if (!orderIdData.error && orderIdData.result) {
                            fetchedOrderLines = orderIdData.result;
                            console.log('✅ Successfully fetched lines using order_id search');
                        }
                    }
                }

                // Fetch payment details for this order
                let paymentData = [];
                const paymentSearchPayload = {
                    jsonrpc: '2.0',
                    method: 'call',
                    params: {
                        model: 'pos.payment',
                        method: 'search_read',
                        args: [
                            [['pos_order_id', '=', orderId]],
                        ],
                        kwargs: {
                            fields: [
                                'id', 'amount', 'payment_method_id', 'payment_date', 'payment_status',
                            ],
                        },
                    },
                    id: new Date().getTime(),
                };

                const paymentResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.payment/search_read`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Cookie': `session_id=${session_id}`,
                    },
                    body: JSON.stringify(paymentSearchPayload),
                    credentials: 'include',
                });

                const paymentResponseData = await paymentResponse.json();
                if (!paymentResponseData.error && paymentResponseData.result) {
                    paymentData = paymentResponseData.result;
                }

                return { order: orderData, lines: fetchedOrderLines, payments: paymentData };
            } catch (error) {
                console.error('Error fetching order details:', error);
                throw error;
            }
        };

        const loadOrderData = async () => {
            try {
                setLoading(true);

                // Check network status first
                const networkService = NetworkService.getInstance();
                const networkStatus = await networkService.isConnected();
                setIsOnline(networkStatus);
                console.log('📶 Network status:', networkStatus ? 'Online' : 'Offline');

                // Load company data
                const company = await CompanyService.getCompanyForReceipt();
                setCompanyData(company);

                // Try to fetch detailed order lines from server
                let lines = [];
                let payments = [];

                try {
                    const serverData = await fetchOrderDetails(order.id);

                    console.log('🔍 Server response:', JSON.stringify(serverData, null, 2));

                    // Store the fetched order data
                    setFetchedOrderData(serverData.order);

                    // Handle order lines
                    if (serverData.lines && serverData.lines.length > 0) {
                        // Store raw lines for refund processing
                        setRawOrderLines(serverData.lines);
                        
                        lines = await Promise.all(serverData.lines.map(async (line: any) => {
                            // Fetch actual lot numbers using offline-friendly method
                            let actualLotNumbers: string[] = [];
                            if (line.pack_lot_ids && line.pack_lot_ids.length > 0) {
                                actualLotNumbers = await getLotNumbersOfflineFriendly(line.pack_lot_ids, line.id);
                            }

                            return {
                                id: line.id,
                                name: line.full_product_name || (Array.isArray(line.product_id) ? line.product_id[1] : 'Unknown Product'),
                                quantity: line.qty || 1,
                                price: line.price_unit || 0,
                                total: line.price_subtotal_incl || line.price_subtotal || 0,
                                lot_name: actualLotNumbers.length > 0 ? actualLotNumbers.join(', ') : null,
                                has_lot: actualLotNumbers.length > 0, // Only show has_lot if we actually have lot numbers to display
                                discount: line.discount || 0,
                                product_uom: Array.isArray(line.product_uom_id) ? line.product_uom_id[1] : 'Units',
                                order_id: line.order_id,
                                create_date: line.create_date,
                                pack_lot_ids: line.pack_lot_ids || [],
                                actual_lot_numbers: actualLotNumbers,
                            };
                        }));

                        console.log('✅ Fetched order lines from server:', lines.length, 'lines with lots:', lines.filter((l: any) => l.has_lot).length);
                        console.log('📦 Mapped lines:', JSON.stringify(lines, null, 2));

                        // Store complete order data in WatermelonDB for future access
                        try {
                            const fetchedOrder = serverData.order;
                            await OrderRepository.saveOrderWithDetails({
                                odoo_id: fetchedOrder.id,
                                pos_reference: fetchedOrder.pos_reference || fetchedOrder.name,
                                partner_id: Array.isArray(fetchedOrder.partner_id) ? fetchedOrder.partner_id[0] : undefined,
                                session_id: Array.isArray(fetchedOrder.session_id) ? fetchedOrder.session_id[0] : fetchedOrder.session_id,
                                config_id: Array.isArray(fetchedOrder.config_id) ? fetchedOrder.config_id[0] : fetchedOrder.config_id,
                                user_id: Array.isArray(fetchedOrder.user_id) ? fetchedOrder.user_id[0] : fetchedOrder.user_id,
                                cashier_name: Array.isArray(fetchedOrder.create_uid) ? fetchedOrder.create_uid[1] : (Array.isArray(fetchedOrder.user_id) ? fetchedOrder.user_id[1] : 'Unknown'),
                                amount_total: fetchedOrder.amount_total,
                                amount_tax: fetchedOrder.amount_tax || 0,
                                amount_paid: fetchedOrder.amount_paid || fetchedOrder.amount_total,
                                amount_return: fetchedOrder.amount_return || 0,
                                state: fetchedOrder.state,
                                company_id: 1, // Default company ID
                                date_order: new Date(fetchedOrder.date_order),
                                sequence_number: 1,
                                orderLines: serverData.lines.map((line: any) => ({
                                    odoo_id: line.id,
                                    product_id: Array.isArray(line.product_id) ? line.product_id[0] : line.product_id,
                                    product_name: Array.isArray(line.product_id) ? line.product_id[1] : 'Unknown Product',
                                    product_uom_id: Array.isArray(line.product_uom_id) ? line.product_uom_id[0] : undefined,
                                    qty: line.qty || 1,
                                    price_unit: line.price_unit || 0,
                                    price_subtotal: line.price_subtotal || 0,
                                    price_subtotal_incl: line.price_subtotal_incl || line.price_subtotal || 0,
                                    discount: line.discount || 0,
                                    full_product_name: line.full_product_name || (Array.isArray(line.product_id) ? line.product_id[1] : 'Unknown Product'),
                                    tax_ids: JSON.stringify(line.tax_ids || []),
                                    lot_id: line.lot_id || undefined,
                                    lot_name: line.pack_lot_ids && line.pack_lot_ids.length > 0 ? `${line.pack_lot_ids.length} lot(s)` : undefined,
                                    has_lot: !!(line.pack_lot_ids && line.pack_lot_ids.length > 0),
                                    tracking: line.tracking || undefined,
                                    pack_lot_ids: JSON.stringify(line.pack_lot_ids || []),
                                })),
                                paymentLines: serverData.payments.map((payment: any) => ({
                                    odoo_id: payment.id,
                                    payment_method_id: Array.isArray(payment.payment_method_id) ? payment.payment_method_id[0] : payment.payment_method_id,
                                    payment_method_name: Array.isArray(payment.payment_method_id) ? payment.payment_method_id[1] : 'Unknown Method',
                                    payment_method_type: 'server_payment',
                                    amount: payment.amount || 0,
                                    payment_date: payment.payment_date || new Date().toISOString(),
                                    payment_status: payment.payment_status || 'paid',
                                    journal_id: 1, // Default journal ID
                                })),
                            });
                            console.log('💾 Saved order data to WatermelonDB');
                        } catch (dbError) {
                            console.warn('⚠️ Failed to save to WatermelonDB:', dbError);
                            // Continue without failing the display
                        }
                    } else {
                        console.warn('⚠️ No lines received from server, serverData.lines:', serverData.lines);

                        // If order has line IDs but no line data fetched, log for debugging
                        if (order.lines && Array.isArray(order.lines) && order.lines.length > 0) {
                            console.warn('📋 Order has line IDs but server fetch failed to get line details:', order.lines);
                        }
                    }

                    // Handle payment lines - update the order with server payment data
                    if (serverData.payments && serverData.payments.length > 0) {
                        payments = serverData.payments.map((payment: any) => ({
                            id: payment.id,
                            methodName: payment.payment_method_id?.[1] || payment.payment_method_id || 'Unknown Method',
                            methodType: 'server_payment', // Mark as server payment
                            amount: payment.amount || 0,
                            payment_date: payment.payment_date,
                            payment_status: payment.payment_status,
                        }));
                    }
                } catch (serverError) {
                    console.warn('❌ Could not fetch from server, checking WatermelonDB first:', serverError);

                    // Try to get data from WatermelonDB first
                    try {
                        const dbOrderData = await OrderRepository.getOrderByOdooId(order.id);
                        if (dbOrderData) {
                            console.log('📱 Found order data in WatermelonDB');

                            lines = dbOrderData.orderLines.map((line: any) => {
                                // Try to parse actual lot numbers from stored pack_lot_ids
                                let actualLotNumbers = [];
                                if (line.packLotIds) {
                                    try {
                                        const packLotIds = typeof line.packLotIds === 'string' ? JSON.parse(line.packLotIds) : line.packLotIds;
                                        if (Array.isArray(packLotIds) && packLotIds.length > 0) {
                                            // If lot names are stored in the array, extract them
                                            actualLotNumbers = packLotIds.map((lot: any) => {
                                                if (typeof lot === 'object' && lot.lot_name) {
                                                    return lot.lot_name;
                                                }
                                                return lot.toString();
                                            }).filter(lot => lot && lot !== 'undefined');
                                        }
                                    } catch (parseError) {
                                        console.warn('⚠️ Failed to parse pack_lot_ids:', parseError);
                                    }
                                }

                                return {
                                    id: line.odooId || line.id,
                                    name: line.fullProductName || line.productName,
                                    quantity: line.qty,
                                    price: line.priceUnit,
                                    total: line.priceSubtotalIncl || line.priceSubtotal,
                                    lot_name: actualLotNumbers.length > 0 ? actualLotNumbers.join(', ') : line.lotName,
                                    has_lot: line.hasLot || actualLotNumbers.length > 0,
                                    discount: line.discount,
                                    product_uom: 'Units', // Could be enhanced to get from product_uom_id
                                    actual_lot_numbers: actualLotNumbers,
                                };
                            });

                            payments = dbOrderData.paymentLines.map((payment: any) => ({
                                id: payment.odooId || payment.id,
                                methodName: payment.paymentMethodName,
                                methodType: payment.paymentMethodType,
                                amount: payment.amount,
                                payment_date: payment.paymentDate,
                                payment_status: payment.paymentStatus,
                            }));

                            console.log('✅ Using WatermelonDB data - lines:', lines.length, 'payments:', payments.length);
                        } else {
                            console.log('📱 No WatermelonDB data found, falling back to local order data');
                            throw new Error('No WatermelonDB data');
                        }
                    } catch (dbError) {
                        console.log('📋 Local order data:', JSON.stringify(order, null, 2));

                        // Fallback to local order data
                        if (order.lines && Array.isArray(order.lines) && order.lines.length > 0) {
                            console.log('🔄 Processing local order lines:', order.lines.length);
                            lines = order.lines.map((line: any, index: number) => {
                                console.log(`🔍 Processing line ${index}:`, JSON.stringify(line, null, 2));

                                if (Array.isArray(line)) {
                                    const lineData = line[2] || {};
                                    
                                    // Extract lot numbers if available
                                    let actualLotNumbers = [];
                                    if (lineData.pack_lot_ids && Array.isArray(lineData.pack_lot_ids)) {
                                        actualLotNumbers = lineData.pack_lot_ids.map((lot: any) => {
                                            if (typeof lot === 'object' && lot.lot_name) {
                                                return lot.lot_name;
                                            } else if (typeof lot === 'string') {
                                                return lot;
                                            }
                                            return null;
                                        }).filter((lot: any) => lot);
                                    }
                                    
                                    return {
                                        id: lineData.id || index,
                                        name: lineData.full_product_name || lineData.product_id?.[1] || lineData.name || 'Unknown Product',
                                        quantity: lineData.qty || lineData.quantity || 1,
                                        price: lineData.price_unit || lineData.price || 0,
                                        total: (lineData.qty || lineData.quantity || 1) * (lineData.price_unit || lineData.price || 0),
                                        lot_name: actualLotNumbers.length > 0 ? actualLotNumbers.join(', ') : (lineData.pack_lot_ids && lineData.pack_lot_ids.length > 0 ? `${lineData.pack_lot_ids.length} lot(s)` : null),
                                        has_lot: !!(lineData.pack_lot_ids && lineData.pack_lot_ids.length > 0),
                                        discount: lineData.discount || 0,
                                        product_uom: 'Units',
                                        pack_lot_ids: lineData.pack_lot_ids || [],
                                        actual_lot_numbers: actualLotNumbers,
                                    };
                                } else {
                                    // Extract lot numbers if available
                                    let actualLotNumbers = [];
                                    if (line.pack_lot_ids && Array.isArray(line.pack_lot_ids)) {
                                        actualLotNumbers = line.pack_lot_ids.map((lot: any) => {
                                            if (typeof lot === 'object' && lot.lot_name) {
                                                return lot.lot_name;
                                            } else if (typeof lot === 'string') {
                                                return lot;
                                            }
                                            return null;
                                        }).filter((lot: any) => lot);
                                    }
                                    
                                    return {
                                        id: line.id || index,
                                        name: line.full_product_name || line.name || line.product_name || (Array.isArray(line.product_id) ? line.product_id[1] : 'Unknown Product'),
                                        quantity: line.quantity || line.qty || 1,
                                        price: line.price_unit || line.price || 0,
                                        total: (line.quantity || line.qty || 1) * (line.price_unit || line.price || 0),
                                        lot_name: actualLotNumbers.length > 0 ? actualLotNumbers.join(', ') : (line.pack_lot_ids && line.pack_lot_ids.length > 0 ? `${line.pack_lot_ids.length} lot(s)` : null),
                                        has_lot: !!(line.pack_lot_ids && line.pack_lot_ids.length > 0),
                                        discount: line.discount || 0,
                                        product_uom: 'Units',
                                        pack_lot_ids: line.pack_lot_ids || [],
                                        actual_lot_numbers: actualLotNumbers,
                                    };
                                }
                            });
                            console.log('✅ Processed local order lines:', JSON.stringify(lines, null, 2));
                        } else {
                            console.warn('⚠️ No local order lines found, order.lines:', order.lines);
                        }

                        // Fallback to local payment data if available
                        if (order.payment_ids && Array.isArray(order.payment_ids) && order.payment_ids.length > 0) {
                            payments = order.payment_ids.map((payment: any, index: number) => {
                                if (Array.isArray(payment)) {
                                    const paymentData = payment[2] || {};
                                    return {
                                        id: paymentData.id || index,
                                        methodName: paymentData.payment_method_id?.[1] || paymentData.name || 'Payment Method',
                                        methodType: 'local_payment',
                                        amount: paymentData.amount || 0,
                                    };
                                } else {
                                    return {
                                        id: payment.id || index,
                                        methodName: payment.payment_method_id?.[1] || payment.name || 'Payment Method',
                                        methodType: 'local_payment',
                                        amount: payment.amount || 0,
                                    };
                                }
                            });
                        }
                    }
                }

                // If still no lines, create a default item only as absolute last resort
                if (lines.length === 0) {
                    console.warn('🚨 ABSOLUTE FALLBACK: No lines found anywhere, creating default line. Order data:', {
                        id: order.id,
                        name: order.name,
                        pos_reference: order.pos_reference,
                        amount_total: order.amount_total,
                        hasLines: !!order.lines,
                        linesLength: order.lines?.length,
                        linesType: typeof order.lines,
                        linesData: order.lines,
                    });

                    lines = [{
                        id: 1,
                        name: `Order ${order.pos_reference || order.name} - Items Not Available`,
                        quantity: 1,
                        price: order.amount_total,
                        total: order.amount_total,
                        lot_name: null,
                        has_lot: false,
                        discount: 0,
                        product_uom: 'Units',
                    }];

                    console.log('🚨 Created fallback line:', lines);
                } else {
                    console.log('✅ Final order lines to display:', lines.length, 'lines');
                }

                // If still no payments, create a default payment
                if (payments.length === 0) {
                    payments = [{
                        methodName: 'Payment',
                        methodType: 'cash',
                        amount: order.amount_paid || order.amount_total,
                    }];
                }

                setOrderLines(lines);
                setPaymentLines(payments);

            } catch (error) {
                console.error('❌ Error loading order data:', error);
                // Use fallback company data
                setCompanyData({
                    name: 'Your Company Name',
                    address: ['Your Company Address'],
                    phone: null,
                    email: null,
                    website: null,
                    vat: null,
                    logo: null,
                    currencySymbol: 'LKR',
                });

                // Fallback order lines
                setOrderLines([{
                    id: 1,
                    name: 'Order Items',
                    quantity: 1,
                    price: order.amount_total,
                    total: order.amount_total,
                    lot_name: null,
                    has_lot: false,
                    discount: 0,
                    product_uom: 'Units',
                }]);

                setPaymentLines([{
                    methodName: 'Payment',
                    methodType: 'cash',
                    amount: order.amount_paid || order.amount_total,
                }]);
            } finally {
                setLoading(false);
            }
        };

        loadOrderData();
    }, [order]);

    // Handle refund navigation
    const handleRefund = async () => {
        try {
            if (rawOrderLines.length === 0) {
                Alert.alert('No Order Lines', 'This order has no items to refund.');
                return;
            }
            
            // Show refund type selection modal
            setShowRefundTypeModal(true);
        } catch (error) {
            console.error('Error opening refund type selection:', error);
            Alert.alert('Error', 'Failed to open refund selection');
        }
    };

    const handleRefundTypeSelection = (refundType: 'cash' | 'item') => {
        try {
            setShowRefundTypeModal(false);
            
            // Transform order lines to the format expected by RefundProductModal
            // Use rawOrderLines which have product_id field
            const transformedOrderLines = rawOrderLines.map((line: any) => {
                const productId = Array.isArray(line.product_id) ? line.product_id[0] : line.product_id;
                const productName = Array.isArray(line.product_id) ? line.product_id[1] : line.full_product_name;
                
                return {
                    odoo_id: line.id, // Order line's Odoo ID (critical for linking!)
                    product_id: productId, // Product's Odoo ID
                    product_name: productName || line.full_product_name || 'Unknown Product',
                    qty: line.qty || 0,
                    price_unit: line.price_unit || 0,
                    price_subtotal: line.price_subtotal || 0,
                    discount: line.discount || 0, // 🔥 CRITICAL: Pass discount for refund
                };
            });
            
            // Prepare order with transformed order lines
            const orderForRefund = {
                ...order,
                id: order.id,
                odooId: order.id, // Make sure odooId is set
                posReference: order.pos_reference || order.name,
                partner_id: order.partner_id, // Keep original partner_id (array format: [id, name])
                partnerId: Array.isArray(order.partner_id) ? order.partner_id[0] : order.partner_id,
                orderLines: transformedOrderLines, // Use transformed lines
            };
            
            console.log('🔄 Navigating to refund with order:', {
                orderId: order.id,
                posRef: order.pos_reference,
                refundType: refundType,
                partnerId: orderForRefund.partnerId,
                partnerName: Array.isArray(order.partner_id) ? order.partner_id[1] : 'Unknown',
                rawOrderLinesCount: rawOrderLines.length,
                orderLinesCount: transformedOrderLines.length,
                sampleRawLine: rawOrderLines[0],
                sampleTransformedLine: transformedOrderLines[0],
            });
            
            // Navigate to OrderLineScreen with the order for refund
            navigation.navigate('OrderLine', {
                orderItems: [],
                totalAmount: 0,
                cashierName: order.user_id?.[1] || order.create_uid?.[1] || 'Cashier',
                refundOrder: orderForRefund, // Pass the order with transformed lines
                refundType: refundType, // Pass the selected refund type
            });
        } catch (error) {
            console.error('Error navigating to refund:', error);
            Alert.alert('Error', 'Failed to open refund screen');
        }
    };

    const handlePrint = async () => {
        setPrinting(true);
        try {
            console.log('🖨️ Starting HTML-based print...');

            const htmlContent = generateReceiptHTML();

            await RNPrint.print({
                html: htmlContent,
                isLandscape: false,
                jobName: `Receipt_${order.pos_reference || order.name || 'Order'}`,
            });

            console.log('✅ Print dialog opened successfully');
            Alert.alert('Success', 'Receipt printed successfully');
        } catch (error) {
            console.error('❌ Print error:', error);
            Alert.alert('Print Error', 'Failed to print receipt. Please try again.');
        } finally {
            setPrinting(false);
        }
    };

    // Generate HTML receipt content (without lot numbers for print)
    const generateReceiptHTML = () => {
        const items = orderLines.map(item => `
            <div style="margin-bottom: 12px;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                    <span style="font-weight: 500; flex: 1;">${item.name}</span>
                    <span style="font-weight: bold;">${formatCurrency(item.total)}</span>
                </div>
                <div style="font-size: 12px; color: #666; font-style: italic;">
                    ${item.quantity.toFixed(2)} ${item.product_uom || 'Units'} × ${formatCurrency(item.price)} / ${item.product_uom || 'Units'}
                    ${item.discount > 0 ? `<br>Discount: ${item.discount}%` : ''}
                </div>
            </div>
        `).join('');

        const payments = paymentLines.map(payment => `
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                <span>${payment.methodName}</span>
                <span style="font-weight: 500;">${formatCurrency(payment.amount)}</span>
            </div>
        `).join('');

        return `
            <html>
                <head>
                    <title>Receipt ${order.pos_reference || order.name}</title>
                    <style>
                        body { 
                            font-family: Arial, sans-serif;
                            max-width: 280px;
                            margin: 0 auto;
                            padding: 16px;
                            font-size: 12px;
                            line-height: 1.3;
                        }
                        .receipt-header {
                            text-align: center;
                            margin-bottom: 12px;
                        }
                        .company-logo {
                            width: 50px;
                            height: 50px;
                            margin: 0 auto 4px auto;
                            border-radius: 4px;
                            object-fit: contain;
                        }
                        .company-name {
                            font-size: 16px;
                            font-weight: bold;
                            margin-bottom: 4px;
                        }
                        .address-line {
                            font-size: 10px;
                            color: #666;
                            margin-bottom: 1px;
                        }
                        .company-details {
                            font-size: 10px;
                            color: #666;
                            margin-bottom: 1px;
                        }
                        .divider {
                            border-top: 1px solid #ddd;
                            margin: 12px 0;
                        }
                        .info-row {
                            display: flex;
                            justify-content: space-between;
                            margin-bottom: 4px;
                        }
                        .order-details {
                            text-align: center;
                            margin: 16px 0;
                        }
                        .order-ref {
                            font-size: 16px;
                            font-weight: bold;
                            margin-bottom: 4px;
                        }
                        .order-date {
                            font-size: 14px;
                            color: #666;
                        }
                        .total-section {
                            text-align: right;
                            margin: 16px 0;
                        }
                        .total-row {
                            display: flex;
                            justify-content: flex-end;
                            align-items: center;
                        }
                        .total-label {
                            font-size: 18px;
                            font-weight: bold;
                            margin-right: 20px;
                        }
                        .total-amount {
                            font-size: 18px;
                            font-weight: bold;
                        }
                        .double-divider {
                            border-top: 1px solid #ddd;
                            margin: 16px 0 2px 0;
                        }
                        .payment-section {
                            margin: 16px 0;
                        }
                        .payment-title {
                            font-weight: bold;
                            margin-bottom: 8px;
                        }
                        .footer {
                            text-align: center;
                            margin-top: 20px;
                        }
                        .footer-text {
                            font-size: 11px;
                            color: #666;
                            margin-bottom: 2px;
                        }
                        .center-divider {
                            text-align: center;
                            margin-top: 30px;
                        }
                        .sub-divider {
                            display: inline-block;
                            width: 30%;
                            border-top: 1px solid #ddd;
                        }
                    </style>
                </head>
                <body>
                    <!-- Company Header -->
                    <div class="receipt-header">
                        ${companyData?.logo ? `<img src="data:image/png;base64,${companyData.logo}" class="company-logo" alt="Company Logo" />` : ''}
                        ${companyData?.name ? `<div class="company-name">${companyData.name}</div>` : ''}
                        ${companyData?.address && companyData.address.length > 0 ? (() => {
                            const firstHalf = companyData.address.slice(0, Math.ceil(companyData.address.length / 2));
                            const secondHalf = companyData.address.slice(Math.ceil(companyData.address.length / 2));
                            return `<div class="address-line">${firstHalf.join(', ')}</div>` +
                                (secondHalf.length > 0 ? `<div class="address-line">${secondHalf.join(', ')}</div>` : '');
                        })() : ''}
                        ${companyData?.phone ? `<div class="company-details">Tel: ${companyData.phone}</div>` : ''}
                        ${companyData?.email ? `<div class="company-details">${companyData.email}</div>` : ''}
                        ${companyData?.website ? `<div class="company-details">${companyData.website}</div>` : ''}
                    </div>

                    <div class="divider"></div>

                    <!-- Sales Officer and Customer -->
                    <div class="info-row">
                        <span style="font-weight: 500;">Sales officer</span>
                        <span>${fetchedOrderData && Array.isArray(fetchedOrderData.create_uid)
                            ? fetchedOrderData.create_uid[1]
                            : (Array.isArray(order.user_id) ? order.user_id[1] : 'Unknown')}</span>
                    </div>
                    <div class="info-row">
                        <span style="font-weight: 500;">Customer</span>
                        <span>${order.partner_id && Array.isArray(order.partner_id)
                            ? order.partner_id[1]
                            : 'Walk-in Customer'}</span>
                    </div>

                    <div class="divider"></div>

                    <!-- Order Details -->
                    <div class="order-details">
                        <div class="order-ref">${order.pos_reference || order.name}</div>
                        <div class="order-date">${formatDate(order.date_order)}</div>
                    </div>

                    <div class="divider"></div>

                    <!-- Items -->
                    <div style="margin: 16px 0;">
                        ${items}
                    </div>

                    <div class="divider"></div>

                    <!-- Subtotal and Discount -->
                    <div class="total-section">
                        ${(() => {
                            const subtotal = orderLines.reduce((sum, item) => sum + item.total, 0);
                            const discountAmount = subtotal - order.amount_total;
                            if (discountAmount > 0.01) {
                                return `
                                    <div class="info-row">
                                        <span style="font-weight: 500;">Subtotal</span>
                                        <span>${formatCurrency(subtotal)}</span>
                                    </div>
                                    <div class="info-row" style="color: #28a745;">
                                        <span style="font-weight: 500;">Bill Discount</span>
                                        <span>-${formatCurrency(discountAmount)}</span>
                                    </div>
                                `;
                            }
                            return '';
                        })()}
                        <div class="total-row">
                            <span class="total-label">TOTAL</span>
                            <span class="total-amount">${formatCurrency(order.amount_total)}</span>
                        </div>
                    </div>

                    <div class="double-divider"></div>
                    <div style="border-top: 1px solid #ddd; margin-top: 2px;"></div>

                    <!-- Payments -->
                    <div class="payment-section">
                        <div class="payment-title">Paid With</div>
                        ${payments}
                    </div>

                    <div class="divider"></div>

                    <!-- Footer -->
                    <div class="footer">
                        <div class="footer-text">Software Solutions by Cygnusone</div>
                        <div class="footer-text">www.cygnusonesl.com | 0755105531</div>
                        <div class="footer-text">Reprinted on: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}</div>
                        <div class="footer-text">Status: ${order.state.toUpperCase()}</div>
                    </div>

                    <div class="center-divider">
                        <div class="sub-divider"></div>
                    </div>
                </body>
            </html>
        `;
    };

    const handleShare = async () => {
        if (!receiptRef.current) {
            Alert.alert('Error', 'Receipt not ready for sharing');
            return;
        }

        try {
            const uri = await captureRef(receiptRef.current, {
                format: 'png',
                quality: 1,
            });

            // Here you can implement sharing logic with the uri
            // For example, using React Native Share or similar
            console.log('Receipt captured:', uri);
            Alert.alert('Success', 'Receipt image captured successfully');
        } catch (error) {
            console.error('Share error:', error);
            Alert.alert('Error', 'Failed to capture receipt');
        }
    };

    const handleSendEmail = () => {
        if (!email.trim()) {
            Alert.alert('Error', 'Please enter an email address');
            return;
        }

        setSending(true);
        // Simulate email sending
        setTimeout(() => {
            setSending(false);
            Alert.alert('Success', `Receipt sent to ${email}`);
            setEmail('');
        }, 2000);
    };

    const formatCurrency = (amount: number): string => {
        return `LKR ${amount.toFixed(2)}`;
    };

    const formatDate = (dateString: string): string => {
        const date = new Date(dateString);
        return date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
    };

    // Helper function to get lot numbers offline-friendly
    const getLotNumbersOfflineFriendly = async (packLotIds: any[], orderLineId: number): Promise<string[]> => {
        const lotNumbers: string[] = [];

        if (!packLotIds || packLotIds.length === 0) {
            return lotNumbers;
        }

        try {
            // First check if we're online
            const networkService = NetworkService.getInstance();
            if (await networkService.isConnected()) {
                try {
                    const sessionInfo = await (networkService as any).getSessionInfo();
                    const { serverAddress, session_id } = sessionInfo;

                    const lotPayload = {
                        jsonrpc: '2.0',
                        method: 'call',
                        params: {
                            model: 'pos.pack.operation.lot',
                            method: 'read',
                            args: [packLotIds],
                            kwargs: {
                                fields: ['lot_name', 'product_id'],
                            },
                        },
                        id: new Date().getTime(),
                    };

                    const lotResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.pack.operation.lot/read`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Cookie': `session_id=${session_id}`,
                        },
                        body: JSON.stringify(lotPayload),
                        credentials: 'include',
                    });

                    const lotData = await lotResponse.json();
                    if (!lotData.error && lotData.result) {
                        const validLotNumbers = lotData.result.map((lot: any) => lot.lot_name).filter((name: string) => name && name.trim().length > 0);
                        console.log(`📦 Online: Found ${validLotNumbers.length} lot numbers for line ${orderLineId}:`, validLotNumbers);
                        return validLotNumbers;
                    }
                } catch (onlineError) {
                    console.warn('⚠️ Online lot fetch failed:', onlineError);
                }
            }

            // When offline, only show lot numbers if they are already embedded in the pack_lot_ids as objects with lot_name
            console.log(`📦 Offline mode: Checking for embedded lot names in pack_lot_ids for line ${orderLineId}`);
            
            for (const lotId of packLotIds) {
                if (typeof lotId === 'object' && lotId.lot_name && typeof lotId.lot_name === 'string' && lotId.lot_name.trim().length > 0) {
                    // Only accept actual lot names that don't look like dummy data
                    if (!lotId.lot_name.match(/^LOT-\d+$/i) && !lotId.lot_name.match(/^Unknown/i)) {
                        lotNumbers.push(lotId.lot_name.trim());
                    }
                }
                // Don't add dummy lot numbers for IDs or strings when offline
            }

            if (lotNumbers.length > 0) {
                console.log(`📦 Offline: Found ${lotNumbers.length} embedded lot numbers for line ${orderLineId}:`, lotNumbers);
            } else {
                console.log(`📦 Offline: No lot numbers available for line ${orderLineId} - hiding lot display`);
            }
            
        } catch (error) {
            console.error('❌ Error getting lot numbers:', error);
        }

        return lotNumbers;
    };

    // Helper function to clean product name - minimal cleaning to preserve full names
    const cleanProductName = (productName: string): string => {
        if (!productName || typeof productName !== 'string') {
            return 'Unknown Product';
        }

        // Only remove obvious reference patterns at the very beginning if they look like codes
        // Keep the full product name intact for better readability
        let cleaned = productName
            .replace(/^\[[\w\d\-_]{3,}\]\s*/i, '') // Remove [REF123] only if 3+ chars at start
            .replace(/^\([\w\d\-_]{3,}\)\s*/i, '') // Remove (REF123) only if 3+ chars at start
            .trim();

        // If the cleaning removed everything or made it too short, return the original
        if (!cleaned || cleaned.length < 3) {
            return productName.trim();
        }

        return cleaned;
    };

    if (loading) {
        return (
            <SafeAreaView style={styles.container}>
                <StatusBar 
                    barStyle="dark-content" 
                    backgroundColor="#fff" 
                    translucent={false}
                />
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#875A7B" />
                    <Text style={styles.loadingText}>Loading receipt...</Text>
                </View>
            </SafeAreaView>
        );
    }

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
                <Text style={styles.headerTitle}>Receipt Reprint</Text>
                <View style={styles.headerActions}>
                    <TouchableOpacity
                        style={styles.actionButton}
                        onPress={handleShare}
                    >
                        <ShareIcon width={20} height={20} color="#875A7B" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.actionButton, printing && styles.disabledButton]}
                        onPress={handlePrint}
                        disabled={printing}
                    >
                        <PrintIcon width={20} height={20} color={printing ? '#ccc' : '#875A7B'} />
                    </TouchableOpacity>
                </View>
            </View>

            <ScrollView style={styles.receiptContainer} showsVerticalScrollIndicator={false}>
                {/* Order Details Summary */}
                <View style={styles.orderSummary}>
                    <Text style={styles.summaryTitle}>Order Details</Text>
                    <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Order #:</Text>
                        <Text style={styles.summaryValue}>{order.pos_reference || order.name}</Text>
                    </View>
                    <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Date:</Text>
                        <Text style={styles.summaryValue}>{formatDate(order.date_order)}</Text>
                    </View>
                    <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Total Amount:</Text>
                        <Text style={styles.summaryValue}>{formatCurrency(order.amount_total)}</Text>
                    </View>
                    <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Items:</Text>
                        <Text style={styles.summaryValue}>{orderLines.length} item(s)</Text>
                    </View>
                    {isOnline && orderLines.some(item => item.has_lot) && (
                        <View style={styles.summaryRow}>
                            <Text style={styles.summaryLabel}>Lot Numbers:</Text>
                            <Text style={styles.summaryValue}>
                                {orderLines
                                    .filter(item => item.has_lot && item.lot_name)
                                    .map(item => item.lot_name)
                                    .join(', ')
                                }
                            </Text>
                        </View>
                    )}
                </View>

                {/* Receipt Container */}
                <View style={styles.receiptWrapper}>
                    <View ref={receiptRef} style={styles.receipt}>
                        {/* Company Logo and Header */}
                        <View style={styles.receiptHeader}>
                            {companyData?.logo ? (
                                <View style={styles.logoContainer}>
                                    <Image
                                        source={{ uri: `data:image/png;base64,${companyData.logo}` }}
                                        style={styles.companyLogo}
                                        resizeMode="contain"
                                    />
                                </View>
                            ) : (
                                <View style={styles.logoContainer}>
                                    <Text style={styles.logoPlaceholder}>📷</Text>
                                </View>
                            )}
                            <Text style={styles.companyName}>{companyData?.name || 'Malindu Dairy (Pvt) Ltd'}</Text>
                            {companyData?.address && companyData.address.length > 0 && (
                                <View style={styles.addressContainer}>
                                    <Text style={styles.addressLine}>
                                        {companyData.address.slice(0, Math.ceil(companyData.address.length / 2)).join(', ')}
                                    </Text>
                                    {companyData.address.length > 1 && (
                                        <Text style={styles.addressLine}>
                                            {companyData.address.slice(Math.ceil(companyData.address.length / 2)).join(', ')}
                                        </Text>
                                    )}
                                </View>
                            )}
                            {companyData?.phone && <Text style={styles.companyDetails}>Tel: {companyData.phone}</Text>}
                            {!companyData?.phone && <Text style={styles.companyDetails}>Tel: 071 107 3600</Text>}
                            {companyData?.email && <Text style={styles.companyDetails}>{companyData.email}</Text>}
                            {!companyData?.email && <Text style={styles.companyDetails}>info@malindudairy.com</Text>}
                            {companyData?.website && <Text style={styles.companyDetails}>{companyData.website}</Text>}
                        </View>

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Sales Officer */}
                        <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Sales officer</Text>
                            <Text style={styles.infoValue}>
                                {fetchedOrderData && Array.isArray(fetchedOrderData.create_uid)
                                    ? fetchedOrderData.create_uid[1]
                                    : (Array.isArray(order.user_id) ? order.user_id[1] : 'Unknown')}
                            </Text>
                        </View>

                        {/* Customer Info */}
                        {order.partner_id && Array.isArray(order.partner_id) ? (
                            <View style={styles.infoRow}>
                                <Text style={styles.infoLabel}>Customer</Text>
                                <Text style={styles.infoValue}>{order.partner_id[1]}</Text>
                            </View>
                        ) : (
                            <View style={styles.infoRow}>
                                <Text style={styles.infoLabel}>Customer</Text>
                                <Text style={styles.infoValue}>Walk-in Customer</Text>
                            </View>
                        )}

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Order Reference and Date */}
                        <View style={styles.orderDetailsSection}>
                            <Text style={styles.orderRef}>{order.pos_reference || order.name}</Text>
                            <Text style={styles.orderDate}>
                                {formatDate(order.date_order)}
                            </Text>
                        </View>

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Order Items */}
                        <View style={styles.itemsSection}>
                            {orderLines.map((item, index) => (
                                <View key={index} style={styles.itemContainer}>
                                    {/* Product Name */}
                                    <View style={styles.itemRow}>
                                        <Text style={styles.productName}>{item.name}</Text>
                                        <Text style={styles.itemPrice}>{formatCurrency(item.total)}</Text>
                                    </View>

                                    {/* Quantity and Unit Price */}
                                    <View style={styles.itemSubRow}>
                                        <Text style={styles.itemDetails}>
                                            {item.quantity.toFixed(2)} {item.product_uom || 'Units'} × {formatCurrency(item.price)} / {item.product_uom || 'Units'}
                                        </Text>
                                        {item.discount > 0 && (
                                            <Text style={styles.discountInfo}>
                                                Discount: {item.discount}%
                                            </Text>
                                        )}
                                    </View>

                                    {/* Lot Information if available - Only shown on screen when online, not in print */}
                                    {isOnline && item.lot_name && (
                                        <View style={styles.itemSubRow}>
                                            <Text style={styles.lotInfo}>
                                                Lot: {item.actual_lot_numbers && item.actual_lot_numbers.length > 0 
                                                    ? item.actual_lot_numbers.join(', ') 
                                                    : item.lot_name}
                                            </Text>
                                        </View>
                                    )}
                                </View>
                            ))}
                        </View>

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Subtotal and Discount Section */}
                        <View style={styles.totalSection}>
                            {(() => {
                                const subtotal = orderLines.reduce((sum, item) => sum + item.total, 0);
                                const discountAmount = subtotal - order.amount_total;
                                if (discountAmount > 0.01) {
                                    return (
                                        <>
                                            <View style={styles.infoRow}>
                                                <Text style={styles.infoLabel}>Subtotal</Text>
                                                <Text style={styles.infoValue}>{formatCurrency(subtotal)}</Text>
                                            </View>
                                            <View style={[styles.infoRow, { marginBottom: 8 }]}>
                                                <Text style={[styles.infoLabel, { color: '#28a745' }]}>Bill Discount</Text>
                                                <Text style={[styles.infoValue, { color: '#28a745' }]}>-{formatCurrency(discountAmount)}</Text>
                                            </View>
                                        </>
                                    );
                                }
                                return null;
                            })()}
                            <View style={styles.totalRow}>
                                <Text style={styles.totalLabel}>TOTAL</Text>
                                <Text style={styles.totalAmount}>{formatCurrency(order.amount_total)}</Text>
                            </View>
                        </View>

                        {/* Double line for emphasis */}
                        <View style={styles.doubleDivider}>
                            <View style={styles.divider} />
                            <View style={styles.dividerSpaced} />
                        </View>

                        {/* Payment Details */}
                        <View style={styles.paymentSection}>
                            <Text style={styles.paymentTitle}>Paid With</Text>
                            {paymentLines.map((payment, index) => (
                                <View key={index} style={styles.paymentRow}>
                                    <Text style={styles.paymentMethod}>{payment.methodName}</Text>
                                    <Text style={styles.paymentAmount}>{formatCurrency(payment.amount)}</Text>
                                </View>
                            ))}
                        </View>

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Footer */}
                        <View style={styles.footer}>
                            <Text style={styles.footerText}>Software Solutions by Cygnusone</Text>
                            <Text style={styles.footerText}>www.cygnusonesl.com | 0755105531</Text>
                            <Text style={styles.footerText}>
                                Reprinted on: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString()}
                            </Text>
                            <Text style={styles.footerText}>Status: {order.state.toUpperCase()}</Text>
                        </View>

                        {/* Divider */}
                        <View style={styles.centerDivider}>
                            <View style={styles.subDivider} />
                        </View>
                    </View>
                </View>

                {/* Email Section */}
                <View style={styles.emailSection}>
                    <Text style={styles.emailTitle}>Send Receipt via Email</Text>
                    <View style={styles.emailInputContainer}>
                        <MailIcon width={20} height={20} color="#666" />
                        <TextInput
                            style={styles.emailInput}
                            placeholder="Enter email address"
                            value={email}
                            onChangeText={setEmail}
                            keyboardType="email-address"
                            autoCapitalize="none"
                        />
                        <TouchableOpacity
                            style={[styles.sendButton, sending && styles.disabledButton]}
                            onPress={handleSendEmail}
                            disabled={sending}
                        >
                            {sending ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <Text style={styles.sendButtonText}>Send</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </ScrollView>

            {/* Action Buttons */}
            <View style={[styles.actionBar, {
                paddingBottom: Math.max(insets.bottom, 20),
            }]}>
                <TouchableOpacity
                    style={styles.refundButton}
                    onPress={handleRefund}
                >
                    <RefundIcon width={24} height={24} color="#fff" />
                    <Text style={styles.actionButtonText}>
                        Refund Order
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.printButton, printing && styles.disabledButton]}
                    onPress={handlePrint}
                    disabled={printing}
                >
                    <PrintIcon width={24} height={24} color="#fff" />
                    <Text style={styles.actionButtonText}>
                        {printing ? 'Printing...' : 'Print Receipt'}
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Refund Type Selection Modal */}
            <Modal
                visible={showRefundTypeModal}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setShowRefundTypeModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.refundTypeModalContainer}>
                        <Text style={styles.refundTypeTitle}>Select Refund Type</Text>
                        <Text style={styles.refundTypeSubtitle}>
                            Choose how you want to process this refund
                        </Text>

                        <TouchableOpacity
                            style={styles.refundTypeButton}
                            onPress={() => handleRefundTypeSelection('cash')}
                        >
                            <View style={styles.refundTypeIconContainer}>
                                <Text style={styles.refundTypeIcon}>💵</Text>
                            </View>
                            <View style={styles.refundTypeTextContainer}>
                                <Text style={styles.refundTypeButtonTitle}>Cash Refund</Text>
                                <Text style={styles.refundTypeButtonDesc}>
                                    Return money to customer
                                </Text>
                            </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.refundTypeButton}
                            onPress={() => handleRefundTypeSelection('item')}
                        >
                            <View style={styles.refundTypeIconContainer}>
                                <Text style={styles.refundTypeIcon}>📦</Text>
                            </View>
                            <View style={styles.refundTypeTextContainer}>
                                <Text style={styles.refundTypeButtonTitle}>Item Refund</Text>
                                <Text style={styles.refundTypeButtonDesc}>
                                    Exchange for different items
                                </Text>
                            </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.refundTypeCancelButton}
                            onPress={() => setShowRefundTypeModal(false)}
                        >
                            <Text style={styles.refundTypeCancelText}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f8f9fa',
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
    headerActions: {
        flexDirection: 'row',
    },
    actionButton: {
        padding: 8,
        marginLeft: 8,
    },
    disabledButton: {
        opacity: 0.5,
    },
    receiptContainer: {
        flex: 1,
    },
    receiptWrapper: {
        padding: 8,
    },
    receipt: {
        backgroundColor: '#fff',
        padding: 12,
        borderRadius: 8,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    receiptHeader: {
        alignItems: 'center',
        marginBottom: 8,
    },
    logoContainer: {
        marginBottom: 4,
        alignItems: 'center',
    },
    companyLogo: {
        width: 40,
        height: 40,
        borderRadius: 4,
    },
    logoPlaceholder: {
        fontSize: 20,
        textAlign: 'center',
    },
    companyName: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#212529',
        textAlign: 'center',
        marginBottom: 2,
    },
    addressContainer: {
        alignItems: 'center',
        marginBottom: 2,
    },
    addressLine: {
        fontSize: 11,
        color: '#666',
        textAlign: 'center',
        lineHeight: 14,
    },
    companyDetails: {
        fontSize: 10,
        color: '#666',
        textAlign: 'center',
        lineHeight: 12,
    },
    divider: {
        height: 1,
        backgroundColor: '#ddd',
        marginVertical: 6,
    },
    dividerSpaced: {
        height: 1,
        backgroundColor: '#ddd',
        marginTop: 1,
    },
    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 2,
    },
    infoLabel: {
        fontSize: 12,
        color: '#666',
        fontWeight: '500',
    },
    infoValue: {
        fontSize: 12,
        color: '#212529',
        fontWeight: '600',
    },
    orderDetailsSection: {
        alignItems: 'center',
        paddingVertical: 4,
    },
    orderRef: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#212529',
        marginBottom: 2,
    },
    orderDate: {
        fontSize: 11,
        color: '#666',
    },
    itemsSection: {
        marginVertical: 4,
    },
    itemContainer: {
        marginBottom: 6,
    },
    itemRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
    },
    productName: {
        fontSize: 12,
        fontWeight: '600',
        color: '#212529',
        flex: 1,
        lineHeight: 15,
    },
    itemPrice: {
        fontSize: 12,
        fontWeight: '600',
        color: '#212529',
        textAlign: 'right',
    },
    itemSubRow: {
        marginTop: 1,
    },
    itemDetails: {
        fontSize: 10,
        color: '#666',
        lineHeight: 12,
    },
    lotInfo: {
        fontSize: 10,
        color: '#666',
        fontStyle: 'italic',
        lineHeight: 12,
    },
    discountInfo: {
        fontSize: 10,
        color: '#e74c3c',
        fontStyle: 'italic',
        lineHeight: 12,
        marginTop: 1,
    },
    totalSection: {
        marginVertical: 4,
    },
    totalRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 2,
    },
    totalLabel: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#212529',
    },
    totalAmount: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#212529',
    },
    doubleDivider: {
        marginVertical: 4,
    },
    paymentSection: {
        marginVertical: 4,
    },
    paymentTitle: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#212529',
        marginBottom: 4,
    },
    paymentRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 1,
    },
    paymentMethod: {
        fontSize: 11,
        color: '#666',
    },
    paymentAmount: {
        fontSize: 11,
        color: '#212529',
        fontWeight: '500',
    },
    footer: {
        alignItems: 'center',
        marginTop: 8,
        paddingTop: 6,
        borderTopWidth: 1,
        borderTopColor: '#ddd',
    },
    footerText: {
        fontSize: 9,
        color: '#666',
        textAlign: 'center',
        lineHeight: 11,
        marginBottom: 1,
    },
    centerDivider: {
        alignItems: 'center',
        marginTop: 6,
    },
    subDivider: {
        width: 40,
        height: 1,
        backgroundColor: '#ddd',
    },
    emailSection: {
        margin: 16,
        padding: 16,
        backgroundColor: '#fff',
        borderRadius: 8,
        elevation: 2,
    },
    emailTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#212529',
        marginBottom: 12,
    },
    emailInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#e9ecef',
        borderRadius: 8,
        paddingHorizontal: 12,
        backgroundColor: '#f8f9fa',
    },
    emailInput: {
        flex: 1,
        marginLeft: 8,
        paddingVertical: 12,
        fontSize: 16,
        color: '#212529',
    },
    sendButton: {
        backgroundColor: '#875A7B',
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 6,
        marginLeft: 8,
    },
    sendButtonText: {
        color: '#fff',
        fontSize: 14,
        fontWeight: '500',
    },
    actionBar: {
        flexDirection: 'row',
        padding: 16,
        backgroundColor: '#fff',
        borderTopWidth: 1,
        borderTopColor: '#e9ecef',
        gap: 12,
    },
    refundButton: {
        flex: 1,
        backgroundColor: '#dc3545',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 16,
        borderRadius: 8,
    },
    printButton: {
        flex: 1,
        backgroundColor: '#875A7B',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 16,
        borderRadius: 8,
    },
    actionButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
        marginLeft: 8,
    },
    orderSummary: {
        margin: 8,
        padding: 16,
        backgroundColor: '#fff',
        borderRadius: 8,
        elevation: 2,
    },
    summaryTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#212529',
        marginBottom: 12,
    },
    summaryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 4,
    },
    summaryLabel: {
        fontSize: 14,
        color: '#666',
        fontWeight: '500',
        flex: 1,
    },
    summaryValue: {
        fontSize: 14,
        color: '#212529',
        fontWeight: '600',
        flex: 2,
        textAlign: 'right',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    refundTypeModalContainer: {
        backgroundColor: '#fff',
        borderRadius: 12,
        padding: 24,
        width: '85%',
        maxWidth: 400,
    },
    refundTypeTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#212529',
        textAlign: 'center',
        marginBottom: 8,
    },
    refundTypeSubtitle: {
        fontSize: 14,
        color: '#666',
        textAlign: 'center',
        marginBottom: 24,
    },
    refundTypeButton: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        backgroundColor: '#f8f9fa',
        borderRadius: 8,
        marginBottom: 12,
        borderWidth: 2,
        borderColor: '#dee2e6',
    },
    refundTypeIconContainer: {
        marginRight: 16,
    },
    refundTypeIcon: {
        fontSize: 32,
    },
    refundTypeTextContainer: {
        flex: 1,
    },
    refundTypeButtonTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: '#212529',
        marginBottom: 4,
    },
    refundTypeButtonDesc: {
        fontSize: 13,
        color: '#666',
    },
    refundTypeCancelButton: {
        marginTop: 8,
        padding: 14,
        alignItems: 'center',
    },
    refundTypeCancelText: {
        fontSize: 15,
        color: '#666',
        fontWeight: '500',
    },
});

export default ReprintReceiptScreen;

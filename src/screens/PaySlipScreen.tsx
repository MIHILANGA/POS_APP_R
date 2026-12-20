import React, { useState, useEffect, useRef, useCallback } from 'react';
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
    StatusBar,
    Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../App';
import {
    PrintIcon,
    ArrowLeftIcon,
    ShareIcon,
} from '../components/common/SvgIcons';
import { captureRef } from 'react-native-view-shot';
import RNPrint from 'react-native-print';
import { CompanyService } from '../services/CompanyService';
import DirectPaymentService from '../services/DirectPaymentService';
import bluetoothPrinterService, { BluetoothPrinter, PrinterStatus } from '../services/BluetoothPrinterService';
import CustomerService from '../services/CustomerService';

type Props = StackScreenProps<RootStackParamList, 'PaySlip'>;

interface PaySlipData {
    paymentId: string;
    reference: string;
    customerName: string;
    amount: number;
    paymentMethodName: string;
    journalName?: string;
    userName: string;
    paymentDate: number;
    memo?: string;
    paidOrders?: Array<{
        id: number;
        pos_reference: string;
        amount_total: number;
        invoice_amount_residual: number;
    }>;
    customerOutstanding?: number;
}

const PaySlipScreen: React.FC<Props> = ({ route, navigation }) => {
    const { paymentId } = route.params as { paymentId: string };
    const insets = useSafeAreaInsets();
    const [loading, setLoading] = useState(true);
    const [printing, setPrinting] = useState(false);
    const [paymentData, setPaymentData] = useState<PaySlipData | null>(null);
    const [showPrinterModal, setShowPrinterModal] = useState(false);
    const [availablePrinters, setAvailablePrinters] = useState<BluetoothPrinter[]>([]);
    const [printerStatus, setPrinterStatus] = useState<PrinterStatus>({ isConnected: false });
    const [scanningPrinters, setScanningPrinters] = useState(false);
    const [connectingPrinter, setConnectingPrinter] = useState(false);
    const [bluetoothPrinting, setBluetoothPrinting] = useState(false);
    const [companyData, setCompanyData] = useState<{
        name: string;
        address: string[];
        phone: string | null;
        email: string | null;
        website: string | null;
        vat: string | null;
        logo: string | null;
        currencySymbol: string;
    } | null>(null);

    const receiptRef = useRef<View>(null);
    const loadPaymentData = useCallback(async () => {
        try {
            setLoading(true);

            const payment = await DirectPaymentService.getPaymentById(paymentId);
            if (!payment) {
                Alert.alert('Error', 'Payment not found');
                navigation.goBack();
                return;
            }
            let journalName = '';
            try {
                const paymentMethod = await DirectPaymentService.getPaymentMethodById(payment.paymentMethodId);
                if (paymentMethod) {
                    const journal = await DirectPaymentService.getJournalById(paymentMethod.journalId);
                    journalName = journal?.name || '';
                }
            } catch (error) {
                console.log('Could not fetch journal name:', error);
            }

            // Fetch POS order details if they exist
            let paidOrders: Array<{ id: number; pos_reference: string; amount_total: number; invoice_amount_residual: number }> = [];
            if (payment.posDueOrderIds) {
                try {
                    const orderIds = JSON.parse(payment.posDueOrderIds) as number[];
                    if (orderIds && orderIds.length > 0) {
                        console.log('📋 Fetching order details for payment:', orderIds);
                        const orders = await DirectPaymentService.getOrdersByIds(orderIds);
                        paidOrders = orders;
                        console.log('✅ Loaded order details:', paidOrders.length);
                    }
                } catch (error) {
                    console.error('Error fetching order details:', error);
                }
            }

            let customerOutstanding = 0;
            try {
                const { customers } = await CustomerService.loadLocalData();
                const customer = customers.find((c: any) => c.id === payment.customerId);
                if (customer) {
                    customerOutstanding = customer.total_due || 0;
                }
            } catch (err) {
                console.error("error loading customer for outstanding: ", err);
            }

            setPaymentData({
                paymentId: payment.id,
                reference: payment.reference,
                customerName: payment.customerName,
                amount: payment.amount,
                paymentMethodName: payment.paymentMethodName,
                journalName,
                userName: payment.userName,
                paymentDate: payment.paymentDate,
                memo: payment.description || '',
                paidOrders,
                customerOutstanding,
            });
        } catch (error) {
            console.error('Error loading payment data:', error);
            Alert.alert('Error', 'Failed to load payment data');
            navigation.goBack();
        } finally {
            setLoading(false);
        }
    }, [paymentId, navigation]);

    useEffect(() => {
        const loadData = async () => {
            await loadPaymentData();
            await loadCompanyData();
            await loadPrinterStatus();
        };
        loadData();
    }, [loadPaymentData]);

    const loadPrinterStatus = async () => {
        try {
            const status = await bluetoothPrinterService.getPrinterStatus();
            setPrinterStatus(status);

            if (!status.isConnected) {
                await bluetoothPrinterService.autoConnect();
                const newStatus = await bluetoothPrinterService.getPrinterStatus();
                setPrinterStatus(newStatus);
            }
        } catch (error) {
            console.error('❌ Error loading printer status:', error);
        }
    };

    const handleScanPrinters = async () => {
        setScanningPrinters(true);
        try {
            const printers = await bluetoothPrinterService.scanDevices();
            setAvailablePrinters(printers);
            if (printers.length === 0) {
                Alert.alert('No Printers Found', 'Make sure your Bluetooth printer is turned on and in pairing mode.');
            }
        } catch (error) {
            console.error('❌ Error scanning printers:', error);
            Alert.alert('Scan Error', 'Failed to scan for printers. Please try again.');
        } finally {
            setScanningPrinters(false);
        }
    };

    const handleConnectPrinter = async (printer: BluetoothPrinter) => {
        setConnectingPrinter(true);
        try {
            const success = await bluetoothPrinterService.connectPrinter(printer);
            if (success) {
                const status = await bluetoothPrinterService.getPrinterStatus();
                setPrinterStatus(status);
                Alert.alert('Success', `Connected to ${printer.name}`);
            }
        } catch (error) {
            console.error('❌ Error connecting to printer:', error);
            Alert.alert('Connection Error', 'Failed to connect to printer.');
        } finally {
            setConnectingPrinter(false);
        }
    };

    const handleDisconnectPrinter = async () => {
        try {
            await bluetoothPrinterService.disconnectPrinter();
            const status = await bluetoothPrinterService.getPrinterStatus();
            setPrinterStatus(status);
            Alert.alert('Disconnected', 'Printer disconnected successfully');
        } catch (error) {
            console.error('❌ Error disconnecting printer:', error);
        }
    };

    const handleTestPrint = async () => {
        try {
            await bluetoothPrinterService.testPrint();
            Alert.alert('Test Print', 'Test page sent to printer');
        } catch (error) {
            console.error('❌ Test print error:', error);
            Alert.alert('Test Print Error', 'Failed to send test print.');
        }
    };

    const loadCompanyData = async () => {
        try {
            const company = await CompanyService.getCompanyForReceipt();
            setCompanyData(company);
        } catch (error) {
            console.error('❌ Error loading company data:', error);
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
        }
    };

    const generateHtmlReceipt = (): string => {
        if (!paymentData || !companyData) {
            return '';
        }

        return `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body {
              font-family: 'Courier New', monospace;
              font-size: 14px;
              line-height: 1.4;
              margin: 0;
              padding: 20px;
              background: white;
              color: black;
            }
            .receipt {
              max-width: 300px;
              margin: 0 auto;
              background: white;
              border: 1px solid #E3DCE1;
              padding: 20px;
            }
            .company-logo {
              width: 80px;
              height: 80px;
              margin: 0 auto 10px;
              display: block;
            }
            .company-name {
              text-align: center;
              font-size: 18px;
              font-weight: bold;
              margin-bottom: 5px;
            }
            .company-address {
              text-align: center;
              font-size: 12px;
              margin-bottom: 0;
              line-height: 1.2;
            }
            .company-details {
              text-align: center;
              font-size: 12px;
              margin-bottom: 3px;
            }
            .divider {
              border-top: 1px dashed #2F2F2F;
              margin: 15px 0;
            }
            .title {
              text-align: center;
              font-size: 20px;
              font-weight: bold;
              margin: 15px 0;
            }
            .info-row {
              display: flex;
              justify-content: space-between;
              margin-bottom: 8px;
              font-size: 14px;
            }
            .info-label {
              font-weight: bold;
              flex: 1;
            }
            .info-value {
              flex: 1;
              text-align: right;
            }
            .amount-section {
              margin: 20px 0;
              padding: 10px;
              border: 1px solid #2F2F2F;
              text-align: center;
            }
            .amount-label {
              font-size: 16px;
              font-weight: bold;
              margin-bottom: 5px;
            }
            .amount-value {
              font-size: 24px;
              font-weight: bold;
            }
            .footer {
              text-align: center;
              font-size: 12px;
              margin-top: 20px;
              border-top: 1px dashed #2F2F2F;
              padding-top: 10px;
            }
            .reference {
              text-align: center;
              font-weight: bold;
              margin: 10px 0;
              font-size: 16px;
            }
            .date {
              text-align: center;
              font-size: 12px;
              margin-bottom: 15px;
            }
          </style>
        </head>
        <body>
          <div class="receipt">
            ${companyData?.logo ? `<img src="data:image/png;base64,${companyData.logo}" class="company-logo" alt="Company Logo" />` : ''}
            <div class="company-name">${companyData?.name || 'Your Company Name'}</div>
            ${companyData?.address && companyData.address.length > 0
                ? companyData.address.filter(line => line && line.trim()).map(line => `<div class="company-address">${line.trim()}</div>`).join('')
                : '<div class="company-address">Your Company Address</div>'}
            ${companyData?.phone ? `<div class="company-details">Tel: ${companyData.phone}</div>` : '<div class="company-details">Tel: 071 107 3600</div>'}
            ${companyData?.email ? `<div class="company-details">${companyData.email}</div>` : '<div class="company-details">info@company.com</div>'}
            
            <div class="divider"></div>
            
            <div class="title">Pay Slip</div>
            
            <div class="reference">${paymentData.reference}</div>
            <div class="date">${new Date(paymentData.paymentDate).toLocaleDateString()} ${new Date(paymentData.paymentDate).toLocaleTimeString()}</div>
            
            <div class="divider"></div>
            
            <div class="info-row">
              <span class="info-label">Customer:</span>
              <span class="info-value">${paymentData.customerName}</span>
            </div>
            
            <div class="info-row">
              <span class="info-label">Received by:</span>
              <span class="info-value">${paymentData.userName}</span>
            </div>
            
            <div class="info-row">
              <span class="info-label">Account:</span>
              <span class="info-value">${paymentData.journalName || 'N/A'}</span>
            </div>
            
            <div class="info-row">
              <span class="info-label">Payment type:</span>
              <span class="info-value">${paymentData.paymentMethodName}</span>
            </div>
            
            ${paymentData.memo ? `
              <div class="divider"></div>
              <div class="info-row">
                <span class="info-label">Memo:</span>
                <span class="info-value">${paymentData.memo}</span>
              </div>
            ` : ''}
            
            ${paymentData.paidOrders && paymentData.paidOrders.length > 0 ? `
              <div class="divider"></div>
              <div class="amount-label">Paid Orders (${paymentData.paidOrders.length})</div>
              ${paymentData.paidOrders.map(order => {
                    const isPartial = order.invoice_amount_residual > 0;
                    return `
                <div class="info-row" style="margin-top: 8px; padding: 6px; background: #f9f9f9; border-radius: 4px;">
                  <span class="info-label" style="display: flex; flex-direction: column;">
                    <span style="font-weight: bold;">${order.pos_reference}</span>
                    ${isPartial
                            ? `<span style="color: #ff9800; font-size: 11px; margin-top: 2px;">Partial - Balance: ${companyData?.currencySymbol || 'LKR'} ${order.invoice_amount_residual.toFixed(2)}</span>`
                            : `<span style="color: #4F9D69; font-size: 11px; margin-top: 2px;">Fully Paid</span>`
                        }
                  </span>
                  <span class="info-value">${companyData?.currencySymbol || 'LKR'} ${order.amount_total.toFixed(2)}</span>
                </div>
              `;
                }).join('')}
            ` : ''}
            
            <div class="divider"></div>
            
            <div class="amount-section">
              <div class="amount-label">Total Amount</div>
              <div class="amount-value">${companyData?.currencySymbol || 'LKR'} ${paymentData.amount.toFixed(2)}</div>
            </div>
            
            <div class="footer">
              Thank you for your payment!<br>
              This is a computer generated pay slip.
            </div>
          </div>
        </body>
      </html>
    `;
    };

    const handlePrint = async () => {
        try {
            setPrinting(true);

            const htmlContent = generateHtmlReceipt();

            await RNPrint.print({
                html: htmlContent,
            });

            Alert.alert('Success', 'Pay slip sent to printer');
        } catch (error) {
            console.error('Print error:', error);
            Alert.alert('Print Error', 'Failed to print pay slip');
        } finally {
            setPrinting(false);
        }
    };

    const handleBluetoothPrint = async () => {
        setBluetoothPrinting(true);
        try {
            const status = await bluetoothPrinterService.getPrinterStatus();
            if (!status.isConnected) {
                Alert.alert(
                    'Printer Not Connected',
                    'Please connect to a Bluetooth printer first.\n\nTap "Printer Settings" to connect.',
                    [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Settings', onPress: () => setShowPrinterModal(true) }
                    ]
                );
                setBluetoothPrinting(false);
                return;
            }

            if (!paymentData || !companyData) {
                Alert.alert('Error', 'Payment data not available');
                setBluetoothPrinting(false);
                return;
            }
            console.log('🖨️ Printing pay slip to Bluetooth printer...');

            // Build items array - if orders exist, show them, otherwise show summary
            const items = [];
            if (paymentData.paidOrders && paymentData.paidOrders.length > 0) {
                // Add each paid order as an item
                paymentData.paidOrders.forEach(order => {
                    const isPartial = order.invoice_amount_residual > 0;
                    const statusLabel = isPartial ? ' (Partial)' : ' (Paid)';
                    items.push({
                        name: order.pos_reference + statusLabel,
                        quantity: 1,
                        price: order.amount_total,
                        total: order.amount_total,
                        isFreeItem: false,
                        hideQuantityLine: true,
                        lot_name: isPartial ? `Bal: ${order.invoice_amount_residual.toFixed(2)}` : undefined,
                    });
                });
            } else {
                // Show summary payment line if no specific orders
                items.push({
                    name: `Payment - ${paymentData.paymentMethodName}`,
                    quantity: 1,
                    price: paymentData.amount,
                    total: paymentData.amount,
                    isFreeItem: false,
                    hideQuantityLine: true,
                    lot_name: paymentData.journalName || undefined,
                });
            }

            const receiptData = {
                companyName: companyData?.name || 'Company Name',
                companyAddress: companyData?.address?.join(', '),
                companyPhone: companyData?.phone || undefined,
                companyEmail: companyData?.email || undefined,
                companyWebsite: companyData?.website || undefined,
                orderNumber: paymentData.reference,
                orderDate: new Date(paymentData.paymentDate).toLocaleDateString() + ' ' + new Date(paymentData.paymentDate).toLocaleTimeString(),
                cashierName: paymentData.userName,
                cashierPhone: undefined,
                customerName: paymentData.customerName,
                customerBalance: paymentData.customerOutstanding !== undefined ? paymentData.customerOutstanding : undefined,
                invoiceOutstanding: (paymentData.paidOrders && paymentData.paidOrders.length > 0) ? paymentData.paidOrders.reduce((sum, order) => sum + order.invoice_amount_residual, 0) : undefined,
                items,
                subtotal: paymentData.amount,
                total: paymentData.amount,
                payments: [{
                    methodName: paymentData.paymentMethodName,
                    amount: paymentData.amount,
                    methodType: 'payment',
                }],
            };

            const success = await bluetoothPrinterService.printReceipt(receiptData);

            if (success) {
                Alert.alert('Print Successful', 'Pay slip printed successfully');
            }
        } catch (error) {
            console.error('❌ Bluetooth print error:', error);
            Alert.alert('Print Error', 'Failed to print via Bluetooth. Please try again.');
        } finally {
            setBluetoothPrinting(false);
        }
    };

    const handleShare = async () => {
        try {
            if (!receiptRef.current) {
                return;
            }

            const uri = await captureRef(receiptRef.current, {
                format: 'png',
                quality: 1,
            });
            Alert.alert('Share', `Pay slip saved as image: ${uri}`);
        } catch (error) {
            console.error('Share error:', error);
            Alert.alert('Share Error', 'Failed to share pay slip');
        }
    };

    if (loading) {
        return (
            <SafeAreaView style={styles.container}>
                <StatusBar
                    barStyle="light-content"
                    backgroundColor="#7E4A75"
                    translucent={false}
                />
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#7E4A75" />
                    <Text style={styles.loadingText}>Loading pay slip...</Text>
                </View>
            </SafeAreaView>
        );
    }

    if (!paymentData) {
        return (
            <SafeAreaView style={styles.container}>
                <StatusBar
                    barStyle="light-content"
                    backgroundColor="#7E4A75"
                    translucent={false}
                />
                <View style={styles.errorContainer}>
                    <Text style={styles.errorText}>Payment data not found</Text>
                    <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
                        <Text style={styles.backButtonText}>Go Back</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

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
                <TouchableOpacity style={styles.headerButton} onPress={() => navigation.pop(2)}>
                    <ArrowLeftIcon width={24} height={24} color="#fff" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Pay Slip</Text>
                <View style={styles.headerRightButtons}>
                    <TouchableOpacity
                        style={[styles.headerButton, styles.printerButton]}
                        onPress={() => setShowPrinterModal(true)}
                    >
                        <PrintIcon width={24} height={24} color="#fff" />
                        {printerStatus.isConnected && (
                            <View style={styles.printerConnectedDot} />
                        )}
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.headerButton} onPress={handleShare}>
                        <ShareIcon width={24} height={24} color="#fff" />
                    </TouchableOpacity>
                </View>
            </View>

            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={{
                    paddingBottom: Math.max(insets.bottom, 20),
                }}
            >
                <View style={styles.receiptWrapper}>
                    <View ref={receiptRef} style={styles.receipt}>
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
                            <Text style={styles.companyName}>{companyData?.name || 'Your Company Name'}</Text>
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
                            {!companyData?.email && <Text style={styles.companyDetails}>info@company.com</Text>}
                            {companyData?.website && <Text style={styles.companyDetails}>{companyData.website}</Text>}
                        </View>

                        <View style={styles.divider} />
                        <Text style={styles.title}>Pay Slip</Text>
                        <View style={styles.orderDetailsSection}>
                            <Text style={styles.orderRef}>{paymentData.reference}</Text>
                            <Text style={styles.orderDate}>
                                {new Date(paymentData.paymentDate).toLocaleDateString()} {new Date(paymentData.paymentDate).toLocaleTimeString()}
                            </Text>
                        </View>
                        <View style={styles.divider} />
                        <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Customer</Text>
                            <Text style={styles.infoValue}>{paymentData.customerName}</Text>
                        </View>

                        <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Received by</Text>
                            <Text style={styles.infoValue}>{paymentData.userName}</Text>
                        </View>

                        <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Account</Text>
                            <Text style={styles.infoValue}>{paymentData.journalName || 'N/A'}</Text>
                        </View>

                        <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Payment type</Text>
                            <Text style={styles.infoValue}>{paymentData.paymentMethodName}</Text>
                        </View>

                        {paymentData.memo && (
                            <>
                                <View style={styles.divider} />
                                <View style={styles.infoRow}>
                                    <Text style={styles.infoLabel}>Memo</Text>
                                    <Text style={styles.infoValue}>{paymentData.memo}</Text>
                                </View>
                            </>
                        )}

                        {paymentData.paidOrders && paymentData.paidOrders.length > 0 && (
                            <>
                                <View style={styles.divider} />
                                <Text style={styles.sectionLabel}>Paid Orders ({paymentData.paidOrders.length})</Text>
                                {paymentData.paidOrders.map((order, index) => {
                                    const isPartial = order.invoice_amount_residual > 0;
                                    return (
                                        <View key={index} style={styles.orderItem}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={styles.orderItemLabel}>{order.pos_reference}</Text>
                                                {isPartial && (
                                                    <Text style={styles.partialLabel}>
                                                        Partial - Balance: {companyData?.currencySymbol || 'LKR'} {order.invoice_amount_residual.toFixed(2)}
                                                    </Text>
                                                )}
                                                {!isPartial && (
                                                    <Text style={styles.fullPaidLabel}>Fully Paid</Text>
                                                )}
                                            </View>
                                            <Text style={styles.orderItemValue}>
                                                {companyData?.currencySymbol || 'LKR'} {order.amount_total.toFixed(2)}
                                            </Text>
                                        </View>
                                    );
                                })}
                            </>
                        )}

                        <View style={styles.divider} />
                        <View style={styles.amountSection}>
                            <Text style={styles.amountLabel}>Total Amount</Text>
                            <Text style={styles.amountValue}>
                                {companyData?.currencySymbol || 'LKR'} {paymentData.amount.toFixed(2)}
                            </Text>
                        </View>

                        <View style={styles.footer}>
                            <Text style={styles.footerText}>Thank you for your payment!</Text>
                            <Text style={styles.footerSubText}>This is a computer generated pay slip.</Text>
                        </View>
                    </View>
                </View>
            </ScrollView>

            <View style={[styles.actionButtons, {
                paddingBottom: Math.max(insets.bottom, 20),
            }]}>
                <TouchableOpacity
                    style={[styles.printButton, printing && styles.disabledButton]}
                    onPress={handlePrint}
                    disabled={printing}
                >
                    {printing ? (
                        <ActivityIndicator size="small" color="#fff" />
                    ) : (
                        <PrintIcon width={20} height={20} color="#fff" />
                    )}
                    <Text style={styles.printButtonText}>
                        {printing ? 'Printing...' : 'Print (HTML)'}
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[styles.bluetoothPrintButton, bluetoothPrinting && styles.disabledButton]}
                    onPress={handleBluetoothPrint}
                    disabled={bluetoothPrinting}
                >
                    {bluetoothPrinting ? (
                        <ActivityIndicator size="small" color="#fff" />
                    ) : (
                        <PrintIcon width={20} height={20} color="#fff" />
                    )}
                    <Text style={styles.printButtonText}>
                        {bluetoothPrinting ? 'Printing...' : 'Bluetooth Print'}
                    </Text>
                </TouchableOpacity>
            </View>

            {showPrinterModal && (
                <View style={styles.printerModalOverlay}>
                    <View style={styles.printerModal}>
                        <View style={styles.printerModalHeader}>
                            <Text style={styles.printerModalTitle}>Printer Settings</Text>
                            <TouchableOpacity onPress={() => setShowPrinterModal(false)}>
                                <Text style={styles.closeModalButton}>×</Text>
                            </TouchableOpacity>
                        </View>

                        <View style={styles.printerStatusSection}>
                            <Text style={styles.sectionTitle}>Printer Status</Text>
                            {printerStatus.isConnected ? (
                                <View style={styles.connectedPrinterInfo}>
                                    <Text style={styles.connectedPrinterText}>Connected to:</Text>
                                    <Text style={styles.printerNameText}>{printerStatus.printerName}</Text>
                                    <View style={styles.printerActions}>
                                        <TouchableOpacity style={styles.testPrintButton} onPress={handleTestPrint}>
                                            <Text style={styles.testPrintButtonText}>Test Print</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity style={styles.disconnectButton} onPress={handleDisconnectPrinter}>
                                            <Text style={styles.disconnectButtonText}>Disconnect</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : (
                                <Text style={styles.notConnectedText}>No printer connected</Text>
                            )}
                        </View>

                        <View style={styles.availablePrintersSection}>
                            <View style={styles.sectionHeader}>
                                <Text style={styles.sectionTitle}>Available Printers</Text>
                                <TouchableOpacity
                                    style={styles.scanButton}
                                    onPress={handleScanPrinters}
                                    disabled={scanningPrinters}
                                >
                                    <Text style={styles.scanButtonText}>
                                        {scanningPrinters ? 'Scanning...' : 'Scan'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                            <ScrollView style={styles.printerList}>
                                {availablePrinters.length === 0 ? (
                                    <Text style={styles.noPrintersText}>No printers found. Tap "Scan" to search.</Text>
                                ) : (
                                    availablePrinters.map((printer, index) => (
                                        <TouchableOpacity
                                            key={index}
                                            style={styles.printerItem}
                                            onPress={() => handleConnectPrinter(printer)}
                                            disabled={connectingPrinter}
                                        >
                                            <View>
                                                <Text style={styles.printerItemName}>{printer.name}</Text>
                                                <Text style={styles.printerItemAddress}>{printer.address}</Text>
                                            </View>
                                            <Text style={styles.connectText}>
                                                {connectingPrinter ? 'Connecting...' : 'Connect'}
                                            </Text>
                                        </TouchableOpacity>
                                    ))
                                )}
                            </ScrollView>
                        </View>

                        <View style={styles.instructionsSection}>
                            <Text style={styles.instructionsTitle}>Instructions:</Text>
                            <Text style={styles.instructionsText}>
                                1. Turn on your Bluetooth printer{"\n"}
                                2. Tap "Scan" to find available printers{"\n"}
                                3. Tap on a printer to connect{"\n"}
                                4. Use "Test Print" to verify connection
                            </Text>
                        </View>
                    </View>
                </View>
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
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#7E4A75',
        paddingHorizontal: 15,
        paddingBottom: 14,
        borderBottomLeftRadius: 22,
        borderBottomRightRadius: 22,
        elevation: 4,
        shadowColor: '#1E1B4B',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.15,
        shadowRadius: 8,
        minHeight: 60,
    },
    headerButton: {
        padding: 8,
    },
    headerRightButtons: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    printerButton: {
        position: 'relative',
    },
    printerConnectedDot: {
        position: 'absolute',
        top: 4,
        right: 4,
        width: 8,
        height: 8,
        borderRadius: 16,
        backgroundColor: '#4F9D69',
        borderWidth: 1,
        borderColor: 'white',
    },
    headerTitle: {
        color: '#fff',
        fontSize: 18,
        fontWeight: 'bold',
    },
    scrollView: {
        flex: 1,
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        fontSize: 16,
        color: '#6B7280',
        marginTop: 10,
    },
    errorContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    errorText: {
        fontSize: 16,
        color: '#6B7280',
        marginBottom: 20,
        textAlign: 'center',
    },
    backButton: {
        backgroundColor: '#7E4A75',
        paddingHorizontal: 20,
        paddingVertical: 10,
        borderRadius: 16,
    },
    backButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    receiptWrapper: {
        padding: 20,
        alignItems: 'center',
    },
    receipt: {
        backgroundColor: '#fff',
        width: 320,
        padding: 20,
        borderRadius: 16,
        elevation: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
    },
    receiptHeader: {
        alignItems: 'center',
        marginBottom: 15,
    },
    logoContainer: {
        alignItems: 'center',
        marginBottom: 10,
    },
    companyLogo: {
        width: 80,
        height: 80,
    },
    logoPlaceholder: {
        fontSize: 40,
        color: '#D0C6CC',
    },
    companyName: {
        fontSize: 18,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
        color: '#2F2F2F',
    },
    addressContainer: {
        alignItems: 'center',
        marginBottom: 5,
    },
    addressLine: {
        fontSize: 12,
        color: '#6B7280',
        textAlign: 'center',
    },
    companyDetails: {
        fontSize: 12,
        color: '#6B7280',
        textAlign: 'center',
        marginBottom: 2,
    },
    divider: {
        borderTopWidth: 1,
        borderTopColor: '#E3DCE1',
        marginVertical: 15,
        borderStyle: 'dashed',
    },
    title: {
        fontSize: 20,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 15,
        color: '#2F2F2F',
    },
    orderDetailsSection: {
        alignItems: 'center',
        marginBottom: 15,
    },
    orderRef: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#2F2F2F',
        marginBottom: 5,
    },
    orderDate: {
        fontSize: 12,
        color: '#6B7280',
    },
    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 8,
    },
    infoLabel: {
        fontSize: 14,
        color: '#6B7280',
        fontWeight: '500',
        flex: 1,
    },
    infoValue: {
        fontSize: 14,
        color: '#2F2F2F',
        fontWeight: '600',
        flex: 1,
        textAlign: 'right',
    },
    sectionLabel: {
        fontSize: 15,
        fontWeight: 'bold',
        color: '#2F2F2F',
        marginBottom: 10,
        marginTop: 5,
    },
    orderItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 10,
        backgroundColor: '#f9f9f9',
        borderRadius: 18,
        marginBottom: 6,
        borderWidth: 1,
        borderColor: '#E3DCE1',
    },
    orderItemLabel: {
        fontSize: 13,
        color: '#2F2F2F',
        fontWeight: '600',
        flex: 1,
    },
    partialLabel: {
        fontSize: 11,
        color: '#ff9800',
        fontWeight: '600',
        marginTop: 2,
    },
    fullPaidLabel: {
        fontSize: 11,
        color: '#4F9D69',
        fontWeight: '600',
        marginTop: 2,
    },
    orderItemValue: {
        fontSize: 13,
        color: '#7E4A75',
        fontWeight: 'bold',
    },
    amountSection: {
        marginTop: 20,
        padding: 15,
        backgroundColor: '#f9f9f9',
        borderRadius: 14,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#E3DCE1',
    },
    amountLabel: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#2F2F2F',
        marginBottom: 5,
    },
    amountValue: {
        fontSize: 24,
        fontWeight: 'bold',
        color: '#7E4A75',
    },
    footer: {
        marginTop: 20,
        paddingTop: 15,
        borderTopWidth: 1,
        borderTopColor: '#E3DCE1',
        borderStyle: 'dashed',
        alignItems: 'center',
    },
    footerText: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#2F2F2F',
        textAlign: 'center',
        marginBottom: 5,
    },
    footerSubText: {
        fontSize: 12,
        color: '#6B7280',
        textAlign: 'center',
    },
    actionButtons: {
        padding: 20,
        backgroundColor: '#fff',
        borderTopWidth: 1,
        borderTopColor: '#E3DCE1',
        flexDirection: 'row',
        gap: 10,
    },
    printButton: {
        flex: 1,
        backgroundColor: '#7E4A75',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 15,
        borderRadius: 14,
        gap: 10,
        marginRight: 8,
    },
    bluetoothPrintButton: {
        flex: 1,
        backgroundColor: '#2196f3',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 15,
        borderRadius: 14,
        gap: 10,
    },
    disabledButton: {
        backgroundColor: '#D0C6CC',
    },
    printButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    printerModalOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(32, 18, 28, 0.55)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 1000,
    },
    printerModal: {
        backgroundColor: 'white',
        borderRadius: 18,
        padding: 20,
        width: '90%',
        maxHeight: '80%',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
        elevation: 10,
    },
    printerModalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
        borderBottomWidth: 1,
        borderBottomColor: '#E3DCE1',
        paddingBottom: 12,
    },
    printerModalTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#7E4A75',
    },
    closeModalButton: {
        fontSize: 28,
        color: '#6B7280',
        fontWeight: 'bold',
        paddingHorizontal: 8,
    },
    printerStatusSection: {
        marginBottom: 20,
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: '#2F2F2F',
        marginBottom: 12,
    },
    connectedPrinterInfo: {
        padding: 12,
        backgroundColor: '#F3EEF2',
        borderRadius: 18,
        borderLeftWidth: 4,
        borderLeftColor: '#4F9D69',
    },
    connectedPrinterText: {
        fontSize: 14,
        color: '#155724',
        fontWeight: '600',
        marginBottom: 4,
    },
    printerNameText: {
        fontSize: 15,
        color: '#155724',
        fontWeight: 'bold',
        marginBottom: 12,
    },
    notConnectedText: {
        fontSize: 14,
        color: '#721c24',
        padding: 12,
        backgroundColor: '#f8d7da',
        borderRadius: 18,
        borderLeftWidth: 4,
        borderLeftColor: '#C0394A',
    },
    printerActions: {
        flexDirection: 'row',
        gap: 10,
    },
    testPrintButton: {
        flex: 1,
        backgroundColor: '#7E4A75',
        padding: 10,
        borderRadius: 18,
        alignItems: 'center',
    },
    testPrintButtonText: {
        color: 'white',
        fontSize: 14,
        fontWeight: '600',
    },
    disconnectButton: {
        flex: 1,
        backgroundColor: '#C0394A',
        padding: 10,
        borderRadius: 18,
        alignItems: 'center',
    },
    disconnectButtonText: {
        color: 'white',
        fontSize: 14,
        fontWeight: '600',
    },
    availablePrintersSection: {
        marginBottom: 20,
    },
    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    scanButton: {
        backgroundColor: '#7E4A75',
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 18,
    },
    scanButtonText: {
        color: 'white',
        fontSize: 14,
        fontWeight: '600',
    },
    printerList: {
        maxHeight: 200,
        borderWidth: 1,
        borderColor: '#E3DCE1',
        borderRadius: 18,
        padding: 8,
    },
    noPrintersText: {
        fontSize: 14,
        color: '#6B7280',
        textAlign: 'center',
        padding: 20,
        fontStyle: 'italic',
    },
    printerItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 12,
        marginBottom: 8,
        backgroundColor: '#FAF9FB',
        borderRadius: 18,
        borderWidth: 1,
        borderColor: '#E3DCE1',
    },
    printerItemName: {
        fontSize: 15,
        fontWeight: '600',
        color: '#2F2F2F',
        marginBottom: 4,
    },
    printerItemAddress: {
        fontSize: 13,
        color: '#6B7280',
    },
    connectText: {
        fontSize: 14,
        color: '#7E4A75',
        fontWeight: '600',
    },
    instructionsSection: {
        padding: 12,
        backgroundColor: '#e7f3ff',
        borderRadius: 18,
        borderLeftWidth: 4,
        borderLeftColor: '#2196F3',
    },
    instructionsTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: '#0d47a1',
        marginBottom: 8,
    },
    instructionsText: {
        fontSize: 13,
        color: '#1565c0',
        lineHeight: 20,
    },
});

export default PaySlipScreen;



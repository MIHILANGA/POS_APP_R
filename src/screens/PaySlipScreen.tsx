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
}

const PaySlipScreen: React.FC<Props> = ({ route, navigation }) => {
    const { paymentId } = route.params as { paymentId: string };
    
    // Get safe area insets
    const insets = useSafeAreaInsets();
    
    const [loading, setLoading] = useState(true);
    const [printing, setPrinting] = useState(false);
    const [paymentData, setPaymentData] = useState<PaySlipData | null>(null);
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

            // Get journal name if needed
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
        };
        loadData();
    }, [loadPaymentData]);

    const loadCompanyData = async () => {
        try {
            const company = await CompanyService.getCompanyForReceipt();
            setCompanyData(company);
        } catch (error) {
            console.error('❌ Error loading company data:', error);        // Use fallback company data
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
              border: 1px solid #ddd;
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
              margin-bottom: 3px;
            }
            .company-details {
              text-align: center;
              font-size: 12px;
              margin-bottom: 3px;
            }
            .divider {
              border-top: 1px dashed #333;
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
              border: 1px solid #333;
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
              border-top: 1px dashed #333;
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
            ${companyData?.address && companyData.address.length > 0 ? `
              <div class="company-address">${companyData.address.slice(0, Math.ceil(companyData.address.length / 2)).join(', ')}</div>
              ${companyData.address.length > 1 ? `<div class="company-address">${companyData.address.slice(Math.ceil(companyData.address.length / 2)).join(', ')}</div>` : ''}
            ` : '<div class="company-address">Your Company Address</div>'}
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

    const handleShare = async () => {
        try {
            if (!receiptRef.current) {
                return;
            }

            const uri = await captureRef(receiptRef.current, {
                format: 'png',
                quality: 1,
            });

            // Here you can implement sharing functionality
            // For now, just show an alert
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
                    backgroundColor="#875A7B" 
                    translucent={false}
                />
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#875A7B" />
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
                    backgroundColor="#875A7B" 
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
                backgroundColor="#875A7B" 
                translucent={false}
            />
            {/* Header */}
            <View style={[styles.header, {
                paddingTop: Math.max(insets.top, 15),
            }]}>
                <TouchableOpacity style={styles.headerButton} onPress={() => navigation.goBack()}>
                    <ArrowLeftIcon width={24} height={24} color="#fff" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Pay Slip</Text>
                <TouchableOpacity style={styles.headerButton} onPress={handleShare}>
                    <ShareIcon width={24} height={24} color="#fff" />
                </TouchableOpacity>
            </View>

            <ScrollView 
                style={styles.scrollView}
                contentContainerStyle={{
                    paddingBottom: Math.max(insets.bottom, 20),
                }}
            >
                {/* Receipt Preview */}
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

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Title */}
                        <Text style={styles.title}>Pay Slip</Text>

                        {/* Reference and Date */}
                        <View style={styles.orderDetailsSection}>
                            <Text style={styles.orderRef}>{paymentData.reference}</Text>
                            <Text style={styles.orderDate}>
                                {new Date(paymentData.paymentDate).toLocaleDateString()} {new Date(paymentData.paymentDate).toLocaleTimeString()}
                            </Text>
                        </View>

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Payment Details */}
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
                                {/* Divider */}
                                <View style={styles.divider} />
                                <View style={styles.infoRow}>
                                    <Text style={styles.infoLabel}>Memo</Text>
                                    <Text style={styles.infoValue}>{paymentData.memo}</Text>
                                </View>
                            </>
                        )}

                        {/* Divider */}
                        <View style={styles.divider} />

                        {/* Amount Section */}
                        <View style={styles.amountSection}>
                            <Text style={styles.amountLabel}>Total Amount</Text>
                            <Text style={styles.amountValue}>
                                {companyData?.currencySymbol || 'LKR'} {paymentData.amount.toFixed(2)}
                            </Text>
                        </View>

                        {/* Footer */}
                        <View style={styles.footer}>
                            <Text style={styles.footerText}>Thank you for your payment!</Text>
                            <Text style={styles.footerSubText}>This is a computer generated pay slip.</Text>
                        </View>
                    </View>
                </View>
            </ScrollView>

            {/* Print Button */}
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
                        {printing ? 'Printing...' : 'Print Pay Slip'}
                    </Text>
                </TouchableOpacity>
            </View>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f5f5f5',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#875A7B',
        paddingHorizontal: 15,
        paddingBottom: 12,
        elevation: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
        minHeight: 60,
    },
    headerButton: {
        padding: 8,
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
        color: '#666',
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
        color: '#666',
        marginBottom: 20,
        textAlign: 'center',
    },
    backButton: {
        backgroundColor: '#875A7B',
        paddingHorizontal: 20,
        paddingVertical: 10,
        borderRadius: 5,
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
        borderRadius: 10,
        elevation: 4,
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
        color: '#ccc',
    },
    companyName: {
        fontSize: 18,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
        color: '#333',
    },
    addressContainer: {
        alignItems: 'center',
        marginBottom: 5,
    },
    addressLine: {
        fontSize: 12,
        color: '#666',
        textAlign: 'center',
    },
    companyDetails: {
        fontSize: 12,
        color: '#666',
        textAlign: 'center',
        marginBottom: 2,
    },
    divider: {
        borderTopWidth: 1,
        borderTopColor: '#ddd',
        marginVertical: 15,
        borderStyle: 'dashed',
    },
    title: {
        fontSize: 20,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 15,
        color: '#333',
    },
    orderDetailsSection: {
        alignItems: 'center',
        marginBottom: 15,
    },
    orderRef: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#333',
        marginBottom: 5,
    },
    orderDate: {
        fontSize: 12,
        color: '#666',
    },
    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 8,
    },
    infoLabel: {
        fontSize: 14,
        color: '#666',
        fontWeight: '500',
        flex: 1,
    },
    infoValue: {
        fontSize: 14,
        color: '#333',
        fontWeight: '600',
        flex: 1,
        textAlign: 'right',
    },
    amountSection: {
        marginTop: 20,
        padding: 15,
        backgroundColor: '#f9f9f9',
        borderRadius: 8,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#ddd',
    },
    amountLabel: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#333',
        marginBottom: 5,
    },
    amountValue: {
        fontSize: 24,
        fontWeight: 'bold',
        color: '#875A7B',
    },
    footer: {
        marginTop: 20,
        paddingTop: 15,
        borderTopWidth: 1,
        borderTopColor: '#ddd',
        borderStyle: 'dashed',
        alignItems: 'center',
    },
    footerText: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#333',
        textAlign: 'center',
        marginBottom: 5,
    },
    footerSubText: {
        fontSize: 12,
        color: '#666',
        textAlign: 'center',
    },
    actionButtons: {
        padding: 20,
        backgroundColor: '#fff',
        borderTopWidth: 1,
        borderTopColor: '#ddd',
    },
    printButton: {
        backgroundColor: '#875A7B',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 15,
        borderRadius: 8,
        gap: 10,
    },
    disabledButton: {
        backgroundColor: '#ccc',
    },
    printButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
});

export default PaySlipScreen;

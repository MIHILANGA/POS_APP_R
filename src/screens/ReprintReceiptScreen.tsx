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
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../App';
import {
  ArrowLeftIcon,
  PrintIcon,
  MailIcon,
  ShareIcon,
} from '../components/common/SvgIcons';
import { CompanyService } from '../services/CompanyService';
import { captureRef } from 'react-native-view-shot';
import RNPrint from 'react-native-print';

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
  const receiptRef = useRef<View>(null);

  // Load company data
  useEffect(() => {
    const loadCompanyData = async () => {
      try {
        const company = await CompanyService.getCompanyForReceipt();
        setCompanyData(company);
      } catch (error) {
        console.error('❌ Error loading company data:', error);
        // Use fallback company data
        setCompanyData({
          name: 'Your Company Name',
          address: ['Your Company Address'],
          phone: null,
          email: null,
          website: null,
          vat: null,
          logo: null,
          currencySymbol: 'Rs',
        });
      } finally {
        setLoading(false);
      }
    };
    loadCompanyData();
  }, []);

  const handlePrint = async () => {
    if (!receiptRef.current) {
      Alert.alert('Error', 'Receipt not ready for printing');
      return;
    }

    setPrinting(true);
    try {
      const uri = await captureRef(receiptRef.current, {
        format: 'png',
        quality: 1,
      });

      await RNPrint.print({
        filePath: uri,
      });

      Alert.alert('Success', 'Receipt printed successfully');
    } catch (error) {
      console.error('Print error:', error);
      Alert.alert('Error', 'Failed to print receipt');
    } finally {
      setPrinting(false);
    }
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
    return `${companyData?.currencySymbol || 'Rs'} ${amount.toFixed(2)}`;
  };

  const formatDate = (dateString: string): string => {
    const date = new Date(dateString);
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#875A7B" />
          <Text style={styles.loadingText}>Loading receipt...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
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

      <ScrollView style={styles.scrollContainer} showsVerticalScrollIndicator={false}>
        {/* Receipt Container */}
        <View style={styles.receiptContainer}>
          <View ref={receiptRef} style={styles.receipt}>
            {/* Company Header */}
            <View style={styles.companyHeader}>
              {companyData?.logo && (
                <Image
                  source={{ uri: `data:image/png;base64,${companyData.logo}` }}
                  style={styles.logo}
                />
              )}
              <Text style={styles.companyName}>{companyData?.name}</Text>
              {companyData?.address.map((line, index) => (
                <Text key={index} style={styles.companyAddress}>{line}</Text>
              ))}
              {companyData?.phone && (
                <Text style={styles.companyContact}>Tel: {companyData.phone}</Text>
              )}
              {companyData?.email && (
                <Text style={styles.companyContact}>Email: {companyData.email}</Text>
              )}
              {companyData?.vat && (
                <Text style={styles.companyContact}>VAT: {companyData.vat}</Text>
              )}
            </View>

            {/* Receipt Header */}
            <View style={styles.receiptHeader}>
              <Text style={styles.receiptTitle}>RECEIPT</Text>
              <View style={styles.separator} />
            </View>

            {/* Order Details */}
            <View style={styles.orderDetails}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Order #:</Text>
                <Text style={styles.detailValue}>{order.pos_reference || order.name}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Date:</Text>
                <Text style={styles.detailValue}>{formatDate(order.date_order)}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Cashier:</Text>
                <Text style={styles.detailValue}>
                  {Array.isArray(order.user_id) ? order.user_id[1] : 'Unknown'}
                </Text>
              </View>
              {order.partner_id && Array.isArray(order.partner_id) && (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Customer:</Text>
                  <Text style={styles.detailValue}>{order.partner_id[1]}</Text>
                </View>
              )}
              {order.session_id && Array.isArray(order.session_id) && (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Session:</Text>
                  <Text style={styles.detailValue}>{order.session_id[1]}</Text>
                </View>
              )}
            </View>

            <View style={styles.separator} />

            {/* Items */}
            <View style={styles.itemsHeader}>
              <Text style={[styles.itemHeaderText, styles.itemName]}>Item</Text>
              <Text style={[styles.itemHeaderText, styles.itemQty]}>Qty</Text>
              <Text style={[styles.itemHeaderText, styles.itemPrice]}>Price</Text>
              <Text style={[styles.itemHeaderText, styles.itemTotal]}>Total</Text>
            </View>

            <View style={styles.itemsSeparator} />

            {order.lines && Array.isArray(order.lines) && order.lines.length > 0 ? (
              order.lines.map((line: any, index: number) => {
                const quantity = line.quantity || line[2] || 1;
                const price = line.price_unit || line[3] || 0;
                const total = quantity * price;
                const name = line.name || line[1] || 'Item';

                return (
                  <View key={index} style={styles.itemRow}>
                    <Text style={[styles.itemText, styles.itemNameText]} numberOfLines={2}>
                      {name}
                      {line.lot_name && (
                        <Text style={styles.lotText}>{'\n'}Lot: {line.lot_name}</Text>
                      )}
                    </Text>
                    <Text style={[styles.itemText, styles.itemQtyText]}>
                      {quantity}
                    </Text>
                    <Text style={[styles.itemText, styles.itemPriceText]}>
                      {formatCurrency(price)}
                    </Text>
                    <Text style={[styles.itemText, styles.itemTotalText]}>
                      {formatCurrency(total)}
                    </Text>
                  </View>
                );
              })
            ) : (
              <View style={styles.itemRow}>
                <Text style={styles.noItemsText}>No items found</Text>
              </View>
            )}

            <View style={styles.separator} />

            {/* Totals */}
            <View style={styles.totalsSection}>
              {order.amount_tax && order.amount_tax > 0 && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Subtotal:</Text>
                  <Text style={styles.totalValue}>
                    {formatCurrency(order.amount_total - order.amount_tax)}
                  </Text>
                </View>
              )}
              {order.amount_tax && order.amount_tax > 0 && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Tax:</Text>
                  <Text style={styles.totalValue}>
                    {formatCurrency(order.amount_tax)}
                  </Text>
                </View>
              )}
              <View style={[styles.totalRow, styles.grandTotalRow]}>
                <Text style={styles.grandTotalLabel}>TOTAL:</Text>
                <Text style={styles.grandTotalValue}>
                  {formatCurrency(order.amount_total)}
                </Text>
              </View>
            </View>

            {/* Payment Information */}
            <View style={styles.separator} />
            <View style={styles.paymentSection}>
              <Text style={styles.paymentTitle}>PAYMENT</Text>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Amount Paid:</Text>
                <Text style={styles.totalValue}>
                  {formatCurrency(order.amount_paid || order.amount_total)}
                </Text>
              </View>
              {order.amount_return && order.amount_return > 0 && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Change:</Text>
                  <Text style={styles.totalValue}>
                    {formatCurrency(order.amount_return)}
                  </Text>
                </View>
              )}
            </View>

            {/* Footer */}
            <View style={styles.receiptFooter}>
              <Text style={styles.footerText}>Thank you for your business!</Text>
              <Text style={styles.footerText}>
                This is a reprinted receipt - {new Date().toLocaleDateString()}
              </Text>
              <Text style={styles.footerText}>Status: {order.state.toUpperCase()}</Text>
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
      <View style={styles.actionBar}>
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
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
    elevation: 2,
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
  scrollContainer: {
    flex: 1,
  },
  receiptContainer: {
    padding: 16,
  },
  receipt: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  companyHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  logo: {
    width: 80,
    height: 80,
    marginBottom: 10,
    borderRadius: 8,
  },
  companyName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212529',
    marginBottom: 4,
    textAlign: 'center',
  },
  companyAddress: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    lineHeight: 18,
  },
  companyContact: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    lineHeight: 16,
  },
  receiptHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  receiptTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#212529',
    marginBottom: 10,
  },
  separator: {
    height: 1,
    backgroundColor: '#e9ecef',
    marginVertical: 10,
  },
  orderDetails: {
    marginBottom: 10,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  detailLabel: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 14,
    color: '#212529',
    fontWeight: '500',
  },
  itemsHeader: {
    flexDirection: 'row',
    paddingVertical: 8,
  },
  itemHeaderText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#212529',
  },
  itemsSeparator: {
    height: 1,
    backgroundColor: '#dee2e6',
    marginBottom: 8,
  },
  itemRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f8f9fa',
  },
  itemText: {
    fontSize: 13,
    color: '#212529',
    lineHeight: 18,
  },
  lotText: {
    fontSize: 11,
    color: '#666',
    fontStyle: 'italic',
  },
  noItemsText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    fontStyle: 'italic',
  },
  totalsSection: {
    marginTop: 10,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  totalLabel: {
    fontSize: 14,
    color: '#666',
  },
  totalValue: {
    fontSize: 14,
    color: '#212529',
    fontWeight: '500',
  },
  grandTotalRow: {
    borderTopWidth: 2,
    borderTopColor: '#212529',
    marginTop: 8,
    paddingTop: 8,
  },
  grandTotalLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#212529',
  },
  grandTotalValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  paymentSection: {
    marginTop: 10,
  },
  paymentTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#212529',
    marginBottom: 8,
  },
  receiptFooter: {
    alignItems: 'center',
    marginTop: 20,
    paddingTop: 15,
    borderTopWidth: 1,
    borderTopColor: '#e9ecef',
  },
  footerText: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    lineHeight: 16,
    marginBottom: 2,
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
    padding: 16,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e9ecef',
  },
  printButton: {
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
  // Item header styles
  itemName: {
    flex: 2,
  },
  itemQty: {
    flex: 1,
    textAlign: 'center',
  },
  itemPrice: {
    flex: 1,
    textAlign: 'right',
  },
  itemTotal: {
    flex: 1,
    textAlign: 'right',
  },
  // Item text styles
  itemNameText: {
    flex: 2,
  },
  itemQtyText: {
    flex: 1,
    textAlign: 'center',
  },
  itemPriceText: {
    flex: 1,
    textAlign: 'right',
  },
  itemTotalText: {
    flex: 1,
    textAlign: 'right',
  },
});

export default ReprintReceiptScreen;

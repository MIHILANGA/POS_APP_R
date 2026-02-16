import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Alert,
  StatusBar,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeftIcon,
  ShareIcon,
  PrintIcon,
} from '../components/common/SvgIcons';

interface PaymentReceiptScreenProps {
  navigation: any;
  route: {
    params: {
      receiptData: {
        type: string;
        reference: string;
        date: string;
        customer: {
          name: string;
        };
        payment: {
          amount: string;
          method: string;
          description: string;
        };
        user: string;
        status: string;
      };
    };
  };
}

export const PaymentReceiptScreen: React.FC<PaymentReceiptScreenProps> = ({
  navigation,
  route,
}) => {
  const {receiptData} = route.params;

  // Get safe area insets for proper padding
  const insets = useSafeAreaInsets();

  const handlePrint = () => {
    // Implement printing logic here
    Alert.alert('Print', 'Printing functionality would be implemented here');
  };

  const handleShare = () => {
    // Implement sharing logic here
    Alert.alert('Share', 'Sharing functionality would be implemented here');
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar 
        barStyle="light-content" 
        backgroundColor="#875A7B" 
        translucent={false}
      />
      <View style={[styles.header, {
        paddingTop: Math.max(insets.top, 20),
      }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <ArrowLeftIcon width={24} height={24} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.title}>Payment Receipt</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.headerButton} onPress={handleShare}>
            <ShareIcon width={20} height={20} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerButton} onPress={handlePrint}>
            <PrintIcon width={20} height={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={styles.scrollView}>
        <View style={styles.receiptContainer}>
          <View style={styles.receipt}>
            {/* Header */}
            <View style={styles.receiptHeader}>
              <Text style={styles.companyName}>Your Company Name</Text>
              <Text style={styles.receiptType}>{receiptData.type.replace('_', ' ')}</Text>
            </View>

            {/* Divider */}
            <View style={styles.divider} />

            {/* Receipt Details */}
            <View style={styles.receiptBody}>
              <View style={styles.referenceSection}>
                <Text style={styles.reference}>{receiptData.reference}</Text>
                <Text style={styles.date}>{receiptData.date}</Text>
              </View>

              <View style={styles.statusSection}>
                <Text style={[styles.status, {color: getStatusColor(receiptData.status)}]}>
                  {receiptData.status}
                </Text>
              </View>

              <View style={styles.detailsSection}>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Customer:</Text>
                  <Text style={styles.detailValue}>{receiptData.customer.name}</Text>
                </View>

                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Payment Method:</Text>
                  <Text style={styles.detailValue}>{receiptData.payment.method}</Text>
                </View>

                {receiptData.payment.description && (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Description:</Text>
                    <Text style={styles.detailValue}>{receiptData.payment.description}</Text>
                  </View>
                )}

                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Processed by:</Text>
                  <Text style={styles.detailValue}>{receiptData.user}</Text>
                </View>
              </View>

              {/* Amount Section */}
              <View style={styles.amountSection}>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Amount Paid:</Text>
                  <Text style={styles.totalAmount}>${receiptData.payment.amount}</Text>
                </View>
              </View>
            </View>

            {/* Footer */}
            <View style={styles.receiptFooter}>
              <Text style={styles.footerText}>Thank you for your payment!</Text>
              <Text style={styles.footerText}>
                For inquiries, please contact our support team.
              </Text>
            </View>
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.actions}>
          <TouchableOpacity style={styles.actionButton} onPress={handlePrint}>
            <PrintIcon width={20} height={20} color="#fff" />
            <Text style={styles.actionButtonText}>Print Receipt</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.shareButton]}
            onPress={handleShare}
          >
            <ShareIcon width={20} height={20} color="#fff" />
            <Text style={styles.actionButtonText}>Share Receipt</Text>
          </TouchableOpacity>
        </View>
        <View style={{paddingBottom: Math.max(insets.bottom, 20)}} />
      </ScrollView>
    </SafeAreaView>
  );
};

const getStatusColor = (status: string): string => {
  switch (status.toLowerCase()) {
    case 'validated':
      return '#4CAF50';
    case 'cancelled':
      return '#F44336';
    default:
      return '#FF9800';
  }
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 15,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
  },
  backButton: {
    marginRight: 15,
    padding: 5,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
  },
  headerButton: {
    marginLeft: 15,
    padding: 5,
  },
  scrollView: {
    flex: 1,
  },
  receiptContainer: {
    padding: 20,
    alignItems: 'center',
  },
  receipt: {
    backgroundColor: '#fff',
    width: '100%',
    maxWidth: 400,
    borderRadius: 10,
    padding: 20,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  receiptHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  companyName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    textAlign: 'center',
  },
  receiptType: {
    fontSize: 16,
    color: '#666',
    marginTop: 5,
    textAlign: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: '#ddd',
    marginVertical: 15,
  },
  receiptBody: {
    gap: 20,
  },
  referenceSection: {
    alignItems: 'center',
  },
  reference: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  date: {
    fontSize: 14,
    color: '#666',
    marginTop: 5,
  },
  statusSection: {
    alignItems: 'center',
    marginVertical: 10,
  },
  status: {
    fontSize: 16,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  detailsSection: {
    gap: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  detailLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  detailValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 2,
    textAlign: 'right',
  },
  amountSection: {
    borderTopWidth: 2,
    borderTopColor: '#ddd',
    paddingTop: 15,
    marginTop: 10,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  totalAmount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  receiptFooter: {
    marginTop: 30,
    alignItems: 'center',
    gap: 5,
  },
  footerText: {
    fontSize: 12,
    color: '#999',
    textAlign: 'center',
  },
  actions: {
    padding: 20,
    gap: 15,
  },
  actionButton: {
    backgroundColor: '#875A7B',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 15,
    borderRadius: 8,
    gap: 10,
  },
  shareButton: {
    backgroundColor: '#875A7B',
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});

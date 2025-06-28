import React, {useState, useEffect, useCallback} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  SafeAreaView,
} from 'react-native';
import {
  ArrowLeftIcon,
  CloudOffIcon,
  CheckCircleIcon,
  CancelIcon,
  PendingIcon,
  PrintIcon,
} from '../components/common/SvgIcons';
import {CustomerPaymentService} from '../services/CustomerPaymentService';
import CustomerPayment from '../database/models/CustomerPayment';

interface PaymentValidationScreenProps {
  navigation: any;
  route: {
    params: {
      paymentId: string;
    };
  };
}

export const PaymentValidationScreen: React.FC<PaymentValidationScreenProps> = ({
  navigation,
  route,
}) => {
  const {paymentId} = route.params;
  const [payment, setPayment] = useState<CustomerPayment | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isValidating, setIsValidating] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const loadPayment = useCallback(async () => {
    try {
      const paymentData = await CustomerPaymentService.getPaymentById(paymentId);
      setPayment(paymentData);
    } catch (error) {
      console.error('Error loading payment:', error);
      Alert.alert('Error', 'Failed to load payment details');
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  }, [paymentId, navigation]);

  useEffect(() => {
    loadPayment();
  }, [loadPayment]);

  const handleValidate = async () => {
    if (!payment) {
      return;
    }

    Alert.alert(
      'Validate Payment',
      `Are you sure you want to validate payment ${payment.reference}?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Validate',
          style: 'default',
          onPress: async () => {
            setIsValidating(true);
            try {
              const updatedPayment = await CustomerPaymentService.validatePayment(payment.id);
              setPayment(updatedPayment);
              Alert.alert('Success', 'Payment validated successfully!');
            } catch (error) {
              console.error('Error validating payment:', error);
              Alert.alert('Error', 'Failed to validate payment');
            } finally {
              setIsValidating(false);
            }
          },
        },
      ]
    );
  };

  const handleCancel = async () => {
    if (!payment) {
      return;
    }

    Alert.alert(
      'Cancel Payment',
      `Are you sure you want to cancel payment ${payment.reference}?`,
      [
        {text: 'No', style: 'cancel'},
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            setIsCancelling(true);
            try {
              const updatedPayment = await CustomerPaymentService.cancelPayment(payment.id);
              setPayment(updatedPayment);
              Alert.alert('Payment Cancelled', 'Payment has been cancelled');
            } catch (error) {
              console.error('Error cancelling payment:', error);
              Alert.alert('Error', 'Failed to cancel payment');
            } finally {
              setIsCancelling(false);
            }
          },
        },
      ]
    );
  };

  const handlePrint = () => {
    if (!payment) {
      return;
    }
    
    const receiptData = CustomerPaymentService.generateReceiptData(payment);
    navigation.navigate('PaymentReceipt', {receiptData});
  };

  const getStatusColor = (status: string): string => {
    switch (status) {
      case 'validated':
        return '#4CAF50';
      case 'cancelled':
        return '#F44336';
      default:
        return '#FF9800';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'validated':
        return CheckCircleIcon;
      case 'cancelled':
        return CancelIcon;
      default:
        return PendingIcon;
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text>Loading payment details...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!payment) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <Text>Payment not found</Text>
        </View>
      </SafeAreaView>
    );
  }

  const formattedPayment = CustomerPaymentService.formatPaymentForDisplay(payment);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.scrollView}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <ArrowLeftIcon width={24} height={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.title}>Payment Details</Text>
          <View style={styles.headerRight}>
            {!formattedPayment.isSynced && (
              <View style={styles.unsyncedBadge}>
                <CloudOffIcon width={16} height={16} color="#fff" />
                <Text style={styles.unsyncedText}>Offline</Text>
              </View>
            )}
          </View>
        </View>

        {/* Payment Details Card */}
        <View style={styles.detailsCard}>
          <View style={styles.cardHeader}>
            <Text style={styles.reference}>{formattedPayment.reference}</Text>
            <View style={[styles.statusBadge, {backgroundColor: getStatusColor(formattedPayment.status)}]}>
              {React.createElement(getStatusIcon(formattedPayment.status), {width: 16, height: 16, color: '#fff'})}
              <Text style={styles.statusText}>{formattedPayment.status.toUpperCase()}</Text>
            </View>
          </View>

          <View style={styles.detailsSection}>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Customer:</Text>
              <Text style={styles.detailValue}>{formattedPayment.customerName}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Amount:</Text>
              <Text style={[styles.detailValue, styles.amountValue]}>${formattedPayment.amount}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Payment Method:</Text>
              <Text style={styles.detailValue}>{formattedPayment.paymentMethodName}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Date:</Text>
              <Text style={styles.detailValue}>{formattedPayment.paymentDate}</Text>
            </View>
            {formattedPayment.description && (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Description:</Text>
                <Text style={styles.detailValue}>{formattedPayment.description}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.actionsCard}>
          <Text style={styles.actionsTitle}>Actions</Text>
          
          {payment.status === 'draft' && (
            <View style={styles.actionButtons}>
              <TouchableOpacity
                style={[styles.actionButton, styles.validateButton]}
                onPress={handleValidate}
                disabled={isValidating}
              >
                <CheckCircleIcon width={20} height={20} color="#fff" />
                <Text style={styles.actionButtonText}>
                  {isValidating ? 'Validating...' : 'Validate Payment'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionButton, styles.cancelButton]}
                onPress={handleCancel}
                disabled={isCancelling}
              >
                <CancelIcon width={20} height={20} color="#fff" />
                <Text style={styles.actionButtonText}>
                  {isCancelling ? 'Cancelling...' : 'Cancel Payment'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity
            style={[styles.actionButton, styles.printButton]}
            onPress={handlePrint}
          >
            <PrintIcon width={20} height={20} color="#fff" />
            <Text style={styles.actionButtonText}>Print Receipt</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollView: {
    flex: 1,
  },
  header: {
    backgroundColor: '#875A7B',
    padding: 15,
    paddingTop: 40,
    flexDirection: 'row',
    alignItems: 'center',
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
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  unsyncedBadge: {
    backgroundColor: '#FF9800',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  unsyncedText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  detailsCard: {
    backgroundColor: '#fff',
    margin: 15,
    borderRadius: 10,
    padding: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  reference: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
  },
  statusText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  detailsSection: {
    gap: 15,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  detailLabel: {
    fontSize: 16,
    color: '#666',
    fontWeight: '500',
    flex: 1,
  },
  detailValue: {
    fontSize: 16,
    color: '#333',
    fontWeight: '600',
    flex: 2,
    textAlign: 'right',
  },
  amountValue: {
    fontSize: 20,
    color: '#875A7B',
  },
  actionsCard: {
    backgroundColor: '#fff',
    margin: 15,
    borderRadius: 10,
    padding: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  actionsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  actionButtons: {
    gap: 10,
    marginBottom: 15,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 15,
    borderRadius: 8,
    gap: 10,
  },
  validateButton: {
    backgroundColor: '#875A7B',
  },
  cancelButton: {
    backgroundColor: '#F44336',
  },
  printButton: {
    backgroundColor: '#875A7B',
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

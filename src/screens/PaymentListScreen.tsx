import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  SafeAreaView,
  RefreshControl,
  Alert,
} from 'react-native';
import { CustomerPaymentService } from '../services/CustomerPaymentService';
import DirectPaymentService from '../services/DirectPaymentService';
import CustomerPayment from '../database/models/CustomerPayment';
import NetInfo from '@react-native-community/netinfo';
import {
  ArrowLeftIcon,
  CloudOffIcon,
  SyncIcon,
  AddIcon,
  PaymentIcon,
  CheckCircleIcon,
  CancelIcon,
  PendingIcon,
  PersonIcon,
  PrintIcon,
} from '../components/common/SvgIcons';

interface PaymentListScreenProps {
  navigation: any;
}

export const PaymentListScreen: React.FC<PaymentListScreenProps> = ({ navigation }) => {
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  const loadPayments = useCallback(async () => {
    setIsLoading(true);
    try {
      const userPayments = await CustomerPaymentService.getUserPayments();
      setPayments(userPayments);
    } catch (error) {
      console.error('Error loading payments:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const syncPayments = useCallback(async () => {
    if (!isOnline) {
      Alert.alert('Offline', 'Cannot sync payments while offline');
      return;
    }

    try {
      // Check manual offline mode first
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();
        
        if (networkService.getManualOfflineMode()) {
          console.log('🔧 Manual offline mode active - blocking payment sync');
          Alert.alert(
            'Offline Mode Active',
            'Cannot sync payments while in offline mode. Please switch to Auto mode first.',
            [{ text: 'OK' }]
          );
          return;
        }
      } catch (error) {
        console.error('❌ Error checking manual offline mode:', error);
      }

      // Sync both types of payments
      await Promise.all([
        CustomerPaymentService.syncPaymentsToOdoo(),
        DirectPaymentService.syncUnsyncedPayments(),
      ]);

      // Reload payments after sync
      await loadPayments();
      Alert.alert('Success', 'Payments synced successfully');
    } catch (error) {
      console.error('Sync error:', error);
      Alert.alert('Sync Error', 'Failed to sync some payments');
    }
  }, [isOnline, loadPayments]);

  useEffect(() => {
    loadPayments();

    // Monitor network status
    const unsubscribe = NetInfo.addEventListener(state => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online) {
        syncPayments();
      }
    });

    return () => unsubscribe();
  }, [loadPayments, syncPayments]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadPayments();
    if (isOnline) {
      await syncPayments();
    }
    setRefreshing(false);
  }, [isOnline, loadPayments, syncPayments]);

  const handlePaymentPress = (payment: CustomerPayment) => {
    navigation.navigate('PaymentValidation', { paymentId: payment.id });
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

  const renderPaymentItem = ({ item }: { item: CustomerPayment }) => {
    const formattedPayment = CustomerPaymentService.formatPaymentForDisplay(item);

    return (
      <TouchableOpacity
        style={styles.paymentCard}
        onPress={() => handlePaymentPress(item)}
      >
        <View style={styles.cardHeader}>
          <View style={styles.referenceContainer}>
            <Text style={styles.reference}>{formattedPayment.reference}</Text>
            {!formattedPayment.isSynced && (
              <View style={styles.unsyncedBadge}>
                <CloudOffIcon width={12} height={12} color="#fff" />
              </View>
            )}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(formattedPayment.status) }]}>
            {React.createElement(getStatusIcon(formattedPayment.status), { width: 14, height: 14, color: '#fff' })}
            <Text style={styles.statusText}>{formattedPayment.status.toUpperCase()}</Text>
          </View>
        </View>

        {formattedPayment.appPaymentId && (
          <Text style={styles.appPaymentId}>ID: {formattedPayment.appPaymentId}</Text>
        )}

        <View style={styles.cardBody}>
          <View style={styles.customerInfo}>
            <PersonIcon width={16} height={16} color="#666" />
            <Text style={styles.customerName}>{formattedPayment.customerName}</Text>
          </View>

          <View style={styles.amountInfo}>
            <Text style={styles.amount}>LKR {formattedPayment.amount}</Text>
            <Text style={styles.paymentMethod}>{formattedPayment.paymentMethodName}</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.footerLeft}>
            <Text style={styles.date}>{formattedPayment.paymentDate}</Text>
            {formattedPayment.description && (
              <Text style={styles.description} numberOfLines={1}>
                {formattedPayment.description}
              </Text>
            )}
          </View>
          <TouchableOpacity
            style={styles.printButton}
            onPress={() => navigation.navigate('PaySlip', { paymentId: item.id })}
          >
            <PrintIcon width={16} height={16} color="#875A7B" />
            <Text style={styles.printButtonText}>Print</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const renderEmptyState = () => (
    <View style={styles.emptyContainer}>
      <PaymentIcon width={64} height={64} color="#ccc" />
      <Text style={styles.emptyTitle}>No Payments Yet</Text>
      <Text style={styles.emptySubtitle}>Create your first customer payment</Text>
      <TouchableOpacity
        style={styles.createFirstButton}
        onPress={() => navigation.navigate('PaymentValidation')}
      >
        <Text style={styles.createFirstButtonText}>Create Payment</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <ArrowLeftIcon width={24} height={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.title}>Customer Payments</Text>
        </View>

        <View style={styles.headerRight}>
          {!isOnline && (
            <View style={styles.offlineIndicator}>
              <CloudOffIcon width={20} height={20} color="#fff" />
            </View>
          )}
          <TouchableOpacity
            style={styles.syncButton}
            onPress={syncPayments}
            disabled={!isOnline}
          >
            <SyncIcon width={20} height={20} color={isOnline ? '#fff' : '#ccc'} />
          </TouchableOpacity>
        </View>
      </View>

      {payments.length > 0 ? (
        <FlatList
          data={payments}
          keyExtractor={(item) => item.id}
          renderItem={renderPaymentItem}
          contentContainerStyle={styles.listContainer}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#875A7B']}
            />
          }
        />
      ) : isLoading ? (
        <View style={styles.loadingContainer}>
          <Text>Loading payments...</Text>
        </View>
      ) : (
        renderEmptyState()
      )}

      {/* Floating Action Button */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('PaymentValidation')}
      >
        <AddIcon width={24} height={24} color="#fff" />
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#875A7B',
    padding: 15,
    paddingTop: 40,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  headerRight: {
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
  },
  offlineIndicator: {
    marginRight: 10,
    padding: 5,
  },
  syncButton: {
    padding: 5,
  },
  listContainer: {
    padding: 15,
  },
  paymentCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    marginBottom: 10,
    padding: 15,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  referenceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reference: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  appPaymentId: {
    fontSize: 11,
    color: '#875A7B',
    fontWeight: '600',
    marginTop: 2,
  },
  unsyncedBadge: {
    backgroundColor: '#FF9800',
    borderRadius: 10,
    padding: 2,
    marginLeft: 8,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
    marginLeft: 4,
  },
  cardBody: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  customerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  customerName: {
    fontSize: 14,
    color: '#666',
    marginLeft: 5,
  },
  amountInfo: {
    alignItems: 'flex-end',
  },
  amount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  paymentMethod: {
    fontSize: 12,
    color: '#666',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLeft: {
    flex: 1,
  },
  date: {
    fontSize: 12,
    color: '#999',
  },
  description: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 2,
  },
  printButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: '#f0f0f0',
    gap: 4,
  },
  printButtonText: {
    fontSize: 12,
    color: '#875A7B',
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 20,
    marginBottom: 10,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 30,
  },
  createFirstButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 25,
  },
  createFirstButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#875A7B',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
  },
});

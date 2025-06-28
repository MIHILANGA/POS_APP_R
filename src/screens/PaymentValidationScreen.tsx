import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  SafeAreaView,
  TextInput,
  Modal,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import {
  ArrowLeftIcon,
  UserIcon,
  DollarSignIcon,
  BankIcon,
  CreditCardIcon,
  PlusIcon,
  CheckIcon,
  ChevronDownIcon,
  SearchIcon,
  CloudOffIcon,
} from '../components/common/SvgIcons';
import DirectPaymentService, { DirectPaymentData } from '../services/DirectPaymentService';
import CustomerService from '../services/CustomerService';
import Journal from '../database/models/Journal';
import PaymentMethod from '../database/models/PaymentMethod';

interface PaymentValidationScreenProps {
  navigation: any;
  route?: {
    params?: {
      paymentId?: string;
    };
  };
}

export const PaymentValidationScreen: React.FC<PaymentValidationScreenProps> = ({
  navigation,
}) => {
  // Form state
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [selectedJournal, setSelectedJournal] = useState<Journal | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | null>(null);

  // Loading states
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Modal states
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);

  // Data lists
  const [customers, setCustomers] = useState<any[]>([]);
  const [journals, setJournals] = useState<Journal[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [filteredCustomers, setFilteredCustomers] = useState<any[]>([]);

  // Search state
  const [customerSearch, setCustomerSearch] = useState('');
  const [unsyncedCount, setUnsyncedCount] = useState(0);

  useEffect(() => {
    loadInitialData();
    checkUnsyncedPayments();
  }, []);

  useEffect(() => {
    // Filter customers based on search
    if (customerSearch.trim() === '') {
      setFilteredCustomers(customers);
    } else {
      const filtered = customers.filter(customer =>
        customer.name && customer.name.toLowerCase().includes(customerSearch.toLowerCase())
      );
      setFilteredCustomers(filtered);
    }
  }, [customerSearch, customers]);

  useEffect(() => {
    // Load payment methods when journal changes
    if (selectedJournal) {
      loadPaymentMethodsForJournal(selectedJournal.odooId);
    } else {
      setPaymentMethods([]);
      setSelectedPaymentMethod(null);
    }
  }, [selectedJournal]);

  const loadInitialData = async () => {
    setIsLoading(true);
    try {
      // Load customers and journals from local database
      const [customersData, journalsData] = await Promise.all([
        CustomerService.fetchCustomers(),
        DirectPaymentService.getAvailableJournals(),
      ]);

      setCustomers(customersData);
      setJournals(journalsData);
      setFilteredCustomers(customersData);

      console.log('📊 Loaded initial data:', {
        customers: customersData.length,
        journals: journalsData.length,
      });
    } catch (error) {
      console.error('Error loading initial data:', error);
      Alert.alert('Error', 'Failed to load data');
    } finally {
      setIsLoading(false);
    }
  };

  const checkUnsyncedPayments = async () => {
    try {
      const count = await DirectPaymentService.getUnsyncedPaymentsCount();
      setUnsyncedCount(count);
    } catch (error) {
      console.error('Error checking unsynced payments:', error);
    }
  };

  const loadPaymentMethodsForJournal = async (journalId: number) => {
    try {
      const methods = await DirectPaymentService.getPaymentMethodsForJournal(journalId);
      setPaymentMethods(methods);
      setSelectedPaymentMethod(null); // Reset selection when journal changes

      console.log(`💳 Loaded payment methods for journal ${journalId}:`, methods.length);
    } catch (error) {
      console.error('Error loading payment methods:', error);
      setPaymentMethods([]);
      Alert.alert('Error', 'Failed to load payment methods for selected journal');
    }
  };

  const handleCreatePayment = async () => {
    // Validation
    if (!selectedCustomer) {
      Alert.alert('Error', 'Please select a customer');
      return;
    }

    if (!amount || parseFloat(amount) <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }

    if (!selectedJournal) {
      Alert.alert('Error', 'Please select a journal');
      return;
    }

    if (!selectedPaymentMethod) {
      Alert.alert('Error', 'Please select a payment method');
      return;
    }

    setIsCreating(true);

    try {
      const paymentData: DirectPaymentData = {
        customerId: typeof selectedCustomer.id === 'string' ? parseInt(selectedCustomer.id, 10) : selectedCustomer.id,
        customerName: selectedCustomer.name || 'Unknown Customer',
        amount: parseFloat(amount),
        journalId: selectedJournal.odooId,
        paymentMethodId: selectedPaymentMethod.odooId,
        memo: memo.trim(),
        paymentType: 'inbound',
        partnerType: 'customer',
      };

      const result = await DirectPaymentService.createDirectPayment(paymentData);

      if (result.success) {
        const message = result.isOffline
          ? 'Payment created successfully (will sync when online)'
          : 'Payment created and synced successfully';

        Alert.alert('Success', message, [
          {
            text: 'View Pay Slip',
            onPress: () => {
              if (result.paymentId) {
                navigation.navigate('PaySlip', { paymentId: result.paymentId });
              }
            },
          },
          {
            text: 'Create Another',
            onPress: () => {
              // Reset form
              setAmount('');
              setMemo('');
              setSelectedCustomer(null);
              setSelectedJournal(null);
              setSelectedPaymentMethod(null);
              setPaymentMethods([]);
              checkUnsyncedPayments();
            },
          },
          {
            text: 'Go Back',
            onPress: () => navigation.goBack(),
          },
        ]);
      } else {
        Alert.alert('Error', result.error || 'Failed to create payment');
      }
    } catch (error) {
      console.error('Error creating payment:', error);
      Alert.alert('Error', 'Failed to create payment');
    } finally {
      setIsCreating(false);
    }
  };

  const handleSyncPayments = async () => {
    try {
      const syncedCount = await DirectPaymentService.syncUnsyncedPayments();
      if (syncedCount > 0) {
        Alert.alert('Success', `${syncedCount} payments synced successfully`);
        checkUnsyncedPayments();
      } else {
        Alert.alert('Info', 'No payments to sync or sync failed');
      }
    } catch (error) {
      console.error('Error syncing payments:', error);
      Alert.alert('Error', 'Failed to sync payments');
    }
  };

  const renderCustomerItem = ({ item }: { item: any }) => (
    <TouchableOpacity
      style={styles.modalItem}
      onPress={() => {
        setSelectedCustomer(item);
        setShowCustomerModal(false);
        setCustomerSearch('');
      }}
    >
      <Text style={styles.modalItemText}>{item.name}</Text>
      <Text style={styles.modalItemSubtext}>{item.phone || item.email || 'No contact info'}</Text>
    </TouchableOpacity>
  );

  const renderJournalItem = ({ item }: { item: Journal }) => (
    <TouchableOpacity
      style={styles.modalItem}
      onPress={() => {
        console.log('🏦 Selected journal:', {
          id: item.id,
          odooId: item.odooId,
          name: item.name,
          type: item.type,
        });
        setSelectedJournal(item);
        setShowJournalModal(false);
      }}
    >
      <Text style={styles.modalItemText}>{item.name}</Text>
      <Text style={styles.modalItemSubtext}>{item.code} - {item.type}</Text>
    </TouchableOpacity>
  );

  const renderPaymentMethodItem = ({ item }: { item: PaymentMethod }) => (
    <TouchableOpacity
      style={styles.modalItem}
      onPress={() => {
        setSelectedPaymentMethod(item);
        setShowPaymentMethodModal(false);
      }}
    >
      <Text style={styles.modalItemText}>{item.name}</Text>
      <Text style={styles.modalItemSubtext}>{item.type}</Text>
    </TouchableOpacity>
  );

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#875A7B" />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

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
          <Text style={styles.title}>Create Payment</Text>
          <View style={styles.headerRight}>
            {unsyncedCount > 0 && (
              <TouchableOpacity
                style={styles.unsyncedBadge}
                onPress={handleSyncPayments}
              >
                <CloudOffIcon width={16} height={16} color="#fff" />
                <Text style={styles.unsyncedText}>{unsyncedCount}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Form */}
        <View style={styles.formContainer}>
          {/* Customer Selection */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Customer *</Text>
            <TouchableOpacity
              style={styles.selector}
              onPress={() => setShowCustomerModal(true)}
            >
              <UserIcon width={20} height={20} color="#666" />
              <Text style={[styles.selectorText, !selectedCustomer && styles.placeholder]}>
                {selectedCustomer ? selectedCustomer.name : 'Select customer'}
              </Text>
              <ChevronDownIcon width={16} height={16} color="#666" />
            </TouchableOpacity>
          </View>

          {/* Amount Input */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Amount *</Text>
            <View style={styles.inputContainer}>
              <DollarSignIcon width={20} height={20} color="#666" />
              <TextInput
                style={styles.textInput}
                placeholder="0.00"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                placeholderTextColor="#999"
              />
            </View>
          </View>

          {/* Journal Selection */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Journal *</Text>
            <TouchableOpacity
              style={styles.selector}
              onPress={() => setShowJournalModal(true)}
            >
              <BankIcon width={20} height={20} color="#666" />
              <Text style={[styles.selectorText, !selectedJournal && styles.placeholder]}>
                {selectedJournal ? selectedJournal.name : 'Select journal'}
              </Text>
              <ChevronDownIcon width={16} height={16} color="#666" />
            </TouchableOpacity>
          </View>

          {/* Payment Method Selection */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Payment Method *</Text>
            <TouchableOpacity
              style={[styles.selector, !selectedJournal && styles.disabledSelector]}
              onPress={() => selectedJournal && setShowPaymentMethodModal(true)}
              disabled={!selectedJournal}
            >
              <CreditCardIcon width={20} height={20} color={selectedJournal ? '#666' : '#ccc'} />
              <Text style={[
                styles.selectorText,
                !selectedPaymentMethod && styles.placeholder,
                !selectedJournal && styles.disabledText,
              ]}>
                {selectedPaymentMethod ? selectedPaymentMethod.name :
                  selectedJournal ? 'Select payment method' : 'Select journal first'}
              </Text>
              <ChevronDownIcon width={16} height={16} color={selectedJournal ? '#666' : '#ccc'} />
            </TouchableOpacity>
          </View>

          {/* Memo Input */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Memo</Text>
            <View style={styles.inputContainer}>
              <PlusIcon width={20} height={20} color="#666" />
              <TextInput
                style={styles.textInput}
                placeholder="Payment description"
                value={memo}
                onChangeText={setMemo}
                multiline
                numberOfLines={3}
                placeholderTextColor="#999"
              />
            </View>
          </View>

          {/* Create Button */}
          <TouchableOpacity
            style={[styles.createButton, isCreating && styles.disabledButton]}
            onPress={handleCreatePayment}
            disabled={isCreating}
          >
            {isCreating ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <CheckIcon width={20} height={20} color="#fff" />
            )}
            <Text style={styles.createButtonText}>
              {isCreating ? 'Creating...' : 'Create Payment'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Customer Selection Modal */}
      <Modal
        visible={showCustomerModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowCustomerModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Customer</Text>
              <TouchableOpacity onPress={() => setShowCustomerModal(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.searchContainer}>
              <SearchIcon width={20} height={20} color="#666" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search customers..."
                value={customerSearch}
                onChangeText={setCustomerSearch}
                placeholderTextColor="#999"
              />
            </View>

            <FlatList
              data={filteredCustomers}
              keyExtractor={(item) => item.id.toString()}
              renderItem={renderCustomerItem}
              style={styles.modalList}
            />
          </View>
        </View>
      </Modal>

      {/* Journal Selection Modal */}
      <Modal
        visible={showJournalModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowJournalModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Journal</Text>
              <TouchableOpacity onPress={() => setShowJournalModal(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <FlatList
              data={journals}
              keyExtractor={(item) => item.id}
              renderItem={renderJournalItem}
              style={styles.modalList}
            />
          </View>
        </View>
      </Modal>

      {/* Payment Method Selection Modal */}
      <Modal
        visible={showPaymentMethodModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowPaymentMethodModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Payment Method</Text>
              <TouchableOpacity onPress={() => setShowPaymentMethodModal(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <FlatList
              data={paymentMethods}
              keyExtractor={(item) => item.id}
              renderItem={renderPaymentMethodItem}
              style={styles.modalList}
            />
          </View>
        </View>
      </Modal>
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
    shadowOffset: { width: 0, height: 1 },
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
    shadowOffset: { width: 0, height: 1 },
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
  loadingText: {
    fontSize: 16,
    color: '#666',
    marginTop: 10,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  formContainer: {
    backgroundColor: '#fff',
    margin: 15,
    borderRadius: 10,
    padding: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  selector: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectorText: {
    fontSize: 16,
    color: '#333',
    flex: 1,
  },
  placeholder: {
    color: '#999',
  },
  disabledSelector: {
    backgroundColor: '#f5f5f5',
    borderColor: '#e0e0e0',
  },
  disabledText: {
    color: '#999',
  },
  createButton: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 20,
  },
  createButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  disabledButton: {
    backgroundColor: '#ccc',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    backgroundColor: '#fff',
    width: '90%',
    maxHeight: '80%',
    borderRadius: 10,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  modalClose: {
    fontSize: 24,
    color: '#999',
    padding: 5,
  },
  searchContainer: {
    marginBottom: 15,
  },
  searchInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  modalList: {
    maxHeight: 300,
  },
  modalItem: {
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  modalItemText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  modalItemSubtext: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
});

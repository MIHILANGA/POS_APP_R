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
  StatusBar,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { format, isSameDay, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isSameMonth } from 'date-fns';
import {
  ArrowLeftIcon,
  UserIcon,
  DollarSignIcon,
  BankIcon,
  CreditCardIcon,
  PlusIcon,
  CheckIcon,
  ChevronDownIcon,
  CloudOffIcon,
  CameraIcon,
  CloseIcon,
  CalendarIcon,
} from '../components/common/SvgIcons';
import CustomerListModal from '../components/CustomerListModal';
import ImagePickerModal from '../components/ImagePickerModal';
import DueOrdersModal from '../components/DueOrdersModal';
import DirectPaymentService, { DirectPaymentData, POSDueOrder } from '../services/DirectPaymentService';
import CustomerService from '../services/CustomerService';
import { NetworkService } from '../services/NetworkService';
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
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [selectedJournal, setSelectedJournal] = useState<Journal | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | null>(null);
  const [imageUri, setImageUri] = useState<string>('');
  const [imageBase64, setImageBase64] = useState<string>('');
  const [checkNo, setCheckNo] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);
  const [showImagePickerModal, setShowImagePickerModal] = useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [showDueOrdersModal, setShowDueOrdersModal] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [_customers, setCustomers] = useState<any[]>([]);
  const [journals, setJournals] = useState<Journal[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [selectedDueOrders, setSelectedDueOrders] = useState<POSDueOrder[]>([]);

  useEffect(() => {
    loadInitialData();
    checkUnsyncedPayments();
  }, []);

  useEffect(() => {
    if (selectedJournal) {
      loadPaymentMethodsForJournal(selectedJournal.odooId);
    } else {
      setPaymentMethods([]);
      setSelectedPaymentMethod(null);
    }
    setSelectedDate(null);
    setCheckNo('');
    // Don't clear selected due orders when journal changes
  }, [selectedJournal]);

  const loadInitialData = async () => {
    setIsLoading(true);
    try {
      let customersData: any[] = [];
      let journalsData: any[] = [];
      try {
        const { customers: localCustomers } = await CustomerService.loadLocalData();
        customersData = localCustomers;
        CustomerService.fetchCustomers().then(serverCustomers => {
          if (serverCustomers.length > 0) {
            setCustomers(serverCustomers);
          }
        }).catch(err => {
          console.warn('⚠️ Could not fetch customers from server (using local):', err.message);
        });
      } catch (customerError) {
        console.warn('⚠️ Error loading customers:', customerError);
        customersData = [];
      }
      try {
        journalsData = await DirectPaymentService.getAvailableJournals();
      } catch (journalError) {
        console.warn('⚠️ Error loading journals:', journalError);
        journalsData = [];
      }

      setCustomers(customersData);
      setJournals(journalsData);

      // Check connectivity and warn user if offline
      const networkService = NetworkService.getInstance();
      await networkService.ensureInitialized();
      const isOnline = await networkService.isConnected();
      const isManualOffline = networkService.getManualOfflineMode();

      if (!isOnline || isManualOffline) {
        Alert.alert(
          isManualOffline ? 'Manual Offline Mode Active' : 'Device Offline',
          'Notice: You are currently offline. POS Due orders for customers may not be displayed or could be outdated until you reconnect.',
          [{ text: 'Got it' }]
        );
      }

      if (journalsData.length === 0) {
        setTimeout(() => {
          Alert.alert(
            'No Journals Available',
            'No journals are available locally. This could be due to:\n\n' +
            '• No previous sync with server\n' +
            '• No journals configured for your user account\n\n' +
            'Please try:\n' +
            '1. Go back and sync data from ProductScreen\n' +
            '2. Ensure journals are set as "Allow for POS App"\n' +
            '3. Verify your user is in "Allowed Users" list',
            [{ text: 'OK' }]
          );
        }, 500);
      }
    } catch (error) {
      console.error('Error loading initial data:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      Alert.alert(
        'Error Loading Data',
        `Failed to load data: ${errorMessage}\n\n` +
        'The app will work offline with previously synced data. ' +
        'Please sync when you have internet connection.',
        [{ text: 'OK' }]
      );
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
      setSelectedPaymentMethod(null);
    } catch (error) {
      console.error('Error loading payment methods:', error);
      setPaymentMethods([]);
      Alert.alert('Error', 'Failed to load payment methods for selected journal');
    }
  };

  const isChequeJournal = (): boolean => {
    if (!selectedJournal) {
      return false;
    }
    const journalName = selectedJournal.name.toLowerCase();
    const journalCode = selectedJournal.code.toLowerCase();
    return journalName.includes('cheque') || journalName.includes('check') ||
      journalCode.includes('cheque') || journalCode.includes('check');
  };

  const validateCheckDate = (date: Date | null): { isValid: boolean; message?: string } => {
    if (!date) {
      return { isValid: false, message: 'Please select a check date' };
    }

    try {
      const dateToCheck = new Date(date);
      const currentDate = new Date();
      dateToCheck.setHours(0, 0, 0, 0);
      currentDate.setHours(0, 0, 0, 0);
      const diffTime = dateToCheck.getTime() - currentDate.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays < 0) {
        return { isValid: false, message: 'Check date cannot be in the past' };
      }

      if (diffDays > 60) {
        return { isValid: false, message: `Check date is ${diffDays} days from today. Maximum allowed is 60 days` };
      }

      return { isValid: true };
    } catch (error) {
      return { isValid: false, message: 'Invalid date format' };
    }
  }; const handleCreatePayment = async () => {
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

    if (selectedDueOrders.length === 0) {
      Alert.alert('Error', 'Please select at least one POS due order');
      return;
    }

    if (isChequeJournal()) {
      const validation = validateCheckDate(selectedDate);
      if (!validation.isValid) {
        Alert.alert('Invalid Check Date', validation.message || 'Please select a valid check date');
        return;
      }

      if (!checkNo || !checkNo.trim()) {
        Alert.alert('Error', 'Please enter a check number');
        return;
      }

      if (!imageUri || !imageUri.trim()) {
        Alert.alert('Error', 'Please capture or select a payment image');
        return;
      }
    }

    setIsCreating(true);

    try {
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();

        if (networkService.getManualOfflineMode()) {
          console.log('🔧 Manual offline mode: Payment will be stored locally');
        }
      } catch (error) {
        console.error('❌ Error checking manual offline mode:', error);
      }

      const paymentData: DirectPaymentData = {
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name || 'Unknown Customer',
        amount: parseFloat(amount),
        journalId: selectedJournal.odooId,
        paymentMethodId: selectedPaymentMethod.odooId,
        memo: memo.trim(),
        paymentType: 'inbound',
        partnerType: 'customer',
        checkImage: imageBase64 || undefined,
        checkDate: isChequeJournal() && selectedDate ? selectedDate.toISOString().split('T')[0] : undefined,
        checkNo: isChequeJournal() && checkNo.trim() ? checkNo.trim() : undefined,
        posDueOrderIds: selectedDueOrders.length > 0 ? selectedDueOrders.map(o => o.id) : undefined,
      };

      console.log('💰 Creating payment with data:', {
        ...paymentData,
        checkImage: paymentData.checkImage ? `[${paymentData.checkImage.length} chars]` : 'none',
      });

      const result = await DirectPaymentService.createDirectPayment(paymentData);

      if (result.success) {
        console.log('✅ Payment created successfully:', {
          localId: result.paymentId,
          odooId: result.odooId,
          isOffline: result.isOffline,
        });

        if (result.paymentId) {
          navigation.navigate('PaySlip', { paymentId: result.paymentId });
        }
      } else {
        Alert.alert('Error', result.error || 'Failed to create payment');
      }
    } catch (error) {
      console.error('Error creating payment:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      Alert.alert(
        'Error',
        `Failed to create payment: ${errorMessage}\n\nPlease try again or check your data.`
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleSyncPayments = async () => {
    try {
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
        <StatusBar
          barStyle="light-content"
          backgroundColor="#875A7B"
          translucent={false}
        />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#875A7B" />
          <Text style={styles.loadingText}>Loading...</Text>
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
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Header */}
        <View style={styles.headerContainer}>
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

        <View style={styles.formContainer}>
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Customer *</Text>
            <TouchableOpacity
              style={styles.selector}
              onPress={() => setShowCustomerModal(true)}
            >
              <UserIcon width={20} height={20} color="#6B7280" />
              <Text style={[styles.selectorText, !selectedCustomer && styles.placeholder]}>
                {selectedCustomer ? selectedCustomer.name : 'Select customer'}
              </Text>
              <ChevronDownIcon width={16} height={16} color="#6B7280" />
            </TouchableOpacity>
          </View>

          {selectedCustomer && (
            <View style={styles.inputGroup}>
              <Text style={styles.label}>POS Due Orders *</Text>
              <Text style={styles.helpText}>
                Select specific orders to link this payment to their invoices
              </Text>
              <TouchableOpacity
                style={styles.dueOrdersButton}
                onPress={() => setShowDueOrdersModal(true)}
              >
                <PlusIcon width={20} height={20} color="#875A7B" />
                <Text style={styles.dueOrdersButtonText}>
                  {selectedDueOrders.length > 0
                    ? `${selectedDueOrders.length} order(s) selected`
                    : 'Select Due Orders'}
                </Text>
              </TouchableOpacity>

              {selectedDueOrders.length > 0 && (
                <View style={styles.selectedOrdersContainer}>
                  {selectedDueOrders.map((order) => (
                    <View key={order.id} style={styles.selectedOrderChip}>
                      <Text style={styles.selectedOrderText}>
                        {order.pos_reference}
                      </Text>
                      <Text style={styles.selectedOrderAmount}>
                        Rs. {order.invoice_amount_residual.toFixed(2)}
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          const newOrders = selectedDueOrders.filter(o => o.id !== order.id);
                          setSelectedDueOrders(newOrders);
                          if (newOrders.length > 0) {
                            const total = newOrders.reduce((sum, o) => sum + o.invoice_amount_residual, 0);
                            setAmount(total.toFixed(2));
                          }
                        }}
                        style={styles.removeOrderButton}
                      >
                        <CloseIcon width={14} height={14} color="#6B7280" />
                      </TouchableOpacity>
                    </View>
                  ))}
                  <View style={styles.totalSelectedRow}>
                    <Text style={styles.totalSelectedLabel}>Total Due:</Text>
                    <Text style={styles.totalSelectedAmount}>
                      Rs. {selectedDueOrders.reduce((sum, o) => sum + o.invoice_amount_residual, 0).toFixed(2)}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          )}

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Amount *</Text>
            <View style={styles.inputContainer}>
              <DollarSignIcon width={20} height={20} color="#6B7280" />
              <TextInput
                style={styles.textInput}
                placeholder="0.00"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                placeholderTextColor="#9CA3AF"
              />
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Journal * {journals.length > 0 && <Text style={styles.countText}>({journals.length} available)</Text>}</Text>
            <TouchableOpacity
              style={[styles.selector, journals.length === 0 && styles.disabledSelector]}
              onPress={() => journals.length > 0 && setShowJournalModal(true)}
              disabled={journals.length === 0}
            >
              <BankIcon width={20} height={20} color={journals.length > 0 ? '#6B7280' : '#D0C6CC'} />
              <Text style={[
                styles.selectorText,
                !selectedJournal && styles.placeholder,
                journals.length === 0 && styles.disabledText,
              ]}>
                {selectedJournal ? selectedJournal.name :
                  journals.length === 0 ? 'No journals available for your account' : 'Select journal'}
              </Text>
              <ChevronDownIcon width={16} height={16} color={journals.length > 0 ? '#6B7280' : '#D0C6CC'} />
            </TouchableOpacity>
            {journals.length === 0 && (
              <Text style={styles.helpText}>
                Contact admin to configure journal permissions for your account
              </Text>
            )}
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Payment Method *</Text>
            <TouchableOpacity
              style={[styles.selector, !selectedJournal && styles.disabledSelector]}
              onPress={() => selectedJournal && setShowPaymentMethodModal(true)}
              disabled={!selectedJournal}
            >
              <CreditCardIcon width={20} height={20} color={selectedJournal ? '#6B7280' : '#D0C6CC'} />
              <Text style={[
                styles.selectorText,
                !selectedPaymentMethod && styles.placeholder,
                !selectedJournal && styles.disabledText,
              ]}>
                {selectedPaymentMethod ? selectedPaymentMethod.name :
                  selectedJournal ? 'Select payment method' : 'Select journal first'}
              </Text>
              <ChevronDownIcon width={16} height={16} color={selectedJournal ? '#6B7280' : '#D0C6CC'} />
            </TouchableOpacity>
          </View>

          {isChequeJournal() && (
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Check Date *</Text>
              <Text style={styles.helpText}>Select a date from today up to 60 days in the future</Text>
              <TouchableOpacity
                style={styles.selector}
                onPress={() => setShowDatePickerModal(true)}
              >
                <CalendarIcon width={20} height={20} color="#6B7280" />
                <Text style={[styles.selectorText, !selectedDate && styles.placeholder]}>
                  {selectedDate ? format(selectedDate, 'MMMM dd, yyyy') : 'Select check date'}
                </Text>
                <ChevronDownIcon width={16} height={16} color="#6B7280" />
              </TouchableOpacity>
              {selectedDate && (() => {
                const validation = validateCheckDate(selectedDate);
                if (!validation.isValid) {
                  return <Text style={styles.errorText}>{validation.message}</Text>;
                }
                return <Text style={styles.successText}>✓ Valid check date</Text>;
              })()}
            </View>
          )}

          {isChequeJournal() && (
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Check Number *</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.textInput}
                  placeholder="Enter check number"
                  value={checkNo}
                  onChangeText={setCheckNo}
                  placeholderTextColor="#9CA3AF"
                />
              </View>
            </View>
          )}

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Memo</Text>
            <View style={styles.inputContainer}>
              <PlusIcon width={20} height={20} color="#6B7280" />
              <TextInput
                style={styles.textInput}
                placeholder="Payment description"
                value={memo}
                onChangeText={setMemo}
                multiline
                numberOfLines={3}
                placeholderTextColor="#9CA3AF"
              />
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Payment Image {isChequeJournal() ? '*' : '(Optional)'}</Text>
            <Text style={styles.helpText}>Image will be optimized to reduce file size</Text>
            {imageUri ? (
              <View style={styles.imageContainer}>
                <Image source={{ uri: imageUri }} style={styles.imagePreview} />
                <TouchableOpacity
                  style={styles.removeImageButton}
                  onPress={() => {
                    setImageUri('');
                    setImageBase64('');
                  }}
                >
                  <CloseIcon width={16} height={16} color="#fff" />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.imageSelector}
                onPress={() => setShowImagePickerModal(true)}
              >
                <CameraIcon width={24} height={24} color="#6B7280" />
                <Text style={styles.imageSelectorText}>Take Photo</Text>
              </TouchableOpacity>
            )}
          </View>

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

      <ImagePickerModal
        visible={showImagePickerModal}
        onClose={() => setShowImagePickerModal(false)}
        onImageSelected={(uri: string, base64: string) => {
          setImageUri(uri);
          setImageBase64(base64);
        }}
      />

      <CustomerListModal
        visible={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelectCustomer={(customer) => {
          setSelectedCustomer(customer);
          setShowCustomerModal(false);
          setSelectedDueOrders([]);
        }}
        skipUnpaidOrderCheck={true}
      />

      <DueOrdersModal
        visible={showDueOrdersModal}
        customerId={selectedCustomer?.id || null}
        customerName={selectedCustomer?.name || ''}
        onClose={() => setShowDueOrdersModal(false)}
        onSelectOrders={(orders, totalAmount) => {
          setSelectedDueOrders(orders);
          setAmount(totalAmount.toFixed(2));
        }}
      />

      {showJournalModal && (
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
      )}

      {showPaymentMethodModal && (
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
      )}

      {showDatePickerModal && (
        <Modal
          visible={showDatePickerModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowDatePickerModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.calendarContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Select Check Date</Text>
                <TouchableOpacity onPress={() => setShowDatePickerModal(false)}>
                  <Text style={styles.modalClose}>✕</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.monthNavigation}>
                <TouchableOpacity
                  style={styles.monthButton}
                  onPress={() => setCurrentMonth(subMonths(currentMonth, 1))}
                >
                  <Text style={styles.monthButtonText}>‹</Text>
                </TouchableOpacity>
                <Text style={styles.monthTitle}>{format(currentMonth, 'MMMM yyyy')}</Text>
                <TouchableOpacity
                  style={styles.monthButton}
                  onPress={() => setCurrentMonth(addMonths(currentMonth, 1))}
                >
                  <Text style={styles.monthButtonText}>›</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.weekdayHeader}>
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                  <View key={day} style={styles.weekdayCell}>
                    <Text style={styles.weekdayText}>{day}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.calendarGrid}>
                {(() => {
                  const monthStart = startOfMonth(currentMonth);
                  const monthEnd = endOfMonth(currentMonth);
                  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
                  const startDayOfWeek = getDay(monthStart);
                  const today = new Date();
                  today.setHours(0, 0, 0, 0);

                  const calendarDays = Array(startDayOfWeek).fill(null).concat(daysInMonth);

                  return calendarDays.map((date, index) => {
                    if (!date) {
                      return <View key={`empty-${index}`} style={styles.calendarCell} />;
                    }

                    const isSelected = selectedDate && isSameDay(date, selectedDate);
                    const isToday = isSameDay(date, today);
                    const validation = validateCheckDate(date);
                    const isValid = validation.isValid;
                    const isPast = date < today;
                    const isCurrentMonth = isSameMonth(date, currentMonth);

                    return (
                      <TouchableOpacity
                        key={index}
                        style={[
                          styles.calendarCell,
                          isSelected && styles.selectedCell,
                          isToday && !isSelected && styles.todayCell,
                          isPast && styles.pastCell,
                          !isValid && !isPast && styles.invalidCell,
                        ]}
                        onPress={() => {
                          setSelectedDate(date);
                          setShowDatePickerModal(false);
                        }}
                        disabled={!isCurrentMonth}
                      >
                        <Text
                          style={[
                            styles.calendarDayText,
                            isSelected && styles.selectedDayText,
                            isToday && !isSelected && styles.todayDayText,
                            isPast && styles.pastDayText,
                            !isValid && !isPast && styles.invalidDayText,
                            !isCurrentMonth && styles.otherMonthText,
                          ]}
                        >
                          {format(date, 'd')}
                        </Text>
                        {isToday && !isSelected && (
                          <View style={styles.todayDot} />
                        )}
                      </TouchableOpacity>
                    );
                  });
                })()}
              </View>

              <View style={styles.calendarFooter}>
                <Text style={styles.calendarHint}>
                  💡 Select a date from today up to 60 days in the future
                </Text>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F5F8',
  },
  scrollView: {
    flex: 1,
  },
  header: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 15,
    paddingBottom: 15,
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
    borderRadius: 18,
  },
  unsyncedText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  detailsCard: {
    backgroundColor: '#fff',
    margin: 15,
    borderRadius: 16,
    padding: 20,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  reference: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2F2F2F',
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
    color: '#6B7280',
    fontWeight: '500',
    flex: 1,
  },
  detailValue: {
    fontSize: 16,
    color: '#2F2F2F',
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
    borderRadius: 16,
    padding: 20,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },
  actionsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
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
    borderRadius: 14,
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
    color: '#6B7280',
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
    borderRadius: 16,
    padding: 20,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  selector: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectorText: {
    fontSize: 16,
    color: '#2F2F2F',
    flex: 1,
  },
  placeholder: {
    color: '#9CA3AF',
  },
  disabledSelector: {
    backgroundColor: '#F7F5F8',
    borderColor: '#E3DCE1',
  },
  disabledText: {
    color: '#9CA3AF',
  },
  createButton: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 20,
  },
  createButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  disabledButton: {
    backgroundColor: '#D0C6CC',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    backgroundColor: '#fff',
    width: '90%',
    maxHeight: '80%',
    borderRadius: 16,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  modalClose: {
    fontSize: 24,
    color: '#9CA3AF',
    padding: 5,
  },
  searchContainer: {
    marginBottom: 15,
  },
  searchInput: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
  },
  modalList: {
    maxHeight: 300,
  },
  modalItem: {
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  modalItemText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  modalItemSubtext: {
    fontSize: 14,
    color: '#6B7280',
    marginTop: 4,
  },
  countText: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: 'normal',
  },
  helpText: {
    fontSize: 12,
    color: '#9CA3AF',
    fontStyle: 'italic',
    marginTop: 4,
  },
  imageContainer: {
    position: 'relative',
    alignSelf: 'flex-start',
  },
  imagePreview: {
    width: 100,
    height: 67,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  removeImageButton: {
    position: 'absolute',
    top: -8,
    right: -8,
    backgroundColor: '#F44336',
    borderRadius: 18,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageSelector: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    borderStyle: 'dashed',
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9f9f9',
    flexDirection: 'row',
    gap: 10,
  },
  imageSelectorText: {
    fontSize: 16,
    color: '#6B7280',
  },
  errorText: {
    fontSize: 12,
    color: '#F44336',
    marginTop: 4,
    fontWeight: '500',
  },
  successText: {
    fontSize: 12,
    color: '#4F9D69',
    marginTop: 4,
    fontWeight: '500',
  },
  calendarContainer: {
    backgroundColor: '#fff',
    width: '90%',
    borderRadius: 15,
    overflow: 'hidden',
    maxHeight: '80%',
  },
  monthNavigation: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#f8f8f8',
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  monthButton: {
    padding: 8,
    width: 40,
    alignItems: 'center',
  },
  monthButtonText: {
    fontSize: 28,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  monthTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
  },
  weekdayHeader: {
    flexDirection: 'row',
    backgroundColor: '#f8f8f8',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 8,
  },
  calendarCell: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 4,
  },
  selectedCell: {
    backgroundColor: '#875A7B',
    borderRadius: 14,
  },
  todayCell: {
    backgroundColor: '#E8D4E1',
    borderRadius: 14,
  },
  pastCell: {
    opacity: 0.3,
  },
  invalidCell: {
    backgroundColor: '#fff9e6',
    borderRadius: 14,
  },
  calendarDayText: {
    fontSize: 16,
    color: '#2F2F2F',
    fontWeight: '500',
  },
  selectedDayText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  todayDayText: {
    color: '#875A7B',
    fontWeight: 'bold',
  },
  pastDayText: {
    color: '#9CA3AF',
  },
  invalidDayText: {
    color: '#FF9800',
  },
  otherMonthText: {
    color: '#D0C6CC',
  },
  todayDot: {
    position: 'absolute',
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#875A7B',
  },
  calendarFooter: {
    padding: 16,
    backgroundColor: '#f9f9f9',
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
  },
  calendarHint: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
  },
  dueOrdersButton: {
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 14,
    padding: 12,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dueOrdersButtonText: {
    fontSize: 16,
    color: '#875A7B',
    fontWeight: '600',
  },
  selectedOrdersContainer: {
    marginTop: 12,
    backgroundColor: '#f9f9f9',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  selectedOrderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    gap: 8,
  },
  selectedOrderText: {
    flex: 1,
    fontSize: 14,
    color: '#2F2F2F',
    fontWeight: '600',
  },
  selectedOrderAmount: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  removeOrderButton: {
    padding: 4,
    backgroundColor: '#F3EEF2',
    borderRadius: 18,
  },
  totalSelectedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
  },
  totalSelectedLabel: {
    fontSize: 15,
    color: '#6B7280',
    fontWeight: '600',
  },
  totalSelectedAmount: {
    fontSize: 18,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  scrollContent: {
    paddingBottom: 20, // Simplified, using insets at container level if needed or keeping static
  },
  headerContainer: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 15, // Simplified
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});




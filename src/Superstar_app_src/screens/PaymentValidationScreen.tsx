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
import CustomerService from '../services/CustomerService';
import DirectPaymentService, { DirectPaymentData } from '../services/DirectPaymentService';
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
  // Get safe area insets
  const insets = useSafeAreaInsets();
  
  // Form state
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [selectedJournal, setSelectedJournal] = useState<Journal | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | null>(null);
  const [imageUri, setImageUri] = useState<string>('');
  const [imageBase64, setImageBase64] = useState<string>('');
  const [checkNo, setCheckNo] = useState('');

  // Loading states
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Modal states
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);
  const [showImagePickerModal, setShowImagePickerModal] = useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [currentMonth, setCurrentMonth] = useState(new Date());

  // Data lists
  const [_customers, setCustomers] = useState<any[]>([]);
  const [journals, setJournals] = useState<Journal[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);

  // Search state
  const [unsyncedCount, setUnsyncedCount] = useState(0);

  useEffect(() => {
    loadInitialData();
    checkUnsyncedPayments();
  }, []);

  useEffect(() => {
    // Load payment methods when journal changes
    if (selectedJournal) {
      loadPaymentMethodsForJournal(selectedJournal.odooId);
    } else {
      setPaymentMethods([]);
      setSelectedPaymentMethod(null);
    }
    // Reset check date and check number when journal changes
    setSelectedDate(null);
    setCheckNo('');
  }, [selectedJournal]);

  const loadInitialData = async () => {
    setIsLoading(true);
    try {
      console.log('🔄 PaymentValidationScreen - Loading initial data...');

      // Load customers and journals with offline support
      let customersData: any[] = [];
      let journalsData: any[] = [];

      // Try to load customers (offline-first approach)
      try {
        console.log('👥 Loading customers...');
        const { customers: localCustomers } = await CustomerService.loadLocalData();
        customersData = localCustomers;
        console.log(`✅ Loaded ${customersData.length} customers from local database`);

        // Try to fetch from server in background if online
        CustomerService.fetchCustomers().then(serverCustomers => {
          if (serverCustomers.length > 0) {
            console.log(`📡 Updated with ${serverCustomers.length} customers from server`);
            setCustomers(serverCustomers);
          }
        }).catch(err => {
          console.warn('⚠️ Could not fetch customers from server (using local):', err.message);
        });
      } catch (customerError) {
        console.warn('⚠️ Error loading customers:', customerError);
        customersData = [];
      }

      // Try to load journals (offline-first approach)
      try {
        console.log('🏦 Loading journals...');
        journalsData = await DirectPaymentService.getAvailableJournals();
        console.log(`✅ Loaded ${journalsData.length} journals`);
      } catch (journalError) {
        console.warn('⚠️ Error loading journals:', journalError);
        journalsData = [];
      }

      setCustomers(customersData);
      setJournals(journalsData);

      console.log('📊 Initial data loaded:', {
        customers: customersData.length,
        journals: journalsData.length,
      });

      // Show warning if no journals are available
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
      setSelectedPaymentMethod(null); // Reset selection when journal changes

      console.log(`💳 Loaded payment methods for journal ${journalId}:`, methods.length);
    } catch (error) {
      console.error('Error loading payment methods:', error);
      setPaymentMethods([]);
      Alert.alert('Error', 'Failed to load payment methods for selected journal');
    }
  };

  // Check if selected journal is a cheque/check journal
  const isChequeJournal = (): boolean => {
    if (!selectedJournal) {
      return false;
    }
    const journalName = selectedJournal.name.toLowerCase();
    const journalCode = selectedJournal.code.toLowerCase();
    return journalName.includes('cheque') || journalName.includes('check') ||
           journalCode.includes('cheque') || journalCode.includes('check');
  };

  // Validate check date is within 60 days (from today to 60 days in the future)
  const validateCheckDate = (date: Date | null): { isValid: boolean; message?: string } => {
    if (!date) {
      return { isValid: false, message: 'Please select a check date' };
    }

    try {
      const dateToCheck = new Date(date);
      const currentDate = new Date();

      // Reset time parts to compare only dates
      dateToCheck.setHours(0, 0, 0, 0);
      currentDate.setHours(0, 0, 0, 0);

      // Calculate difference in days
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
  };  const handleCreatePayment = async () => {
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

    // Validate check date if cheque journal is selected
    if (isChequeJournal()) {
      const validation = validateCheckDate(selectedDate);
      if (!validation.isValid) {
        Alert.alert('Invalid Check Date', validation.message || 'Please select a valid check date');
        return;
      }
    }

    setIsCreating(true);

    try {
      // Format check date as local date string to avoid timezone conversion issues
      let formattedCheckDate: string | undefined;
      if (isChequeJournal() && selectedDate) {
        const year = selectedDate.getFullYear();
        const month = String(selectedDate.getMonth() + 1).padStart(2, '0');
        const day = String(selectedDate.getDate()).padStart(2, '0');
        formattedCheckDate = `${year}-${month}-${day}`;
      }

      const paymentData: DirectPaymentData = {
        customerId: selectedCustomer.odoo_id || (typeof selectedCustomer.id === 'string' ? parseInt(selectedCustomer.id, 10) : selectedCustomer.id),
        customerName: selectedCustomer.name || 'Unknown Customer',
        amount: parseFloat(amount),
        journalId: selectedJournal.odooId,
        paymentMethodId: selectedPaymentMethod.odooId,
        memo: memo.trim(),
        paymentType: 'inbound',
        partnerType: 'customer',
        checkImage: imageBase64 || undefined,
        checkDate: formattedCheckDate,
        checkNo: isChequeJournal() && checkNo.trim() ? checkNo.trim() : undefined,
      };

      console.log('💰 Creating payment with data:', {
        ...paymentData,
        checkImage: paymentData.checkImage ? `[${paymentData.checkImage.length} chars]` : 'none',
      });

      // 🔧 Check manual offline mode and log payment creation intent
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

      const result = await DirectPaymentService.createDirectPayment(paymentData);

      if (result.success) {
        console.log('✅ Payment created successfully:', {
          localId: result.paymentId,
          odooId: result.odooId,
          isOffline: result.isOffline,
        });

        // ℹ️ Customer outstanding balance is automatically updated by DirectPaymentService
        // No need to update it again here to avoid duplicate updates
        
        const message = result.isOffline
          ? 'Payment created successfully and saved locally.\n\nIt will sync to Odoo when you have internet connection.'
          : 'Payment created and synced to Odoo successfully!';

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
              setImageUri('');
              setImageBase64('');
              setSelectedDate(null);
              setCheckNo('');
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
    // 🔧 Check manual offline mode first
    try {
      const { NetworkService } = await import('../services/NetworkService');
      const networkService = NetworkService.getInstance();
      await networkService.ensureInitialized();
      
      if (networkService.getManualOfflineMode()) {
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
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 20),
        }}
      >
        {/* Header */}
        <View style={[styles.header, {
          paddingTop: Math.max(insets.top, 15),
        }]}>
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
            <Text style={styles.label}>Journal * {journals.length > 0 && <Text style={styles.countText}>({journals.length} available)</Text>}</Text>
            <TouchableOpacity
              style={[styles.selector, journals.length === 0 && styles.disabledSelector]}
              onPress={() => journals.length > 0 && setShowJournalModal(true)}
              disabled={journals.length === 0}
            >
              <BankIcon width={20} height={20} color={journals.length > 0 ? '#666' : '#ccc'} />
              <Text style={[
                styles.selectorText,
                !selectedJournal && styles.placeholder,
                journals.length === 0 && styles.disabledText,
              ]}>
                {selectedJournal ? selectedJournal.name :
                 journals.length === 0 ? 'No journals available for your account' : 'Select journal'}
              </Text>
              <ChevronDownIcon width={16} height={16} color={journals.length > 0 ? '#666' : '#ccc'} />
            </TouchableOpacity>
            {journals.length === 0 && (
              <Text style={styles.helpText}>
                Contact admin to configure journal permissions for your account
              </Text>
            )}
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

          {/* Check Date Picker - Only visible for cheque journals */}
          {isChequeJournal() && (
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Check Date *</Text>
              <Text style={styles.helpText}>Select a date from today up to 60 days in the future</Text>
              <TouchableOpacity
                style={styles.selector}
                onPress={() => setShowDatePickerModal(true)}
              >
                <CalendarIcon width={20} height={20} color="#666" />
                <Text style={[styles.selectorText, !selectedDate && styles.placeholder]}>
                  {selectedDate ? format(selectedDate, 'MMMM dd, yyyy') : 'Select check date'}
                </Text>
                <ChevronDownIcon width={16} height={16} color="#666" />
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

          {/* Check Number - Only visible for cheque journals */}
          {isChequeJournal() && (
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Check Number</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.textInput}
                  placeholder="Enter check number"
                  value={checkNo}
                  onChangeText={setCheckNo}
                  placeholderTextColor="#999"
                />
              </View>
            </View>
          )}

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

          {/* Payment Image */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Payment Image (Optional)</Text>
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
                <CameraIcon width={24} height={24} color="#666" />
                <Text style={styles.imageSelectorText}>Take Photo</Text>
              </TouchableOpacity>
            )}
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

      {/* Image Picker Modal */}
      <ImagePickerModal
        visible={showImagePickerModal}
        onClose={() => setShowImagePickerModal(false)}
        onImageSelected={(uri: string, base64: string) => {
          setImageUri(uri);
          setImageBase64(base64);
        }}
      />

      {/* Customer Selection Modal */}
      <CustomerListModal
        visible={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelectCustomer={(customer) => {
          setSelectedCustomer(customer);
          setShowCustomerModal(false);
        }}
        skipOutstandingCheck={true}
      />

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

      {/* Date Picker Modal - Calendar View */}
      <Modal
        visible={showDatePickerModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowDatePickerModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.calendarContainer}>
            {/* Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Check Date</Text>
              <TouchableOpacity onPress={() => setShowDatePickerModal(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Month Navigation */}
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

            {/* Weekday Headers */}
            <View style={styles.weekdayHeader}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <View key={day} style={styles.weekdayCell}>
                  <Text style={styles.weekdayText}>{day}</Text>
                </View>
              ))}
            </View>

            {/* Calendar Grid */}
            <View style={styles.calendarGrid}>
              {(() => {
                const monthStart = startOfMonth(currentMonth);
                const monthEnd = endOfMonth(currentMonth);
                const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
                const startDayOfWeek = getDay(monthStart);
                const today = new Date();
                today.setHours(0, 0, 0, 0);

                // Create array with empty cells for days before month starts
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

            {/* Footer */}
            <View style={styles.calendarFooter}>
              <Text style={styles.calendarHint}>
                💡 Select a date from today up to 60 days in the future
              </Text>
            </View>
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
  countText: {
    fontSize: 12,
    color: '#666',
    fontWeight: 'normal',
  },
  helpText: {
    fontSize: 12,
    color: '#999',
    fontStyle: 'italic',
    marginTop: 4,
  },
  imageContainer: {
    position: 'relative',
    alignSelf: 'flex-start',
  },
  imagePreview: {
    width: 100, // Reduced from 120 to match smaller captured images
    height: 67, // Reduced from 80 to maintain aspect ratio (3:2)
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
  },
  removeImageButton: {
    position: 'absolute',
    top: -8,
    right: -8,
    backgroundColor: '#F44336',
    borderRadius: 12,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageSelector: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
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
    color: '#666',
  },
  errorText: {
    fontSize: 12,
    color: '#F44336',
    marginTop: 4,
    fontWeight: '500',
  },
  successText: {
    fontSize: 12,
    color: '#4CAF50',
    marginTop: 4,
    fontWeight: '500',
  },
  // Calendar styles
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
    borderBottomColor: '#eee',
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
    color: '#333',
  },
  weekdayHeader: {
    flexDirection: 'row',
    backgroundColor: '#f8f8f8',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 8,
  },
  calendarCell: {
    width: '14.28%', // 7 days per week
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 4,
  },
  selectedCell: {
    backgroundColor: '#875A7B',
    borderRadius: 8,
  },
  todayCell: {
    backgroundColor: '#E8D4E1',
    borderRadius: 8,
  },
  pastCell: {
    opacity: 0.3,
  },
  invalidCell: {
    backgroundColor: '#fff9e6',
    borderRadius: 8,
  },
  calendarDayText: {
    fontSize: 16,
    color: '#333',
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
    color: '#999',
  },
  invalidDayText: {
    color: '#FF9800',
  },
  otherMonthText: {
    color: '#ccc',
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
    borderTopColor: '#eee',
  },
  calendarHint: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
  },
});

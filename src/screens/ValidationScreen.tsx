import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  TextInput,
  Alert,
  ScrollView,
  ActivityIndicator,
  StatusBar,
  Platform,
  KeyboardAvoidingView,
  Keyboard,
  Modal,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useDispatch, useSelector } from 'react-redux';
import { format, isSameDay, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, getDay } from 'date-fns';
import { PosOrderService } from '../services/PosOrderService';
import { ProductUpdateService } from '../services/ProductUpdateService';
import { PaymentMethodService } from '../services/PaymentMethodService';
import CustomerService from '../services/CustomerService';
import DirectPaymentService, { POSDueOrder } from '../services/DirectPaymentService';
import { OrderReferenceService } from '../services/OrderReferenceService';
import { generateAppOrderId } from '../utils/generateUUID';
import PaymentMethod from '../database/models/PaymentMethod';
import Journal from '../database/models/Journal';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import ImagePickerModal from '../components/ImagePickerModal';
import MemoryOptimizer from '../utils/MemoryOptimizer';
import { validateCustomerLocation, showLocationValidationAlert } from '../utils/LocationValidator';
import {
  DollarSignIcon,
  CreditCardIcon,
  WalletIcon,
  CheckCircleIcon,
  ArrowLeftIcon,
  UserIcon,
  CalendarIcon,
  CameraIcon,
  CloseIcon,
} from '../components/common/SvgIcons';
import { clearOrder, selectOrderMetadata, setOrderMetadata } from '../store/orderSlice';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface ValidationScreenProps {
  route: {
    params: {
      totalAmount: number;
      items: Array<{
        id: number;
        name: string;
        quantity: number;
        price: number;
        total: number;
        lot_id?: number | null;
        lot_name?: string | null;
        lot_qty_available?: number | null;
        has_lot?: boolean;
        tracking?: string;
        pack_lot_ids?: any[];
      }>;
      cashierName: string;
      register: any;
      sessionId: number;
      customer?: {
        id: number;
        name: string;
        address?: string;
        total_due?: number;
        credit?: number;
      } | null;
      discountInfo?: {
        customerId: number;
        discountPercentage: number;
        discountAmount: number;
        appliedRuleId?: number;
      };
      orderTotals?: any;
    };
  };
  navigation: any;
}

interface ChequeDetails {
  chequeNumber: string;
  chequeDate: string | null;
  chequeImage: string | null;
  chequeImageUri: string | null;
}

interface PaymentData {
  methodId: number;
  methodName: string;
  methodType: string;
  amount: number;
  journalId: number;
  chequeNumber?: string;
  chequeDate?: string;
  chequeImage?: string;
}

const ValidationScreen: React.FC<ValidationScreenProps> = ({ route, navigation }) => {
  const dispatch = useDispatch();
  const { appOrderId: existingAppOrderId, posReference: existingPosReference } = useSelector(selectOrderMetadata);
  const insets = useSafeAreaInsets();

  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [paymentAmounts, setPaymentAmounts] = useState<{ [key: number]: string }>({});
  const [selectedMethod, setSelectedMethod] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  // Double-press fix: useRef updates SYNCHRONOUSLY unlike useState.
  // This prevents rapid Alert "Confirm" double-taps from both being processed
  // before the React state re-render happens.
  const processingRef = useRef<boolean>(false);
  const [lastSuccessfulLoad, setLastSuccessfulLoad] = useState<number>(0);
  const [backupStatus, setBackupStatus] = useState<{ isHealthy: boolean; lastBackup?: number } | null>(null);
  const inputRefs = useRef<{ [key: number]: TextInput | null }>({});
  const scrollViewRef = useRef<ScrollView>(null);

  // Cheque payment state
  const [chequeMethodIds, setChequeMethodIds] = useState<Set<number>>(new Set());
  const [chequeDetails, setChequeDetails] = useState<{ [methodId: number]: ChequeDetails }>({});
  const [showChequeDatePicker, setShowChequeDatePicker] = useState(false);
  const [chequeDatePickerMethodId, setChequeDatePickerMethodId] = useState<number | null>(null);
  const [chequeCalendarMonth, setChequeCalendarMonth] = useState(new Date());
  const [showChequeImagePicker, setShowChequeImagePicker] = useState(false);
  const [chequeImagePickerMethodId, setChequeImagePickerMethodId] = useState<number | null>(null);

  const totalAmount = route.params?.totalAmount || 0;
  const items = (route.params?.items || []) as any[];
  const cashierName = route.params?.cashierName || 'Unknown';
  const register = route.params?.register;
  const sessionId = typeof route.params?.sessionId === 'string'
    ? parseInt(route.params.sessionId, 10)
    : route.params?.sessionId;
  const customer = route.params?.customer;
  const discountInfo = route.params?.discountInfo;
  const orderTotals = route.params?.orderTotals;
  const manualDiscount = (route.params as any)?.manualDiscount;
  const subtotalBeforeDiscounts = (route.params as any)?.subtotalBeforeDiscounts;
  const selectedRefundDueOrders: POSDueOrder[] = (route.params as any)?.selectedRefundDueOrders || [];
  const getCustomerOutstanding = (customerData: any): number => {
    if (!customerData) {
      return 0;
    }
    const totalDue = typeof customerData.total_due === 'number' ? customerData.total_due : 0;
    const credit = typeof customerData.credit === 'number' ? customerData.credit : 0;
    return totalDue || credit || 0;
  };

  useEffect(() => {
    console.log('💳 ValidationScreen - Route params:', route.params);
    console.log('💳 ValidationScreen - Raw customer data received:', route.params?.customer);

    if (customer) {
      console.log('💳 ValidationScreen - Customer object:', {
        id: customer.id,
        name: customer.name,
        address: customer.address,
        total_due: customer.total_due,
        total_dueType: typeof customer.total_due,
      });
      console.log('💰 ValidationScreen - Total due amount:', customer.total_due);
      console.log('💰 ValidationScreen - Total due formatted:', getCustomerOutstanding(customer).toFixed(2));
      console.log('💰 ValidationScreen - Outstanding (safe):', getCustomerOutstanding(customer));
    } else {
      console.log('💳 ValidationScreen - No customer data received (walk-in)');
    }
  }, [customer, route.params]);

  const getTotalPaid = () => {
    return Object.values(paymentAmounts).reduce((total, amount) => {
      return total + parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
    }, 0);
  };

  const remainingAmount = totalAmount - getTotalPaid();

  const loadPaymentMethods = useCallback(async (forceRefresh: boolean = false) => {
    try {
      setLoading(true);
      console.log(`💳 Loading payment methods for session: ${sessionId}${forceRefresh ? ' (force refresh)' : ''}`);

      let methods: PaymentMethod[] = [];
      let retryCount = 0;
      const maxRetries = 3;
      while (methods.length === 0 && retryCount < maxRetries) {
        try {
          if (retryCount === 0) {
            methods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionId);
          } else if (retryCount === 1) {
            const NetInfo = require('@react-native-community/netinfo');
            const netInfo = await NetInfo.fetch();

            if (netInfo.isConnected) {
              console.log('💳 Attempt 2: Force refreshing payment methods from Odoo...');
              methods = await PaymentMethodService.fetchAndStorePaymentMethods(sessionId);
            } else {
              console.log('💳 Attempt 2: Offline - creating default payment methods...');
              methods = await PaymentMethodService.ensureDefaultPaymentMethods(sessionId);
            }
          } else {
            console.log('💳 Attempt 3: Creating default payment methods...');
            methods = await PaymentMethodService.ensureDefaultPaymentMethods(sessionId);
          }
        } catch (attemptError) {
          console.warn(`💳 Attempt ${retryCount + 1} failed:`, attemptError);
          retryCount++;

          if (retryCount < maxRetries) {
            await new Promise(resolve => setTimeout(resolve, 1000 * retryCount));
          }
        }

        if (methods.length > 0) {
          break;
        }
        retryCount++;
      }

      if (methods.length === 0) {
        Alert.alert(
          'Payment Methods Issue',
          'Unable to load payment methods after multiple attempts. This may be due to connectivity issues or data corruption.',
          [
            { text: 'Force Refresh', onPress: () => loadPaymentMethods(true) },
            {
              text: 'Setup Offline', onPress: async () => {
                try {
                  console.log('🏪 Setting up offline billing from ValidationScreen...');
                  const offlineSetup = await PaymentMethodService.ensureOfflineBillingReadiness();
                  console.log(`✅ Offline setup complete: ${offlineSetup.paymentMethods.length} methods available`);

                  loadPaymentMethods(false);
                } catch (setupError) {
                  console.error('❌ Failed to setup offline billing:', setupError);
                  Alert.alert('Setup Failed', 'Could not setup offline billing. Please try restarting the app.');
                }
              }
            },
            {
              text: 'Create Default', onPress: async () => {
                try {
                  const defaultMethods = await PaymentMethodService.ensureDefaultPaymentMethods(sessionId);
                  if (defaultMethods.length > 0) {
                    setPaymentMethods(defaultMethods);
                    initializePaymentAmounts(defaultMethods);
                  }
                } catch (error) {
                  console.error('❌ Failed to create default methods:', error);
                  Alert.alert('Error', 'Failed to create default payment methods. Please restart the app.');
                }
              }
            },
            { text: 'Go Back', style: 'cancel', onPress: () => navigation.goBack() }
          ]
        );
        return;
      }

      setPaymentMethods(methods);
      setLastSuccessfulLoad(Date.now());

      console.log(`✅ Successfully loaded ${methods.length} payment methods:`, methods.map(m => ({
        id: m.odooId,
        name: m.name,
        type: m.type,
        isDefault: m.name.includes('Default')
      })));
      await savePaymentMethodsToStorage(methods);
      setBackupStatus({
        isHealthy: true,
        lastBackup: Date.now()
      });

      // Detect cheque payment methods by looking up their journals
      await detectChequePaymentMethods(methods);

      initializePaymentAmounts(methods);

    } catch (error) {
      console.error('❌ Critical error loading payment methods:', error);

      try {
        console.log('💾 Trying persistent storage fallback...');
        const storedMethods = await loadPaymentMethodsFromStorage();
        if (storedMethods.length > 0) {
          console.log('💳 Using methods from persistent storage:', storedMethods.length);
          const displayMethods = createDisplayMethodsFromStored(storedMethods);
          setPaymentMethods(displayMethods);
          setBackupStatus({ isHealthy: false });
          await detectChequePaymentMethods(displayMethods);
          initializePaymentAmounts(displayMethods);
          return;
        }

        console.log('💾 Trying database fallback...');
        const fallbackMethods = await PaymentMethodService.getActivePaymentMethods(sessionId);
        if (fallbackMethods.length > 0) {
          console.log('💳 Using fallback methods from database:', fallbackMethods.length);
          setPaymentMethods(fallbackMethods);
          setBackupStatus({ isHealthy: false });
          await detectChequePaymentMethods(fallbackMethods);
          initializePaymentAmounts(fallbackMethods);
          await savePaymentMethodsToStorage(fallbackMethods);
          return;
        }
      } catch (fallbackError) {
        console.error('❌ All fallback strategies failed:', fallbackError);
      }

      Alert.alert(
        'Critical Error',
        'Unable to load any payment methods. The app may need to be restarted or reinitialized.',
        [
          { text: 'Force Retry', onPress: () => loadPaymentMethods(true) },
          {
            text: 'Restart Required', style: 'destructive', onPress: () => {
              Alert.alert('Restart Required', 'Please close and restart the app to resolve this issue.');
            }
          }
        ]
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId, totalAmount, navigation]);

  const initializePaymentAmounts = useCallback((methods: PaymentMethod[]) => {
    const initialAmounts: { [key: number]: string } = {};
    let cashMethodFound = false;

    methods.forEach(method => {
      const isCashMethod = method.type.toLowerCase() === 'cash' ||
        method.name.toLowerCase().includes('cash') ||
        method.isCashCount;

      if (isCashMethod && !cashMethodFound) {
        initialAmounts[method.odooId] = totalAmount.toFixed(2);
        cashMethodFound = true;
        console.log(`💰 Set cash method "${method.name}" to total amount: ${totalAmount.toFixed(2)}`);
      } else {
        initialAmounts[method.odooId] = '0.00';
      }
    });
    if (!cashMethodFound && methods.length > 0) {
      const firstMethod = methods[0];
      initialAmounts[firstMethod.odooId] = totalAmount.toFixed(2);
      console.log(`💰 No cash method found, set first method "${firstMethod.name}" to total amount: ${totalAmount.toFixed(2)}`);
    }

    setPaymentAmounts(initialAmounts);
  }, [totalAmount]);

  const savePaymentMethodsToStorage = useCallback(async (methods: PaymentMethod[]) => {
    try {
      const storageKey = `payment_methods_${sessionId}`;
      const serializedMethods = methods.map(method => ({
        id: method.id,
        odooId: method.odooId,
        name: method.name,
        type: method.type,
        usePaymentTerminal: method.usePaymentTerminal,
        isCashCount: method.isCashCount,
        splitTransactions: method.splitTransactions,
        outstandingAccountId: method.outstandingAccountId,
        sessionId: method.sessionId,
        isActive: method.isActive,
        journalId: method.journalId,
        paymentDirection: method.paymentDirection,
        createdAt: method.createdAt?.getTime(),
        updatedAt: method.updatedAt?.getTime(),
      }));

      const dataToStore = {
        methods: serializedMethods,
        timestamp: Date.now(),
        sessionId: sessionId,
      };

      await AsyncStorage.setItem(storageKey, JSON.stringify(dataToStore));
      console.log(`💾 Saved ${methods.length} payment methods to persistent storage`);
    } catch (error) {
      console.error('❌ Failed to save payment methods to storage:', error);
    }
  }, [sessionId]);

  const loadPaymentMethodsFromStorage = useCallback(async (): Promise<any[]> => {
    try {
      const storageKey = `payment_methods_${sessionId}`;
      const storedData = await AsyncStorage.getItem(storageKey);

      if (!storedData) {
        console.log('💾 No payment methods found in storage');
        return [];
      }

      const parsedData = JSON.parse(storedData);
      const storedMethods = parsedData.methods || [];
      const timestamp = parsedData.timestamp || 0;


      const maxAge = 24 * 60 * 60 * 1000;
      const age = Date.now() - timestamp;

      if (age > maxAge) {
        console.log('💾 Stored payment methods are too old, discarding');
        await AsyncStorage.removeItem(storageKey);
        return [];
      }

      console.log(`💾 Loaded ${storedMethods.length} payment methods from storage (age: ${Math.round(age / 60000)}min)`);
      return storedMethods;
    } catch (error) {
      console.error('❌ Failed to load payment methods from storage:', error);
      return [];
    }
  }, [sessionId]);

  const createDisplayMethodsFromStored = useCallback((storedMethods: any[]): any[] => {
    return storedMethods.map(stored => ({
      id: stored.id,
      odooId: stored.odooId,
      name: stored.name,
      type: stored.type,
      usePaymentTerminal: stored.usePaymentTerminal || false,
      isCashCount: stored.isCashCount || false,
      splitTransactions: stored.splitTransactions || false,
      outstandingAccountId: stored.outstandingAccountId || null,
      sessionId: stored.sessionId,
      isActive: stored.isActive !== false,
      journalId: stored.journalId,
      paymentDirection: stored.paymentDirection,
      createdAt: stored.createdAt ? new Date(stored.createdAt) : new Date(),
      updatedAt: stored.updatedAt ? new Date(stored.updatedAt) : new Date(),
    }));
  }, []);
  const performHealthCheck = useCallback(async () => {
    try {
      console.log('🏥 Performing payment methods health check...');

      if (paymentMethods.length === 0) {
        console.log('🏥 No methods in state, attempting recovery...');

        const storedMethods = await loadPaymentMethodsFromStorage();
        if (storedMethods.length > 0) {
          console.log('🏥 Recovered methods from storage');
          const displayMethods = createDisplayMethodsFromStored(storedMethods);
          setPaymentMethods(displayMethods);
          initializePaymentAmounts(displayMethods);
          return;
        }
        console.log('🏥 Storage recovery failed, trying database...');
        const dbMethods = await PaymentMethodService.getActivePaymentMethods(sessionId);
        if (dbMethods.length > 0) {
          console.log('🏥 Recovered methods from database');
          setPaymentMethods(dbMethods);
          initializePaymentAmounts(dbMethods);
          await savePaymentMethodsToStorage(dbMethods);
          return;
        }
        console.log('🏥 Triggering comprehensive auto-recovery...');
        const recoveredMethods = await PaymentMethodService.performAutoRecovery(sessionId);
        if (recoveredMethods.length > 0) {
          setPaymentMethods(recoveredMethods);
          initializePaymentAmounts(recoveredMethods);
          await savePaymentMethodsToStorage(recoveredMethods);
        }
      }
    } catch (error) {
      console.error('❌ Health check failed:', error);
    }
  }, [paymentMethods.length, sessionId, loadPaymentMethodsFromStorage, initializePaymentAmounts, savePaymentMethodsToStorage]);

  // Detect which payment methods are cheque-type by checking method name, type, and journal names
  const detectChequePaymentMethods = useCallback(async (methods: PaymentMethod[]) => {
    try {
      const chequeIds = new Set<number>();

      // 1. Primary check: Method's own name or type (e.g. "Cheque", "Cheques", "Check", etc.)
      methods.forEach(method => {
        const name = (method.name || '').toLowerCase();
        const type = ((method as any).type || '').toLowerCase();
        if (
          name.includes('cheq') ||
          name.includes('check') ||
          name.includes('චෙක්') ||
          type.includes('cheq') ||
          type.includes('check')
        ) {
          chequeIds.add(method.odooId);
          console.log(`🏦 Cheque payment method detected by name/type: "${method.name}" (ID: ${method.odooId})`);
        }
      });

      // 2. Secondary check: Also check associated journals in WatermelonDB
      const journalIds = [...new Set(methods.map(m => m.journalId).filter(id => id > 0))];
      if (journalIds.length > 0) {
        try {
          const journals = await database.get<Journal>('journals')
            .query(Q.where('odoo_id', Q.oneOf(journalIds)))
            .fetch();

          const chequeJournalIds = new Set<number>();
          journals.forEach(journal => {
            const name = (journal.name || '').toLowerCase();
            const code = (journal.code || '').toLowerCase();
            if (
              name.includes('cheq') ||
              name.includes('check') ||
              name.includes('චෙක්') ||
              code.includes('cheq') ||
              code.includes('check')
            ) {
              chequeJournalIds.add(journal.odooId);
            }
          });

          methods.forEach(method => {
            if (chequeJournalIds.has(method.journalId)) {
              chequeIds.add(method.odooId);
              console.log(`🏦 Cheque payment method detected by journal: "${method.name}" (ID: ${method.odooId}, Journal: ${method.journalId})`);
            }
          });
        } catch (journalErr) {
          console.warn('⚠️ Error querying journals for cheque detection:', journalErr);
        }
      }

      setChequeMethodIds(chequeIds);
      console.log(`🏦 Total cheque payment methods found: ${chequeIds.size}`);
    } catch (error) {
      console.error('❌ Error detecting cheque payment methods:', error);
    }
  }, []);

  const isChequeMethod = useCallback((methodId: number): boolean => {
    if (chequeMethodIds.has(methodId)) return true;
    const method = paymentMethods.find(m => m.odooId === methodId);
    if (method) {
      const name = (method.name || '').toLowerCase();
      const type = ((method as any).type || '').toLowerCase();
      if (
        name.includes('cheq') ||
        name.includes('check') ||
        name.includes('චෙක්') ||
        type.includes('cheq') ||
        type.includes('check')
      ) {
        return true;
      }
    }
    return false;
  }, [chequeMethodIds, paymentMethods]);

  const hasIncompleteCheque = useMemo(() => {
    for (const [methodIdStr, amount] of Object.entries(paymentAmounts)) {
      const methodId = parseInt(methodIdStr, 10);
      const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
      if (amountNum !== 0 && isChequeMethod(methodId)) {
        const details = chequeDetails[methodId];
        if (!details?.chequeNumber || !details.chequeNumber.trim() || !details?.chequeDate || !details?.chequeImage) {
          return true;
        }
      }
    }
    return false;
  }, [paymentAmounts, chequeDetails, isChequeMethod]);

  const updateChequeDetail = useCallback((methodId: number, field: keyof ChequeDetails, value: any) => {
    setChequeDetails(prev => ({
      ...prev,
      [methodId]: {
        ...prev[methodId] || { chequeNumber: '', chequeDate: null, chequeImage: null, chequeImageUri: null },
        [field]: value,
      },
    }));
  }, []);

  useEffect(() => {
    loadPaymentMethods();
  }, [loadPaymentMethods]);

  useFocusEffect(
    useCallback(() => {
      console.log('💳 ValidationScreen focused - refreshing payment methods...');
      loadPaymentMethods();
    }, [loadPaymentMethods])
  );

  useEffect(() => {
    const healthCheckInterval = setInterval(() => {
      if (lastSuccessfulLoad > 0 && !loading && !processing) {
        performHealthCheck();
      }
    }, 30000);

    return () => clearInterval(healthCheckInterval);
  }, [lastSuccessfulLoad, loading, processing, performHealthCheck]);

  useEffect(() => {
    if (!loading && paymentMethods.length === 0 && lastSuccessfulLoad > 0) {
      console.log('🚨 Payment methods disappeared unexpectedly - triggering emergency recovery');
      performHealthCheck();
    }
  }, [paymentMethods.length, loading, lastSuccessfulLoad, performHealthCheck]);

  useEffect(() => {
    if (!register || !sessionId) {
      Alert.alert(
        'Error',
        'Missing register or session information',
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack(),
          },
        ]
      );
    }
  }, [register, sessionId, navigation]);
  useEffect(() => {
    if (paymentMethods.length === 0) return;

    const checkBackupHealth = async () => {
      try {

        const storedMethods = await loadPaymentMethodsFromStorage();
        const hasRecentBackup = backupStatus?.lastBackup &&
          (Date.now() - backupStatus.lastBackup) < 5 * 60 * 1000; // 5 minutes

        if (storedMethods.length > 0 && hasRecentBackup) {
          setBackupStatus(prev => ({ ...prev, isHealthy: true }));
        } else {
          await savePaymentMethodsToStorage(paymentMethods);
          setBackupStatus({
            isHealthy: true,
            lastBackup: Date.now()
          });
        }
      } catch (error) {
        console.warn('⚠️ Backup health check failed:', error);
        setBackupStatus(prev => ({ ...prev, isHealthy: false }));
      }
    };

    checkBackupHealth();

    const healthInterval = setInterval(checkBackupHealth, 2 * 60 * 1000);

    return () => clearInterval(healthInterval);
  }, [paymentMethods.length, backupStatus?.lastBackup]);

  const formatAmount = (value: string) => {
    const isNegative = value.startsWith('-');
    let cleanValue = value.replace(/[^0-9.-]/g, '');
    if (isNegative && cleanValue.charAt(0) !== '-') {
      cleanValue = '-' + cleanValue;
    }

    const absValue = cleanValue.replace('-', '');

    if (!absValue) { return isNegative ? '-0.00' : '0.00'; }

    const parts = absValue.split('.');
    if (parts.length > 1) {
      cleanValue = parts[0] + '.' + parts[1].slice(0, 2);
    } else {
      cleanValue = absValue;
    }

    const num = parseFloat(cleanValue);
    if (!isNaN(num)) {
      const formatted = num.toFixed(2);
      return isNegative ? '-' + formatted : formatted;
    }

    return isNegative ? '-' + cleanValue : cleanValue;
  };

  const handleAmountChange = (value: string, methodId: number) => {
    let cleanValue = value.replace(/[^0-9.-]/g, '');
    if (cleanValue.includes('-')) {
      const minusCount = cleanValue.split('-').length - 1;
      if (minusCount > 1 || (cleanValue.indexOf('-') > 0)) {
        cleanValue = cleanValue.charAt(0) === '-' ?
          '-' + cleanValue.slice(1).replace(/-/g, '') :
          cleanValue.replace(/-/g, '');
      }
    }

    const decimalPoints = cleanValue.match(/\./g)?.length || 0;
    if (decimalPoints > 1) { return; }

    // When total is negative (refund), auto-negate any positive value the user types
    if (totalAmount < 0 && cleanValue !== '' && cleanValue !== '-' && !cleanValue.startsWith('-')) {
      cleanValue = '-' + cleanValue;
    }

    const cashMethod = paymentMethods.find(m => m.type.toLowerCase() === 'cash' || m.name.toLowerCase().includes('cash') || m.isCashCount);
    const cashMethodId = cashMethod?.odooId;

    setPaymentAmounts(prev => {
      if (methodId === cashMethodId) {
        return {
          ...prev,
          [methodId]: cleanValue,
        };
      }
      const newAmounts = {
        ...prev,
        [methodId]: cleanValue,
      };

      let nonCashTotal = 0;
      Object.entries(newAmounts).forEach(([id, val]) => {
        const idNum = parseInt(id, 10);
        if (idNum !== cashMethodId) {
          nonCashTotal += parseFloat(val.replace(/[^0-9.-]/g, '') || '0');
        }
      });
      if (cashMethodId) {
        let cashValue = (totalAmount - nonCashTotal).toFixed(2);
        // Only clamp to 0 for positive-total orders; for refunds (negative total) keep negatives
        if (totalAmount >= 0 && parseFloat(cashValue) < 0) cashValue = '0.00';
        newAmounts[cashMethodId] = cashValue;
      }
      return newAmounts;
    });
  };

  const handleMethodSelect = (methodId: number) => {
    setSelectedMethod(methodId);
    setPaymentAmounts(prev => ({
      ...prev,
      [methodId]: '',
    }));
    setTimeout(() => {
      inputRefs.current[methodId]?.focus();

      const methodIndex = paymentMethods.findIndex(method => method.odooId === methodId);
      if (methodIndex !== -1 && scrollViewRef.current) {
        const yOffset = 300 + (methodIndex * 70);
        scrollViewRef.current.scrollTo({
          y: yOffset,
          animated: true
        });
      }
    }, 100);
  };

  const handleInputBlur = (methodId: number) => {
    setPaymentAmounts(prev => ({
      ...prev,
      [methodId]: formatAmount(prev[methodId] || '0'),
    }));
  };

  const getPaymentIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case 'cash':
        return <DollarSignIcon width={20} height={20} color="#6B7280" />;
      case 'bank':
        return <CreditCardIcon width={20} height={20} color="#6B7280" />;
      case 'pay_later':
        return <WalletIcon width={20} height={20} color="#6B7280" />;
      default:
        return <CreditCardIcon width={20} height={20} color="#6B7280" />;
    }
  };

  const handleValidate = async () => {
    if (processing) {
      console.log('🚫 Order creation already in progress, ignoring duplicate click');
      return;
    }

    try {
      const lastOrderTime = await AsyncStorage.getItem('last_order_creation_time');
      if (lastOrderTime) {
        const timeSinceLastOrder = Date.now() - parseInt(lastOrderTime, 10);
        if (timeSinceLastOrder < 5000) {
          Alert.alert(
            'Please Wait',
            `Please wait ${Math.ceil((5000 - timeSinceLastOrder) / 1000)} seconds before creating another order.`
          );
          console.log('🚫 Transaction cooldown active, preventing rapid order creation');
          return;
        }
      }
    } catch (error) {
      console.error('❌ Error checking transaction cooldown:', error);
    }

    const isPaymentComplete = Math.abs(remainingAmount) <= 0.01;

    // Validate cheque details are filled for cheque payment methods
    for (const [methodIdStr, amount] of Object.entries(paymentAmounts)) {
      const methodId = parseInt(methodIdStr, 10);
      const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');

      if (amountNum !== 0 && isChequeMethod(methodId)) {
        const details = chequeDetails[methodId];
        const method = paymentMethods.find(m => m.odooId === methodId);
        const methodName = method?.name || 'Cheque';
        if (!details?.chequeNumber || !details.chequeNumber.trim()) {
          Alert.alert('Cheque Details Required', `Please enter the cheque number for ${methodName}.`);
          return;
        }
        if (!details?.chequeDate) {
          Alert.alert('Cheque Details Required', `Please select the cheque date for ${methodName}.`);
          return;
        }
        if (!details?.chequeImage) {
          Alert.alert('Cheque Details Required', `Please take or select a photo of the cheque for ${methodName}.`);
          return;
        }
      }
    }

    if (isPaymentComplete) {
      Alert.alert(
        'Confirm Payment',
        'Are you sure you want to process this payment?',
        [
          {
            text: 'Cancel',
            style: 'cancel',
          },
          {
            text: 'Confirm',
            onPress: async () => {
              // Double-press fix: check the ref FIRST (synchronous) before doing anything
              if (processingRef.current) {
                console.log('🚫 Alert Confirm double-tap blocked by processingRef');
                return;
              }
              processingRef.current = true;  // set synchronously — instant
              setProcessing(true);
              console.log('✅ Payment confirmed by user, starting processing...');
              try {
                await AsyncStorage.setItem('last_order_creation_time', Date.now().toString());
              } catch (error) {
                console.error('❌ Error setting transaction cooldown:', error);
              }
              handlePaymentComplete();
            },
          },
        ]
      );
    } else {
      Alert.alert(
        'Payment Incomplete',
        `Remaining amount: LKR ${remainingAmount.toFixed(2)}\nPlease complete the payment.`
      );
    }
  };

  const handlePaymentComplete = async () => {
    try {
      // Double-press safety layer: check if already processing
      if (processing) {
        console.log('🚫 handlePaymentComplete called while already processing - blocking duplicate');
        return;
      }

      // 📍 Location verification safeguard before completing payment
      if (customer) {
        let customerLoc = (customer as any)?.google_location || (customer as any)?.googleLocation;
        if (!customerLoc && customer.id) {
          try {
            const dbCustomer = await database.get<any>('customers').find(customer.id.toString());
            customerLoc = dbCustomer?.googleLocation || dbCustomer?.google_location;
          } catch (e) {
            console.warn('⚠️ Could not fetch customer from DB in ValidationScreen:', e);
          }
        }
        if (customerLoc) {
          console.log('📍 ValidationScreen - Checking location before completing payment for:', customer.name);
          const locValidation = await validateCustomerLocation(customerLoc, 50);
          if (!locValidation.isValid) {
            console.warn('❌ Payment completion blocked - outside customer location');
            showLocationValidationAlert(locValidation, customer.name);
            return;
          }
        }
      }

      // Hard check: Ensure all cheque payments have required details before proceeding
      for (const [methodIdStr, amount] of Object.entries(paymentAmounts)) {
        const methodId = parseInt(methodIdStr, 10);
        const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
        if (amountNum !== 0 && isChequeMethod(methodId)) {
          const details = chequeDetails[methodId];
          if (!details?.chequeNumber?.trim() || !details?.chequeDate || !details?.chequeImage) {
            Alert.alert('Cheque Details Required', 'Cannot process payment without complete cheque details (Number, Date, and Photo).');
            return;
          }
        }
      }

      console.log('💳 Starting payment validation with inventory updates...');

      if (discountInfo) {
        console.log('💰 Processing order with customer discount:', {
          customerId: discountInfo.customerId,
          discountPercentage: discountInfo.discountPercentage,
          discountAmount: discountInfo.discountAmount,
          appliedRuleId: discountInfo.appliedRuleId,
        });
      } else {
        console.log('💰 No discount information provided for this order');
      }
      const paymentData: PaymentData[] = [];
      let creditAmount = 0;

      for (const [methodIdStr, amount] of Object.entries(paymentAmounts)) {
        const methodId = parseInt(methodIdStr, 10);
        const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');

        if (amountNum !== 0) {
          const method = paymentMethods.find(pm => pm.odooId === methodId);
          if (method) {
            const payment: PaymentData = {
              methodId: method.odooId,
              methodName: method.name,
              methodType: method.type,
              amount: amountNum,
              journalId: method.journalId,
            };

            // Merge cheque details if this is a cheque payment method
            if (isChequeMethod(methodId) && chequeDetails[methodId]) {
              const details = chequeDetails[methodId];
              if (details.chequeNumber) payment.chequeNumber = details.chequeNumber;
              if (details.chequeDate) payment.chequeDate = details.chequeDate;
              if (details.chequeImage) payment.chequeImage = details.chequeImage;
              console.log(`🏦 Cheque details attached for method ${method.name}:`, {
                chequeNumber: details.chequeNumber,
                chequeDate: details.chequeDate,
                hasImage: !!details.chequeImage,
              });
            }

            paymentData.push(payment);

            if (method.type.toLowerCase() === 'pay_later') {
              creditAmount += amountNum;
            }
          }
        }
      }

      if (paymentData.length === 0 && totalAmount > 0) {
        Alert.alert('Error', 'No payment methods selected');
        return;
      }

      console.log('💰 Credit amount to add to outstanding:', creditAmount);
      console.log('📦 Starting inventory updates...');

      const inventoryItems = items
        .filter(item => item.quantity > 0)
        .map(item => ({
          productId: item.id,
          quantity: item.quantity,
          lot_id: item.lot_id,
          lot_name: item.lot_name,
          has_lot: item.has_lot || false,
        }));

      if (inventoryItems.length > 0) {
        await ProductUpdateService.updateInventoryBatch(inventoryItems);
      }

      const lotUpdates = items
        .filter(item => item.has_lot && item.lot_id && item.quantity > 0)
        .map(item => ({
          lotId: item.lot_id!,
          productId: item.id,
          quantity: item.quantity,
        }));

      console.log('🔍 DEBUG: Lot updates prepared:', lotUpdates);
      console.log('🔍 DEBUG: Lot updates count:', lotUpdates.length);

      if (lotUpdates.length > 0) {
        console.log('📦 Updating lot quantities for', lotUpdates.length, 'lots (positive quantities only)...');


        try {
          await ProductUpdateService.updateLotQuantities(lotUpdates);
          console.log('✅ Lot quantity updates completed successfully');
        } catch (error) {
          console.error('❌ Error updating lot quantities:', error);
        }
      } else {
        console.log('📦 No positive quantity lot items to update');
        console.log('🔍 DEBUG: Reasons for no lot updates:');
        items.forEach(item => {
          if (!item.has_lot) {
            console.log(`  - ${item.name}: has_lot is false`);
          }
          if (!item.lot_id) {
            console.log(`  - ${item.name}: lot_id is missing/null`);
          }
          if (item.quantity <= 0) {
            console.log(`  - ${item.name}: quantity is ${item.quantity} (non-positive)`);
          }
        });
      }

      if (customer && creditAmount > 0) {
        console.log('👤 Updating customer outstanding balance...');
        await ProductUpdateService.updateCustomerOutstanding(customer.id, creditAmount);
        await CustomerService.updateCustomerOutstanding(customer.id, creditAmount);
      }

      // Handle refund credited to customer account (negative pay_later amount)
      if (customer && creditAmount < 0) {
        const refundCreditAmount = Math.abs(creditAmount);
        console.log('💸 Cash refund credited to customer account - reducing outstanding by:', refundCreditAmount);
        await DirectPaymentService.reduceCustomerOutstanding(customer.id, refundCreditAmount);
        console.log('✅ Customer outstanding reduced by refund amount');
      }

      // 🆔 Handle persistent App Order ID and POS Reference
      let finalPosReference = existingPosReference;
      let finalAppOrderId = existingAppOrderId;

      if (!finalPosReference) {
        console.log('🆔 Generating new POS Reference...');
        finalPosReference = await OrderReferenceService.generateOrderReference(
          sessionId,
          register?.id || 1
        );
      } else {
        console.log('🆔 Reusing existing POS Reference:', finalPosReference);
      }

      if (!finalAppOrderId) {
        console.log('🆔 Generating new App Order ID...');
        finalAppOrderId = generateAppOrderId(sessionId, finalPosReference);
      } else {
        console.log('🆔 Reusing existing App Order ID:', finalAppOrderId);
      }

      // 💾 Persist to Redux so it can be reused on retry
      if (!existingPosReference || !existingAppOrderId) {
        dispatch(setOrderMetadata({
          appOrderId: finalAppOrderId,
          posReference: finalPosReference
        }));
      }

      const orderData = {
        sessionId: sessionId,
        configId: register?.id || 1,
        userId: 1,
        cashierName: cashierName,
        posReference: finalPosReference,
        appOrderId: finalAppOrderId,
        items: items.map(item => ({
          productId: item.id,
          id: item.id,
          name: item.name,
          quantity: item.quantity,
          price: item.lst_price,
          lst_price: item.lst_price,
          total: item.total,
          isFreeItem: item.isFreeItem || false,
          // 💰 Prefer line-level discount over order-level discount (for refund inems)
          discount: discountInfo?.discountPercentage || 0,
          taxIds: '[]',
          lot_id: item.lot_id || null,
          lot_name: item.lot_name || null,
          lot_qty_available: item.lot_qty_available || null,
          has_lot: item.has_lot || false,
          tracking: item.tracking || 'none',
          pack_lot_ids: item.pack_lot_ids || [],
          refund_reason: item.refundReason || null,
          refund_type: item.refundType || (item.name?.includes('[CASH-REFUND]') ? 'cash' : (item.name?.includes('[ITEM-REFUND]') ? 'item' : null)),
        })),
        paymentDetails: paymentData,
        totalAmount: totalAmount,
        partnerId: customer?.id || null,
        note: customer ? `Customer: ${customer.name}${customer.address ? ', ' + customer.address : ''}` : 'Walk-in customer',
        ...(manualDiscount && manualDiscount.amount > 0 ? {
          discount_type: manualDiscount.type,
          discount_percentage: manualDiscount.percentage,
          discount_amount: manualDiscount.amount,
          subtotal_before_discount: subtotalBeforeDiscounts || totalAmount,
        } : {}),
        // 🔄 Pass refunded order ID for proper refund linking
        refundedOrderId: (route.params as any)?.refundedOrderId || null,
      };

      console.log('💾 Complete Order Data Being Created:', {
        sessionId: orderData.sessionId,
        configId: orderData.configId,
        userId: orderData.userId,
        cashierName: orderData.cashierName,
        totalAmount: orderData.totalAmount,
        partnerId: orderData.partnerId,
        note: orderData.note,
        itemsCount: orderData.items.length,
        paymentsCount: orderData.paymentDetails.length,
        creditAmount: creditAmount,

        discountInfo: discountInfo ? {
          customerId: discountInfo.customerId,
          discountPercentage: discountInfo.discountPercentage,
          discountAmount: discountInfo.discountAmount,
          appliedRuleId: discountInfo.appliedRuleId,
        } : null,

        sampleLineDiscounts: orderData.items.slice(0, 3).map(item => ({
          productName: item.name,
          discount: item.discount,
          quantity: item.quantity,
          price: item.price,
        })),

        inventoryUpdates: {
          totalItems: items.length,
          positiveQuantityItems: items.filter(item => item.quantity > 0).length,
          negativeQuantityItems: items.filter(item => item.quantity <= 0).length,
          lotUpdates: items.filter(item => item.has_lot && item.lot_id && item.quantity > 0).length,
          skippedReturns: items.filter(item => item.quantity <= 0).map(item => `${item.name} (${item.quantity})`),
        },
        customer: customer ? {
          id: customer.id,
          name: customer.name,
          address: customer.address,
          total_due: customer.total_due,
          credit: customer.credit,
          creditAdded: creditAmount,
          newTotalDue: getCustomerOutstanding(customer) + creditAmount,
        } : null,
      });
      const order = await PosOrderService.createOrder(orderData);

      if (order) {
        console.log('✅ Order created successfully with inventory and customer updates:', {
          id: order.id,
          posReference: order.posReference,
          needsSync: order.needsSync,
          isSynced: order.isSynced,
          dateOrder: order.dateOrder,
        });

        dispatch(clearOrder());
        console.log('🧹 Order cleared from Redux state');

        try {
          MemoryOptimizer.getInstance().cleanup();
        } catch (memErr) {
          console.warn('⚠️ Memory cleanup error:', memErr);
        }

        try {
          await AsyncStorage.removeItem('orderLineData');
          await AsyncStorage.removeItem('currentOrderItems');
          await AsyncStorage.removeItem('pendingChanges');
          console.log('🧹 Cleared saved order data from AsyncStorage');
        } catch (error) {
          console.error('❌ Error clearing saved data:', error);
        }

        // � If due orders were linked for refund reconciliation, save pending data
        // SyncService will auto-reconcile the credit note with the selected invoice(s) after sync
        if (selectedRefundDueOrders.length > 0) {
          try {
            // account_move_id from Odoo Many2one can be [id, name] or plain number
            const validMoveIds = selectedRefundDueOrders
              .filter(o => !!o.account_move_id)
              .map(o => {
                const raw = o.account_move_id as any;
                return (Array.isArray(raw) ? raw[0] : raw) as number;
              });
            if (validMoveIds.length > 0) {
              await AsyncStorage.setItem(
                `pending_refund_reconcile_${order.id}`,
                JSON.stringify({ dueOrderAccountMoveIds: validMoveIds }),
              );
              console.log(`💾 Saved pending refund reconciliation for order ${order.id}:`, validMoveIds);
            }
          } catch (reconcileError) {
            console.error('❌ Error saving pending refund reconciliation data:', reconcileError);
          }
        }

        console.log('📄 Navigating to ReceiptScreen with order data');
        navigation.navigate('Receipt', {
          orderDetails: {
            orderId: order.id,
            posReference: order.posReference,
            dateOrder: order.dateOrder.toISOString(),
            cashierName: orderData.cashierName,
            totalAmount: orderData.totalAmount,
            partnerId: customer?.id || null,
            note: orderData.note,
            discountInfo: discountInfo || null,
            orderTotals: orderTotals || null,
            manualDiscount: manualDiscount || null,
            items: orderData.items.map(item => ({
              id: item.id,
              name: item.name,
              quantity: item.quantity,
              price: item.price,
              total: item.total,
              lot_id: item.lot_id,
              lot_name: item.lot_name,
              has_lot: item.has_lot,
              pack_lot_ids: item.pack_lot_ids,
              isFreeItem: item.isFreeItem,
            })),
            paymentDetails: paymentData.map(payment => ({
              methodId: payment.methodId,
              methodName: payment.methodName,
              methodType: payment.methodType,
              amount: payment.amount,
              journalId: payment.journalId,
            })),
            customer: customer ? {
              id: customer.id,
              name: customer.name,
              address: customer.address,
              total_due: getCustomerOutstanding(customer),
            } : null,
          },
          register,
          sessionId,
        });

      } else {
        processingRef.current = false;
        setProcessing(false);
        Alert.alert('Error', 'Failed to create order in database');
      }

    } catch (error) {
      console.error('❌ Error processing payment and creating order:', error);
      processingRef.current = false;
      setProcessing(false);
      Alert.alert('Error', 'Failed to process payment and save order. Please try again.');
    }
  };

  const renderPaymentMethod = (method: PaymentMethod) => {
    const methodId = method.odooId;
    const amount = paymentAmounts[methodId] || '0.00';
    const isSelected = selectedMethod === methodId;
    const isCheque = isChequeMethod(methodId);
    const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
    const showChequeFields = isCheque && (amountNum !== 0 || isSelected);
    const details = chequeDetails[methodId] || { chequeNumber: '', chequeDate: null, chequeImage: null, chequeImageUri: null };

    return (
      <View key={methodId}>
        <TouchableOpacity
          style={[
            styles.methodRow,
            isSelected && styles.selectedMethodRow,
          ]}
          onPress={() => handleMethodSelect(methodId)}
        >
          <View style={styles.methodLabelContainer}>
            {getPaymentIcon(method.type)}
            <Text style={styles.methodLabel}>{method.name}</Text>
            {method.isCashCount && (
              <Text style={styles.cashBadge}>CASH</Text>
            )}
            {isCheque && (
              <Text style={styles.chequeBadge}>CHEQUE</Text>
            )}
          </View>
          <TextInput
            ref={ref => { inputRefs.current[methodId] = ref; }}
            style={styles.amountInput}
            value={amount}
            onChangeText={(value) => handleAmountChange(value, methodId)}
            keyboardType="numbers-and-punctuation"
            onFocus={() => handleMethodSelect(methodId)}
            onBlur={() => handleInputBlur(methodId)}
            selectTextOnFocus
            placeholder="0.00 (- for refund)"
          />
        </TouchableOpacity>

        {showChequeFields && (
          <View style={styles.chequeDetailsContainer}>
            <Text style={styles.chequeDetailsTitle}>Cheque Details</Text>

            {/* Cheque Number */}
            <View style={styles.chequeInputGroup}>
              <Text style={styles.chequeLabel}>
                Cheque Number <Text style={{ color: '#EF4444' }}>*</Text>
              </Text>
              <TextInput
                style={[
                  styles.chequeInput,
                  (!details.chequeNumber || !details.chequeNumber.trim()) && amountNum !== 0 && { borderColor: '#FCA5A5' }
                ]}
                placeholder="Enter cheque number"
                value={details.chequeNumber}
                onChangeText={(value) => updateChequeDetail(methodId, 'chequeNumber', value)}
                placeholderTextColor="#9CA3AF"
              />
            </View>

            {/* Cheque Date */}
            <View style={styles.chequeInputGroup}>
              <Text style={styles.chequeLabel}>
                Cheque Date <Text style={{ color: '#EF4444' }}>*</Text>
              </Text>
              <TouchableOpacity
                style={[
                  styles.chequeDateSelector,
                  !details.chequeDate && amountNum !== 0 && { borderColor: '#FCA5A5' }
                ]}
                onPress={() => {
                  setChequeDatePickerMethodId(methodId);
                  setChequeCalendarMonth(details.chequeDate ? new Date(details.chequeDate) : new Date());
                  setShowChequeDatePicker(true);
                }}
              >
                <CalendarIcon width={18} height={18} color="#6B7280" />
                <Text style={[styles.chequeDateText, !details.chequeDate && styles.chequeDatePlaceholder]}>
                  {details.chequeDate ? format(new Date(details.chequeDate), 'MMMM dd, yyyy') : 'Select cheque date'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Cheque Image */}
            <View style={styles.chequeInputGroup}>
              <Text style={styles.chequeLabel}>
                Cheque Image (Photo) <Text style={{ color: '#EF4444' }}>*</Text>
              </Text>
              {details.chequeImageUri ? (
                <View style={styles.chequeImageContainer}>
                  <Image source={{ uri: details.chequeImageUri }} style={styles.chequeImagePreview} />
                  <TouchableOpacity
                    style={styles.chequeRemoveImageBtn}
                    onPress={() => {
                      updateChequeDetail(methodId, 'chequeImage', null);
                      updateChequeDetail(methodId, 'chequeImageUri', null);
                    }}
                  >
                    <CloseIcon width={14} height={14} color="#fff" />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.chequeImageSelector,
                    amountNum !== 0 && { borderColor: '#FCA5A5' }
                  ]}
                  onPress={() => {
                    setChequeImagePickerMethodId(methodId);
                    setShowChequeImagePicker(true);
                  }}
                >
                  <CameraIcon width={20} height={20} color="#6B7280" />
                  <Text style={styles.chequeImageSelectorText}>Take Photo</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Loading payment methods...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, {
      paddingTop: Platform.OS === 'android' ? insets.top : 0,
      paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom, 20) : 0,
    }]}>
      <StatusBar hidden={false} backgroundColor="#7E4A75" barStyle="light-content" />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <ArrowLeftIcon width={24} height={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Payment Validation</Text>
        <View style={styles.headerSpacer} />
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardAvoidingView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.content}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={true}
          onScrollBeginDrag={() => Keyboard.dismiss()}
        >
          <View style={styles.totalSection}>
            {discountInfo && discountInfo.discountAmount > 0 && (
              <>
                <Text style={styles.label}>Subtotal (before discount)</Text>
                <Text style={styles.subtotalAmount}>LKR {(totalAmount + discountInfo.discountAmount).toFixed(2)}</Text>

                <View style={styles.discountSummary}>
                  <View style={styles.discountRow}>
                    <Text style={styles.discountLabel}>
                      Customer Discount ({discountInfo.discountPercentage.toFixed(1)}%)
                    </Text>
                    <Text style={styles.discountAmount}>-LKR {discountInfo.discountAmount.toFixed(2)}</Text>
                  </View>
                  <View style={styles.savingsHighlight}>
                    <Text style={styles.savingsText}>
                      🎉 You Save: LKR {discountInfo.discountAmount.toFixed(2)}
                    </Text>
                  </View>
                </View>
              </>
            )}

            <Text style={styles.label}>Total</Text>
            <Text style={styles.totalAmount}>LKR {totalAmount.toFixed(2)}</Text>
            <Text style={styles.label}>Remaining</Text>
            <Text style={[
              styles.remainingAmount,
              Math.abs(remainingAmount) > 0.01 && styles.remainingAmountError,
            ]}>
              LKR {remainingAmount.toFixed(2)}
            </Text>
          </View>

          {customer && (
            <View style={styles.customerSection}>
              <View style={styles.customerHeader}>
                <UserIcon width={20} height={20} color="#2D5F2D" />
                <Text style={styles.customerTitle}>Selected Customer</Text>
              </View>
              <Text style={styles.customerName}>{customer.name}</Text>
              {customer.address && (
                <Text style={styles.customerAddress}>{customer.address}</Text>
              )}

              <View style={styles.outstandingContainer}>
                <Text style={styles.outstandingLabel}>Outstanding Balance:</Text>
                <Text style={[
                  styles.customerOutstanding,
                  getCustomerOutstanding(customer) > 0 ? styles.outstandingPositive : styles.outstandingZero,
                ]}>
                  LKR {getCustomerOutstanding(customer).toFixed(2)}
                </Text>
              </View>
              {getCustomerOutstanding(customer) > 0 && (
                <View style={styles.outstandingWarning}>
                  <Text style={styles.outstandingWarningText}>
                    ⚠️ Customer has pending payments of LKR {getCustomerOutstanding(customer).toFixed(2)}
                  </Text>
                </View>
              )}

              {getCustomerOutstanding(customer) === 0 && (
                <View style={styles.outstandingSuccess}>
                  <Text style={styles.outstandingSuccessText}>
                    ✅ No outstanding balance
                  </Text>
                </View>
              )}
            </View>
          )}

          {!customer && (
            <View style={styles.walkInSection}>
              <Text style={styles.walkInText}>Walk-in Customer</Text>
            </View>
          )}

          <View style={styles.methodsSection}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Payment Methods ({paymentMethods.length} available)
              </Text>
              {backupStatus && (
                <Text style={[styles.backupStatus, backupStatus.isHealthy ? styles.statusHealthy : styles.statusWarning]}>
                  {backupStatus.isHealthy ? '✓ Synced' : '⚠ Needs Backup'}
                </Text>
              )}
            </View>

            {paymentMethods.length === 0 ? (
              <View style={styles.noMethodsContainer}>
                <Text style={styles.noMethodsText}>
                  No payment methods available
                </Text>
                <TouchableOpacity
                  style={styles.retryButton}
                  onPress={() => loadPaymentMethods(false)}
                >
                  <Text style={styles.retryButtonText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : (
              paymentMethods.map(renderPaymentMethod)
            )}
          </View>

          {getTotalPaid() !== 0 && (
            <View style={styles.summarySection}>
              <Text style={styles.sectionTitle}>Payment Summary</Text>
              {Object.entries(paymentAmounts).map(([methodIdStr, amount]) => {
                const methodId = parseInt(methodIdStr, 10);
                const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');

                if (amountNum !== 0) {
                  const method = paymentMethods.find(pm => pm.odooId === methodId);
                  return (
                    <View key={methodId} style={styles.summaryRow}>
                      <Text style={styles.summaryMethod}>{method?.name}</Text>
                      <Text style={[
                        styles.summaryAmount,
                        amountNum < 0 && styles.summaryAmountNegative,
                      ]}>
                        LKR {amountNum.toFixed(2)}
                      </Text>
                    </View>
                  );
                }
                return null;
              })}
              <View style={styles.summaryDivider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryTotalLabel}>Total Paid:</Text>
                <Text style={[
                  styles.summaryTotalAmount,
                  getTotalPaid() < 0 && styles.summaryAmountNegative,
                ]}>
                  LKR {getTotalPaid().toFixed(2)}
                </Text>
              </View>
            </View>
          )}
        </ScrollView>

        <TouchableOpacity
          style={[
            styles.validateButton,
            processing && styles.validateButtonProcessing,
            (Math.abs(remainingAmount) > 0.01 || processing || hasIncompleteCheque) && !processing && styles.validateButtonDisabled,
          ]}
          onPress={handleValidate}
          disabled={Math.abs(remainingAmount) > 0.01 || processing || hasIncompleteCheque}
        >
          {processing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <CheckCircleIcon width={20} height={20} color="#fff" />
          )}
          <Text style={styles.validateButtonText}>
            {processing ?
              'Processing Payment...' :
              hasIncompleteCheque ?
                '⚠️ Enter Cheque Details to Validate' :
                Math.abs(remainingAmount) > 0.01 ?
                  `Remaining: LKR ${remainingAmount.toFixed(2)}` :
                  'Validate Payment'
            }
          </Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>

      {/* Cheque Date Picker Modal */}
      <Modal
        visible={showChequeDatePicker}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowChequeDatePicker(false)}
      >
        <View style={styles.chequeModalOverlay}>
          <View style={styles.chequeCalendarContainer}>
            <View style={styles.chequeModalHeader}>
              <Text style={styles.chequeModalTitle}>Select Cheque Date</Text>
              <TouchableOpacity onPress={() => setShowChequeDatePicker(false)}>
                <Text style={styles.chequeModalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.chequeMonthNav}>
              <TouchableOpacity
                style={styles.chequeMonthBtn}
                onPress={() => setChequeCalendarMonth(subMonths(chequeCalendarMonth, 1))}
              >
                <Text style={styles.chequeMonthBtnText}>‹</Text>
              </TouchableOpacity>
              <Text style={styles.chequeMonthTitle}>{format(chequeCalendarMonth, 'MMMM yyyy')}</Text>
              <TouchableOpacity
                style={styles.chequeMonthBtn}
                onPress={() => setChequeCalendarMonth(addMonths(chequeCalendarMonth, 1))}
              >
                <Text style={styles.chequeMonthBtnText}>›</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.chequeWeekdayHeader}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <View key={day} style={styles.chequeWeekdayCell}>
                  <Text style={styles.chequeWeekdayText}>{day}</Text>
                </View>
              ))}
            </View>

            <View style={styles.chequeCalendarGrid}>
              {(() => {
                const monthStart = startOfMonth(chequeCalendarMonth);
                const monthEnd = endOfMonth(chequeCalendarMonth);
                const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
                const startDayOfWeek = getDay(monthStart);
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const selectedDateObj = chequeDatePickerMethodId && chequeDetails[chequeDatePickerMethodId]?.chequeDate
                  ? new Date(chequeDetails[chequeDatePickerMethodId].chequeDate!)
                  : null;

                const calendarDays = Array(startDayOfWeek).fill(null).concat(daysInMonth);

                return calendarDays.map((date, index) => {
                  if (!date) {
                    return <View key={`empty-${index}`} style={styles.chequeCalendarCell} />;
                  }

                  const isSelected = selectedDateObj && isSameDay(date, selectedDateObj);
                  const isToday = isSameDay(date, today);

                  return (
                    <TouchableOpacity
                      key={index}
                      style={[
                        styles.chequeCalendarCell,
                        isToday && styles.chequeTodayCell,
                        isSelected && styles.chequeSelectedCell,
                      ]}
                      onPress={() => {
                        if (chequeDatePickerMethodId) {
                          const dateStr = format(date, 'yyyy-MM-dd');
                          updateChequeDetail(chequeDatePickerMethodId, 'chequeDate', dateStr);
                          setShowChequeDatePicker(false);
                        }
                      }}
                    >
                      <Text style={[
                        styles.chequeCalendarDayText,
                        isToday && styles.chequeTodayText,
                        isSelected && styles.chequeSelectedDayText,
                      ]}>
                        {format(date, 'd')}
                      </Text>
                    </TouchableOpacity>
                  );
                });
              })()}
            </View>
          </View>
        </View>
      </Modal>

      {/* Cheque Image Picker Modal */}
      <ImagePickerModal
        visible={showChequeImagePicker}
        onClose={() => setShowChequeImagePicker(false)}
        onImageSelected={(uri: string, base64: string) => {
          if (chequeImagePickerMethodId) {
            updateChequeDetail(chequeImagePickerMethodId, 'chequeImage', base64);
            updateChequeDetail(chequeImagePickerMethodId, 'chequeImageUri', uri);
          }
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F4FA',
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    backgroundColor: '#7E4A75',
    elevation: 4,
  },
  backButton: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 120,
    flexGrow: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 16,
    color: '#6B7280',
  },
  totalSection: {
    backgroundColor: '#F3EEF2',
    padding: 16,
    borderRadius: 14,
    marginBottom: 24,
  },
  label: {
    fontSize: 16,
    color: '#6B7280',
    marginBottom: 4,
  },
  totalAmount: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 12,
  },
  remainingAmount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  remainingAmountError: {
    color: '#C0394A',
  },
  methodsSection: {
    backgroundColor: '#fff',
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 16,
  },
  methodRow: {
    flexDirection: 'column',
    alignItems: 'stretch',
    padding: 14,
    backgroundColor: '#FFFFFF',
    marginBottom: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    elevation: 1,
  },
  selectedMethodRow: {
    backgroundColor: '#F3EDF7',
    borderColor: '#7E4A75',
    borderLeftWidth: 4,
    borderLeftColor: '#7E4A75',
  },
  methodLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  methodLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#14111B',
    marginLeft: 10,
    flex: 1,
  },
  cashBadge: {
    backgroundColor: '#4F9D69',
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 14,
    marginLeft: 8,
  },
  amountInput: {
    fontSize: 18,
    color: '#10B981',
    fontWeight: '700',
    textAlign: 'right',
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#F5F4FA',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    fontVariant: ['tabular-nums'],
  },
  noMethodsContainer: {
    padding: 20,
    alignItems: 'center',
  },
  noMethodsText: {
    fontSize: 16,
    color: '#9CA3AF',
    marginBottom: 12,
  },
  retryButton: {
    backgroundColor: '#7E4A75',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  summarySection: {
    backgroundColor: '#F5F4FA',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    marginTop: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  summaryMethod: {
    fontSize: 14,
    color: '#6B7280',
  },
  summaryAmount: {
    fontSize: 14,
    color: '#2F2F2F',
    fontWeight: '500',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#E3DCE1',
    marginVertical: 8,
  },
  summaryTotalLabel: {
    fontSize: 16,
    color: '#2F2F2F',
    fontWeight: '600',
  },
  summaryTotalAmount: {
    fontSize: 16,
    color: '#4F9D69',
    fontWeight: 'bold',
  },
  summaryAmountNegative: {
    color: '#C0394A',
  },
  validateButton: {
    backgroundColor: '#875A7B',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 14,
  },
  validateButtonDisabled: {
    backgroundColor: '#9CA3AF',
  },
  validateButtonProcessing: {
    backgroundColor: '#875A7B',
  },
  validateButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  customerSection: {
    backgroundColor: '#F3EEF2',
    padding: 16,
    borderRadius: 14,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#4F9D69',
  },
  customerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  customerTitle: {
    fontSize: 14,
    color: '#2D5F2D',
    fontWeight: '600',
    marginLeft: 8,
  },
  customerName: {
    fontSize: 18,
    color: '#2D5F2D',
    fontWeight: 'bold',
    marginBottom: 4,
  },
  customerAddress: {
    fontSize: 14,
    color: '#2D5F2D',
    marginBottom: 8,
  },
  outstandingContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F0F8F0',
    padding: 12,
    borderRadius: 18,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  outstandingLabel: {
    fontSize: 14,
    color: '#2D5F2D',
    fontWeight: '500',
  },
  customerOutstanding: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  outstandingPositive: {
    color: '#D69E2E',
    backgroundColor: '#FFF5B7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
  },
  outstandingZero: {
    color: '#4F9D69',
    backgroundColor: '#F3EEF2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
  },
  outstandingWarning: {
    backgroundColor: '#FFF5B7',
    padding: 12,
    borderRadius: 18,
    marginTop: 8,
    alignItems: 'center',
    borderLeftWidth: 3,
    borderLeftColor: '#D69E2E',
  },
  outstandingWarningText: {
    fontSize: 13,
    color: '#B45309',
    fontWeight: '600',
    textAlign: 'center',
  },
  outstandingSuccess: {
    backgroundColor: '#F3EEF2',
    padding: 8,
    borderRadius: 16,
    marginTop: 8,
    alignItems: 'center',
  },
  outstandingSuccessText: {
    fontSize: 12,
    color: '#2D5F2D',
    fontWeight: '500',
  },
  walkInSection: {
    backgroundColor: '#F3EEF2',
    padding: 16,
    borderRadius: 14,
    marginBottom: 16,
    alignItems: 'center',
  },
  walkInText: {
    fontSize: 16,
    color: '#6B7280',
    fontWeight: '500',
  },

  subtotalAmount: {
    fontSize: 24,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 12,
  },
  discountSummary: {
    backgroundColor: '#fff3cd',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#ffc107',
  },
  discountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  discountLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#856404',
  },
  discountAmount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#856404',
  },
  savingsHighlight: {
    backgroundColor: '#F3EEF2',
    padding: 8,
    borderRadius: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#c3e6cb',
  },
  savingsText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#155724',
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  backupStatus: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
  },
  statusHealthy: {
    color: '#155724',
    backgroundColor: '#F3EEF2',
  },
  statusWarning: {
    color: '#856404',
    backgroundColor: '#fff3cd',
  },

  // Cheque payment styles
  chequeBadge: {
    backgroundColor: '#3B82F6',
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 14,
    marginLeft: 8,
  },
  chequeDetailsContainer: {
    backgroundColor: '#EEF2FF',
    padding: 14,
    marginBottom: 2,
    borderRadius: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#3B82F6',
    marginTop: -1,
  },
  chequeDetailsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3B82F6',
    marginBottom: 10,
  },
  chequeInputGroup: {
    marginBottom: 10,
  },
  chequeLabel: {
    fontSize: 13,
    color: '#4B5563',
    marginBottom: 4,
    fontWeight: '500',
  },
  chequeInput: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    padding: 10,
    fontSize: 14,
    color: '#1F2937',
  },
  chequeDateSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    padding: 10,
  },
  chequeDateText: {
    fontSize: 14,
    color: '#1F2937',
    marginLeft: 8,
  },
  chequeDatePlaceholder: {
    color: '#9CA3AF',
  },
  chequeImageContainer: {
    position: 'relative',
  },
  chequeImagePreview: {
    width: '100%',
    height: 120,
    borderRadius: 10,
    resizeMode: 'cover',
  },
  chequeRemoveImageBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 12,
    padding: 4,
  },
  chequeImageSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderStyle: 'dashed',
    padding: 14,
  },
  chequeImageSelectorText: {
    fontSize: 14,
    color: '#6B7280',
    marginLeft: 8,
  },

  // Calendar modal styles
  chequeModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  chequeCalendarContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    width: '90%',
    maxWidth: 400,
  },
  chequeModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  chequeModalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1F2937',
  },
  chequeModalClose: {
    fontSize: 20,
    color: '#6B7280',
    padding: 4,
  },
  chequeMonthNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  chequeMonthBtn: {
    padding: 8,
  },
  chequeMonthBtnText: {
    fontSize: 24,
    color: '#3B82F6',
  },
  chequeMonthTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1F2937',
  },
  chequeWeekdayHeader: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  chequeWeekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  chequeWeekdayText: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '600',
  },
  chequeCalendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  chequeCalendarCell: {
    width: '14.28%',
    alignItems: 'center',
    paddingVertical: 8,
  },
  chequeTodayCell: {
    backgroundColor: '#EEF2FF',
    borderRadius: 20,
  },
  chequeSelectedCell: {
    backgroundColor: '#3B82F6',
    borderRadius: 20,
  },
  chequeCalendarDayText: {
    fontSize: 14,
    color: '#1F2937',
  },
  chequeTodayText: {
    color: '#3B82F6',
    fontWeight: '600',
  },
  chequeSelectedDayText: {
    color: '#fff',
    fontWeight: '600',
  },
});

export default ValidationScreen;



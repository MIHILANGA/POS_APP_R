import React, { useState, useRef, useEffect, useCallback } from 'react';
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
  PermissionsAndroid,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useDispatch } from 'react-redux';
import { PosOrderService } from '../services/PosOrderService';
import { ProductUpdateService } from '../services/ProductUpdateService'; // 🆕 Import the service
import { PaymentMethodService } from '../services/PaymentMethodService';
import CustomerService from '../services/CustomerService';
import PaymentMethod from '../database/models/PaymentMethod';
import {
  DollarSignIcon,
  CreditCardIcon,
  WalletIcon,
  CheckCircleIcon,
  ArrowLeftIcon,
  UserIcon,
  CameraIcon,
  CalendarIcon,
} from '../components/common/SvgIcons';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';

// Lazy import DateTimePicker to avoid native module loading errors
let DateTimePicker: any = null;
try {
  DateTimePicker = require('@react-native-community/datetimepicker').default;
} catch (error) {
  console.warn('DateTimePicker not available, using text input fallback');
}
import { clearOrder } from '../store/orderSlice';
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
        lineDiscountPercentage?: number | null; // 💰 Line-wise discount percentage
        originalPrice?: number; // 💰 Original price before discount
      }>;
      cashierName: string;
      register: any;
      sessionId: number;
      customer?: {
        id: number;
        name: string;
        address?: string;
        total_due?: number;
        credit?: number; // 🆕 Add credit field from database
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

interface ChequeDetails {
  chequeNumber: string;
  chequeDate: Date;
  chequeImage: string | null;
}

const ValidationScreen: React.FC<ValidationScreenProps> = ({ route, navigation }) => {
  const dispatch = useDispatch(); // Add dispatch
  
  // Get safe area insets for proper padding - MUST be at the top with other hooks
  const insets = useSafeAreaInsets();
  
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [paymentAmounts, setPaymentAmounts] = useState<{ [key: number]: string }>({});
  const [selectedMethod, setSelectedMethod] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false); // 🆕 Add processing state
  const [lastSuccessfulLoad, setLastSuccessfulLoad] = useState<number>(0); // Track successful loads
  const [backupStatus, setBackupStatus] = useState<{ isHealthy: boolean; lastBackup?: number } | null>(null); // Backup health status
  const [userId, setUserId] = useState<number>(1); // User ID loaded from AsyncStorage
  
  // 💳 Cheque payment states
  const [chequeDetails, setChequeDetails] = useState<{ [key: number]: ChequeDetails }>({});
  const [showDatePicker, setShowDatePicker] = useState<{ methodId: number | null; visible: boolean }>({ methodId: null, visible: false });

  // Refs for TextInputs and ScrollView
  const inputRefs = useRef<{ [key: number]: TextInput | null }>({});
  const scrollViewRef = useRef<ScrollView>(null);

  // Load user ID from AsyncStorage
  useEffect(() => {    const loadUserId = async () => {
      try {
        const storedUserId = await AsyncStorage.getItem('user_id');
        if (storedUserId) {
          const parsedUserId = parseInt(storedUserId, 10);
          console.log('👤 ValidationScreen - Loaded user ID:', parsedUserId);
          setUserId(parsedUserId);
        } else {
          console.warn('⚠️ ValidationScreen - No user ID found, using default (1)');
        }
      } catch (error) {
        console.error('❌ ValidationScreen - Error loading user ID:', error);
      }
    };
    loadUserId();
  }, []);

  // Get required data from route params
  const totalAmount = route.params?.totalAmount || 0;
  const items = route.params?.items || [];
  const cashierName = route.params?.cashierName || 'Unknown';
  const register = route.params?.register;
  // 🔧 FIX: Convert sessionId to number (it comes as string from Redux)
  const sessionId = typeof route.params?.sessionId === 'string' 
    ? parseInt(route.params.sessionId, 10) 
    : route.params?.sessionId;
  const customer = route.params?.customer; // 🆕 Extract customer data
  const discountInfo = route.params?.discountInfo; // 💰 Extract customer discount information
  const orderTotals = route.params?.orderTotals; // 💰 Extract order totals with discount
  const manualDiscount = route.params?.manualDiscount; // 💰 Extract manual discount (total bill discount)
  const subtotalBeforeDiscounts = route.params?.subtotalBeforeDiscounts; // 💰 Extract subtotal before any discounts

  // Helper function to safely get customer outstanding amount
  const getCustomerOutstanding = (customerData: any): number => {
    if (!customerData) {
      return 0;
    }
    // Prioritize credit field (standard Odoo res.partner field)
    const credit = typeof customerData.credit === 'number' ? customerData.credit : 0;
    const totalDue = typeof customerData.total_due === 'number' ? customerData.total_due : 0;
    return credit || totalDue || 0;
  };

  // Log customer data when component loads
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

  // Calculate remaining amount
  const getTotalPaid = () => {
    return Object.values(paymentAmounts).reduce((total, amount) => {
      return total + parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
    }, 0);
  };

  const remainingAmount = totalAmount - getTotalPaid();

  const loadPaymentMethods = useCallback(async (forceRefresh: boolean = false) => {
    try {
      console.log(`💳 loadPaymentMethods called - sessionId: ${sessionId}, forceRefresh: ${forceRefresh}`);
      setLoading(true);
      console.log(`💳 Loading payment methods for session: ${sessionId}${forceRefresh ? ' (force refresh)' : ''}`);

      let methods: PaymentMethod[] = [];
      let retryCount = 0;
      const maxRetries = 3;

      // Enhanced retry logic with offline-aware fallback strategies
      while (methods.length === 0 && retryCount < maxRetries) {
        try {
          if (retryCount === 0) {
            // First attempt: Use enhanced method with automatic fallback (includes offline detection)
            methods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionId);
          } else if (retryCount === 1) {
            // Second attempt: Check network before trying Odoo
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
            // Third attempt: Ensure default methods exist
            console.log('💳 Attempt 3: Creating default payment methods...');
            methods = await PaymentMethodService.ensureDefaultPaymentMethods(sessionId);
          }
        } catch (attemptError) {
          console.warn(`💳 Attempt ${retryCount + 1} failed:`, attemptError);
          retryCount++;
          
          if (retryCount < maxRetries) {
            // Wait before retrying
            await new Promise(resolve => setTimeout(resolve, 1000 * retryCount));
          }
        }
        
        if (methods.length > 0) {
          break;
        }
        retryCount++;
      }

      // If still no methods after all attempts, show error with enhanced options
      if (methods.length === 0) {
        Alert.alert(
          'Payment Methods Issue',
          'Unable to load payment methods after multiple attempts. This may be due to connectivity issues or data corruption.',
          [
            { text: 'Force Refresh', onPress: () => loadPaymentMethods(true) },
            { text: 'Setup Offline', onPress: async () => {
              try {
                console.log('🏪 Setting up offline billing from ValidationScreen...');
                const offlineSetup = await PaymentMethodService.ensureOfflineBillingReadiness();
                console.log(`✅ Offline setup complete: ${offlineSetup.paymentMethods.length} methods available`);
                
                // Reload payment methods
                loadPaymentMethods(false);
              } catch (setupError) {
                console.error('❌ Failed to setup offline billing:', setupError);
                Alert.alert('Setup Failed', 'Could not setup offline billing. Please try restarting the app.');
              }
            }},
            { text: 'Create Default', onPress: async () => {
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
            }},
            { text: 'Go Back', style: 'cancel', onPress: () => navigation.goBack() }
          ]
        );
        return;
      }

      setPaymentMethods(methods);
      setLastSuccessfulLoad(Date.now()); // Track successful load
      
      console.log(`✅ Successfully loaded ${methods.length} payment methods:`, methods.map(m => ({
        id: m.odooId,
        name: m.name,
        type: m.type,
        isDefault: m.name.includes('Default')
      })));

      // Save to persistent storage for future recovery
      await savePaymentMethodsToStorage(methods);

      // Update backup status - healthy if methods loaded and saved successfully
      setBackupStatus({
        isHealthy: true,
        lastBackup: Date.now()
      });

      // Initialize payment amounts
      initializePaymentAmounts(methods);

    } catch (error) {
      console.error('❌ Critical error loading payment methods:', error);
      
      // Last resort: try multiple fallback strategies
      try {
        // First try persistent storage
        console.log('💾 Trying persistent storage fallback...');
        const storedMethods = await loadPaymentMethodsFromStorage();
        if (storedMethods.length > 0) {
          console.log('💳 Using methods from persistent storage:', storedMethods.length);
          const displayMethods = createDisplayMethodsFromStored(storedMethods);
          setPaymentMethods(displayMethods);
          setBackupStatus({ isHealthy: false }); // Using backup, needs refresh
          initializePaymentAmounts(displayMethods);
          return;
        }

        // Then try direct database access
        console.log('💾 Trying database fallback...');
        const fallbackMethods = await PaymentMethodService.getActivePaymentMethods(sessionId);
        if (fallbackMethods.length > 0) {
          console.log('💳 Using fallback methods from database:', fallbackMethods.length);
          setPaymentMethods(fallbackMethods);
          setBackupStatus({ isHealthy: false }); // Using fallback, needs refresh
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
          { text: 'Restart Required', style: 'destructive', onPress: () => {
            // Could navigate to login or show restart instruction
            Alert.alert('Restart Required', 'Please close and restart the app to resolve this issue.');
          }}
        ]
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId, navigation, initializePaymentAmounts]);

  // Separate function to initialize payment amounts
  const initializePaymentAmounts = useCallback((methods: PaymentMethod[]) => {
    const initialAmounts: { [key: number]: string } = {};
    let cashMethodFound = false;

    methods.forEach(method => {
      // Check if this is a cash payment method
      const isCashMethod = method.type.toLowerCase() === 'cash' ||
        method.name.toLowerCase().includes('cash') ||
        method.isCashCount;

      if (isCashMethod && !cashMethodFound) {
        // Set the first cash method to the total amount
        initialAmounts[method.odooId] = totalAmount.toFixed(2);
        cashMethodFound = true;
        console.log(`💰 Set cash method "${method.name}" to total amount: ${totalAmount.toFixed(2)}`);
      } else {
        initialAmounts[method.odooId] = '0.00';
      }
    });

    // If no cash method was found, set the first method to total amount as fallback
    if (!cashMethodFound && methods.length > 0) {
      const firstMethod = methods[0];
      initialAmounts[firstMethod.odooId] = totalAmount.toFixed(2);
      console.log(`💰 No cash method found, set first method "${firstMethod.name}" to total amount: ${totalAmount.toFixed(2)}`);
    }

    setPaymentAmounts(initialAmounts);
  }, [totalAmount]);

  // 🛡️ Persistence and recovery functions
  const savePaymentMethodsToStorage = useCallback(async (methods: PaymentMethod[]) => {
    try {
      const storageKey = `payment_methods_${sessionId}`;
      
      // Serialize only the essential data to avoid circular references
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
      
      // Check if data is not too old (24 hours)
      const maxAge = 24 * 60 * 60 * 1000; // 24 hours
      const age = Date.now() - timestamp;
      
      if (age > maxAge) {
        console.log('💾 Stored payment methods are too old, discarding');
        await AsyncStorage.removeItem(storageKey);
        return [];
      }

      console.log(`💾 Loaded ${storedMethods.length} payment methods from storage (age: ${Math.round(age / 60000)}min)`);
      return storedMethods; // Return plain objects, not PaymentMethod instances
    } catch (error) {
      console.error('❌ Failed to load payment methods from storage:', error);
      return [];
    }
  }, [sessionId]);

  // Helper function to convert stored plain objects to PaymentMethod-compatible objects for display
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
      isActive: stored.isActive !== false, // Default to true if not specified
      journalId: stored.journalId,
      paymentDirection: stored.paymentDirection,
      createdAt: stored.createdAt ? new Date(stored.createdAt) : new Date(),
      updatedAt: stored.updatedAt ? new Date(stored.updatedAt) : new Date(),
    }));
  }, []);

  // Auto-recovery mechanism - runs periodically to check payment method health
  const performHealthCheck = useCallback(async () => {
    try {
      console.log('🏥 Performing payment methods health check...');
      
      // Check if we have methods in state
      if (paymentMethods.length === 0) {
        console.log('🏥 No methods in state, attempting recovery...');
        
        // Try to recover from storage first
        const storedMethods = await loadPaymentMethodsFromStorage();
        if (storedMethods.length > 0) {
          console.log('🏥 Recovered methods from storage');
          const displayMethods = createDisplayMethodsFromStored(storedMethods);
          setPaymentMethods(displayMethods);
          initializePaymentAmounts(displayMethods);
          return;
        }

        // If storage recovery failed, try to reload from database
        console.log('🏥 Storage recovery failed, trying database...');
        const dbMethods = await PaymentMethodService.getActivePaymentMethods(sessionId);
        if (dbMethods.length > 0) {
          console.log('🏥 Recovered methods from database');
          setPaymentMethods(dbMethods);
          initializePaymentAmounts(dbMethods);
          await savePaymentMethodsToStorage(dbMethods);
          return;
        }

        // Last resort: use comprehensive auto-recovery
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



  // Load payment methods when component mounts
  useEffect(() => {
    console.log('💳 ValidationScreen useEffect triggered - sessionId:', sessionId, 'type:', typeof sessionId);
    if (sessionId) {
      console.log('💳 Calling loadPaymentMethods() with sessionId:', sessionId, 'as number');
      loadPaymentMethods();
    } else {
      console.warn('⚠️ SessionId is missing, cannot load payment methods');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]); // Only run when sessionId changes or on mount

  // 🚀 Refresh payment methods when screen comes into focus (after sync on ProductScreen)
  useFocusEffect(
    useCallback(() => {
      console.log('💳 ValidationScreen focused - refreshing payment methods...');
      // Force refresh payment methods from database (which should have fresh data from sync)
      loadPaymentMethods();
    }, [loadPaymentMethods])
  );

  // 🛡️ Periodic health check to ensure payment methods don't disappear
  useEffect(() => {
    const healthCheckInterval = setInterval(() => {
      // Only perform health check if we've had at least one successful load
      if (lastSuccessfulLoad > 0 && !loading && !processing) {
        performHealthCheck();
      }
    }, 30000); // Check every 30 seconds

    return () => clearInterval(healthCheckInterval);
  }, [lastSuccessfulLoad, loading, processing, performHealthCheck]);

  // 🛡️ Emergency recovery on payment methods becoming empty unexpectedly
  useEffect(() => {
    if (!loading && paymentMethods.length === 0 && lastSuccessfulLoad > 0) {
      console.log('🚨 Payment methods disappeared unexpectedly - triggering emergency recovery');
      performHealthCheck();
    }
  }, [paymentMethods.length, loading, lastSuccessfulLoad, performHealthCheck]);

  // Validate required data when component mounts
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

  // Backup health monitoring - check periodically if backup is needed
  useEffect(() => {
    if (paymentMethods.length === 0) return;

    const checkBackupHealth = async () => {
      try {
        // Check if methods are available and persistent storage is working
        const storedMethods = await loadPaymentMethodsFromStorage();
        const hasRecentBackup = backupStatus?.lastBackup && 
          (Date.now() - backupStatus.lastBackup) < 5 * 60 * 1000; // 5 minutes

        if (storedMethods.length > 0 && hasRecentBackup) {
          setBackupStatus(prev => ({ ...prev, isHealthy: true }));
        } else {
          // Perform auto-backup if needed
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

    // Initial check
    checkBackupHealth();

    // Periodic health check every 2 minutes
    const healthInterval = setInterval(checkBackupHealth, 2 * 60 * 1000);

    return () => clearInterval(healthInterval);
  }, [paymentMethods.length, backupStatus?.lastBackup]);

  const formatAmount = (value: string) => {
    // Check if the value starts with minus sign
    const isNegative = value.startsWith('-');

    // Remove any non-numeric characters except decimal point and minus sign
    let cleanValue = value.replace(/[^0-9.-]/g, '');

    // Handle negative sign - ensure it's only at the beginning
    if (isNegative && cleanValue.charAt(0) !== '-') {
      cleanValue = '-' + cleanValue;
    }

    // Remove minus sign for processing, add it back later if needed
    const absValue = cleanValue.replace('-', '');

    // If empty, return 0.00 or -0.00
    if (!absValue) { return isNegative ? '-0.00' : '0.00'; }

    // Handle decimal points
    const parts = absValue.split('.');
    if (parts.length > 1) {
      // Ensure only two decimal places
      cleanValue = parts[0] + '.' + parts[1].slice(0, 2);
    } else {
      cleanValue = absValue;
    }

    // If it's a valid number, format it with 2 decimal places
    const num = parseFloat(cleanValue);
    if (!isNaN(num)) {
      const formatted = num.toFixed(2);
      return isNegative ? '-' + formatted : formatted;
    }

    return isNegative ? '-' + cleanValue : cleanValue;
  };

  const handleAmountChange = (value: string, methodId: number) => {
    // Allow numbers, decimal point, and minus sign
    let cleanValue = value.replace(/[^0-9.-]/g, '');

    // Ensure minus sign is only at the beginning
    if (cleanValue.includes('-')) {
      const minusCount = cleanValue.split('-').length - 1;
      if (minusCount > 1 || (cleanValue.indexOf('-') > 0)) {
        cleanValue = cleanValue.charAt(0) === '-' ?
          '-' + cleanValue.slice(1).replace(/-/g, '') :
          cleanValue.replace(/-/g, '');
      }
    }

    // Prevent multiple decimal points
    const decimalPoints = cleanValue.match(/\./g)?.length || 0;
    if (decimalPoints > 1) { return; }

    // Find the cash method
    const cashMethod = paymentMethods.find(m => m.type.toLowerCase() === 'cash' || m.name.toLowerCase().includes('cash') || m.isCashCount);
    const cashMethodId = cashMethod?.odooId;

    setPaymentAmounts(prev => {
      // If editing the cash method, just update its value
      if (methodId === cashMethodId) {
        return {
          ...prev,
          [methodId]: cleanValue,
        };
      }
      // Editing a non-cash method: update its value and recalculate cash
      const newAmounts = {
        ...prev,
        [methodId]: cleanValue,
      };
      // Calculate sum of all non-cash methods
      let nonCashTotal = 0;
      Object.entries(newAmounts).forEach(([id, val]) => {
        const idNum = parseInt(id, 10);
        if (idNum !== cashMethodId) {
          nonCashTotal += parseFloat(val.replace(/[^0-9.-]/g, '') || '0');
        }
      });
      // Update cash method value
      if (cashMethodId) {
        let cashValue = (totalAmount - nonCashTotal).toFixed(2);
        // Prevent negative cash value
        if (parseFloat(cashValue) < 0) cashValue = '0.00';
        newAmounts[cashMethodId] = cashValue;
      }
      return newAmounts;
    });
  };

  const handleMethodSelect = (methodId: number) => {
    setSelectedMethod(methodId);

    // Find the cash method
    const cashMethod = paymentMethods.find(m => m.type.toLowerCase() === 'cash' || m.name.toLowerCase().includes('cash') || m.isCashCount);
    const cashMethodId = cashMethod?.odooId;

    // Set full amount to selected method and zero out other methods
    setPaymentAmounts(prev => {
      const newAmounts: { [key: number]: string } = {};
      
      // Set all methods to 0.00
      paymentMethods.forEach(method => {
        newAmounts[method.odooId] = '0.00';
      });
      
      // Set selected method to full amount
      newAmounts[methodId] = totalAmount.toFixed(2);
      
      return newAmounts;
    });

    // Scroll to the selected payment method
    setTimeout(() => {
      const methodIndex = paymentMethods.findIndex(method => method.odooId === methodId);
      if (methodIndex !== -1 && scrollViewRef.current) {
        const yOffset = 300 + (methodIndex * 70); // Approximate position
        scrollViewRef.current.scrollTo({ 
          y: yOffset, 
          animated: true 
        });
      }
    }, 100);
  };

  const handleInputFocus = (methodId: number) => {
    // When user focuses on input field, clear it for typing partial amounts
    setSelectedMethod(methodId);
    setPaymentAmounts(prev => ({
      ...prev,
      [methodId]: '',
    }));
  };

  const handleInputBlur = (methodId: number) => {
    // Format the value only when input loses focus
    setPaymentAmounts(prev => ({
      ...prev,
      [methodId]: formatAmount(prev[methodId] || '0'),
    }));
  };

  const getPaymentIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case 'cash':
        return <DollarSignIcon width={20} height={20} color="#4A5568" />;
      case 'bank':
        return <CreditCardIcon width={20} height={20} color="#4A5568" />;
      case 'pay_later':
        return <WalletIcon width={20} height={20} color="#4A5568" />;
      default:
        return <CreditCardIcon width={20} height={20} color="#4A5568" />;
    }
  };

  // 💳 Check if payment method is a cheque type
  const isChequePayment = (methodName: string) => {
    const lowerName = methodName.toLowerCase();
    return lowerName.includes('cheque') || lowerName.includes('check');
  };

  // 💳 Handle cheque image capture - directly open camera
  const handleChequeImageCapture = async (methodId: number) => {
    try {
      // Request camera permission on Android
      if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
          {
            title: 'Camera Permission',
            message: 'This app needs camera access to capture cheque images',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          }
        );
        
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          console.log('📷 Camera permission denied');
          Alert.alert('Permission Denied', 'Camera permission is required to capture cheque images');
          return;
        }
      }

      const options = {
        mediaType: 'photo' as const,
        quality: 0.8,
        maxWidth: 1024,
        maxHeight: 1024,
        includeBase64: true,
        saveToPhotos: false,
      };

      const result = await launchCamera(options);

      if (result.assets && result.assets[0]) {
        const base64Image = result.assets[0].base64;
        if (base64Image) {
          setChequeDetails(prev => ({
            ...prev,
            [methodId]: {
              ...prev[methodId],
              chequeNumber: prev[methodId]?.chequeNumber || '',
              chequeDate: prev[methodId]?.chequeDate || new Date(),
              chequeImage: base64Image,
            },
          }));
          Alert.alert('Success', 'Cheque image captured successfully');
        }
      } else if (result.didCancel) {
        console.log('📷 User cancelled camera');
      } else if (result.errorCode) {
        console.error('📷 Camera error:', result.errorMessage);
        Alert.alert('Error', 'Failed to capture cheque image: ' + result.errorMessage);
      }
    } catch (error) {
      console.error('❌ Error capturing cheque image:', error);
      Alert.alert('Error', 'Failed to open camera. Please check camera permissions.');
    }
  };

  // 💳 Handle cheque number change
  const handleChequeNumberChange = (methodId: number, value: string) => {
    setChequeDetails(prev => ({
      ...prev,
      [methodId]: {
        ...prev[methodId],
        chequeNumber: value,
        chequeDate: prev[methodId]?.chequeDate || new Date(),
        chequeImage: prev[methodId]?.chequeImage || null,
      },
    }));
  };

  // 💳 Handle cheque date change
  const handleChequeDateChange = (methodId: number, event: any, selectedDate?: Date) => {
    setShowDatePicker({ methodId: null, visible: false });
    
    if (selectedDate) {
      setChequeDetails(prev => ({
        ...prev,
        [methodId]: {
          ...prev[methodId],
          chequeNumber: prev[methodId]?.chequeNumber || '',
          chequeDate: selectedDate,
          chequeImage: prev[methodId]?.chequeImage || null,
        },
      }));
    }
  };

  const handleValidate = async () => {
    // 🛡️ PROTECTION LAYER 1: Prevent multiple clicks while processing
    if (processing) {
      console.warn('⚠️ Payment already being processed, ignoring duplicate request');
      Alert.alert('Please Wait', 'Payment is already being processed...');
      return;
    }

    // 🛡️ PROTECTION LAYER 2: 5-second transaction cooldown to prevent rapid order creation
    try {
      const lastOrderTime = await AsyncStorage.getItem('last_order_creation_time');
      if (lastOrderTime) {
        const timeSinceLastOrder = Date.now() - parseInt(lastOrderTime, 10);
        const cooldownPeriod = 5000; // 5 seconds
        
        if (timeSinceLastOrder < cooldownPeriod) {
          const remainingCooldown = Math.ceil((cooldownPeriod - timeSinceLastOrder) / 1000);
          console.warn(`⚠️ Cooldown active: ${remainingCooldown} seconds remaining`);
          Alert.alert(
            'Please Wait',
            `Please wait ${remainingCooldown} seconds before creating another order.`
          );
          return;
        }
      }
    } catch (error) {
      console.error('❌ Error checking cooldown:', error);
    }

    // Allow validation when remaining amount is 0 or very close to 0 (for floating point precision)
    const isPaymentComplete = Math.abs(remainingAmount) <= 0.01;

    if (isPaymentComplete) {
      // 💳 Validate cheque fields before confirming payment
      const chequeValidationErrors: string[] = [];
      
      for (const [methodIdStr, amount] of Object.entries(paymentAmounts)) {
        const methodId = parseInt(methodIdStr, 10);
        const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
        
        if (amountNum > 0) {
          const method = paymentMethods.find(pm => pm.odooId === methodId);
          if (method && isChequePayment(method.name)) {
            const chequeData = chequeDetails[methodId];
            
            if (!chequeData || !chequeData.chequeNumber || chequeData.chequeNumber.trim() === '') {
              chequeValidationErrors.push(`${method.name}: Cheque number is required`);
            }
            
            if (!chequeData || !chequeData.chequeDate) {
              chequeValidationErrors.push(`${method.name}: Cheque date is required`);
            }
          }
        }
      }
      
      // Show validation errors if any
      if (chequeValidationErrors.length > 0) {
        Alert.alert(
          'Cheque Details Required',
          'Please complete the following:\n\n' + chequeValidationErrors.join('\n'),
          [{ text: 'OK' }]
        );
        return;
      }
      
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
            onPress: () => {
              setProcessing(true); // 🆕 Set processing state when user confirms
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
      console.log('💳 Starting payment validation with inventory updates...');
      
      // 🛡️ PROTECTION LAYER 3: Set transaction cooldown timestamp
      await AsyncStorage.setItem('last_order_creation_time', Date.now().toString());
      console.log('🔒 Transaction cooldown timestamp set');

      // 💰 Log discount information being processed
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

      // Prepare payment data with journal IDs
      const paymentData: PaymentData[] = [];
      let creditAmount = 0;

      for (const [methodIdStr, amount] of Object.entries(paymentAmounts)) {
        const methodId = parseInt(methodIdStr, 10);
        const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');

        if (amountNum !== 0) {
          const method = paymentMethods.find(pm => pm.odooId === methodId);
          if (method) {
            // 🔧 FIX: Use proper rounding for payment amounts to prevent 0.02 errors
            const roundedAmount = parseFloat(amountNum.toFixed(2));
            
            const paymentEntry: PaymentData = {
              methodId: method.odooId,
              methodName: method.name,
              methodType: method.type,
              amount: roundedAmount,
              journalId: method.journalId,
            };

            // 💳 Add cheque details if this is a cheque payment
            if (isChequePayment(method.name) && chequeDetails[methodId]) {
              paymentEntry.chequeNumber = chequeDetails[methodId].chequeNumber;
              paymentEntry.chequeDate = chequeDetails[methodId].chequeDate.toISOString().split('T')[0];
              paymentEntry.chequeImage = chequeDetails[methodId].chequeImage || undefined;
              
              console.log('💳 Adding cheque payment details:', {
                methodId: method.odooId,
                methodName: method.name,
                chequeNumber: paymentEntry.chequeNumber,
                chequeDate: paymentEntry.chequeDate,
                hasImage: !!paymentEntry.chequeImage,
              });
            }
            
            paymentData.push(paymentEntry);

            // Track credit payments for outstanding calculation with proper rounding
            if (method.type.toLowerCase() === 'pay_later') {
              creditAmount += roundedAmount;
            }
          }
        }
      }
      
      // 🔧 FIX: Round the total credit amount to prevent cumulative rounding errors
      creditAmount = parseFloat(creditAmount.toFixed(2));

      // Allow validation without payment methods if total amount is 0
      if (paymentData.length === 0 && totalAmount > 0) {
        Alert.alert('Error', 'No payment methods selected');
        return;
      }

      console.log('💰 Credit amount to add to outstanding (with precision fix):', creditAmount);

      // 🆕 Step 1: Update inventory quantities (products and lots) - ONLY for positive quantities
      console.log('📦 Starting inventory updates...');
      console.log('🔍 IMMEDIATE DEBUG: Raw items array:', JSON.stringify(items, null, 2));

      // Prepare inventory items for product quantity updates - FILTER OUT negative quantities
      const inventoryItems = items
        .filter(item => item.quantity > 0) // Only process positive quantities
        .map(item => ({
          productId: item.id,
          quantity: item.quantity,
          lot_id: item.lot_id,
          lot_name: item.lot_name,
          has_lot: item.has_lot || false,
        }));

      console.log(`📦 Processing inventory updates for ${inventoryItems.length} items (filtered out ${items.length - inventoryItems.length} negative quantity items)`);

      // Log items being skipped
      const skippedItems = items.filter(item => item.quantity <= 0);
      if (skippedItems.length > 0) {
        console.log('⚠️ Skipping inventory updates for returned/damaged items:', skippedItems.map(item => ({
          name: item.name,
          quantity: item.quantity,
          reason: 'Negative quantity - likely returned for damage/expiration',
        })));
      }

      // Update product quantities only for positive quantities
      if (inventoryItems.length > 0) {
        await ProductUpdateService.updateInventoryBatch(inventoryItems);
      } else {
        console.log('📦 No positive quantity items to update in inventory');
      }

      // 🆕 Update lot quantities for items with lots - ONLY for positive quantities
      console.log('🔍 DEBUG: All items before lot filtering:', items.map(item => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        has_lot: item.has_lot,
        lot_id: item.lot_id,
        lot_name: item.lot_name,
        lot_qty_available: item.lot_qty_available,
      })));

      // Debug item structure to understand the data flow
      console.log('🔍 DEBUG: Detailed item structure analysis:');
      items.forEach((item, index) => {
        console.log(`🔍 Item ${index + 1}:`, {
          id: item.id,
          name: item.name,
          quantity: item.quantity,
          has_lot: item.has_lot,
          lot_id: item.lot_id,
          lot_id_type: typeof item.lot_id,
          lot_name: item.lot_name,
          lot_qty_available: item.lot_qty_available,
        });
      });

      // Debug database content before processing lot updates
      await ProductUpdateService.debugDatabaseContent();

      console.log('🔍 CRITICAL DEBUG: About to filter items for lot updates');
      console.log('🔍 Total items to check:', items.length);
      
      // Check each item individually for lot update eligibility
      items.forEach((item, index) => {
        const hasLot = item.has_lot;
        const hasLotId = !!item.lot_id;
        const hasPositiveQty = item.quantity > 0;
        const isEligible = hasLot && hasLotId && hasPositiveQty;
        
        console.log(`🔍 Item ${index + 1} eligibility check:`, {
          name: item.name,
          has_lot: hasLot,
          lot_id: item.lot_id,
          hasLotId: hasLotId,
          quantity: item.quantity,
          hasPositiveQty: hasPositiveQty,
          isEligibleForLotUpdate: isEligible
        });
      });

      const lotUpdates = items
        .filter(item => item.has_lot && item.lot_id && item.quantity > 0) // Filter out negative quantities
        .map(item => ({
          lotId: item.lot_id!,
          productId: item.id,
          quantity: item.quantity,
        }));

      console.log('🔍 DEBUG: Lot updates prepared:', lotUpdates);
      console.log('🔍 DEBUG: Lot updates count:', lotUpdates.length);

      if (lotUpdates.length > 0) {
        console.log('📦 Updating lot quantities for', lotUpdates.length, 'lots (positive quantities only)...');
        console.log('📦 Lot update details:', lotUpdates.map(update => ({
          lotId: update.lotId,
          productId: update.productId,
          quantity: update.quantity,
        })));
        
        try {
          await ProductUpdateService.updateLotQuantities(lotUpdates);
          console.log('✅ Lot quantity updates completed successfully');
        } catch (error) {
          console.error('❌ Error updating lot quantities:', error);
          // Don't throw error to prevent order creation failure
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

      // 🆕 Step 2: Update customer outstanding if there's credit payment
      if (customer && creditAmount > 0) {
        console.log('👤 Updating customer outstanding balance...');
        // Update WatermelonDB customer
        await ProductUpdateService.updateCustomerOutstanding(customer.id, creditAmount);
        // Update AsyncStorage customer
        await CustomerService.updateCustomerOutstanding(customer.id, creditAmount);
      }

      // Enhanced order data with lot information
      const orderData = {
        sessionId: sessionId,
        configId: register?.id || 1,
        userId: userId,
        cashierName: cashierName,
        // 🔄 Auto-detect refunded order ID from items if not provided in route params
        refundedOrderId: route.params?.refundedOrderId || 
          items.find(item => item.refunded_order_id)?.refunded_order_id || null,
        items: items.map(item => ({
          productId: item.id,
          id: item.id,
          name: item.name,
          quantity: item.quantity,
          price: item.price,
          lst_price: item.price,
          total: item.total,
          // 💰 CRITICAL FIX: Apply customer discount percentage to each line (order-level discount)
          discount: discountInfo?.discountPercentage || 0,
          // 💰 NEW: Include line-level discount percentage (from Disc% button)
          line_discount_percentage: item.lineDiscountPercentage || null,
          // 💰 Store original price before discount for receipt display
          original_price: item.originalPrice || item.price,
          lineDiscountPercentage: item.lineDiscountPercentage || 0,
          originalPrice: item.originalPrice || item.price,
          taxIds: '[]',
          lot_id: item.lot_id || null,
          lot_name: item.lot_name || null,
          lot_qty_available: item.lot_qty_available || null,
          has_lot: item.has_lot || false,
          tracking: item.tracking || 'none',
          pack_lot_ids: item.pack_lot_ids || [],
          // 🔄 Include refund reason for refund items
          refund_reason: item.refundReason || null,
          // 🔄 Include refunded order line tracking for proper Odoo refunds
          refunded_orderline_id: item.refunded_orderline_id || null,
          refunded_order_id: item.refunded_order_id || null,
        })),
        paymentDetails: paymentData,
        totalAmount: totalAmount,
        partnerId: customer?.id || null,
        note: customer ? `Customer: ${customer.name}${customer.address ? ', ' + customer.address : ''}` : 'Walk-in customer',
        // 💰 Add manual discount fields for pos_order_discount addon
        discount_type: manualDiscount?.type === 'percentage' ? 'percentage' : 'amount',
        discount_percentage: manualDiscount?.percentage || 0,
        discount_amount: manualDiscount?.amount || 0,
        subtotal_before_discount: subtotalBeforeDiscounts || totalAmount,
      };

      // � LOG REFUND ORDER DETECTION
      if (orderData.refundedOrderId) {
        console.log(`\n🔄🔄🔄 REFUND ORDER DETECTED 🔄🔄🔄`);
        console.log(`📋 Refunded Order ID: ${orderData.refundedOrderId}`);
        const refundItems = items.filter(item => item.refunded_orderline_id);
        console.log(`📋 Refund Items Count: ${refundItems.length}`);
        refundItems.forEach(item => {
          console.log(`  - ${item.name}: refunded_orderline_id=${item.refunded_orderline_id}, qty=${item.quantity}, reason=${item.refundReason}`);
        });
      }

      // �💰💰💰 LOG DISCOUNT SUMMARY BEFORE SAVING 💰💰💰
      console.log(`\n💰💰💰 VALIDATION SCREEN DISCOUNT SUMMARY 💰💰💰`);
      console.log(`📊 Order-level Manual Discount:`, manualDiscount || 'None');
      console.log(`📊 Customer Discount:`, discountInfo || 'None');
      
      const itemsWithLineDiscount = items.filter(item => item.lineDiscountPercentage && item.lineDiscountPercentage > 0);
      console.log(`📋 Total Items: ${items.length}`);
      console.log(`🎯 Items with Line Discount: ${itemsWithLineDiscount.length}`);
      
      if (itemsWithLineDiscount.length > 0) {
        console.log(`\n📝 Line Discount Details:`);
        itemsWithLineDiscount.forEach((item, idx) => {
          console.log(`  ${idx + 1}. ${item.name}`);
          console.log(`     - Qty: ${item.quantity}, Original Price: LKR ${(item.originalPrice || item.price).toFixed(2)}`);
          console.log(`     - Discount: ${item.lineDiscountPercentage}%`);
          console.log(`     - Final Price: LKR ${item.price.toFixed(2)}`);
          console.log(`     - Total: LKR ${item.total.toFixed(2)}`);
        });
      }
      console.log(`💰💰💰 END VALIDATION DISCOUNT SUMMARY 💰💰💰\n`);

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

          // 💰 Discount information
          discountInfo: discountInfo ? {
            customerId: discountInfo.customerId,
            discountPercentage: discountInfo.discountPercentage,
            discountAmount: discountInfo.discountAmount,
            appliedRuleId: discountInfo.appliedRuleId,
          } : null,

          // 💰 Sample line discount values
          sampleLineDiscounts: orderData.items.slice(0, 3).map(item => ({
            productName: item.name,
            discount: item.discount,
            quantity: item.quantity,
            price: item.price,
          })),

          // Inventory update summary
          inventoryUpdates: {
            totalItems: items.length,
            positiveQuantityItems: items.filter(item => item.quantity > 0).length,
            negativeQuantityItems: items.filter(item => item.quantity <= 0).length,
            lotUpdates: items.filter(item => item.has_lot && item.lot_id && item.quantity > 0).length,
            skippedReturns: items.filter(item => item.quantity <= 0).map(item => `${item.name} (${item.quantity})`),
          },

          // Customer info with updated outstanding
          customer: customer ? {
            id: customer.id,
            name: customer.name,
            address: customer.address,
            total_due: customer.total_due,
            credit: customer.credit,
            creditAdded: creditAmount,
            newTotalDue: getCustomerOutstanding(customer) + creditAmount,
          } : null,
        });      // Create the order in WatermelonDB with lot information
      const order = await PosOrderService.createOrder(orderData);

      if (order) {
        console.log('✅ Order created successfully with inventory and customer updates:', {
          id: order.id,
          posReference: order.posReference,
          needsSync: order.needsSync,
          isSynced: order.isSynced,
          dateOrder: order.dateOrder,
        });

        // Clear the order from Redux after successful creation
        dispatch(clearOrder());
        console.log('🧹 Order cleared from Redux state');

        // Clear saved data from AsyncStorage
        try {
          await AsyncStorage.removeItem('orderLineData');
          await AsyncStorage.removeItem('currentOrderItems');
          await AsyncStorage.removeItem('pendingChanges');
          console.log('🧹 Cleared saved order data from AsyncStorage');
        } catch (error) {
          console.error('❌ Error clearing saved data:', error);
        }

        // Navigate to ReceiptScreen with updated customer data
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
            // 💰 Add discount information to receipt
            discountInfo: discountInfo || null,
            orderTotals: orderTotals || null,
            // 💰 Add manual discount (total bill discount) to receipt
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
              total_due: getCustomerOutstanding(customer), // 🆕 Original outstanding balance
            } : null,
          },
          register,
          sessionId,
        });

      } else {
        setProcessing(false); // 🆕 Reset processing state on error
        Alert.alert('Error', 'Failed to create order in database');
      }

    } catch (error) {
      console.error('❌ Error processing payment and creating order:', error);
      setProcessing(false); // 🆕 Reset processing state on error
      Alert.alert('Error', 'Failed to process payment and save order. Please try again.');
    }
  };

  const renderPaymentMethod = (method: PaymentMethod) => {
    const methodId = method.odooId;
    const amount = paymentAmounts[methodId] || '0.00';
    const isSelected = selectedMethod === methodId;
    const isCheque = isChequePayment(method.name);
    const amountNum = parseFloat(amount.replace(/[^0-9.-]/g, '') || '0');
    const showChequeFields = isCheque && amountNum > 0;

    return (
      <View key={methodId} style={styles.methodContainer}>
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
            onFocus={() => handleInputFocus(methodId)}
            onBlur={() => handleInputBlur(methodId)}
            selectTextOnFocus
            placeholder="0.00 (- for refund)"
          />
        </TouchableOpacity>

        {/* 💳 Cheque Details Section */}
        {showChequeFields && (
          <View style={styles.chequeDetailsContainer}>
            <Text style={styles.chequeDetailsTitle}>Cheque Details</Text>
            
            {/* Cheque Number */}
            <View style={styles.chequeField}>
              <Text style={styles.chequeFieldLabel}>Cheque Number *</Text>
              <TextInput
                style={styles.chequeInput}
                value={chequeDetails[methodId]?.chequeNumber || ''}
                onChangeText={(value) => handleChequeNumberChange(methodId, value)}
                placeholder="Enter cheque number"
                placeholderTextColor="#A0AEC0"
              />
            </View>

            {/* Cheque Date */}
            <View style={styles.chequeField}>
              <Text style={styles.chequeFieldLabel}>Cheque Date *</Text>
              {DateTimePicker ? (
                <TouchableOpacity
                  style={styles.datePickerButton}
                  onPress={() => setShowDatePicker({ methodId, visible: true })}
                >
                  <CalendarIcon width={16} height={16} color="#4A5568" />
                  <Text style={styles.datePickerText}>
                    {chequeDetails[methodId]?.chequeDate
                      ? chequeDetails[methodId].chequeDate.toLocaleDateString()
                      : 'Select date'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TextInput
                  style={styles.chequeInput}
                  value={chequeDetails[methodId]?.chequeDate?.toISOString().split('T')[0] || ''}
                  onChangeText={(value) => {
                    const date = new Date(value);
                    if (!isNaN(date.getTime())) {
                      handleChequeDateChange(methodId, null, date);
                    }
                  }}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor="#A0AEC0"
                />
              )}
            </View>

            {/* Cheque Image */}
            <View style={styles.chequeField}>
              <Text style={styles.chequeFieldLabel}>Cheque Image (Optional)</Text>
              <TouchableOpacity
                style={styles.imagePickerButton}
                onPress={() => handleChequeImageCapture(methodId)}
              >
                <CameraIcon width={16} height={16} color="#4A5568" />
                <Text style={styles.imagePickerText}>
                  {chequeDetails[methodId]?.chequeImage
                    ? '✓ Image captured'
                    : 'Capture cheque image'}
                </Text>
              </TouchableOpacity>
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
      <StatusBar hidden={true} />
      {/* Header with Back Button */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <ArrowLeftIcon width={24} height={24} color="#2D3748" />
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
        {/* Order Summary Section */}
        <View style={styles.totalSection}>
          {/* Show discount information if available */}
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

        {/* 🆕 Customer Info Section */}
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

            {/* Outstanding Balance Display - Always show */}
            <View style={styles.outstandingContainer}>
              <Text style={styles.outstandingLabel}>Outstanding Balance:</Text>
              <Text style={[
                styles.customerOutstanding,
                getCustomerOutstanding(customer) > 0 ? styles.outstandingPositive : styles.outstandingZero,
              ]}>
                LKR {getCustomerOutstanding(customer).toFixed(2)}
              </Text>
            </View>

            {/* Additional warning for customers with outstanding */}
            {getCustomerOutstanding(customer) > 0 && (
              <View style={styles.outstandingWarning}>
                <Text style={styles.outstandingWarningText}>
                  ⚠️ Customer has pending payments of LKR {getCustomerOutstanding(customer).toFixed(2)}
                </Text>
              </View>
            )}

            {/* Success message for customers with no outstanding */}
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

        {/* Payment Methods Section */}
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

        {/* Payment Summary */}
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

        {/* Date Picker Modal */}
        {DateTimePicker && showDatePicker.visible && showDatePicker.methodId !== null && (
          <DateTimePicker
            value={chequeDetails[showDatePicker.methodId]?.chequeDate || new Date()}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={(event, selectedDate) => handleChequeDateChange(showDatePicker.methodId!, event, selectedDate)}
          />
        )}

        {/* Validate Button */}
        <TouchableOpacity
          style={[
            styles.validateButton,
            processing && styles.validateButtonProcessing,
            (Math.abs(remainingAmount) > 0.01 || processing) && !processing && styles.validateButtonDisabled,
          ]}
          onPress={handleValidate}
          disabled={Math.abs(remainingAmount) > 0.01 || processing}
        >
          {processing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <CheckCircleIcon width={20} height={20} color="#fff" />
          )}
          <Text style={styles.validateButtonText}>
            {processing ? 
              'Processing Payment...' :
              Math.abs(remainingAmount) > 0.01 ?
                `Remaining: LKR ${remainingAmount.toFixed(2)}` :
                'Validate Payment'
            }
          </Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#fff',
  },
  backButton: {
    padding: 8,
    borderRadius: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2D3748',
  },
  headerSpacer: {
    width: 40, // Same width as back button to center the title
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 120, // Extra padding for keyboard and button
    flexGrow: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 16,
    color: '#4A5568',
  },
  totalSection: {
    backgroundColor: '#F0F4F8',
    padding: 16,
    borderRadius: 8,
    marginBottom: 24,
  },
  label: {
    fontSize: 16,
    color: '#4A5568',
    marginBottom: 4,
  },
  totalAmount: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#2D3748',
    marginBottom: 12,
  },
  remainingAmount: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2D3748',
  },
  remainingAmountError: {
    color: '#E53E3E',
  },
  methodsSection: {
    backgroundColor: '#fff',
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2D3748',
    marginBottom: 16,
  },
  methodRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#F7FAFC',
    marginBottom: 1,
    borderRadius: 4,
  },
  selectedMethodRow: {
    backgroundColor: '#EBF8FF',
    borderLeftWidth: 4,
    borderLeftColor: '#4A90E2',
  },
  methodLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  methodLabel: {
    fontSize: 16,
    color: '#4A5568',
    marginLeft: 8,
    flex: 1,
  },
  cashBadge: {
    backgroundColor: '#48BB78',
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    marginLeft: 8,
  },
  chequeBadge: {
    backgroundColor: '#4A90E2',
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    marginLeft: 8,
  },
  methodContainer: {
    marginBottom: 8,
  },
  chequeDetailsContainer: {
    backgroundColor: '#F7FAFC',
    padding: 12,
    marginTop: 4,
    borderRadius: 6,
    borderLeftWidth: 3,
    borderLeftColor: '#4A90E2',
  },
  chequeDetailsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2D3748',
    marginBottom: 12,
  },
  chequeField: {
    marginBottom: 12,
  },
  chequeFieldLabel: {
    fontSize: 13,
    color: '#4A5568',
    marginBottom: 6,
    fontWeight: '500',
  },
  chequeInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    padding: 10,
    fontSize: 14,
    color: '#2D3748',
  },
  datePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    padding: 10,
  },
  datePickerText: {
    fontSize: 14,
    color: '#2D3748',
    marginLeft: 8,
  },
  imagePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    padding: 10,
    justifyContent: 'center',
  },
  imagePickerText: {
    fontSize: 14,
    color: '#2D3748',
    marginLeft: 8,
  },
  amountInput: {
    fontSize: 16,
    color: '#48BB78',
    fontWeight: '500',
    textAlign: 'right',
    minWidth: 100,
    padding: 8,
    backgroundColor: '#fff',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  noMethodsContainer: {
    padding: 20,
    alignItems: 'center',
  },
  noMethodsText: {
    fontSize: 16,
    color: '#A0AEC0',
    marginBottom: 12,
  },
  retryButton: {
    backgroundColor: '#4A90E2',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 4,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  summarySection: {
    backgroundColor: '#F9F9F9',
    padding: 16,
    borderRadius: 8,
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
    color: '#4A5568',
  },
  summaryAmount: {
    fontSize: 14,
    color: '#2D3748',
    fontWeight: '500',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 8,
  },
  summaryTotalLabel: {
    fontSize: 16,
    color: '#2D3748',
    fontWeight: '600',
  },
  summaryTotalAmount: {
    fontSize: 16,
    color: '#48BB78',
    fontWeight: 'bold',
  },
  summaryAmountNegative: {
    color: '#E53E3E',
  },
  validateButton: {
    backgroundColor: '#4A90E2',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 8,
  },
  validateButtonDisabled: {
    backgroundColor: '#A0AEC0',
  },
  validateButtonProcessing: {
    backgroundColor: '#805AD5', // Purple color for processing state
  },
  validateButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  customerSection: {
    backgroundColor: '#E8F5E8',
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#48BB78',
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
    borderRadius: 6,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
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
    color: '#D69E2E', // Orange/yellow for positive outstanding
    backgroundColor: '#FFF5B7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  outstandingZero: {
    color: '#48BB78', // Green for zero outstanding
    backgroundColor: '#E8F5E8',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  outstandingWarning: {
    backgroundColor: '#FFF5B7',
    padding: 12,
    borderRadius: 6,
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
    backgroundColor: '#E8F5E8',
    padding: 8,
    borderRadius: 4,
    marginTop: 8,
    alignItems: 'center',
  },
  outstandingSuccessText: {
    fontSize: 12,
    color: '#2D5F2D',
    fontWeight: '500',
  },
  walkInSection: {
    backgroundColor: '#F0F4F8',
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
    alignItems: 'center',
  },
  walkInText: {
    fontSize: 16,
    color: '#4A5568',
    fontWeight: '500',
  },

  // Discount-related styles
  subtotalAmount: {
    fontSize: 24,
    fontWeight: '600',
    color: '#4A5568',
    marginBottom: 12,
  },
  discountSummary: {
    backgroundColor: '#fff3cd',
    borderRadius: 8,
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
    backgroundColor: '#d4edda',
    padding: 8,
    borderRadius: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#c3e6cb',
  },
  savingsText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#155724',
  },

  // Backup status styles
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
    borderRadius: 4,
  },
  statusHealthy: {
    color: '#155724',
    backgroundColor: '#d4edda',
  },
  statusWarning: {
    color: '#856404',
    backgroundColor: '#fff3cd',
  },

  // ...rest of existing styles...
});

export default ValidationScreen;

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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useDispatch } from 'react-redux';
import { PosOrderService } from '../services/PosOrderService';
import { ProductUpdateService } from '../services/ProductUpdateService';
import { PaymentMethodService } from '../services/PaymentMethodService';
import CustomerService from '../services/CustomerService';
import DirectPaymentService, { POSDueOrder } from '../services/DirectPaymentService';
import PaymentMethod from '../database/models/PaymentMethod';
import {
  DollarSignIcon,
  CreditCardIcon,
  WalletIcon,
  CheckCircleIcon,
  ArrowLeftIcon,
  UserIcon,
} from '../components/common/SvgIcons';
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

interface PaymentData {
  methodId: number;
  methodName: string;
  methodType: string;
  amount: number;
  journalId: number;
}

const ValidationScreen: React.FC<ValidationScreenProps> = ({ route, navigation }) => {
  const dispatch = useDispatch();
  const insets = useSafeAreaInsets();
  
  const [paymentMethods, setPaymentMethods] = useState<any[]>([]);
  const [paymentAmounts, setPaymentAmounts] = useState<{ [key: number]: string }>({});
  const [selectedMethod, setSelectedMethod] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [lastSuccessfulLoad, setLastSuccessfulLoad] = useState<number>(0);
  const [backupStatus, setBackupStatus] = useState<{ isHealthy: boolean; lastBackup?: number } | null>(null);
  const inputRefs = useRef<{ [key: number]: TextInput | null }>({});
  const scrollViewRef = useRef<ScrollView>(null);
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
            { text: 'Setup Offline', onPress: async () => {
              try {
                console.log('🏪 Setting up offline billing from ValidationScreen...');
                const offlineSetup = await PaymentMethodService.ensureOfflineBillingReadiness();
                console.log(`✅ Offline setup complete: ${offlineSetup.paymentMethods.length} methods available`);
                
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
          initializePaymentAmounts(displayMethods);
          return;
        }

        console.log('💾 Trying database fallback...');
        const fallbackMethods = await PaymentMethodService.getActivePaymentMethods(sessionId);
        if (fallbackMethods.length > 0) {
          console.log('💳 Using fallback methods from database:', fallbackMethods.length);
          setPaymentMethods(fallbackMethods);
          setBackupStatus({ isHealthy: false });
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
            Alert.alert('Restart Required', 'Please close and restart the app to resolve this issue.');
          }}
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
              setProcessing(true); 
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
            paymentData.push({
              methodId: method.odooId,
              methodName: method.name,
              methodType: method.type,
              amount: amountNum,
              journalId: method.journalId,
            });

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
      console.log('🔍 IMMEDIATE DEBUG: Raw items array:', JSON.stringify(items, null, 2));

      const inventoryItems = items
        .filter(item => item.quantity > 0)
        .map(item => ({
          productId: item.id,
          quantity: item.quantity,
          lot_id: item.lot_id,
          lot_name: item.lot_name,
          has_lot: item.has_lot || false,
        }));

      console.log(`📦 Processing inventory updates for ${inventoryItems.length} items (filtered out ${items.length - inventoryItems.length} negative quantity items)`);

      const skippedItems = items.filter(item => item.quantity <= 0);
      if (skippedItems.length > 0) {
        console.log('⚠️ Skipping inventory updates for returned/damaged items:', skippedItems.map(item => ({
          name: item.name,
          quantity: item.quantity,
          reason: 'Negative quantity - likely returned for damage/expiration',
        })));
      }


      if (inventoryItems.length > 0) {
        await ProductUpdateService.updateInventoryBatch(inventoryItems);
      } else {
        console.log('📦 No positive quantity items to update in inventory');
      }

      console.log('🔍 DEBUG: All items before lot filtering:', items.map(item => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        has_lot: item.has_lot,
        lot_id: item.lot_id,
        lot_name: item.lot_name,
        lot_qty_available: item.lot_qty_available,
      })));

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

      await ProductUpdateService.debugDatabaseContent();

      console.log('🔍 CRITICAL DEBUG: About to filter items for lot updates');
      console.log('🔍 Total items to check:', items.length);
      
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

      const orderData = {
        sessionId: sessionId,
        configId: register?.id || 1,
        userId: 1,
        cashierName: cashierName,
        items: items.map(item => ({
          productId: item.id,
          id: item.id,
          name: item.name,
          quantity: item.quantity,
          price: item.price,
          lst_price: item.price,
          total: item.total,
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
        setProcessing(false);
        Alert.alert('Error', 'Failed to create order in database');
      }

    } catch (error) {
      console.error('❌ Error processing payment and creating order:', error);
      setProcessing(false);
      Alert.alert('Error', 'Failed to process payment and save order. Please try again.');
    }
  };

  const renderPaymentMethod = (method: PaymentMethod) => {
    const methodId = method.odooId;
    const amount = paymentAmounts[methodId] || '0.00';
    const isSelected = selectedMethod === methodId;

    return (
      <TouchableOpacity
        key={methodId}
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
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <ArrowLeftIcon width={24} height={24} color="#2F2F2F" />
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
    borderBottomColor: '#E3DCE1',
    backgroundColor: '#fff',
  },
  backButton: {
    padding: 8,
    borderRadius: 14,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#2F2F2F',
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#FAF9FB',
    marginBottom: 1,
    borderRadius: 16,
  },
  selectedMethodRow: {
    backgroundColor: '#F3EEF2',
    borderLeftWidth: 4,
    borderLeftColor: '#875A7B',
  },
  methodLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  methodLabel: {
    fontSize: 16,
    color: '#6B7280',
    marginLeft: 8,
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
    fontSize: 16,
    color: '#4F9D69',
    fontWeight: '500',
    textAlign: 'right',
    minWidth: 100,
    padding: 8,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E3DCE1',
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
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  summarySection: {
    backgroundColor: '#FAF9FB',
    padding: 16,
    borderRadius: 14,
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

});

export default ValidationScreen;



import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
  BackHandler,
  SafeAreaView,
  Platform,
  StatusBar,
} from 'react-native';
import { useDispatch } from 'react-redux';
import { clearOrder } from '../store/orderSlice';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../App';
import {
  CheckCircleIcon,
  PrintIcon,
  MailIcon,
  ShoppingCartIcon,
  ReceiptIcon,
  LoaderIcon,
  SyncIcon,
  AlertCircleIcon,
  WifiOffIcon,
} from '../components/common/SvgIcons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PosOrderService } from '../services/PosOrderService';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import { OdooSyncService } from '../services/SyncService';
import NetInfo from '@react-native-community/netinfo';
import { captureRef } from 'react-native-view-shot';
import RNPrint from 'react-native-print';
import { CompanyService } from '../services/CompanyService';
import CustomerService from '../services/CustomerService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import { useUserProfile } from '../hooks/useUserProfile';
import { EmployeeProfile } from '../services/EmployeeService';
import { formatSriLankanDateTime } from '../utils/dateUtils';
import bluetoothPrinterService, { BluetoothPrinter, PrinterStatus } from '../services/BluetoothPrinterService';

type Props = StackScreenProps<RootStackParamList, 'Receipt'>;

interface OrderDetails {
  order: Order | null;
  orderLines: OrderLine[];
  paymentLines: PaymentLine[];
}

// 🔧 Updated type definition to use string for dateOrder
type RouteOrderDetails = {
  orderId: string;
  posReference: string;
  dateOrder: string; // 🔧 Changed from Date to string
  cashierName: string;
  totalAmount: number;
  partnerId?: string | number | null;
  note?: string | null;
  // 💰 Add discount information
  discountInfo?: {
    customerId: number;
    discountPercentage: number;
    discountAmount: number;
    appliedRuleId: number;
  } | null;
  orderTotals?: {
    subtotal: number;
    total: number;
  } | null;
  // 💰 Add manual discount (total bill discount)
  manualDiscount?: {
    type: 'percentage' | 'amount';
    percentage: number;
    amount: number;
  } | null;
  items: Array<{
    id: number;
    name: string;
    quantity: number;
    price: number;
    total: number;
    lot_id?: number | null;
    lot_name?: string | null;
    has_lot?: boolean;
    isFreeItem?: boolean; // Add flag to track free items
    pack_lot_ids?: Array<{
      lot_id: number;
      lot_name: string;
      quantity: number;
    }>;
  }>;
  paymentDetails: Array<{
    methodId: number;
    methodName: string;
    methodType: string;
    amount: number;
    journalId: number;
  }>;
  customer?: {
    id: number;
    name: string;
    address: string;
    total_due: number;
  } | null;
};

const ReceiptScreen: React.FC<Props> = ({ route, navigation }) => {
  // Normalize route params to expected RouteOrderDetails shape if needed
  function normalizeOrderDetails(raw: any): RouteOrderDetails {
    if ('posReference' in raw && 'dateOrder' in raw && 'totalAmount' in raw && 'paymentDetails' in raw) {
      return raw as RouteOrderDetails;
    }
    // Fallback for legacy/alternate shape
    return {
      orderId: raw.orderId,
      posReference: raw.orderId || 'N/A',
      dateOrder: raw.timestamp || new Date().toISOString(),
      cashierName: raw.cashierName || 'Unknown',
      totalAmount: raw.total || 0,
      partnerId: undefined,
      note: undefined,
      items: (raw.items || []).map((item: any) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        price: item.price,
        total: item.total,
        lot_id: undefined,
        lot_name: undefined,
        has_lot: false,
        pack_lot_ids: [],
      })),
      paymentDetails: raw.paymentAmount !== undefined ? [{
        methodId: 1,
        methodName: 'Cash',
        methodType: 'cash',
        amount: raw.paymentAmount,
        journalId: 1,
      }] : [],
      customer: undefined,
    };
  }

  const { orderDetails: rawOrderDetails, register, sessionId } = route.params as any;
  const orderDetails: RouteOrderDetails = normalizeOrderDetails(rawOrderDetails);
  const [email, setEmail] = useState('');
  const [printing, setPrinting] = useState(false);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dbOrderDetails, setDbOrderDetails] = useState<OrderDetails>({
    order: null,
    orderLines: [],
    paymentLines: [],
  });
  const [autoSyncStatus, setAutoSyncStatus] = useState<{
    isChecking: boolean;
    isSyncing: boolean;
    syncResult: {
      success: number;
      failed: number;
      errors: string[];
    } | null;
  }>({
    isChecking: false,
    isSyncing: false,
    syncResult: null,
  });
  const [companyData, setCompanyData] = useState<{
    name: string;
    address: string[];
    phone: string | null;
    email: string | null;
    website: string | null;
    vat: string | null;
    logo: string | null;
    currencySymbol: string;
  } | null>(null);
  const [offlineCustomers, setOfflineCustomers] = useState<any[]>([]);
  const [loadingOfflineCustomers, setLoadingOfflineCustomers] = useState(false);
  const [cashierPhone, setCashierPhone] = useState<string | null>(null);
  
  // 🖨️ Bluetooth Printer States
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [availablePrinters, setAvailablePrinters] = useState<BluetoothPrinter[]>([]);
  const [printerStatus, setPrinterStatus] = useState<PrinterStatus>({ isConnected: false });
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const [connectingPrinter, setConnectingPrinter] = useState(false);
  const [bluetoothPrinting, setBluetoothPrinting] = useState(false);
  
  // Add user profile hook to get employee data
  const { employee, company, companyLogo, loading: profileLoading } = useUserProfile();

  const dispatch = useDispatch();

  // Get safe area insets for proper padding
  const insets = useSafeAreaInsets();

  // 🖨️ Load printer status on mount
  useEffect(() => {
    loadPrinterStatus();
  }, []);

  // 🖨️ Load printer status
  const loadPrinterStatus = async () => {
    try {
      const status = await bluetoothPrinterService.getPrinterStatus();
      setPrinterStatus(status);
      
      // Try to auto-connect if not connected
      if (!status.isConnected) {
        await bluetoothPrinterService.autoConnect();
        const newStatus = await bluetoothPrinterService.getPrinterStatus();
        setPrinterStatus(newStatus);
      }
    } catch (error) {
      console.error('❌ Error loading printer status:', error);
    }
  };

  // 🖨️ Scan for Bluetooth printers
  const handleScanPrinters = async () => {
    setScanningPrinters(true);
    try {
      const printers = await bluetoothPrinterService.scanDevices();
      setAvailablePrinters(printers);
      
      if (printers.length === 0) {
        Alert.alert(
          'No Devices Found',
          'No paired Bluetooth devices found.\n\nPlease:\n• Pair your printer in Bluetooth settings\n• Turn on your printer\n• Try scanning again'
        );
      }
    } catch (error) {
      console.error('❌ Error scanning printers:', error);
    } finally {
      setScanningPrinters(false);
    }
  };

  // 🖨️ Connect to a printer
  const handleConnectPrinter = async (printer: BluetoothPrinter) => {
    setConnectingPrinter(true);
    try {
      const success = await bluetoothPrinterService.connectPrinter(printer);
      if (success) {
        const status = await bluetoothPrinterService.getPrinterStatus();
        setPrinterStatus(status);
        setShowPrinterModal(false);
        Alert.alert('Connected', `Successfully connected to ${printer.name}`);
      }
    } catch (error) {
      console.error('❌ Error connecting to printer:', error);
    } finally {
      setConnectingPrinter(false);
    }
  };

  // 🖨️ Disconnect printer
  const handleDisconnectPrinter = async () => {
    try {
      await bluetoothPrinterService.disconnectPrinter();
      const status = await bluetoothPrinterService.getPrinterStatus();
      setPrinterStatus(status);
      Alert.alert('Disconnected', 'Printer disconnected successfully');
    } catch (error) {
      console.error('❌ Error disconnecting printer:', error);
    }
  };

  // 🖨️ Test print
  const handleTestPrint = async () => {
    try {
      await bluetoothPrinterService.testPrint();
      Alert.alert('Test Print', 'Test page sent to printer');
    } catch (error) {
      console.error('❌ Test print error:', error);
    }
  };

  // 🖨️ Print via Bluetooth
  const handleBluetoothPrint = async () => {
    setBluetoothPrinting(true);
    try {
      const status = await bluetoothPrinterService.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert(
          'Printer Not Connected',
          'Please connect to a Bluetooth printer first.\n\nTap "Printer Settings" to connect.'
        );
        setBluetoothPrinting(false);
        setShowPrinterModal(true);
        return;
      }

      console.log('🖨️ Printing to Bluetooth printer...');

      // Calculate outstanding amounts
      const todayOutstanding = displayData?.payments
        ?.filter(payment => payment.methodType === 'pay_later' || payment.methodType === 'credit')
        .reduce((sum, payment) => sum + payment.amount, 0) || 0;
      
      const previousOutstanding = dbOrderDetails?.order?.dayOutstanding || 0;

      console.log('🖨️ Outstanding details for Bluetooth print:', {
        todayOutstanding,
        previousOutstanding,
        totalOutstanding: todayOutstanding + previousOutstanding,
        willShowOutstanding: todayOutstanding > 0,
        payments: displayData?.payments?.map(p => ({ name: p.methodName, type: p.methodType, amount: p.amount })),
      });

      // Prepare receipt data matching new template format
      const receiptData = {
        companyName: companyData?.name || 'Company Name',
        companyAddress: companyData?.address?.join(', '),
        companyPhone: companyData?.phone || undefined,
        companyEmail: companyData?.email || undefined,
        companyWebsite: companyData?.website || undefined,
        orderNumber: displayData?.posReference || 'N/A',
        orderDate: displayData?.dateOrder ? formatSriLankanDateTime(displayData.dateOrder) : 'N/A',
        cashierName: displayData?.cashierName || 'Unknown',
        cashierPhone: getSalesRepContact() || undefined,
        customerName: displayData?.customerName || undefined,
        previousOutstanding: todayOutstanding > 0 ? previousOutstanding : undefined,
        todayOutstanding: todayOutstanding > 0 ? todayOutstanding : undefined,
        items: (displayData?.items || []).map(item => {
          // Calculate price before discount if discount exists
          const hasDiscount = (item as any).discount && (item as any).discount > 0;
          const priceBeforeDiscount = hasDiscount 
            ? item.price / (1 - (item as any).discount / 100)
            : item.price;
          
          return {
            name: item.name,
            quantity: item.quantity,
            price: item.price,
            priceBeforeDiscount: hasDiscount ? priceBeforeDiscount : undefined,
            discount: hasDiscount ? (item as any).discount : undefined,
            total: item.total,
            isFreeItem: item.isFreeItem,
            lot_name: item.lot_name || undefined,
          };
        }),
        subtotal: displayData?.subtotal || 0,
        customerDiscount: displayData?.customerDiscount,
        customerDiscountPercentage: displayData?.customerDiscountPercentage,
        billDiscount: displayData?.manualDiscount,
        billDiscountPercentage: displayData?.manualDiscountPercentage,
        total: displayData?.amountTotal || 0,
        payments: displayData?.payments?.map(payment => ({
          methodName: payment.methodName,
          amount: payment.amount,
          methodType: payment.methodType,
        })),
      };

      const success = await bluetoothPrinterService.printReceipt(receiptData);
      
      if (success) {
        Alert.alert('Print Successful', 'Receipt printed successfully');
      }
    } catch (error) {
      console.error('❌ Bluetooth print error:', error);
      Alert.alert('Print Error', 'Failed to print via Bluetooth. Please try again.');
    } finally {
      setBluetoothPrinting(false);
    }
  };

  // Helper function to get sales rep contact number
  const getSalesRepContact = (): string | null => {
    // First try cashierPhone from backend
    if (cashierPhone) {
      console.log('📱 Using fetched cashier phone:', cashierPhone);
      return cashierPhone;
    }
    
    // Fallback to employee profile
    if (!employee) {
      console.log('📞 No employee data available for phone');
      return null;
    }
    
    console.log('📞 Employee data:', {
      name: employee.name,
      mobile_phone: employee.mobile_phone,
      work_phone: employee.work_phone,
    });
    
    // Prefer mobile phone, then work phone
    if (employee.mobile_phone) {
      console.log('📱 Using mobile phone:', employee.mobile_phone);
      return employee.mobile_phone;
    }
    if (employee.work_phone) {
      console.log('☎️ Using work phone:', employee.work_phone);
      return employee.work_phone;
    }
    
    console.log('⚠️ No phone number found in employee data');
    return null;
  };

  // Helper function to get sales rep name (fallback to cashier name)
  const getSalesRepName = (): string => {
    if (employee?.name) return employee.name;
    return displayData?.cashierName || 'Unknown';
  };

  // Load complete order details from WatermelonDB
  const loadOrderFromDatabase = useCallback(async () => {
    try {
      setLoading(true);

      if (orderDetails?.orderId) {
        console.log('📋 Loading order details from WatermelonDB:', orderDetails.orderId);

        const orderWithDetails = await PosOrderService.getOrderWithDetails(orderDetails.orderId);

        console.log('📊 Order details loaded:', {
          order: orderWithDetails.order ? {
            id: orderWithDetails.order.id,
            posReference: orderWithDetails.order.posReference,
            partnerId: orderWithDetails.order.partnerId,
            needsSync: orderWithDetails.order.needsSync,
            isSynced: orderWithDetails.order.isSynced,
          } : null,
          orderLinesCount: orderWithDetails.orderLines.length,
          paymentLinesCount: orderWithDetails.paymentLines.length,
        });

        setDbOrderDetails(orderWithDetails);
      } else {
        console.log('⚠️ No orderId provided, using route params');
        setDbOrderDetails({
          order: null,
          orderLines: [],
          paymentLines: [],
        });
      }
    } catch (error) {
      console.error('❌ Error loading order from database:', error);
    } finally {
      setLoading(false);
    }
  }, [orderDetails?.orderId]);

  useEffect(() => {
    loadOrderFromDatabase();
  }, [loadOrderFromDatabase]);

  // Fetch cashier phone number from backend
  useEffect(() => {
    const fetchCashierPhone = async () => {
      try {
        // Get user ID from AsyncStorage
        const userIdStr = await AsyncStorage.getItem('user_id');
        if (!userIdStr) {
          console.log('⚠️ No user ID found in AsyncStorage');
          return;
        }

        const userId = parseInt(userIdStr);
        console.log('📞 Fetching phone for user ID:', userId);

        // Get session info
        const serverAddress = await AsyncStorage.getItem('lastServerAddress');
        const session_id = await AsyncStorage.getItem('session_id');

        if (!serverAddress || !session_id) {
          console.log('⚠️ No server address or session ID');
          return;
        }

        const userPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'res.users',
            method: 'read',
            args: [userId],
            kwargs: {
              fields: ['phone', 'mobile'],
            },
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.users/read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(userPayload),
          credentials: 'include',
        });

        const data = await response.json();
        if (!data.error && data.result && data.result[0]) {
          const phone = data.result[0].mobile || data.result[0].phone;
          if (phone) {
            console.log('✅ Fetched cashier phone:', phone);
            setCashierPhone(phone);
          } else {
            console.log('⚠️ No phone found in user data');
          }
        } else {
          console.log('⚠️ Error fetching user phone:', data.error);
        }
      } catch (error) {
        console.error('❌ Error fetching cashier phone:', error);
      }
    };

    fetchCashierPhone();
  }, []);

  // Load offline customers from AsyncStorage
  useEffect(() => {
    loadOfflineCustomers();
  }, []);

  const loadOfflineCustomers = async () => {
    try {
      setLoadingOfflineCustomers(true);
      console.log('📋 Loading offline customers from AsyncStorage...');

      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (pendingCustomersJson) {
        const pendingCustomers = JSON.parse(pendingCustomersJson);
        setOfflineCustomers(pendingCustomers);
        console.log('✅ Loaded offline customers:', {
          count: pendingCustomers.length,
          customers: pendingCustomers.map((c: any) => ({
            tempId: c.tempId,
            name: c.name,
            status: c.status,
            createdAt: c.createdAt,
          })),
        });
      } else {
        console.log('📭 No offline customers found in AsyncStorage');
        setOfflineCustomers([]);
      }
    } catch (error) {
      console.error('❌ Error loading offline customers:', error);
      setOfflineCustomers([]);
    } finally {
      setLoadingOfflineCustomers(false);
    }
  };

  // Load company data
  useEffect(() => {
    const loadCompanyData = async () => {
      try {
        // Always use CompanyService for reliable logo data (same as ReprintReceiptScreen)
        const companyFromService = await CompanyService.getCompanyForReceipt();
        
        // If we have company logo from user profile hook, use it as backup
        if (companyFromService && !companyFromService.logo && companyLogo) {
          companyFromService.logo = companyLogo;
        }
        
        setCompanyData(companyFromService);
        
        console.log('🏢 Company data loaded for receipt:', {
          name: companyFromService?.name,
          hasLogo: !!companyFromService?.logo,
          logoLength: companyFromService?.logo?.length,
        });
        
      } catch (error) {
        console.error('❌ Error loading company data:', error);
        // Use fallback company data with user profile hook data if available
        const fallbackCompanyData = {
          name: company?.name || 'Your Company Name',
          address: company?.street ? [company.street] : ['Your Company Address'],
          phone: company?.phone || null,
          email: company?.email || null,
          website: company?.website || null,
          vat: company?.vat || null,
          logo: companyLogo || null,
          currencySymbol: company?.currency_symbol || 'LKR',
        };
        
        setCompanyData(fallbackCompanyData);
        
        console.log('🏢 Using fallback company data:', {
          name: fallbackCompanyData.name,
          hasLogo: !!fallbackCompanyData.logo,
          logoLength: fallbackCompanyData.logo?.length,
        });
      }
    };
    loadCompanyData();
  }, [company, companyLogo]);

  // Get display data (prefer database, fallback to route params)
  const getDisplayData = () => {
    if (dbOrderDetails.order) {
      // Calculate subtotal from order lines
      const calculatedSubtotal = dbOrderDetails.orderLines.reduce((sum, line) => sum + line.priceSubtotal, 0);
      
      // Determine discount type and amounts
      const hasDiscount = dbOrderDetails.order.discountAmount > 0;
      const isCustomerDiscount = dbOrderDetails.order.discountType === 'customer_based';
      const isManualDiscount = dbOrderDetails.order.discountType === 'percentage' || dbOrderDetails.order.discountType === 'amount';
      
      return {
        posReference: dbOrderDetails.order.posReference,
        // 🔧 Convert Date object to ISO string for consistent formatting
        dateOrder: dbOrderDetails.order.dateOrder instanceof Date 
          ? dbOrderDetails.order.dateOrder.toISOString()
          : dbOrderDetails.order.dateOrder,
        cashierName: dbOrderDetails.order.cashierName,
        amountTotal: dbOrderDetails.order.amountTotal,
        amountPaid: dbOrderDetails.order.amountPaid,
        amountTax: dbOrderDetails.order.amountTax,
        partnerId: dbOrderDetails.order.partnerId,
        note: dbOrderDetails.order.note,
        needsSync: dbOrderDetails.order.needsSync,
        isSynced: dbOrderDetails.order.isSynced,
        odooId: dbOrderDetails.order.odooId,
        // Add customer name from route params
        customerName: orderDetails?.customer?.name || null,
        // Add subtotal and discount information
        subtotal: dbOrderDetails.order.subtotalBeforeDiscount || calculatedSubtotal,
        customerDiscount: isCustomerDiscount ? dbOrderDetails.order.discountAmount : 0,
        customerDiscountPercentage: isCustomerDiscount ? dbOrderDetails.order.discountPercentage : 0,
        manualDiscount: isManualDiscount ? dbOrderDetails.order.discountAmount : 0,
        manualDiscountPercentage: isManualDiscount ? dbOrderDetails.order.discountPercentage : 0,
        items: dbOrderDetails.orderLines.map(line => ({
          name: line.productName,
          quantity: line.qty,
          price: line.priceUnit,
          total: line.priceSubtotal,
          discount: line.discount,
          // 🆕 Include lot information in display
          lot_id: line.lotId,
          lot_name: line.lotName,
          has_lot: line.hasLot,
          pack_lot_ids: line.packLotIds ? JSON.parse(line.packLotIds) : [],
          // 🆕 Free items are identified by zero price
          isFreeItem: line.priceUnit === 0,
        })),
        payments: dbOrderDetails.paymentLines.map(payment => ({
          methodName: payment.paymentMethodName,
          methodType: payment.paymentMethodType,
          amount: payment.amount,
          journalId: payment.journalId,
        })),
      };
    } else {
      // Fallback to route params
      const calculatedSubtotal = (orderDetails?.items || []).reduce((sum, item) => sum + item.total, 0);
      const customerDiscount = orderDetails?.discountInfo?.discountAmount || 0;
      const billDiscount = orderDetails?.manualDiscount?.amount || 0;
      
      return {
        posReference: orderDetails?.posReference || orderDetails?.orderId || 'N/A',
        // 🔧 Ensure date is always a string (orderDetails.dateOrder is already typed as string)
        dateOrder: orderDetails?.dateOrder || new Date().toISOString(),
        cashierName: orderDetails?.cashierName || 'Unknown',
        amountTotal: orderDetails?.totalAmount || 0,
        amountPaid: orderDetails?.totalAmount || 0,
        amountTax: 0,
        partnerId: orderDetails?.partnerId || null,
        note: orderDetails?.note || null,
        needsSync: true,
        isSynced: false,
        odooId: null,
        // Add customer name
        customerName: orderDetails?.customer?.name || null,
        // Add discount and subtotal info
        subtotal: calculatedSubtotal,
        customerDiscount: customerDiscount,
        customerDiscountPercentage: orderDetails?.discountInfo?.discountPercentage || 0,
        manualDiscount: billDiscount,
        manualDiscountPercentage: orderDetails?.manualDiscount?.percentage || 0,
        items: orderDetails?.items || [],
        payments: orderDetails?.paymentDetails || [],
      };
    }
  };

  const displayData = getDisplayData();

  // Add debug logging for customer data and employee profile
  useEffect(() => {
    console.log('📄 ReceiptScreen - Customer data received:', orderDetails?.customer);
    if (orderDetails?.customer) {
      console.log('📄 ReceiptScreen - Customer details:', {
        id: orderDetails.customer.id,
        name: orderDetails.customer.name,
        address: orderDetails.customer.address,
        total_due: orderDetails.customer.total_due,
        total_dueType: typeof orderDetails.customer.total_due,
      });
    }
    
    // Debug employee profile loading
    console.log('👤 ReceiptScreen - Employee profile:', {
      hasEmployee: !!employee,
      employeeName: employee?.name,
      mobilePhone: employee?.mobile_phone,
      workPhone: employee?.work_phone,
      profileLoading,
    });
    
    // Debug date display
    console.log('📅 ReceiptScreen - Date display:', {
      dateOrder: displayData?.dateOrder,
      dateOrderType: typeof displayData?.dateOrder,
      formatted: displayData?.dateOrder ? formatSriLankanDateTime(displayData.dateOrder) : 'N/A',
    });
  }, [orderDetails?.customer, employee, profileLoading, displayData?.dateOrder]);

  // Debug payment methods to check for credit payments
  useEffect(() => {
    if (displayData?.payments) {
      console.log('💳 ReceiptScreen - Payment methods received:', displayData.payments);
      
      // Check for both 'pay_later' and 'credit' method types
      const creditPayments = displayData.payments.filter(payment =>
        payment.methodType === 'pay_later' || payment.methodType === 'credit'
      );
      const creditAmount = creditPayments.reduce((sum, payment) => sum + payment.amount, 0);

      console.log('💰 ReceiptScreen - Credit payments found:', creditPayments);
      console.log('💰 ReceiptScreen - Today outstanding amount:', creditAmount);
      console.log('💰 ReceiptScreen - Payment method types in order:',
        displayData.payments.map(p => `${p.methodName}: ${p.methodType}`));
      
      if (orderDetails?.customer) {
        const previousOutstanding = orderDetails.customer.total_due || 0;
        const totalOutstanding = previousOutstanding + creditAmount;
        console.log('💰 ReceiptScreen - Outstanding calculation:', {
          previousOutstanding,
          todayOutstanding: creditAmount,
          totalOutstanding,
        });
      }
    }
  }, [displayData?.payments, orderDetails?.customer]);

  // Validate required data
  useEffect(() => {
    if (!orderDetails && !dbOrderDetails.order) {
      Alert.alert(
        'Error',
        'No order data found',
        [
          {
            text: 'OK',
            onPress: () => navigation.replace('Dashboard'),
          },
        ]
      );
      return;
    }

    if (!register || !sessionId) {
      Alert.alert(
        'Error',
        'Missing register or session information',
        [
          {
            text: 'OK',
            onPress: () => navigation.replace('Dashboard'),
          },
        ]
      );
      return;
    }
  }, [orderDetails, dbOrderDetails, register, sessionId, navigation]);

  // 🆕 Generate HTML receipt content
  const generateReceiptHTML = () => {
    // Format date BEFORE using it in template strings
    let formattedDate = 'Date not available';
    try {
      console.log('📅 Date formatting - displayData.dateOrder:', displayData?.dateOrder, 'Type:', typeof displayData?.dateOrder);
      if (displayData?.dateOrder) {
        formattedDate = formatSriLankanDateTime(displayData.dateOrder);
        console.log('✅ Date formatted successfully:', formattedDate);
      } else {
        console.warn('⚠️ No dateOrder in displayData');
      }
    } catch (error) {
      console.error('❌ Error formatting date:', error);
      console.error('❌ Date value was:', displayData?.dateOrder);
      formattedDate = 'Date error';
    }
    
    // Debug logo data
    console.log('🖨️ Generating receipt HTML with company data:', {
      hasCompanyData: !!companyData,
      companyName: companyData?.name,
      hasLogo: !!companyData?.logo,
      logoLength: companyData?.logo?.length,
      logoPrefix: companyData?.logo?.substring(0, 50),
    });
    
    const items = displayData.items.map(item => {
      const hasDiscount = (item as any).discount && (item as any).discount > 0;
      const priceBeforeDiscount = hasDiscount ? item.price / (1 - (item as any).discount / 100) : item.price;
      
      return `
      <div style="margin-bottom: 12px;">
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <span style="font-weight: 500; flex: 1;">${item.name}${item.isFreeItem ? ' (free)' : ''}</span>
          <span style="font-weight: bold;">LKR ${item.total.toFixed(2)}</span>
        </div>
        <div style="font-size: 12px; color: #666; font-style: italic;">
          ${hasDiscount 
            ? `${item.quantity.toFixed(2)} Units × LKR ${priceBeforeDiscount.toFixed(2)} -${(item as any).discount.toFixed(1)}% => LKR ${item.price.toFixed(2)}`
            : `${item.quantity.toFixed(2)} Units × LKR ${item.price.toFixed(2)} / Units`
          }
        </div>
      </div>
      `;
    }).join('');

    const payments = displayData.payments.map(payment => `
      <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
        <span>${payment.methodName}</span>
        <span style="font-weight: 500;">LKR ${payment.amount.toFixed(2)}</span>
      </div>
    `).join('');

    // Calculate outstanding amounts
    const todayOutstandingAmount = displayData.payments
      .filter(payment => payment.methodType === 'pay_later' || payment.methodType === 'credit')
      .reduce((sum, payment) => sum + payment.amount, 0);
    
    const previousOutstandingAmount = dbOrderDetails.order?.dayOutstanding || orderDetails?.customer?.total_due || 0;
    const totalOutstandingAmount = todayOutstandingAmount + previousOutstandingAmount;

    // Show outstanding section if there's any credit payment
    const customerOutstanding = todayOutstandingAmount > 0 ? `
      <div style="border-top: 1px solid #ddd; margin: 16px 0; padding-top: 12px;">
        <div style="font-weight: bold; margin-bottom: 8px;">Outstanding Details</div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <span>Today Outstanding</span>
          <span style="font-weight: 500;">LKR ${todayOutstandingAmount.toFixed(2)}</span>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <span>Previous Outstanding</span>
          <span style="font-weight: 500;">LKR ${previousOutstandingAmount.toFixed(2)}</span>
        </div>
        <div style="border-top: 1px solid #ddd; margin: 8px 20px; padding-top: 4px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-weight: bold;">Total Outstanding</span>
            <span style="font-weight: bold;">LKR ${totalOutstandingAmount.toFixed(2)}</span>
          </div>
        </div>
      </div>
    ` : '';

    return `
      <html>
        <head>
          <title>Receipt ${displayData.posReference}</title>
          <style>
            body { 
              font-family: Arial, sans-serif;
              max-width: 280px;
              margin: 0 auto;
              padding: 16px;
              font-size: 12px;
              line-height: 1.3;
            }
            .receipt-header {
              text-align: center;
              margin-bottom: 12px;
            }
            .company-logo {
              width: 50px;
              height: 50px;
              margin: 0 auto 4px auto;
              border-radius: 4px;
              object-fit: contain;
            }
            .company-name {
              font-size: 16px;
              font-weight: bold;
              margin-bottom: 4px;
            }
            .address-line {
              font-size: 10px;
              color: #666;
              margin-bottom: 0;
              line-height: 1.2;
            }
            .company-details {
              font-size: 10px;
              color: #666;
              margin-bottom: 1px;
            }
            .divider {
              border-top: 1px solid #ddd;
              margin: 12px 0;
            }
            .info-row {
              display: flex;
              justify-content: space-between;
              margin-bottom: 4px;
            }
            .order-details {
              text-align: center;
              margin: 16px 0;
            }
            .order-ref {
              font-size: 16px;
              font-weight: bold;
              margin-bottom: 4px;
            }
            .order-date {
              font-size: 14px;
              color: #666;
            }
            .total-section {
              margin: 16px 0;
            }
            .total-row {
              display: flex;
              justify-content: space-between;
              align-items: center;
              font-size: 18px;
              font-weight: bold;
            }
            .total-label {
              font-size: 18px;
              font-weight: bold;
            }
            .total-amount {
              font-size: 18px;
              font-weight: bold;
            }
            .double-divider {
              border-top: 1px solid #ddd;
              margin: 16px 0 2px 0;
            }
            .payment-section {
              margin: 16px 0;
            }
            .payment-title {
              font-weight: bold;
              margin-bottom: 8px;
            }
            .footer {
              text-align: center;
              margin-top: 20px;
            }
            .footer-text {
              font-size: 11px;
              color: #666;
              margin-bottom: 2px;
            }
            .thank-you {
              text-align: center;
              font-size: 16px;
              font-weight: bold;
              margin: 16px 0;
            }
            .center-divider {
              text-align: center;
              margin-top: 30px;
            }
            .sub-divider {
              display: inline-block;
              width: 30%;
              border-top: 1px solid #ddd;
            }
            .discount-row {
              display: flex;
              justify-content: space-between;
              align-items: center;
              padding: 4px 8px;
              margin-bottom: 8px;
            }
            .discount-label {
              color: #856404;
              font-weight: 500;
              font-size: 12px;
            }
            .discount-amount {
              color: #856404;
              font-weight: bold;
              font-size: 12px;
            }
            .savings-highlight {
              text-align: center;
              padding: 4px 8px;
              border-radius: 4px;
              margin-bottom: 8px;
            }
            .savings-text {
              color: #155724;
              font-weight: bold;
              font-size: 11px;
            }
            .subtotal-row {
              display: flex;
              justify-content: space-between;
              margin-bottom: 4px;
              font-size: 14px;
              color: #666;
            }
          </style>
        </head>
        <body>
          <!-- Company Header -->
          <div class="receipt-header">
            ${companyData?.logo ? `<img src="data:image/png;base64,${companyData.logo}" class="company-logo" alt="Company Logo" />` : ''}
            <div class="company-name">${companyData?.name || 'Malindu Dairy (Pvt) Ltd'}</div>
            ${companyData?.address && companyData.address.length > 0 
              ? companyData.address.filter(line => line && line.trim()).map(line => `<div class="address-line">${line.trim()}</div>`).join('')
              : ''}
            ${companyData?.phone ? `<div class="company-details">Tel: ${companyData.phone}</div>` : '<div class="company-details">Tel: 071 107 3600</div>'}
            ${companyData?.email ? `<div class="company-details" style="margin-bottom: 6px;">${companyData.email}</div>` : '<div class="company-details" style="margin-bottom: 6px;">info@malindudairy.com</div>'}
            ${companyData?.website ? `<div class="company-details">${companyData.website}</div>` : '<div class="company-details">http://www.malindudairy.com</div>'}
          </div>

            <div class="divider"></div>

            <!-- Sales Officer and Customer -->
            <div class="info-row">
              <span style="font-weight: 500;">Sales officer</span>
              <span>${getSalesRepName()}</span>
            </div>
            ${getSalesRepContact() ? `
            <div class="info-row">
              <span style="font-weight: 500;">Sales rep contact</span>
              <span>${getSalesRepContact()}</span>
            </div>
            ` : ''}
            <div class="info-row">
              <span style="font-weight: 500;">Customer</span>
              <span>${displayData?.customerName || 'Walk-in Customer'}</span>
            </div>
            
          <div class="divider"></div>

          <!-- Order Details -->
          <div class="order-details">
            <div class="order-ref">${displayData?.posReference || 'N/A'}</div>
            <div class="order-date">
              ${formattedDate}
            </div>
          </div>

          <div class="divider"></div>

          <!-- Items -->
          <div style="margin: 16px 0;">
            ${items}
          </div>

          <div class="divider"></div>

          <!-- Total Section with Discount Details -->
          <div class="total-section">
            ${displayData.customerDiscount > 0 || displayData.manualDiscount > 0 ? `
              <!-- Subtotal -->
              <div style="display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 14px;">
                <span>Subtotal</span>
                <span>LKR ${displayData.subtotal.toFixed(2)}</span>
              </div>
            ` : ''}
            
            ${displayData.customerDiscount > 0 ? `
              <!-- Customer Discount -->
              <div style="display: flex; justify-content: space-between; margin-bottom: 8px; padding: 4px 8px; border-left: 3px solid #000;">
                <span style="color: #000; font-weight: 500;">Customer Discount (${displayData.customerDiscountPercentage.toFixed(1)}%)</span>
                <span style="color: #000; font-weight: bold;">-LKR ${displayData.customerDiscount.toFixed(2)}</span>
              </div>
            ` : ''}
            
            ${displayData.manualDiscount > 0 ? `
              <!-- Bill Discount -->
              <div style="display: flex; justify-content: space-between; margin-bottom: 8px; padding: 4px 8px; border-left: 3px solid #2196f3;">
                <span style="color: #000; font-weight: 500;">Bill Discount (${displayData.manualDiscountPercentage.toFixed(1)}%)</span>
                <span style="color: #000; font-weight: bold;">-LKR ${displayData.manualDiscount.toFixed(2)}</span>
              </div>
            ` : ''}
            
            ${displayData.customerDiscount > 0 || displayData.manualDiscount > 0 ? `
              <!-- Total Savings -->
              <div style="text-align: center; padding: 4px 8px; border-radius: 4px; margin-bottom: 8px;">
                <span style="color: #000; font-weight: bold; font-size: 12px;">You Saved: LKR ${(displayData.customerDiscount + displayData.manualDiscount).toFixed(2)}</span>
              </div>
            ` : ''}
            
            <!-- Final Total -->
            <div class="total-row">
              <span class="total-label">TOTAL</span>
              <span class="total-amount">LKR ${displayData.amountTotal.toFixed(2)}</span>
            </div>
          </div>

          <div class="double-divider"></div>
          <div style="border-top: 1px solid #ddd; margin-top: 2px;"></div>

          <!-- Payments -->
          <div class="payment-section">
            <div class="payment-title">Paid With</div>
            ${payments}
          </div>

          <!-- Customer Outstanding -->
          ${customerOutstanding}

          <div class="divider"></div>
          <div class="thank-you">Thank You!</div>
          <!-- Footer -->
          <div class="footer">
            <div class="footer-text">Software Solutions by Cygnusone</div>
            <div class="footer-text">www.cygnusonesl.com | 0755105531</div>
          </div>

          <div class="center-divider">
            <div class="sub-divider"></div>
          </div>
        </body>
      </html>
    `;
  };

  // 🆕 Simple HTML-based print function
  const handlePrintReceipt = async () => {
    setPrinting(true);
    try {
      console.log('🖨️ Starting HTML-based print...');

      const htmlContent = generateReceiptHTML();

      await RNPrint.print({
        html: htmlContent,
        isLandscape: false,
        jobName: `Receipt_${displayData.posReference}`,
      });

      console.log('✅ Print dialog opened successfully');

    } catch (error) {
      console.error('❌ Error during print process:', error);
      Alert.alert('Print Error', 'Failed to print receipt. Please try again.');
    } finally {
      setPrinting(false);
    }
  };

  // 🆕 Simple preview function
  const handlePrintPreview = async () => {
    try {
      console.log('👀 Generating print preview...');

      const htmlContent = generateReceiptHTML();

      await RNPrint.print({
        html: htmlContent,
        isLandscape: false,
        jobName: `Receipt_${displayData.posReference}_Preview`,
      });

      console.log('✅ Preview generated successfully');

    } catch (error) {
      console.error('❌ Error generating preview:', error);
      Alert.alert('Preview Error', 'Failed to generate print preview. Please try again.');
    }
  };

  // 🆕 Simple PDF save function
  const handleSaveAsPDF = async () => {
    try {
      console.log('💾 Saving receipt as PDF...');

      const htmlContent = generateReceiptHTML();

      await RNPrint.print({
        html: htmlContent,
        isLandscape: false,
        jobName: `Receipt_${displayData.posReference}_PDF`,
      });

      console.log('✅ PDF save dialog opened');

    } catch (error) {
      console.error('❌ Error saving PDF:', error);
      Alert.alert('Save Error', 'Failed to save receipt as PDF. Please try again.');
    }
  };

  // 🆕 Simple email function
  const handleSendEmail = async () => {
    if (!email || !email.trim()) {
      Alert.alert('Email Required', 'Please enter an email address to send the receipt.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      Alert.alert('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    setSending(true);
    try {
      console.log('📧 Starting email send process...');

      // Format date BEFORE using it in email template
      let formattedDate = 'Date not available';
      try {
        if (displayData?.dateOrder) {
          formattedDate = formatSriLankanDateTime(displayData.dateOrder);
        }
      } catch (error) {
        console.error('❌ Error formatting date for email:', error);
        formattedDate = 'Date error';
      }

      const receiptHTML = generateReceiptHTML();

      const emailHTML = `
        <html>
          <head>
            <title>Receipt ${displayData.posReference}</title>
            <style>
              body { 
                margin: 0; 
                padding: 20px; 
                font-family: Arial, sans-serif;
                background-color: #f8f9fa;
              }
              .container {
                max-width: 600px;
                margin: 0 auto;
                background-color: white;
                border-radius: 8px;
                box-shadow: 0 4px 8px rgba(0,0,0,0.1);
                overflow: hidden;
              }
              .header {
                background-color: #875A7B;
                color: white;
                text-align: center;
                padding: 20px;
              }
              .content {
                padding: 20px;
              }
              .footer {
                background-color: #f8f9fa;
                padding: 15px;
                text-align: center;
                font-size: 12px;
                color: #666;
              }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h2>Receipt from ${companyData?.name || 'Malindu Dairy (Pvt) Ltd'}</h2>
                <p>${displayData.posReference}</p>
              </div>
              <div class="content">
                <p>Thank you for your purchase!</p>
                <p><strong>Order Date:</strong> ${formattedDate}</p>
                <p><strong>Sales Officer:</strong> ${getSalesRepName()}</p>
                ${getSalesRepContact() ? `<p><strong>Sales Rep Contact:</strong> ${getSalesRepContact()}</p>` : ''}
                <p><strong>Customer:</strong> ${orderDetails?.customer ? orderDetails.customer.name : 'Walk-in Customer'}</p>
                
                ${orderDetails?.discountInfo && orderDetails.discountInfo.discountAmount > 0 ? `
                <div style="padding: 15px; border-radius: 6px; margin: 15px 0; border-left: 4px solid #000;">
                  <p style="margin: 0 0 8px 0; color: #000; font-weight: bold;">🎉 Discount Applied!</p>
                  <p style="margin: 0; color: #000;"><strong>Subtotal:</strong> LKR ${(displayData.amountTotal + orderDetails.discountInfo.discountAmount + (orderDetails?.manualDiscount?.amount || 0)).toFixed(2)}</p>
                  <p style="margin: 0; color: #000;"><strong>Customer Discount (${orderDetails.discountInfo.discountPercentage.toFixed(1)}%):</strong> -LKR ${orderDetails.discountInfo.discountAmount.toFixed(2)}</p>
                  ${orderDetails?.manualDiscount && orderDetails.manualDiscount.amount > 0 ? `
                    <p style="margin: 0; color: #000;"><strong>Bill Discount (${orderDetails.manualDiscount.percentage.toFixed(1)}%):</strong> -LKR ${orderDetails.manualDiscount.amount.toFixed(2)}</p>
                  ` : ''}
                  <p style="margin: 8px 0 0 0; color: #000; font-weight: bold;">You Saved: LKR ${(orderDetails.discountInfo.discountAmount + (orderDetails?.manualDiscount?.amount || 0)).toFixed(2)}</p>
                </div>
                ` : orderDetails?.manualDiscount && orderDetails.manualDiscount.amount > 0 ? `
                <div style="padding: 15px; border-radius: 6px; margin: 15px 0; border-left: 4px solid #2196f3;">
                  <p style="margin: 0 0 8px 0; color: #000; font-weight: bold;">💰 Bill Discount Applied!</p>
                  <p style="margin: 0; color: #000;"><strong>Subtotal:</strong> LKR ${(displayData.amountTotal + orderDetails.manualDiscount.amount).toFixed(2)}</p>
                  <p style="margin: 0; color: #000;"><strong>Bill Discount (${orderDetails.manualDiscount.percentage.toFixed(1)}%):</strong> -LKR ${orderDetails.manualDiscount.amount.toFixed(2)}</p>
                  <p style="margin: 8px 0 0 0; color: #000; font-weight: bold;">You Saved: LKR ${orderDetails.manualDiscount.amount.toFixed(2)}</p>
                </div>
                ` : ''}
                
                <p><strong>Total Amount:</strong> LKR ${displayData.amountTotal.toFixed(2)}</p>
                
                <div style="border: 1px solid #ddd; border-radius: 4px; padding: 20px; margin: 20px 0; background-color: #fafafa;">
                  ${receiptHTML}
                </div>
              </div>
              <div class="footer">
                <p>${companyData?.name || 'Malindu Dairy (Pvt) Ltd'}</p>
                <p>${companyData?.phone ? `Tel: ${companyData.phone}` : 'Tel: +94 601 102 5000'} | ${companyData?.email || 'info@malindudairy.com'}</p>
                <p>Software Solutions by Cygnusone | www.cygnusonesl.com</p>
              </div>
            </div>
          </body>
        </html>
      `;

      await RNPrint.print({
        html: emailHTML,
        isLandscape: false,
        jobName: `Receipt_${displayData.posReference}_Email`,
      });

      console.log('✅ Email composition opened');

      Alert.alert(
        'Email Ready',
        'Receipt has been prepared for sharing. Please select your email app to send.',
        [{ text: 'OK' }]
      );

    } catch (error) {
      console.error('❌ Error sending email:', error);
      Alert.alert('Email Error', 'Failed to prepare receipt for email. Please try again.');
    } finally {
      setSending(false);
    }
  };

  // Auto-sync when receipt screen loads
  useEffect(() => {
    performAutoSync();
  }, []);

  const performAutoSync = async () => {
    try {
      setAutoSyncStatus(prev => ({ ...prev, isChecking: true }));

      console.log('🔍 Receipt screen loaded - checking for orders to sync...');

      // Check manual offline mode first
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();
        
        if (networkService.getManualOfflineMode()) {
          console.log('🔧 Manual offline mode active - skipping ReceiptScreen auto-sync');
          setAutoSyncStatus(prev => ({
            ...prev,
            isChecking: false,
            syncResult: { success: 0, failed: 0, errors: [] },
          }));
          return;
        }
      } catch (error) {
        console.error('❌ Error checking manual offline mode:', error);
      }

      // Check if there are orders to sync
      const syncStatus = await OdooSyncService.getSyncStatus();

      if (syncStatus.orders.unsyncedOrders === 0) {
        console.log('✅ No orders to sync');
        setAutoSyncStatus(prev => ({
          ...prev,
          isChecking: false,
          syncResult: { success: 0, failed: 0, errors: [] },
        }));
        return;
      }

      // Check internet connection
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        console.log('❌ No internet connection - skipping auto sync');
        Alert.alert(
          'No Internet Connection',
          'Cannot sync orders without internet connection',
          [{ text: 'OK' }]
        );
        setAutoSyncStatus(prev => ({
          ...prev,
          isChecking: false,
          syncResult: { success: 0, failed: 0, errors: ['No internet connection'] },
        }));
        return;
      }

      // 🆕 Check if we have the necessary session info for sync
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const sessionId = await AsyncStorage.getItem('session_id');
      const username = await AsyncStorage.getItem('username');

      console.log('🔐 Session info check:', {
        hasServerAddress: !!serverAddress,
        hasSessionId: !!sessionId,
        hasUsername: !!username,
        serverAddress: serverAddress?.substring(0, 20) + '...',
      });

      if (!serverAddress || !sessionId) {
        console.log('❌ Missing session information - cannot sync');
        Alert.alert(
          'Session Error',
          'Missing server or session information. Please login again.',
          [{ text: 'OK' }]
        );
        setAutoSyncStatus(prev => ({
          ...prev,
          isChecking: false,
          syncResult: { success: 0, failed: 0, errors: ['Missing session information'] },
        }));
        return;
      }

      // Perform auto sync
      console.log(`🔄 Auto-syncing ${syncStatus.orders.unsyncedOrders} orders...`);
      setAutoSyncStatus(prev => ({ ...prev, isChecking: false, isSyncing: true }));

      const syncResult = await OdooSyncService.syncUnsyncedOrders();

      console.log('🏁 Auto-sync completed:', syncResult);

      setAutoSyncStatus(prev => ({
        ...prev,
        isSyncing: false,
        syncResult: syncResult,
      }));

      // Show sync result notification
      if (syncResult.success > 0) {
        console.log(`✅ Auto-sync successful: ${syncResult.success} orders synced`);
      }

      if (syncResult.failed > 0) {
        console.warn(`⚠️ Auto-sync had failures: ${syncResult.failed} orders failed`);
        console.log('Sync errors:', syncResult.errors);
        
        // 🔍 Check if errors are session-related
        const hasSessionErrors = syncResult.errors.some(error => 
          error.includes('No open session') || 
          error.includes('session available')
        );
        
        const hasMaxRetryErrors = syncResult.errors.some(error =>
          error.includes('Max retry attempts')
        );
        
        // 🆕 Show sync failure notification with better formatting and actionable advice
        const errorMessages = syncResult.errors.slice(0, 3).map((error, index) => {
          // Extract order reference from error if present
          const orderMatch = error.match(/Order ([A-Z0-9-]+):/);
          if (orderMatch) {
            return `${orderMatch[1]}: ${error.split(':').slice(1).join(':').trim()}`;
          }
          return error;
        });
        
        // Build error message with helpful advice
        let errorAdvice = '';
        if (hasSessionErrors) {
          errorAdvice = '\n\n💡 Solution: Open a new POS session in Odoo to sync these orders.';
        } else if (hasMaxRetryErrors) {
          errorAdvice = '\n\n💡 Suggestion: Check your internet connection and try syncing from Order List screen.';
        }
        
        Alert.alert(
          'Sync Issues',
          `Failed to sync ${syncResult.failed} order${syncResult.failed > 1 ? 's' : ''}.\n\n` +
          `Errors:\n${errorMessages.map((msg, idx) => `${idx + 1}. ${msg}`).join('\n\n')}` +
          (syncResult.failed > 3 ? `\n\n...and ${syncResult.failed - 3} more errors` : '') +
          errorAdvice,
          [
            { text: 'Retry', onPress: () => performAutoSync() },
            { text: 'OK' }
          ]
        );
      }

    } catch (error) {
      console.error('❌ Error during auto-sync:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      // 🆕 If it's a payment method error, show helpful debug info
      if (errorMessage.includes('payment_method_id') || errorMessage.includes('payment method')) {
        console.log('🔍 Payment method error detected during auto-sync, listing available payment methods...');
        try {
          await OdooSyncService.listAvailablePaymentMethods();
        } catch (debugError) {
          console.error('❌ Error listing payment methods:', debugError);
        }
      }
      
      setAutoSyncStatus(prev => ({
        ...prev,
        isChecking: false,
        isSyncing: false,
        syncResult: { success: 0, failed: 1, errors: [errorMessage] },
      }));
    }
  };

  const handleSyncOfflineCustomers = async () => {
    // DISABLED: This manual customer sync was causing duplicate customer creation
    // Customer sync is now handled automatically by OdooSyncService with proper duplicate prevention
    console.log('⚠️ Manual customer sync disabled - use automatic sync in OdooSyncService instead');
    Alert.alert(
      'Feature Disabled',
      'Manual customer sync has been disabled to prevent duplicates. Customers are synced automatically when orders are processed.'
    );
    return;
    
    /* ORIGINAL CODE DISABLED TO PREVENT DUPLICATE CUSTOMERS
    try {
      console.log('🔄 Starting offline customer sync process...');

      // Check internet connection
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        Alert.alert('No Internet', 'Please check your internet connection and try again.');
        return;
      }

      // Load current pending customers directly from AsyncStorage (don't rely on state)
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      if (!pendingCustomersJson) {
        console.log('❌ No pending customers found in AsyncStorage');
        Alert.alert('No Offline Customers', 'No offline customers to sync.');
        return;
      }

      let currentPendingCustomers = JSON.parse(pendingCustomersJson);
      console.log('📊 Found pending customers in AsyncStorage:', {
        count: currentPendingCustomers.length,
        customers: currentPendingCustomers.map((c: any) => ({
          tempId: c.tempId,
          name: c.name,
          status: c.status,
          createdAt: c.createdAt,
        })),
      });

      // Count only pending customers (not syncing or error status)
      const pendingCustomers = currentPendingCustomers.filter((c: any) => c.status === 'pending');
      if (pendingCustomers.length === 0) {
        Alert.alert('No Pending Customers', 'All offline customers have already been processed.');
        return;
      }

      console.log(`🚀 Starting sync for ${pendingCustomers.length} pending customers...`);

      // Start sync process
      setLoadingOfflineCustomers(true);

      // Test: First check if there are any pending customers at all
      console.log('🧪 Testing customer sync process...');
      console.log('🔍 Raw pending customers data:', JSON.stringify(currentPendingCustomers, null, 2));
      
      // Also test by calling CustomerService directly
      console.log('🧪 Testing CustomerService.syncPendingCustomers()...');
      console.log('📊 BEFORE SYNC - Current AsyncStorage:');
      const beforeSyncJson = await AsyncStorage.getItem('pendingCustomers');
      const beforeSyncData = beforeSyncJson ? JSON.parse(beforeSyncJson) : [];
      console.log('🔍 Customers before sync:', JSON.stringify(beforeSyncData, null, 2));
      
      // Instead of calling the complex sync function, let's sync customers one by one manually
      console.log('� Starting manual customer sync to avoid multiple requests...');
      
      let orderUpdateResults = [];
      let successCount = 0;
      let failureCount = 0;
      let errors: string[] = [];
      
      for (const customer of beforeSyncData) {
        if (customer.status !== 'pending') {
          console.log(`⏭️ Skipping customer ${customer.name} (status: ${customer.status})`);
          continue;
        }
        
        console.log(`\n🔄 Processing customer: ${customer.name} (${customer.tempId})`);
        
        try {
          // DISABLED: This was causing duplicate customer creation!
          // const syncedCustomer = await CustomerService.createCustomer({
            name: customer.name,
            phone: customer.phone,
            email: customer.email,
            street: customer.street,
            city: customer.city,
            customer_rank: 1, // Default rank
          });
          
          if (syncedCustomer) {
            console.log(`✅ Customer ${customer.name} synced successfully with Odoo ID: ${syncedCustomer.id}`);
            
            // Update orders with this customer's temp ID
            const updatedOrdersCount = await updateOrdersWithNewCustomerId(customer.tempId, syncedCustomer.id);
            
            orderUpdateResults.push({
              customerName: customer.name,
              tempId: customer.tempId,
              odooId: syncedCustomer.id,
              ordersUpdated: updatedOrdersCount,
            });
            
            successCount++;
            console.log(`🎯 Updated ${updatedOrdersCount} orders for customer ${customer.name}`);
          } else {
            throw new Error('Failed to sync customer - no response from server');
          }
        } catch (error) {
          console.error(`❌ Error syncing customer ${customer.name}:`, error);
          const errorMessage = error instanceof Error ? error.message : String(error);
          errors.push(`${customer.name}: ${errorMessage}`);
          failureCount++;
        }
      }
      
      // Remove successfully synced customers from AsyncStorage
      const remainingCustomers = beforeSyncData.filter((customer: any) =>
        !orderUpdateResults.some(result => result.tempId === customer.tempId)
      );
      await AsyncStorage.setItem('pendingCustomers', JSON.stringify(remainingCustomers));
      
      console.log('🎯 MANUAL SYNC RESULTS:');
      console.log('   ✅ Successfully synced:', successCount);
      console.log('   ❌ Failed:', failureCount);
      console.log('   📝 Synced customers:', orderUpdateResults.map(r => `${r.customerName} (${r.tempId}) → ID ${r.odooId}`));
      console.log('   📝 Errors:', errors);

      let syncResults = {
        success: successCount,
        failed: failureCount,
        errors: errors,
        syncedCustomers: orderUpdateResults,
        orderSyncResult: null as { success: number; failed: number; errors: string[] } | null,
      };

      console.log('🏆 CUSTOMER SYNC SUMMARY:');
      console.log('=====================================');
      console.log(`👥 Customers synced: ${syncResults.success}`);
      console.log(`❌ Customers failed: ${syncResults.failed}`);
      console.log(`📦 Orders updated: ${orderUpdateResults.reduce((sum, r) => sum + r.ordersUpdated, 0)}`);
      console.log('=====================================');

      if (orderUpdateResults.length > 0) {
        console.log('🎯 ORDER UPDATE DETAILS:');
        orderUpdateResults.forEach(result => {
          console.log(`   📋 ${result.customerName}: ${result.ordersUpdated} orders updated`);
          console.log(`      🆔 TempId: ${result.tempId} → Odoo ID: ${result.odooId}`);
        });
      }

      // Reload offline customers from AsyncStorage
      await loadOfflineCustomers();

      // Also reload the current order details in case this order was updated
      if (syncResults.success > 0) {
        console.log('🔄 Reloading current order details after customer sync...');
        await loadOrderFromDatabase();
      }

      console.log('🏁 Offline customer sync completed:', syncResults);

      // Now sync the updated orders to Odoo
      if (syncResults.success > 0) {
        console.log('🔄 Starting order sync after customer updates...');
        
        try {
          // Get sync status to see if there are orders to sync
          const orderSyncStatus = await OdooSyncService.getSyncStatus();
          
          if (orderSyncStatus.unsyncedOrders > 0) {
            console.log(`📦 Found ${orderSyncStatus.unsyncedOrders} orders to sync after customer updates`);
            
            // Sync the updated orders
            const orderSyncResult = await OdooSyncService.syncUnsyncedOrders();
            
            console.log('🏁 Order sync completed:', orderSyncResult);
            
            // Update sync results to include order sync info
            syncResults.orderSyncResult = orderSyncResult;
            
            if (orderSyncResult.success > 0) {
              console.log(`✅ Successfully synced ${orderSyncResult.success} orders with updated customer IDs`);
            }
            
            if (orderSyncResult.failed > 0) {
              console.warn(`⚠️ Failed to sync ${orderSyncResult.failed} orders`);
              syncResults.errors.push(`Order sync failures: ${orderSyncResult.failed}`);
            }
          } else {
            console.log('✅ No orders need syncing after customer updates');
            syncResults.orderSyncResult = { success: 0, failed: 0, errors: [] };
          }
        } catch (error) {
          console.error('❌ Error syncing orders after customer updates:', error);
          const errorMessage = error instanceof Error ? error.message : String(error);
          syncResults.errors.push(`Order sync error: ${errorMessage}`);
          syncResults.orderSyncResult = { success: 0, failed: 1, errors: [errorMessage] };
        }
      }

      // Show detailed sync results
      if (syncResults.syncedCustomers.length > 0) {
        console.log('🎯 SUCCESSFULLY SYNCED CUSTOMERS:');
        syncResults.syncedCustomers.forEach(customer => {
          console.log(`   ✅ ${customer.customerName} (${customer.tempId}) → Odoo ID: ${customer.odooId}`);
        });
        
        if (syncResults.orderSyncResult) {
          console.log(`🎯 ORDER SYNC SUMMARY: ${syncResults.orderSyncResult.success} success, ${syncResults.orderSyncResult.failed} failed`);
        }
      }

      console.log('🏆 COMPLETE SYNC SUMMARY:');
      console.log('=====================================');
      console.log(`👥 Customers synced: ${syncResults.success}`);
      console.log(`📦 Orders synced: ${syncResults.orderSyncResult?.success || 0}`);
      console.log(`❌ Total errors: ${syncResults.failed + (syncResults.orderSyncResult?.failed || 0)}`);
      console.log('=====================================');

      // Show sync results
      const customerSyncMessage = `Customer Sync:\nSuccess: ${syncResults.success}\nFailed: ${syncResults.failed}`;
      
      const orderSyncMessage = syncResults.orderSyncResult
        ? `\n\nOrder Sync:\nSuccess: ${syncResults.orderSyncResult.success}\nFailed: ${syncResults.orderSyncResult.failed}`
        : '\n\nNo orders to sync';

      const resultMessage = customerSyncMessage + orderSyncMessage;
      
      const detailMessage = syncResults.errors.length > 0
        ? `\n\nErrors:\n${syncResults.errors.slice(0, 3).join('\n')}`
        : '';

      const successDetails = syncResults.syncedCustomers.length > 0
        ? `\n\nSynced customers:\n${syncResults.syncedCustomers.map(c => `• ${c.customerName} → ID ${c.odooId}`).join('\n')}`
        : '';

      Alert.alert(
        'Sync Complete',
        resultMessage + detailMessage + successDetails,
        [
          {
            text: 'View Details',
            onPress: () => {
              console.log('📊 DETAILED SYNC RESULTS:');
              console.log('Customer Success:', syncResults.success);
              console.log('Customer Failed:', syncResults.failed);
              console.log('Synced Customers:', syncResults.syncedCustomers);
              console.log('Order Sync Result:', syncResults.orderSyncResult);
              console.log('All Errors:', syncResults.errors);
            },
          },
          { text: 'OK' },
        ]
      );

    } catch (error) {
      console.error('❌ Error during offline customer sync:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Sync Error', `Failed to sync offline customers: ${errorMessage}`);
    } finally {
      setLoadingOfflineCustomers(false);
    }
    */ // END OF DISABLED CODE
  };

  const updateOrdersWithNewCustomerId = async (tempCustomerId: string, newOdooCustomerId: number) => {
    try {
      console.log(`🔄 Updating orders with temp customer ID ${tempCustomerId} to Odoo ID ${newOdooCustomerId}`);

      const db = database;
      const ordersCollection = db.get('orders');
      
      // Get all unsynced orders to check
      const unsyncedOrders = await ordersCollection
        .query(Q.where('needs_sync', true))
        .fetch();

      console.log(`📋 Checking ${unsyncedOrders.length} unsynced orders for customer updates`);

      let updatedOrdersCount = 0;
      const currentOrderDetails = [];

      // First, let's examine what partner IDs are in the orders
      for (const order of unsyncedOrders) {
        const typedOrder = order as Order;
        currentOrderDetails.push({
          posReference: typedOrder.posReference,
          partnerId: typedOrder.partnerId,
          partnerIdType: typeof typedOrder.partnerId,
          partnerIdString: String(typedOrder.partnerId),
        });
      }

      console.log('📊 Current order partner IDs:', currentOrderDetails);
      console.log(`🔍 Looking for orders with temp customer ID: "${tempCustomerId}"`);

      for (const order of unsyncedOrders) {
        const typedOrder = order as Order;
        let shouldUpdate = false;
        let matchReason = '';

        // Extract the numeric part from temp customer ID for comparison
        // tempCustomerId format: "temp_1234567890"
        // The actual partnerId stored in orders: 1234567890 (numeric)
        const tempIdNumeric = tempCustomerId.startsWith('temp_')
          ? parseInt(tempCustomerId.replace('temp_', ''), 10)
          : null;

        console.log(`🔍 Checking order ${typedOrder.posReference}:`);
        console.log(`   partnerId: ${typedOrder.partnerId} (${typeof typedOrder.partnerId})`);
        console.log(`   tempCustomerId: ${tempCustomerId}`);
        console.log(`   tempIdNumeric: ${tempIdNumeric}`);

        // Check multiple possible ways the temp customer ID might be stored:
        
        // 1. Direct numeric match (most likely scenario based on CustomerService code)
        if (tempIdNumeric && typedOrder.partnerId === tempIdNumeric) {
          shouldUpdate = true;
          matchReason = 'Numeric temp ID match';
        }
        
        // 2. Direct string match
        else if (typedOrder.partnerId && String(typedOrder.partnerId) === tempCustomerId) {
          shouldUpdate = true;
          matchReason = 'Direct string match';
        }
        
        // 3. String numeric match
        else if (tempIdNumeric && String(typedOrder.partnerId) === String(tempIdNumeric)) {
          shouldUpdate = true;
          matchReason = 'String numeric match';
        }
        
        // 4. If the temp ID is stored as negative (some systems use this pattern)
        else if (tempIdNumeric && typedOrder.partnerId === -tempIdNumeric) {
          shouldUpdate = true;
          matchReason = 'Negative temp ID match';
        }

        if (shouldUpdate) {
          console.log(`🎯 Found order ${typedOrder.posReference} with temp customer ID (${matchReason})`);
          console.log(`   Current partnerId: ${typedOrder.partnerId} (${typeof typedOrder.partnerId})`);
          console.log(`   Updating to Odoo ID: ${newOdooCustomerId}`);

          await typedOrder.update((orderToUpdate: any) => {
            orderToUpdate.partnerId = newOdooCustomerId;
            orderToUpdate.needsSync = true; // Ensure it gets synced with new customer ID
          });

          updatedOrdersCount++;
          console.log(`✅ Updated order ${typedOrder.posReference} partner_id to ${newOdooCustomerId}`);
        } else {
          console.log(`⏭️ Order ${typedOrder.posReference} does not match temp customer ID`);
        }
      }

      if (updatedOrdersCount === 0) {
        console.log(`⚠️ No orders found with temp customer ID: ${tempCustomerId}`);
        console.log('📋 This could mean:');
        console.log('   1. No orders were created with this customer');
        console.log('   2. Temp customer ID is stored in a different format');
        console.log('   3. Orders are already updated or synced');
        console.log('📊 All order partner IDs:', currentOrderDetails);
      }

      console.log(`📊 Updated ${updatedOrdersCount} orders with new customer ID`);
      return updatedOrdersCount;

    } catch (error) {
      console.error('❌ Error updating orders with new customer ID:', error);
      throw error;
    }
  };

  // Restrict back button
  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => {
        Alert.alert(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
        return true;
      };
      const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      const unsubscribe = navigation.addListener('beforeRemove', (e) => {
        if (e.data.action.type !== 'GO_BACK') {
          return;
        }
        e.preventDefault();
        Alert.alert(
          'Action Restricted',
          'You cannot go back. Please click New Order to continue.'
        );
      });
      return () => {
        backHandler.remove();
        unsubscribe();
      };
    }, [navigation])
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <StatusBar hidden={true} />
        <ActivityIndicator size="large" color="#875A7B" />
        <Text style={styles.loadingText}>Loading order details...</Text>
      </SafeAreaView>
    );
  }

  const handleNewOrder = () => {
    // Clear any remaining data
    dispatch(clearOrder());

    // Navigate back to ProductScreen
    navigation.reset({
      index: 0,
      routes: [
        {
          name: 'Product',
          params: {
            register,
            sessionId,
          },
        },
      ],
    });
  };

  return (
    <SafeAreaView style={[styles.container, {
      paddingTop: Platform.OS === 'android' ? insets.top : 0,
      paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom, 20) : 0,
    }]}>
      <StatusBar hidden={true} />
      {/* Success Message */}
      <View style={styles.successContainer}>
        <CheckCircleIcon width={32} height={32} color="#28a745" />
        <Text style={styles.successText}>Payment Successful</Text>
        <Text style={styles.amountText}>LKR {displayData.amountTotal.toFixed(2)}</Text>
      </View>

      {/* Receipt - Remove ref and onLayout, keep for display only */}
      <ScrollView style={styles.receiptContainer}>
        <View style={styles.receiptWrapper}>
          <View style={styles.receipt}>
            {/* Company Logo and Header */}
            <View style={styles.receiptHeader}>
              {companyData?.logo ? (
                <View style={styles.logoContainer}>
                  <Image
                    source={{ uri: `data:image/png;base64,${companyData.logo}` }}
                    style={styles.companyLogo}
                    resizeMode="contain"
                  />
                </View>
              ) : (
                <View style={styles.logoContainer}>
                  <Text style={styles.logoPlaceholder}>📷</Text>
                </View>
              )}
              <Text style={styles.companyName}>{companyData?.name || 'Malindu Dairy (Pvt) Ltd'}</Text>
              {companyData?.address && companyData.address.length > 0 && (
                <View style={styles.addressContainer}>
                  <Text style={styles.addressLine}>
                    {companyData.address.slice(0, Math.ceil(companyData.address.length / 2)).join(', ')}
                  </Text>
                  {companyData.address.length > 1 && (
                    <Text style={styles.addressLine}>
                      {companyData.address.slice(Math.ceil(companyData.address.length / 2)).join(', ')}
                    </Text>
                  )}
                </View>
              )}
              {companyData?.phone && <Text style={styles.companyDetails}>Tel: {companyData.phone}</Text>}
              {!companyData?.phone && <Text style={styles.companyDetails}>Tel: 071 107 3600</Text>}
              {companyData?.email && <Text style={styles.companyDetails}>{companyData.email}</Text>}
              {!companyData?.email && <Text style={styles.companyDetails}>info@malindudairy.com</Text>}
              {companyData?.website && <Text style={styles.companyDetails}>{companyData.website}</Text>}
            </View>

            {/* Divider */}
            <View style={styles.divider} />

            {/* Sales Officer */}
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Sales officer</Text>
              <Text style={styles.infoValue}>{getSalesRepName()}</Text>
            </View>

            {/* Sales Rep Contact */}
            {(() => {
              const phone = getSalesRepContact();
              console.log('📞 Rendering phone section:', { hasPhone: !!phone, phone });
              if (phone) {
                return (
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Phone</Text>
                    <Text style={styles.infoValue}>{phone}</Text>
                  </View>
                );
              }
              return null;
            })()}

            {/* Customer Info */}
            {orderDetails?.customer ? (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Customer</Text>
                <Text style={styles.infoValue}>{orderDetails.customer.name}</Text>
              </View>
            ) : (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Customer</Text>
                <Text style={styles.infoValue}>Walk-in Customer</Text>
              </View>
            )}

            {/* Divider */}
            <View style={styles.divider} />

            {/* Order Reference and Date */}
            <View style={styles.orderDetailsSection}>
              <Text style={styles.orderRef}>{displayData?.posReference || 'N/A'}</Text>
              <Text style={styles.orderDate}>
                {(() => {
                  try {
                    if (!displayData || !displayData.dateOrder) {
                      console.warn('⚠️ No date order in displayData:', displayData);
                      return 'Date not available';
                    }
                    const formatted = formatSriLankanDateTime(displayData.dateOrder);
                    console.log('📅 Formatted date successfully:', formatted);
                    return formatted;
                  } catch (error) {
                    console.error('❌ Date formatting error:', error);
                    return 'Date error';
                  }
                })()}
              </Text>
            </View>

            {/* Divider */}
            <View style={styles.divider} />

            {/* Order Items */}
            <View style={styles.itemsSection}>
              {displayData.items.map((item, index) => (
                <View key={index} style={styles.itemContainer}>
                  {/* Product Name */}
                  <View style={styles.itemRow}>
                    <Text style={styles.productName}>
                      {item.name}{item.isFreeItem ? ' (free)' : ''}
                    </Text>
                    <Text style={styles.itemPrice}>LKR {item.total.toFixed(2)}</Text>
                  </View>

                  {/* Quantity and Unit Price */}
                  <View style={styles.itemSubRow}>
                    <Text style={styles.itemDetails}>
                      {item.quantity.toFixed(2)} Units × LKR {item.price.toFixed(2)} / Units
                    </Text>
                  </View>

                  {/* Lot Information if available */}
                  {item.lot_name && (
                    <View style={styles.itemSubRow}>
                      <Text style={styles.lotInfo}>Lot: {item.lot_name}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>

            {/* Divider */}
            <View style={styles.divider} />

            {/* Total Section */}
            <View style={styles.totalSection}>
              {/* Show discount information if available */}
              {orderDetails?.discountInfo && orderDetails.discountInfo.discountAmount > 0 && (
                <>
                  <View style={styles.totalRow}>
                    <Text style={styles.subtotalLabel}>Subtotal</Text>
                    <Text style={styles.subtotalAmount}>
                      LKR {(displayData.amountTotal + orderDetails.discountInfo.discountAmount + (orderDetails?.manualDiscount?.amount || 0)).toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.discountRow}>
                    <Text style={styles.discountLabel}>
                      Customer Discount ({orderDetails.discountInfo.discountPercentage.toFixed(1)}%)
                    </Text>
                    <Text style={styles.discountAmount}>
                      -LKR {orderDetails.discountInfo.discountAmount.toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.savingsRow}>
                    <Text style={styles.savingsText}>
                      🎉 You Saved: LKR {orderDetails.discountInfo.discountAmount.toFixed(2)}
                    </Text>
                  </View>
                </>
              )}
              
              {/* 💰 Show manual discount (total bill discount) if available */}
              {orderDetails?.manualDiscount && orderDetails.manualDiscount.amount > 0 && (
                <>
                  {!orderDetails?.discountInfo && (
                    <View style={styles.totalRow}>
                      <Text style={styles.subtotalLabel}>Subtotal</Text>
                      <Text style={styles.subtotalAmount}>
                        LKR {(displayData.amountTotal + orderDetails.manualDiscount.amount).toFixed(2)}
                      </Text>
                    </View>
                  )}
                  <View style={styles.discountRow}>
                    <Text style={styles.discountLabel}>
                      Bill Discount ({orderDetails.manualDiscount.percentage.toFixed(1)}%)
                    </Text>
                    <Text style={styles.discountAmount}>
                      -LKR {orderDetails.manualDiscount.amount.toFixed(2)}
                    </Text>
                  </View>
                </>
              )}
              
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>TOTAL</Text>
                <Text style={styles.totalAmount}>LKR {displayData.amountTotal.toFixed(2)}</Text>
              </View>
            </View>

            {/* Double line for emphasis */}
            <View style={styles.doubleDivider}>
              <View style={styles.divider} />
              <View style={styles.dividerWithMargin} />
            </View>

            {/* Payment Details */}
            <View style={styles.paymentSection}>
              <Text style={styles.paymentTitle}>Paid With</Text>
              {displayData.payments.map((payment, index) => (
                <View key={index} style={styles.paymentRow}>
                  <Text style={styles.paymentMethod}>{payment.methodName}</Text>
                  <Text style={styles.paymentAmount}>LKR {payment.amount.toFixed(2)}</Text>
                </View>
              ))}
            </View>

            {/* Customer Outstanding Details */}
            {orderDetails?.customer && (
              <>
                {/* Divider */}
                <View style={styles.divider} />

                <View style={styles.outstandingSection}>
                  <Text style={styles.outstandingTitle}>Outstanding Details</Text>

                  {/* Today Outstanding - always show, 0 if no credit payments */}
                  <View style={styles.outstandingRow}>
                    <Text style={styles.outstandingLabel}>Today Outstanding</Text>
                    <Text style={styles.outstandingAmount}>
                      LKR {displayData.payments
                        .filter(payment => payment.methodType === 'pay_later' || payment.methodType === 'credit')
                        .reduce((sum, payment) => sum + payment.amount, 0)
                        .toFixed(2)}
                    </Text>
                  </View>

                  {/* Previous Outstanding */}
                  <View style={styles.outstandingRow}>
                    <Text style={styles.outstandingLabel}>Previous Outstanding</Text>
                    <Text style={styles.outstandingAmount}>
                      LKR {(orderDetails.customer.total_due || 0).toFixed(2)}
                    </Text>
                  </View>

                  {/* Divider line */}
                  <View style={styles.outstandingDivider} />

                  {/* Total Outstanding */}
                  <View style={styles.outstandingRow}>
                    <Text style={styles.outstandingTotalLabel}>Total Outstanding</Text>
                    <Text style={styles.outstandingTotalAmount}>
                      LKR {(
                        (orderDetails.customer.total_due || 0) +
                        displayData.payments
                          .filter(payment => payment.methodType === 'pay_later' || payment.methodType === 'credit')
                          .reduce((sum, payment) => sum + payment.amount, 0)
                      ).toFixed(2)}
                    </Text>
                  </View>
                </View>
              </>
            )}

            {/* Divider */}
            <View style={styles.divider} />

            {/* Thank You Message */}
            <View style={styles.thankYouSection}>
              <Text style={styles.thankYouText}>Thank You!</Text>
            </View>

            {/* Footer */}
            <View style={styles.footer}>
              <Text style={styles.footerText}>Software Solutions by Cygnusone</Text>
              <Text style={styles.footerText}>www.cygnusonesl.com | 0755105531</Text>
            </View>

            {/* Divider */}
            <View style={styles.centerDivider}>
              <View style={styles.subDivider} />
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Auto-sync Status */}
      {(autoSyncStatus.isChecking || autoSyncStatus.isSyncing) && (
        <View style={styles.syncStatusContainer}>
          <ActivityIndicator size="small" color="#875A7B" />
          <Text style={styles.syncStatusText}>
            {autoSyncStatus.isChecking ? 'Checking for sync...' : 'Syncing to server...'}
          </Text>
        </View>
      )}

      {/* 🆕 Show sync results */}
      {autoSyncStatus.syncResult && !autoSyncStatus.isChecking && !autoSyncStatus.isSyncing && (
        <View style={[styles.syncStatusContainer, { backgroundColor: autoSyncStatus.syncResult.failed > 0 ? '#ffebee' : '#e8f5e8' }]}>
          <Text style={[styles.syncStatusText, { color: autoSyncStatus.syncResult.failed > 0 ? '#c62828' : '#2e7d32' }]}>
            Sync: {autoSyncStatus.syncResult.success} success, {autoSyncStatus.syncResult.failed} failed
          </Text>
        </View>
      )}

      {/* Actions - Remove all the loading/ready states */}
      <View style={styles.actions}>
        {/* 🖨️ Bluetooth Print Button */}
        <TouchableOpacity
          style={[styles.bluetoothPrintButton, bluetoothPrinting && styles.disabledButton]}
          onPress={handleBluetoothPrint}
          disabled={bluetoothPrinting}
        >
          {bluetoothPrinting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <PrintIcon width={20} height={20} color="#fff" />
          )}
          <Text style={styles.buttonText}>
            {bluetoothPrinting ? 'Printing...' : '🔵 Bluetooth Print'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.printButton, printing && styles.disabledButton]}
          onPress={handlePrintReceipt}
          disabled={printing}
        >
          {printing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <PrintIcon width={20} height={20} color="#fff" />
          )}
          <Text style={styles.buttonText}>
            {printing ? 'Printing...' : 'Print Receipt'}
          </Text>
        </TouchableOpacity>

        <View style={styles.emailContainer}>
          <TextInput
            style={styles.emailInput}
            placeholder="Enter email address"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={styles.sendButton}
            onPress={handleSendEmail}
            disabled={sending}
          >
            {sending ? (
              <LoaderIcon width={20} height={20} color="#fff" />
            ) : (
              <MailIcon width={20} height={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>

        {/* 🖨️ Printer Settings Button */}
        <TouchableOpacity 
          style={styles.printerSettingsButton} 
          onPress={() => setShowPrinterModal(true)}
        >
          <Text style={styles.buttonText}>⚙️ Printer Settings</Text>
          {printerStatus.isConnected && (
            <Text style={styles.printerStatusText}>✅ Connected</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.newOrderButton} onPress={handleNewOrder}>
          <ShoppingCartIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>New Order</Text>
        </TouchableOpacity>
      </View>

      {/* 🖨️ Bluetooth Printer Settings Modal */}
      {showPrinterModal && (
        <View style={styles.modalOverlay}>
          <View style={styles.printerModal}>
            <View style={styles.printerModalHeader}>
              <Text style={styles.printerModalTitle}>Bluetooth Printer Settings</Text>
              <TouchableOpacity onPress={() => setShowPrinterModal(false)}>
                <Text style={styles.closeModalButton}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Current Printer Status */}
            <View style={styles.printerStatusSection}>
              <Text style={styles.sectionTitle}>Current Status</Text>
              {printerStatus.isConnected ? (
                <View style={styles.connectedPrinterInfo}>
                  <Text style={styles.connectedPrinterText}>✅ Connected to:</Text>
                  <Text style={styles.printerNameText}>{printerStatus.printerName}</Text>
                  <View style={styles.printerActions}>
                    <TouchableOpacity 
                      style={styles.testPrintButton}
                      onPress={handleTestPrint}
                    >
                      <Text style={styles.testPrintButtonText}>Test Print</Text>
                    </TouchableOpacity>
                    <TouchableOpacity 
                      style={styles.disconnectButton}
                      onPress={handleDisconnectPrinter}
                    >
                      <Text style={styles.disconnectButtonText}>Disconnect</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <Text style={styles.notConnectedText}>❌ No printer connected</Text>
              )}
            </View>

            {/* Available Printers */}
            <View style={styles.availablePrintersSection}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Available Devices</Text>
                <TouchableOpacity 
                  style={styles.scanButton}
                  onPress={handleScanPrinters}
                  disabled={scanningPrinters}
                >
                  <Text style={styles.scanButtonText}>
                    {scanningPrinters ? '🔄 Scanning...' : '🔍 Scan'}
                  </Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.printerList}>
                {availablePrinters.length === 0 ? (
                  <Text style={styles.noPrintersText}>
                    No printers found. Tap "Scan" to search for Bluetooth devices.
                  </Text>
                ) : (
                  availablePrinters.map((printer) => (
                    <TouchableOpacity
                      key={printer.address}
                      style={styles.printerItem}
                      onPress={() => handleConnectPrinter(printer)}
                      disabled={connectingPrinter}
                    >
                      <View>
                        <Text style={styles.printerItemName}>{printer.name}</Text>
                        <Text style={styles.printerItemAddress}>{printer.address}</Text>
                      </View>
                      {connectingPrinter ? (
                        <ActivityIndicator size="small" color="#875A7B" />
                      ) : (
                        <Text style={styles.connectText}>Connect →</Text>
                      )}
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            </View>
          </View>
        </View>
      )}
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
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#666',
  },
  successContainer: {
    backgroundColor: '#d4edda',
    padding: 16,
    alignItems: 'center',
    borderRadius: 8,
    margin: 16,
    marginBottom: 8,
  },
  successText: {
    color: '#28a745',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 8,
  },
  amountText: {
    color: '#28a745',
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 4,
  },
  receiptContainer: {
    flex: 1,
    margin: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  receiptWrapper: {
    // Added wrapper to control overflow
    borderRadius: 8,
    overflow: 'hidden',
  },
  receipt: {
    padding: 14,
  },

  receiptHeader: {
    alignItems: 'center',
    marginBottom: 6,
  },
  logoContainer: {
    marginBottom: 6,
    alignItems: 'center',
  },
  companyLogo: {
    width: 50,
    height: 50,
    borderRadius: 4,
  },
  logoPlaceholder: {
    fontSize: 16,
    color: '#999',
    backgroundColor: '#f0f0f0',
    padding: 8,
    borderRadius: 4,
    width: 50,
    height: 50,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  companyName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 2,
    textAlign: 'center',
  },
  addressContainer: {
    marginBottom: 2,
  },
  addressLine: {
    fontSize: 10,
    color: '#666',
    textAlign: 'center',
    marginBottom: 1,
  },
  companyDetails: {
    fontSize: 10,
    color: '#666',
    textAlign: 'center',
    marginBottom: 1,
  },

  // Divider
  divider: {
    height: 1,
    backgroundColor: '#ddd',
    marginVertical: 6,
  },
  dividerWithMargin: {
    height: 1,
    backgroundColor: '#ddd',
    marginVertical: 6,
    marginTop: 2,
  },
  doubleDivider: {
    marginVertical: 6,
  },

  // Info Rows
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 2,
  },
  infoLabel: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  infoValue: {
    fontSize: 14,
    color: '#333',
    textAlign: 'right',
    flex: 1,
    marginLeft: 20,
  },

  // Order Details
  orderDetailsSection: {
    alignItems: 'center',
    marginVertical: 4, // 🔧 Reduced from 8 to 4
  },
  orderRef: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 2, // 🔧 Reduced from 4 to 2
  },
  orderDate: {
    fontSize: 14,
    color: '#666',
  },

  // Items Section
  itemsSection: {
    marginVertical: 4, // 🔧 Reduced from 8 to 4
  },
  itemContainer: {
    marginBottom: 8, // 🔧 Reduced from 16 to 8
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 2, // 🔧 Reduced from 4 to 2
  },
  productName: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 1,
    lineHeight: 16, // 🔧 Reduced from 18 to 16
  },
  itemPrice: {
    fontSize: 14,
    color: '#333',
    fontWeight: 'bold',
    marginLeft: 12,
  },
  itemSubRow: {
    flexDirection: 'row',
    marginBottom: 1, // 🔧 Reduced from 2 to 1
  },
  itemDetails: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
  },
  lotInfo: {
    fontSize: 11,
    color: '#007bff',
    fontWeight: '500',
  },

  // Total Section
  totalSection: {
    alignItems: 'flex-end',
    marginVertical: 6,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginRight: 20,
  },
  totalAmount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },

  // Payment Section
  paymentSection: {
    marginVertical: 6,
  },
  paymentTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  paymentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  paymentMethod: {
    fontSize: 14,
    color: '#333',
  },
  paymentAmount: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },

  // Outstanding Section
  outstandingSection: {
    marginVertical: 6,
  },
  outstandingTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  outstandingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  outstandingLabel: {
    fontSize: 14,
    color: '#333',
  },
  outstandingAmount: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  outstandingDivider: {
    height: 1,
    backgroundColor: '#ddd',
    marginVertical: 4,
    marginHorizontal: 20,
  },
  outstandingTotalLabel: {
    fontSize: 14,
    color: '#333',
    fontWeight: 'bold',
  },
  outstandingTotalAmount: {
    fontSize: 14,
    color: '#333',
    fontWeight: 'bold',
  },

  // Footer
  footer: {
    alignItems: 'center',
    marginVertical: 6, // 🔧 Reduced from 12 to 6
  },
  footerText: {
    fontSize: 11,
    color: '#666',
    textAlign: 'center',
    marginBottom: 1, // 🔧 Reduced from 2 to 1
  },

  // Sync Info
  syncInfo: {
    alignItems: 'center',
    marginTop: 4, // 🔧 Reduced from 8 to 4
  },
  syncText: {
    fontSize: 10,
    color: '#666',
    marginBottom: 1, // 🔧 Reduced from 2 to 1
  },

  // Sync Status
  syncStatusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    backgroundColor: '#e3f2fd',
    marginHorizontal: 16,
    borderRadius: 4,
  },
  syncStatusText: {
    marginLeft: 8,
    fontSize: 12,
    color: '#1976d2',
  },

  // Actions
  actions: {
    padding: 16,
    paddingBottom: Platform.OS === 'android' ? 20 : 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    backgroundColor: '#fff',
  },
  printButton: {
    backgroundColor: '#875A7B',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
  },
  testSyncButton: {
    backgroundColor: '#17a2b8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
  },
  emailContainer: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  emailInput: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#dee2e6',
    borderRadius: 8,
    padding: 12,
    marginRight: 8,
  },
  sendButton: {
    backgroundColor: '#875A7B',
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  newOrderButton: {
    backgroundColor: '#28a745',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginTop: 4,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  centerDivider: {
    flex: 1,
    alignItems: 'center',
  },
  subDivider: {
    height: 1,
    width: '30%',
    backgroundColor: '#ddd',
    marginTop: 30,
  },
  disabledButton: {
    opacity: 0.6,
  },
  printOptionsRow: {
    flexDirection: 'row',
    marginBottom: 12,
    justifyContent: 'space-between',
  },
  printOptionButton: {
    backgroundColor: '#6c757d',
    flex: 1,
    marginHorizontal: 4,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  printOptionText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  // Thank You section styles
  thankYouSection: {
    alignItems: 'center',
    marginVertical: 12,
  },
  thankYouText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    textAlign: 'center',
  },

  // Discount-related styles
  subtotalLabel: {
    fontSize: 12,
    color: '#666',
    textAlign: 'right',
  },
  subtotalAmount: {
    fontSize: 12,
    color: '#666',
    textAlign: 'right',
  },
  discountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
    borderLeftWidth: 3,
    borderLeftColor: '#ffc107',
    paddingLeft: 8,
    backgroundColor: '#fff3cd',
    marginVertical: 2,
  },
  discountLabel: {
    fontSize: 11,
    color: '#856404',
    fontWeight: '500',
    flex: 1,
  },
  discountAmount: {
    fontSize: 11,
    color: '#856404',
    fontWeight: 'bold',
    textAlign: 'right',
  },
  savingsRow: {
    alignItems: 'center',
    backgroundColor: '#d4edda',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    marginVertical: 2,
  },
  savingsText: {
    fontSize: 10,
    color: '#155724',
    fontWeight: 'bold',
    textAlign: 'center',
  },
  // 🖨️ Bluetooth Printer Styles
  bluetoothPrintButton: {
    backgroundColor: '#2196f3',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
  },
  printerSettingsButton: {
    backgroundColor: '#6c757d',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
    alignItems: 'center',
  },
  printerStatusText: {
    color: '#fff',
    fontSize: 12,
    marginTop: 4,
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  printerModal: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    width: '90%',
    maxHeight: '80%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  printerModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#dee2e6',
    paddingBottom: 12,
  },
  printerModalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  closeModalButton: {
    fontSize: 24,
    color: '#666',
    padding: 4,
  },
  printerStatusSection: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  connectedPrinterInfo: {
    backgroundColor: '#d4edda',
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#28a745',
  },
  connectedPrinterText: {
    fontSize: 14,
    color: '#155724',
    fontWeight: '500',
    marginBottom: 4,
  },
  printerNameText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#155724',
    marginBottom: 12,
  },
  printerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  testPrintButton: {
    flex: 1,
    backgroundColor: '#17a2b8',
    padding: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  testPrintButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  disconnectButton: {
    flex: 1,
    backgroundColor: '#dc3545',
    padding: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  disconnectButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  notConnectedText: {
    fontSize: 14,
    color: '#dc3545',
    fontStyle: 'italic',
  },
  availablePrintersSection: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  scanButton: {
    backgroundColor: '#875A7B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
  },
  scanButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  printerList: {
    maxHeight: 200,
  },
  noPrintersText: {
    fontSize: 14,
    color: '#666',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 20,
  },
  printerItem: {
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  printerItemName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  printerItemAddress: {
    fontSize: 12,
    color: '#666',
  },
  connectText: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: '600',
  },
  instructionsSection: {
    backgroundColor: '#e7f3ff',
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#2196f3',
  },
  instructionsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0d47a1',
    marginBottom: 8,
  },
  instructionsText: {
    fontSize: 13,
    color: '#1565c0',
    lineHeight: 20,
  },
});

export default ReceiptScreen;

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
  
  // Add user profile hook to get employee data
  const { employee, company, companyLogo, loading: profileLoading } = useUserProfile();

  const dispatch = useDispatch();

  // Get safe area insets for proper padding
  const insets = useSafeAreaInsets();

  // Helper function to get sales rep contact number
  const getSalesRepContact = (): string | null => {
    if (!employee) return null;
    
    // Prefer mobile phone, then work phone
    if (employee.mobile_phone) return employee.mobile_phone;
    if (employee.work_phone) return employee.work_phone;
    
    return null;
  };

  // Helper function to get sales rep name (fallback to cashier name)
  const getSalesRepName = (): string => {
    if (employee?.name) return employee.name;
    return displayData?.cashierName || 'Unknown';
  };

  // Add debug logging for customer data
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
  }, [orderDetails?.customer]);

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
        // First try to get company data from the user profile hook
        if (company && companyLogo) {
          setCompanyData({
            name: company.name || 'Your Company Name',
            address: company.street ? [company.street] : ['Your Company Address'],
            phone: company.phone || null,
            email: company.email || null,
            website: company.website || null,
            vat: company.vat || null,
            logo: companyLogo,
            currencySymbol: company.currency_symbol || 'Rs',
          });
          return;
        }

        // Fallback to the existing CompanyService method
        const companyFromService = await CompanyService.getCompanyForReceipt();
        setCompanyData(companyFromService);
      } catch (error) {
        console.error('❌ Error loading company data:', error);
        // Use fallback company data
        setCompanyData({
          name: 'Your Company Name',
          address: ['Your Company Address'],
          phone: null,
          email: null,
          website: null,
          vat: null,
          logo: null,
          currencySymbol: 'Rs',
        });
      }
    };
    loadCompanyData();
  }, [company, companyLogo]);

  // Get display data (prefer database, fallback to route params)
  const getDisplayData = () => {
    if (dbOrderDetails.order) {
      return {
        posReference: dbOrderDetails.order.posReference,
        dateOrder: dbOrderDetails.order.dateOrder, // This is already a Date object from DB
        cashierName: dbOrderDetails.order.cashierName,
        amountTotal: dbOrderDetails.order.amountTotal,
        amountPaid: dbOrderDetails.order.amountPaid,
        amountTax: dbOrderDetails.order.amountTax,
        partnerId: dbOrderDetails.order.partnerId,
        note: dbOrderDetails.order.note,
        needsSync: dbOrderDetails.order.needsSync,
        isSynced: dbOrderDetails.order.isSynced,
        odooId: dbOrderDetails.order.odooId,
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
      return {
        posReference: orderDetails?.posReference || orderDetails?.orderId || 'N/A',
        // 🔧 Convert string back to Date object for display
        dateOrder: orderDetails?.dateOrder ? new Date(orderDetails.dateOrder) : new Date(),
        cashierName: orderDetails?.cashierName || 'Unknown',
        amountTotal: orderDetails?.totalAmount || 0,
        amountPaid: orderDetails?.totalAmount || 0,
        amountTax: 0,
        partnerId: orderDetails?.partnerId || null,
        note: orderDetails?.note || null,
        needsSync: true,
        isSynced: false,
        odooId: null,
        items: orderDetails?.items || [],
        payments: orderDetails?.paymentDetails || [],
      };
    }
  };

  const displayData = getDisplayData();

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
    const items = displayData.items.map(item => `
      <div style="margin-bottom: 12px;">
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <span style="font-weight: 500; flex: 1;">${item.name}${item.isFreeItem ? ' (free)' : ''}</span>
          <span style="font-weight: bold;">LKR ${item.total.toFixed(2)}</span>
        </div>
        <div style="font-size: 12px; color: #666; font-style: italic;">
          ${item.quantity.toFixed(2)} Units × LKR ${item.price.toFixed(2)} / Units
        </div>
      </div>
    `).join('');

    const payments = displayData.payments.map(payment => `
      <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
        <span>${payment.methodName}</span>
        <span style="font-weight: 500;">LKR ${payment.amount.toFixed(2)}</span>
      </div>
    `).join('');

    const customerOutstanding = orderDetails?.customer ? `
      <div style="border-top: 1px solid #ddd; margin: 16px 0; padding-top: 12px;">
        <div style="font-weight: bold; margin-bottom: 8px;">Outstanding Details</div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <span>Today Outstanding</span>
          <span style="font-weight: 500;">
            LKR ${displayData.payments
        .filter(payment => payment.methodType === 'pay_later' || payment.methodType === 'credit')
        .reduce((sum, payment) => sum + payment.amount, 0)
        .toFixed(2)}
          </span>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
          <span>Previous Outstanding</span>
          <span style="font-weight: 500;">LKR ${(dbOrderDetails.order?.dayOutstanding || orderDetails.customer.total_due || 0).toFixed(2)}</span>
        </div>
        <div style="border-top: 1px solid #ddd; margin: 8px 20px; padding-top: 4px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-weight: bold;">Total Outstanding</span>
            <span style="font-weight: bold;">
              LKR ${((dbOrderDetails.order?.dayOutstanding || orderDetails.customer.total_due || 0) +
        displayData.payments
          .filter(payment => payment.methodType === 'pay_later' || payment.methodType === 'credit')
          .reduce((sum, payment) => sum + payment.amount, 0)
      ).toFixed(2)}
            </span>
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
              margin-bottom: 1px;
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
          </style>
        </head>
        <body>
          <!-- Company Header -->
          <div class="receipt-header">
            ${companyData?.logo ? `<img src="data:image/png;base64,${companyData.logo}" class="company-logo" alt="Company Logo" />` : ''}
            <div class="company-name">${companyData?.name || 'Malindu Dairy (Pvt) Ltd'}</div>
            ${companyData?.address && companyData.address.length > 0 ? (() => {
        const firstHalf = companyData.address.slice(0, Math.ceil(companyData.address.length / 2));
        const secondHalf = companyData.address.slice(Math.ceil(companyData.address.length / 2));
        return `<div class="address-line">${firstHalf.join(', ')}</div>` +
          (secondHalf.length > 0 ? `<div class="address-line">${secondHalf.join(', ')}</div>` : '');
      })() : ''}
            ${companyData?.phone ? `<div class="company-details">Tel: ${companyData.phone}</div>` : '<div class="company-details">Tel: 071 107 3600</div>'}
            ${companyData?.email ? `<div class="company-details">${companyData.email}</div>` : '<div class="company-details">info@malindudairy.com</div>'}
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
              <span>${orderDetails?.customer ? orderDetails.customer.name : 'Walk-in Customer'}</span>
            </div>          <div class="divider"></div>

          <!-- Order Details -->
          <div class="order-details">
            <div class="order-ref">${displayData.posReference}</div>
            <div class="order-date">
              ${new Date(displayData.dateOrder).toLocaleDateString()} ${new Date(displayData.dateOrder).toLocaleTimeString()}
            </div>
          </div>

          <div class="divider"></div>

          <!-- Items -->
          <div style="margin: 16px 0;">
            ${items}
          </div>

          <div class="divider"></div>

          <!-- Total -->
          <div class="total-section">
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
                <p><strong>Order Date:</strong> ${new Date(displayData.dateOrder).toLocaleDateString()}</p>
                <p><strong>Sales Officer:</strong> ${getSalesRepName()}</p>
                ${getSalesRepContact() ? `<p><strong>Sales Rep Contact:</strong> ${getSalesRepContact()}</p>` : ''}
                <p><strong>Customer:</strong> ${orderDetails?.customer ? orderDetails.customer.name : 'Walk-in Customer'}</p>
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

      // Check if there are orders to sync
      const syncStatus = await OdooSyncService.getSyncStatus();

      console.log('📊 Sync status check:', {
        totalOrders: syncStatus.totalOrders,
        unsyncedOrders: syncStatus.unsyncedOrders,
      });

      if (syncStatus.unsyncedOrders === 0) {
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
        setAutoSyncStatus(prev => ({
          ...prev,
          isChecking: false,
          syncResult: { success: 0, failed: 0, errors: ['No internet connection'] },
        }));
        return;
      }

      // Perform auto sync
      console.log(`🔄 Auto-syncing ${syncStatus.unsyncedOrders} orders...`);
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

        // Optional: Show a subtle notification
        // You can uncomment this if you want to show an alert
        // Alert.alert(
        //   'Sync Complete',
        //   `Successfully synced ${syncResult.success} orders to Odoo`,
        //   [{ text: 'OK' }]
        // );
      }

      if (syncResult.failed > 0) {
        console.warn(`⚠️ Auto-sync had failures: ${syncResult.failed} orders failed`);
        console.log('Sync errors:', syncResult.errors);
      }

    } catch (error) {
      console.error('❌ Error during auto-sync:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      setAutoSyncStatus(prev => ({
        ...prev,
        isChecking: false,
        isSyncing: false,
        syncResult: { success: 0, failed: 1, errors: [errorMessage] },
      }));
    }
  };

  const handleManualSync = async () => {
    try {
      console.log('🔄 Manual sync triggered from receipt screen...');

      // Check internet connection
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        Alert.alert('No Internet', 'Please check your internet connection and try again.');
        return;
      }

      setAutoSyncStatus(prev => ({ ...prev, isSyncing: true }));

      const result = await OdooSyncService.performManualSync();

      setAutoSyncStatus(prev => ({
        ...prev,
        isSyncing: false,
        syncResult: result.details,
      }));

      if (result.success) {
        Alert.alert(
          'Sync Successful',
          result.message,
          [{ text: 'OK' }]
        );
      } else {
        Alert.alert(
          'Sync Failed',
          result.message + '\n\nErrors:\n' + result.details.errors?.slice(0, 3).join('\n'),
          [
            {
              text: 'Retry',
              onPress: () => handleManualSync(),
            },
            {
              text: 'Cancel',
              style: 'cancel',
            },
          ]
        );
      }

    } catch (error) {
      console.error('❌ Manual sync error:', error);
      setAutoSyncStatus(prev => ({ ...prev, isSyncing: false }));
      Alert.alert('Sync Error', 'An unexpected error occurred during sync.');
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

  const handleTestSync = async () => {
    try {
      console.log('🔍 Displaying unsynced data in console...');

      // Check internet connection first
      const netInfo = await NetInfo.fetch();
      console.log('🌐 Internet connection status:', {
        isConnected: netInfo.isConnected,
        type: netInfo.type,
        isInternetReachable: netInfo.isInternetReachable,
      });

      // Get sync status
      const syncStatus = await OdooSyncService.getSyncStatus();
      console.log('📊 Current sync status:', syncStatus);

      if (syncStatus.unsyncedOrders === 0) {
        console.log('✅ No unsynced orders found');
        Alert.alert(
          'No Unsynced Data',
          `All orders are synced.\n\nTotal Orders: ${syncStatus.totalOrders}\nSynced: ${syncStatus.syncedOrders}\nPending: ${syncStatus.unsyncedOrders}`,
          [{ text: 'OK' }]
        );
        return;
      }

      console.log(`🔍 Found ${syncStatus.unsyncedOrders} unsynced orders. Loading detailed data...`);

      // Get all unsynced orders with their details
      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();

      console.log('📋 UNSYNCED ORDERS DETAILED VIEW:');
      console.log('=====================================');

      for (let i = 0; i < unsyncedOrders.length; i++) {
        const order = unsyncedOrders[i];
        console.log(`\n📦 ORDER ${i + 1}/${unsyncedOrders.length}:`);
        console.log('=====================================');

        // Get order details with lines and payments
        const orderWithDetails = await PosOrderService.getOrderWithDetails(order.id);

        // Log main order information
        console.log('🏷️ ORDER DETAILS:', {
          id: order.id,
          posReference: order.posReference,
          dateOrder: order.dateOrder.toISOString(),
          sessionId: order.sessionId,
          configId: order.configId,
          userId: order.userId,
          cashierName: order.cashierName,
          partnerId: order.partnerId,
          amountTotal: order.amountTotal,
          amountTax: order.amountTax,
          amountPaid: order.amountPaid,
          amountReturn: order.amountReturn,
          state: order.state,
          fiscalPositionId: order.fiscalPositionId,
          pricelistId: order.pricelistId,
          companyId: order.companyId,
          sequenceNumber: order.sequenceNumber,
          note: order.note,
          needsSync: order.needsSync,
          isSynced: order.isSynced,
          odooId: order.odooId,
          createdAt: order.createdAt?.toISOString(),
          updatedAt: order.updatedAt?.toISOString(),
        });

        // Log order lines with lot information
        console.log('\n📋 ORDER LINES:');
        orderWithDetails.orderLines.forEach((line, lineIndex) => {
          console.log(`  Line ${lineIndex + 1}:`, {
            id: line.id,
            orderId: line.orderId,
            productId: line.productId,
            productName: line.productName,
            productUomId: line.productUomId,
            qty: line.qty,
            priceUnit: line.priceUnit,
            priceSubtotal: line.priceSubtotal,
            priceSubtotalIncl: line.priceSubtotalIncl,
            discount: line.discount,
            fullProductName: line.fullProductName,
            taxIds: line.taxIds,
            // 🆕 Lot information
            lotId: line.lotId,
            lotName: line.lotName,
            lotQtyAvailable: line.lotQtyAvailable,
            hasLot: line.hasLot,
            tracking: line.tracking,
            packLotIds: line.packLotIds,
          });

          // Parse and display pack_lot_ids if available
          if (line.packLotIds) {
            try {
              const packLots = JSON.parse(line.packLotIds);
              console.log(`    📦 Pack Lot IDs for line ${lineIndex + 1}:`, packLots);
            } catch (error) {
              console.log(`    ❌ Error parsing pack_lot_ids for line ${lineIndex + 1}:`, error);
            }
          }
        });

        // Log payment lines
        console.log('\n💳 PAYMENT LINES:');
        orderWithDetails.paymentLines.forEach((payment, paymentIndex) => {
          console.log(`  Payment ${paymentIndex + 1}:`, {
            id: payment.id,
            orderId: payment.orderId,
            odooId: payment.odooId,
            paymentMethodId: payment.paymentMethodId,
            paymentMethodName: payment.paymentMethodName,
            paymentMethodType: payment.paymentMethodType,
            amount: payment.amount,
            paymentDate: payment.paymentDate,
            cardType: payment.cardType,
            cardholderName: payment.cardholderName,
            transactionId: payment.transactionId,
            paymentStatus: payment.paymentStatus,
            journalId: payment.journalId,
          });
        });

        // Summary for this order
        console.log('\n📊 ORDER SUMMARY:', {
          orderLinesCount: orderWithDetails.orderLines.length,
          paymentLinesCount: orderWithDetails.paymentLines.length,
          totalAmount: order.amountTotal,
          hasLotTracking: orderWithDetails.orderLines.some(line => line.hasLot),
          lotTrackedLines: orderWithDetails.orderLines.filter(line => line.hasLot).length,
          paymentMethods: orderWithDetails.paymentLines.map(p => p.paymentMethodName).join(', '),
        });

        console.log('\n=====================================');
      }

      // Overall summary
      console.log('\n🎯 UNSYNCED DATA SUMMARY:');
      console.log('=====================================');

      const totalAmount = unsyncedOrders.reduce((sum, order) => sum + order.amountTotal, 0);
      const ordersWithCustomers = unsyncedOrders.filter(order => order.partnerId).length;
      const ordersWithLots = [];

      for (const order of unsyncedOrders) {
        const details = await PosOrderService.getOrderWithDetails(order.id);
        if (details.orderLines.some(line => line.hasLot)) {
          ordersWithLots.push(order.posReference);
        }
      }

      console.log('📈 STATISTICS:', {
        totalUnsyncedOrders: unsyncedOrders.length,
        totalUnsyncedAmount: totalAmount,
        ordersWithCustomers: ordersWithCustomers,
        ordersWithLotTracking: ordersWithLots.length,
        ordersWithLotTrackingRefs: ordersWithLots,
        averageOrderValue: totalAmount / unsyncedOrders.length,
        oldestUnsyncedOrder: unsyncedOrders.reduce((oldest, order) =>
          order.dateOrder < oldest.dateOrder ? order : oldest
        ).posReference,
        newestUnsyncedOrder: unsyncedOrders.reduce((newest, order) =>
          order.dateOrder > newest.dateOrder ? order : newest
        ).posReference,
      });

      // Show user-friendly alert
      Alert.alert(
        'Unsynced Data View',
        `Found ${syncStatus.unsyncedOrders} unsynced orders.\n\nTotal Value: LKR ${totalAmount.toFixed(2)}\nWith Customers: ${ordersWithCustomers}\nWith Lot Tracking: ${ordersWithLots.length}\n\nDetailed data has been logged to console.\nCheck the developer console for complete information.`,
        [
          {
            text: 'View Console',
            onPress: () => {
              console.log('💡 To view the detailed unsynced data:');
              console.log('1. Open React Native debugger');
              console.log('2. Go to Console tab');
              console.log('3. Look for "UNSYNCED ORDERS DETAILED VIEW" section');
              console.log('4. Expand the logged objects to see all details');
            },
          },
          {
            text: 'OK',
            style: 'cancel',
          },
        ]
      );

    } catch (error) {
      console.error('❌ Error displaying unsynced data:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to load unsynced data: ${errorMessage}`);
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

            {/* Sales Rep Contact (only show if available) */}
            {getSalesRepContact() && (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Sales rep contact</Text>
                <Text style={styles.infoValue}>{getSalesRepContact()}</Text>
              </View>
            )}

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
              <Text style={styles.orderRef}>{displayData.posReference}</Text>
              <Text style={styles.orderDate}>
                {new Date(displayData.dateOrder).toLocaleDateString()} {new Date(displayData.dateOrder).toLocaleTimeString()}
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

      {/* Actions - Remove all the loading/ready states */}
      <View style={styles.actions}>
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

        {/* <TouchableOpacity style={styles.testSyncButton} onPress={handleTestSync}>
          <AlertCircleIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>View Unsynced Data</Text>
        </TouchableOpacity> */}

        {/* 🆕 Temporary Manual Sync Button
        <TouchableOpacity
          style={[styles.testSyncButton, autoSyncStatus.isSyncing && styles.disabledButton]}
          onPress={handleManualSync}
          disabled={autoSyncStatus.isSyncing}
        >
          <SyncIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>
            {autoSyncStatus.isSyncing ? 'Syncing...' : 'Sync to Server'}
          </Text>
        </TouchableOpacity> */}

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

        <TouchableOpacity style={styles.newOrderButton} onPress={handleNewOrder}>
          <ShoppingCartIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>New Order</Text>
        </TouchableOpacity>
      </View>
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
});

export default ReceiptScreen;

import React from 'react';
import { enableScreens } from 'react-native-screens';
enableScreens();
import { Provider, useSelector, useDispatch } from 'react-redux';
import { StatusBar, View, StyleSheet } from 'react-native';
import { store } from './src/store/store';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import LoadingScreen from './src/screens/LoadingScreen';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import { RootState } from './src/store/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { login } from './src/store/authSlice';
import ProductScreen from './src/screens/ProductScreen';
import OrderLineScreen from './src/screens/OrderLineScreen';
import ValidationScreen from './src/screens/ValidationScreen';
import ReceiptScreen from './src/screens/ReceiptScreen';
import { PaymentListScreen } from './src/screens/PaymentListScreen';
import { CreatePaymentScreen } from './src/screens/CreatePaymentScreen';
import { PaymentValidationScreen } from './src/screens/PaymentValidationScreen';
import { PaymentReceiptScreen } from './src/screens/PaymentReceiptScreen';
import PaySlipScreen from './src/screens/PaySlipScreen';
import OrderListScreen from './src/screens/OrderListScreen';
import ReprintReceiptScreen from './src/screens/ReprintReceiptScreen';
import PaymentsPreviewScreen from './src/screens/PaymentsPreviewScreen';
import { ChequePaymentsScreen } from './src/screens/ChequePaymentsScreen';
import SessionSelectionScreen from './src/screens/SessionSelectionScreen';
import { OdooSyncService } from './src/services/SyncService';
import { OfflineManager } from './src/services/OfflineManager';
import { AppThemeProvider, useAppTheme } from './src/theme/ThemeProvider';
import NetworkGuard from './src/components/NetworkGuard';
import ErrorBoundary from './src/components/ErrorBoundary';

export type RootStackParamList = {
  Login: undefined;
  Dashboard: undefined;
  Product: {
    register: any;
    sessionId: number;
  };
  OrderLine: {
    orderItems: any[];
    totalAmount: number;
    cashierName: string;
    refundOrder?: any;
    refundType?: 'cash' | 'item';
  };
  Validation: {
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
      refundReason?: string | null;
      refunded_orderline_id?: number | null;
    }>;
    cashierName: string;
    register: any;
    sessionId: number;
    customer?: any;
    hasFreeItems?: boolean;
    discountInfo?: {
      customerId: number;
      discountPercentage: number;
      discountAmount: number;
      appliedRuleId: number | null;
    } | null;
    orderTotals?: {
      subtotal: number;
      discountAmount: number;
      discountPercentage: number;
      total: number;
    };
    manualDiscount?: {
      type: string;
      percentage: number;
      amount: number;
    } | null;
    subtotalBeforeDiscounts?: number;
    refundedOrderId?: number | null;
  };
  Receipt: {
    orderDetails: {
      orderId: string;
      total: number;
      items: Array<{
        id: number;
        name: string;
        quantity: number;
        price: number;
        total: number;
      }>;
      cashierName: string;
      timestamp: string;
    };
    paymentAmount: number;
    register: any;
    sessionId: number;
  };
  PaymentList: undefined;
  CreatePayment: undefined;
  PaymentValidation: {
    paymentId?: string;
  };
  PaymentReceipt: {
    receiptData: any;
  };
  PaySlip: {
    paymentId: string;
  };
  OrderList: {
    register?: any;
    sessionId?: number;
  };
  ReprintReceipt: {
    order: any;
  };
  PaymentsPreview: {
    sessionId: number;
  };
  ChequePayments: undefined;
  SessionSelection: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

const MainNavigator = () => {
  const username = useSelector((state: RootState) => state.auth.username);
  const isVerified = useSelector((state: RootState) => state.auth.isVerified);
  const dispatch = useDispatch();
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    const checkLogin = async () => {
      try {
        const savedUsername = await AsyncStorage.getItem('username');
        if (savedUsername) {
          dispatch(login(savedUsername));
        }

        try {
          await OdooSyncService.cleanupExpiredSyncFlags();
        } catch (cleanupError) {
          console.warn('⚠️ Error cleaning up sync flags on startup:', cleanupError);
        }
        try {
          const offlineManager = OfflineManager.getInstance();
          await offlineManager.initialize();
          console.log('✅ OfflineManager initialized - automatic sync enabled');
        } catch (offlineError) {
          console.warn('⚠️ Error initializing OfflineManager:', offlineError);
        }
      } catch (e) {
      } finally {
        setIsLoading(false);
      }
    };
    checkLogin();
  }, [dispatch]);

  if (isLoading) {
    return <LoadingScreen />;
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        gestureEnabled: false,
        animation: 'slide_from_right',
      }}
    >
      {username ? (
        /* TEMPORARILY DISABLED: Session Selection & Password Verification
        !isVerified ? (
          <Stack.Screen
            name="SessionSelection"
            component={SessionSelectionScreen}
            options={{ gestureEnabled: false }}
          />
        ) : (
        */
        <>
          <Stack.Screen
            name="Dashboard"
            component={DashboardScreen}
          />
          <Stack.Screen
            name="Product"
            component={ProductScreen}
          />
          <Stack.Screen
            name="OrderLine"
            component={OrderLineScreen}
          />
          <Stack.Screen
            name="Validation"
            component={ValidationScreen as any}
          />
          <Stack.Screen
            name="Receipt"
            component={ReceiptScreen}
            options={{
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="PaymentList"
            component={PaymentListScreen}
          />
          <Stack.Screen
            name="CreatePayment"
            component={CreatePaymentScreen}
          />
          <Stack.Screen
            name="PaymentValidation"
            component={PaymentValidationScreen}
          />
          <Stack.Screen
            name="PaymentReceipt"
            component={PaymentReceiptScreen}
          />
          <Stack.Screen
            name="PaySlip"
            component={PaySlipScreen}
          />
          <Stack.Screen
            name="OrderList"
            component={OrderListScreen}
          />
          <Stack.Screen
            name="ReprintReceipt"
            component={ReprintReceiptScreen}
          />
          <Stack.Screen
            name="PaymentsPreview"
            component={PaymentsPreviewScreen}
          />
          <Stack.Screen
            name="ChequePayments"
            component={ChequePaymentsScreen}
          />
        </>
      ) : (
        <Stack.Screen name="Login" component={LoginScreen} />
      )}
    </Stack.Navigator>
  );
};

const App = () => {
  return (
    <Provider store={store}>
      <AppThemeProvider>
        <ErrorBoundary>
          <ThemedAppShell />
        </ErrorBoundary>
      </AppThemeProvider>
    </Provider>
  );
};

const ThemedAppShell = () => {
  const { navigationTheme, statusBarStyle, themeColors, isReady } = useAppTheme();

  if (!isReady) {
    return null;
  }

  return (
    <>
      <StatusBar
        hidden={false}
        barStyle={statusBarStyle}
        backgroundColor={themeColors.background}
        translucent={false}
      />
      <View style={[styles.appShell, { backgroundColor: themeColors.background }]}>
        <NavigationContainer theme={navigationTheme}>
          <MainNavigator />
        </NavigationContainer>
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  appShell: {
    flex: 1,
  },
});

export default App;

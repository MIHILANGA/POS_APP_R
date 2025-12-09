import React, { useEffect } from 'react';
import { Provider, useSelector, useDispatch } from 'react-redux';
import { StatusBar, Appearance } from 'react-native';
import { store } from './src/store/store';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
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
import { OdooSyncService } from './src/services/SyncService'; // 🆕 Import sync service
import { OfflineManager } from './src/services/OfflineManager'; // 🆕 Import offline manager

// Define the navigation param list types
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
  };
  Validation: {
    totalAmount: number;
    items: any[];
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
    order: any; // POSOrder type
  };
  PaymentsPreview: {
    sessionId: number;
  };
};

const Stack = createStackNavigator<RootStackParamList>();

const MainNavigator = () => {
  const username = useSelector((state: RootState) => state.auth.username);
  const dispatch = useDispatch();
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    const checkLogin = async () => {
      try {
        const savedUsername = await AsyncStorage.getItem('username');
        if (savedUsername) {
          dispatch(login(savedUsername));
        }
        
        // 🆕 Clean up any expired sync flags on app startup
        try {
          await OdooSyncService.cleanupExpiredSyncFlags();
        } catch (cleanupError) {
          console.warn('⚠️ Error cleaning up sync flags on startup:', cleanupError);
        }
        
        // 🆕 Initialize OfflineManager for automatic sync when connection restored
        try {
          const offlineManager = OfflineManager.getInstance();
          await offlineManager.initialize();
          console.log('✅ OfflineManager initialized - automatic sync enabled');
        } catch (offlineError) {
          console.warn('⚠️ Error initializing OfflineManager:', offlineError);
        }
        
      } catch (e) {
        // handle error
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
      }}
    >
      {username ? (
        <>
          <Stack.Screen
            name="Dashboard"
            component={DashboardScreen}
            options={{
              presentation: 'modal',
            }}
          />
          <Stack.Screen
            name="Product"
            component={ProductScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="OrderLine"
            component={OrderLineScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="Validation"
            component={ValidationScreen}
            options={{
              presentation: 'modal',
            }}
          />
          <Stack.Screen
            name="Receipt"
            component={ReceiptScreen}
            options={{
              presentation: 'modal',
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="PaymentList"
            component={PaymentListScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="CreatePayment"
            component={CreatePaymentScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="PaymentValidation"
            component={PaymentValidationScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="PaymentReceipt"
            component={PaymentReceiptScreen}
            options={{
              presentation: 'modal',
            }}
          />
          <Stack.Screen
            name="PaySlip"
            component={PaySlipScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="OrderList"
            component={OrderListScreen}
            options={{
              presentation: 'card',
            }}
          />
          <Stack.Screen
            name="ReprintReceipt"
            component={ReprintReceiptScreen}
            options={{
              presentation: 'modal',
            }}
          />
          <Stack.Screen
            name="PaymentsPreview"
            component={PaymentsPreviewScreen}
            options={{
              presentation: 'card',
            }}
          />
        </>
      ) : (
        <Stack.Screen name="Login" component={LoginScreen} />
      )}
    </Stack.Navigator>
  );
};

const App = () => {
  useEffect(() => {
    // Force light mode appearance and ignore system theme
    Appearance.setColorScheme('light');
  }, []);

  return (
    <Provider store={store}>
      <StatusBar
        hidden={true}
        barStyle="light-content"
        backgroundColor="transparent"
        translucent={true}
      />
      <NavigationContainer>
        <MainNavigator />
      </NavigationContainer>
    </Provider>
  );
};

export default App;

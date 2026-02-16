import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Alert, Modal, TextInput, RefreshControl, Platform } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { logout } from '../store/authSlice';
import { RootState } from '../store/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { setCurrentItems, setSessionInfo, selectCurrentItems, selectSessionInfo } from '../store/orderSlice';
import { SafeAreaView } from 'react-native-safe-area-context';
import OrderService from '../services/OrderService';
import DashboardStatsService, { DashboardStats } from '../services/DashboardStatsService';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import OfflineWrapper from '../components/OfflineWrapper';
import {
  WifiOffIcon,
  ShoppingCartIcon,
  LogOutIcon,
  UserIcon,
  CalendarIcon,
  CreditCardIcon,
} from '../components/common/SvgIcons';
import { replaceAllCustomers } from '../database/repo/CustomerRepo';
import { PaymentMethodService } from '../services/PaymentMethodService';
import ProductService from '../services/ProductService';
import { OrderReferenceService } from '../services/OrderReferenceService';
import FreeIssueService from '../services/FreeIssueService';
import PricelistService from '../services/PricelistService';
import DataAvailabilityService from '../services/DataAvailabilityService';
import { formatSriLankanDateTime } from '../utils/dateUtils';
import { CompanyService } from '../services/CompanyService';
import { EmployeeService } from '../services/EmployeeService';
import { JournalService } from '../services/JournalService';



// Add these interfaces near the top of the file, after the imports
interface POSSession {
  id: number;
  name: string;
  state: 'opening_control' | 'opened' | 'closing_control' | 'closed';
  config_id: [number, string];
  start_at: string;
  stop_at: string;
  user_id: [number, string];
}

interface POSRegister {
  id: number;
  name: string;
  current_session_id: [number, string] | false;
  current_session_state: 'opening_control' | 'opened' | 'closing_control' | 'closed' | false;
  last_session_closing_cash: number;
  cash_control: boolean;
  session_route_id: [number, string] | false;
}

interface LocalDashboardStats {
  today: {
    orderCount: number;
    totalSales: number;
  };
  monthly: {
    orderCount: number;
    totalSales: number;
  };
}

const formatDate = (date: Date) => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
};

const ODOO_CONFIG_FIELDS = [
  'id', 'name', 'current_session_id', 'current_session_state', 'pos_session_username', 'pos_session_state', 'pos_session_duration', 'last_session_closing_date', 'last_session_closing_cash', 'currency_id', 'cash_control', 'session_route_id',
];

const DashboardScreen = ({ navigation }: any) => {
  const dispatch = useDispatch();
  const username = useSelector((state: RootState) => state.auth.username);
  const [registers, setRegisters] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [actioning, setActioning] = useState<number | null>(null);
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashInput, setCashInput] = useState('0');
  const [noteInput, setNoteInput] = useState('');
  const [pendingSession, setPendingSession] = useState<{ sessionId: number, register: any } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeRegister, setActiveRegister] = useState<any>(null);
  const [stats, setStats] = useState<LocalDashboardStats>({
    today: { orderCount: 0, totalSales: 0 },
    monthly: { orderCount: 0, totalSales: 0 },
  });
  const [lastOrderSync, setLastOrderSync] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  
  // Use ref to track if auto-navigation has already been attempted
  const autoNavigationAttempted = useRef(false);

  // Use memoized selectors
  const currentItems = useSelector(selectCurrentItems);
  const savedSession = useSelector(selectSessionInfo);

  // get and rewrite customer list
  const fetchAndReplaceCustomers = async () => {
    console.log('method called');
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) { throw new Error('Missing server or session info'); }

      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.partner',
          method: 'search_read',
          args: [[['category_id.name', '=', 'Customer']]],
          kwargs: {
            fields: [
              'id', 'name', 'street', 'street2', 'city', 'phone', 'email',
              'credit', 'route_id', 'credit',
            ],
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.partner/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      console.log(data.result);
      if (data.result) {
        const mappedCustomers = data.result.map((customer: any) => ({
          ...customer,
          odoo_id: customer.id,
        }));
        await replaceAllCustomers(mappedCustomers);
        console.log('Customers replaced in WatermelonDB');
      }
    } catch (e) {
      console.error('Error fetching/replacing customers:', e);
    }
  };

  // Fetch and store pricelists
  const fetchAndStorePricelists = React.useCallback(async () => {
    console.log('🔄 Starting pricelist sync...');
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) {
        console.log('⚠️ Missing server or session info, skipping pricelist sync');
        return;
      }

      const pricelistService = PricelistService.getInstance();
      const { pricelists, pricelistItems } = await pricelistService.fetchAndStorePricelists();
      
      console.log(`✅ Pricelist sync completed: ${pricelists.length} pricelists, ${pricelistItems.length} items`);
      
      // Show stats in console
      const pricelistStats = await pricelistService.getPricelistStats();
      console.log('📊 Pricelist Stats:', pricelistStats);
      
    } catch (e) {
      console.error('❌ Error fetching/storing pricelists:', e);
      // Don't throw error to prevent blocking the dashboard load
    }
  }, []);

  // Check for saved state when app opens
  useEffect(() => {
    // fetchAndReplaceCustomers();
    const checkSavedState = async () => {
      try {
        const savedItems = await AsyncStorage.getItem('currentOrderItems');
        const savedSessionInfo = await AsyncStorage.getItem('currentSessionInfo');

        if (savedItems) {
          const items = JSON.parse(savedItems);
          dispatch(setCurrentItems(items));
        }

        if (savedSessionInfo) {
          const sessionInfo = JSON.parse(savedSessionInfo);
          dispatch(setSessionInfo(sessionInfo));

          // 🔒 DISABLED: Auto-navigation to ProductScreen
          // User must click "Continue Session" or "New Session" button to navigate
          // if (savedItems && sessionInfo.sessionId && sessionInfo.register) {
          //   navigation.replace('Product', {
          //     sessionId: sessionInfo.sessionId,
          //     register: sessionInfo.register,
          //   });
          // }
        }

        // 🆕 Fetch and store pricelists when dashboard loads
        await fetchAndStorePricelists();
      } catch (error) {
        console.error('Error loading saved state:', error);
      }
    };

    checkSavedState();
  }, [dispatch, navigation, fetchAndStorePricelists]);

  // Helper to get login/session info from AsyncStorage
  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    return { serverAddress, session_id };
  };

  // 🔧 Helper function to validate and log session data
  const validateSessionData = async () => {
    const [posSessionId, configId, sessionRouteId, serverAddress, sessionId] = await Promise.all([
      AsyncStorage.getItem('pos_session_id'),
      AsyncStorage.getItem('config_id'),
      AsyncStorage.getItem('session_route_id'),
      AsyncStorage.getItem('lastServerAddress'),
      AsyncStorage.getItem('session_id'),
    ]);

    console.log('🔍 Session Data Validation:', {
      pos_session_id: posSessionId,
      config_id: configId,
      session_route_id: sessionRouteId,
      server_address: serverAddress ? 'SET' : 'NOT SET',
      server_session_id: sessionId ? 'SET' : 'NOT SET',
    });

    return {
      isValid: !!(posSessionId && configId && serverAddress && sessionId),
      data: { posSessionId, configId, sessionRouteId, serverAddress, sessionId }
    };
  };

  // Fetch POS registers (pos.config)
  const fetchRegisters = React.useCallback(async () => {
    setLoading(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) {throw new Error('Missing server or session info');}

      // First fetch registers to get their current state
      const registerPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.config',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'current_session_id', 'current_session_state', 'pos_session_username', 'last_session_closing_cash', 'cash_control', 'session_route_id'],
          },
        },
        id: new Date().getTime(),
      };

      const registerResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.config/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(registerPayload),
        credentials: 'include',
      });

      const registerData = await registerResponse.json();
      console.log('Register Data:', registerData.result);

      if (registerData.result) {
        // For each register that has a current_session_id, fetch the session details
        const registersWithSessions = await Promise.all(registerData.result.map(async (register: POSRegister) => {
          if (register.current_session_id) {
            const sessionPayload = {
              jsonrpc: '2.0',
              method: 'call',
              params: {
                model: 'pos.session',
                method: 'search_read',
                args: [[['id', '=', register.current_session_id[0]]]],
                kwargs: {
                  fields: ['id', 'name', 'state', 'config_id', 'start_at', 'stop_at', 'user_id'],
                },
              },
              id: new Date().getTime(),
            };

            try {
              const sessionResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/search_read`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Cookie': `session_id=${session_id}`,
                },
                body: JSON.stringify(sessionPayload),
                credentials: 'include',
              });

              const sessionData = await sessionResponse.json();
              console.log('Session Data for register', register.name, ':', sessionData.result);

              if (sessionData.result && sessionData.result[0]) {
                const session = sessionData.result[0];
                // Only consider the session active if it's in 'opened' or 'opening_control' state
                if (session.state === 'opened' || session.state === 'opening_control') {
                  return {
                    ...register,
                    current_session_id: [session.id, session.name],
                    current_session_state: session.state,
                  };
                }
              }
            } catch (e) {
              console.error('Error fetching session details:', e);
            }
          }
          return register;
        }));

        console.log('Final registers with sessions:', registersWithSessions);
        setRegisters(registersWithSessions);
      } else {
        setRegisters([]);
      }
    } catch (e) {
      console.error('Error in fetchRegisters:', e);
      setRegisters([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Open POS register/session and navigate to ProductScreen
  const handleRegisterAction = async (register: any) => {
    setActioning(register.id);
    try {
      // Check network quality before starting session
      const netInfo = await NetInfo.fetch();
      const connectionType = netInfo.type;
      const effectiveType = (netInfo.details as any)?.cellularGeneration;
      
      // Block session start if connection is poor (2G or unknown cellular)
      if (connectionType === 'cellular') {
        if (effectiveType === '2g' || !effectiveType) {
          Alert.alert(
            'Poor Network Connection',
            'Session cannot be started with 2G or weak signal. Please ensure you have at least 3G, 4G, or 5G connection to properly sync products, customers, payment methods, and session details.',
            [{ text: 'OK' }]
          );
          setActioning(null);
          return;
        }
        console.log('✅ Network quality check passed:', effectiveType);
      } else if (connectionType === 'none' || connectionType === 'unknown') {
        Alert.alert(
          'No Internet Connection',
          'Session cannot be started without internet connection. Please connect to mobile data (3G+) or WiFi to sync data properly.',
          [{ text: 'OK' }]
        );
        setActioning(null);
        return;
      }
      
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) {throw new Error('Missing server or session info');}

      let sessionId = register.current_session_id ? register.current_session_id[0] : null;
      let sessionState = register.current_session_state;
      let cashControl = register.cash_control;

      // Store the config_id for this register
      await AsyncStorage.setItem('config_id', register.id.toString());

      // Store the session_route_id if available
      if (register.session_route_id && Array.isArray(register.session_route_id) && register.session_route_id.length > 0) {
        await AsyncStorage.setItem('session_route_id', register.session_route_id[0].toString());
        console.log('✅ Stored session_route_id:', register.session_route_id[0]);
      } else {
        console.log('⚠️ No session_route_id found for register:', register.name);
      }

      // If no session, open one
      if (!sessionId) {
        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.config',
            method: 'open_ui',
            args: [register.id],
            kwargs: {},
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.config/open_ui`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        });

        const data = await response.json();

        // After open_ui, fetch the register again to confirm session
        const checkPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.config',
            method: 'read',
            args: [[register.id]],
            kwargs: { fields: ODOO_CONFIG_FIELDS },
          },
          id: new Date().getTime(),
        };

        const checkResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.config/read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(checkPayload),
          credentials: 'include',
        });

        const checkData = await checkResponse.json();
        const updatedRegister = checkData.result && checkData.result[0];

        if (updatedRegister && updatedRegister.current_session_id && updatedRegister.current_session_id[0]) {
          sessionId = updatedRegister.current_session_id[0];
          sessionState = updatedRegister.current_session_state;
          cashControl = updatedRegister.cash_control;
        } else {
          Alert.alert('Error', 'Failed to open register.');
          setActioning(null);
          return;
        }
      }

      // If session is in opening_control and cash control is enabled, show modal
      if (sessionState === 'opening_control' && cashControl) {
        setPendingSession({ sessionId, register });
        setShowCashModal(true);
        setActioning(null);
        return;
      }

      // If session is in opening_control and no cash control, open session directly
      if (sessionState === 'opening_control' && !cashControl) {
        const openSessionPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.session',
            method: 'action_pos_session_open',
            args: [[sessionId]],
            kwargs: {},
          },
          id: new Date().getTime(),
        };

        const openSessionResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/action_pos_session_open`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(openSessionPayload),
          credentials: 'include',
        });

        const openSessionData = await openSessionResponse.json();

        if (openSessionData.error) {
          Alert.alert('Error', openSessionData.error.data && openSessionData.error.data.message ? openSessionData.error.data.message : 'Failed to open session.');
          setActioning(null);
          return;
        }
      }

      // � CRITICAL FIX: Store the confirmed session ID in AsyncStorage
      console.log('💾 Storing session ID in AsyncStorage:', sessionId);
      
      // Clear blocked customers from previous session before setting new session
      try {
        const previousSessionId = await AsyncStorage.getItem('pos_session_id');
        if (previousSessionId && previousSessionId !== sessionId.toString()) {
          console.log('🧹 Clearing blocked customers from previous session:', previousSessionId);
          const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
          await NotVisitReasonsService.clearBlockedCustomersForSession(parseInt(previousSessionId, 10));
        }
      } catch (error) {
        console.warn('⚠️ Failed to clear previous session blocked customers:', error);
      }
      
      await AsyncStorage.setItem('pos_session_id', sessionId.toString());
      
      // �🚀 ALWAYS LOAD FRESH DATA FROM SERVER FOR NEW SESSION
      console.log('🔄 NEW SESSION - Loading fresh data from server...');
      console.log('New Session Info:', {
        sessionId: sessionId,
        registerName: register.name,
        registerId: register.id
      });
      setLoadingMessage('Loading fresh data from server...');
      
      try {
        await loadEssentialDataFromServer(sessionId.toString(), register, true);
        console.log('✅ NEW SESSION: Fresh data loaded successfully');
      } catch (dataError) {
        console.error('❌ Failed to load data from server:', dataError);
        Alert.alert(
          'Data Loading Failed', 
          'Failed to load data from server. You can continue but some features may not work properly.',
          [
            { text: 'Continue Anyway', style: 'default' },
            { text: 'Retry', onPress: () => handleRegisterAction(register), style: 'cancel' }
          ]
        );
      }

      // 🔧 Validate session data before navigation
      await validateSessionData();
      
      // Navigate to ProductScreen with register/session info
      navigation.navigate('Product', { register, sessionId });

    } catch (e) {
      console.error('❌ Error in handleRegisterAction:', e);
      Alert.alert('Error', 'Failed to open register.');
      setActioning(null);
    }
  };

  // Handle cash modal confirm
  const handleCashModalConfirm = async () => {
    if (!pendingSession) {return;}
    setShowCashModal(false);
    setActioning(pendingSession.register.id);

    try {
      // Check network quality before proceeding
      const netInfo = await NetInfo.fetch();
      const connectionType = netInfo.type;
      const effectiveType = (netInfo.details as any)?.cellularGeneration;
      
      // Block session start if connection is poor (2G or unknown cellular)
      if (connectionType === 'cellular') {
        if (effectiveType === '2g' || !effectiveType) {
          Alert.alert(
            'Poor Network Connection',
            'Session cannot be started with 2G or weak signal. Please ensure you have at least 3G, 4G, or 5G connection to properly sync products, customers, payment methods, and session details.',
            [{ text: 'OK' }]
          );
          setActioning(null);
          setPendingSession(null);
          setShowCashModal(true); // Show modal again so user can retry
          return;
        }
        console.log('✅ Network quality check passed:', effectiveType);
      } else if (connectionType === 'none' || connectionType === 'unknown') {
        Alert.alert(
          'No Internet Connection',
          'Session cannot be started without internet connection. Please connect to mobile data (3G+) or WiFi to sync data properly.',
          [{ text: 'OK' }]
        );
        setActioning(null);
        setPendingSession(null);
        setShowCashModal(true); // Show modal again so user can retry
        return;
      }
      
      const { serverAddress, session_id } = await getSessionInfo();
      const { sessionId, register } = pendingSession;

      // Set opening control with user input
      const setOpeningPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'set_opening_control',
          args: [sessionId, parseFloat(cashInput), noteInput],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const setOpeningResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/set_opening_control`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(setOpeningPayload),
        credentials: 'include',
      });

      const setOpeningData = await setOpeningResponse.json();
      console.log('Set Opening Control response:', setOpeningData);

      if (setOpeningData.error) {
        Alert.alert('Error', setOpeningData.error.data && setOpeningData.error.data.message ? setOpeningData.error.data.message : 'Failed to set opening control.');
        setActioning(null);
        setPendingSession(null);
        return;
      }

      // Now open the session
      const openSessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'action_pos_session_open',
          args: [[sessionId]],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const openSessionResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/action_pos_session_open`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(openSessionPayload),
        credentials: 'include',
      });

      const openSessionData = await openSessionResponse.json();
      console.log('Open Session response:', openSessionData);

      if (openSessionData.error) {
        Alert.alert('Error', openSessionData.error.data && openSessionData.error.data.message ? openSessionData.error.data.message : 'Failed to open session.');
        setActioning(null);
        setPendingSession(null);
        return;
      }

      // � CRITICAL FIX: Store the confirmed session ID in AsyncStorage
      console.log('💾 Storing session ID in AsyncStorage:', sessionId);
      
      // Clear blocked customers from previous session before setting new session
      try {
        const previousSessionId = await AsyncStorage.getItem('pos_session_id');
        if (previousSessionId && previousSessionId !== sessionId.toString()) {
          console.log('🧹 Clearing blocked customers from previous session:', previousSessionId);
          const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
          await NotVisitReasonsService.clearBlockedCustomersForSession(parseInt(previousSessionId, 10));
        }
      } catch (error) {
        console.warn('⚠️ Failed to clear previous session blocked customers:', error);
      }
      
      await AsyncStorage.setItem('pos_session_id', sessionId.toString());
      
      // �🚀 LOAD ALL ESSENTIAL DATA FROM SERVER (Fresh data for new session)
      console.log('🔄 Loading fresh data from server for new session with cash control...');
      try {
        await loadEssentialDataFromServer(sessionId.toString(), pendingSession.register, true);
        console.log('✅ All fresh data loaded successfully for new session with cash control');
      } catch (dataError) {
        console.error('❌ Failed to load essential data from server:', dataError);
        Alert.alert(
          'Data Loading Error', 
          'Failed to load essential data from server. This may affect POS functionality.',
          [
            { text: 'Continue Anyway', style: 'default' },
            { text: 'Retry', onPress: () => handleCashModalConfirm(), style: 'cancel' }
          ]
        );
        // Continue with navigation even if some data fails to load
      }

      // 🔧 Validate session data before navigation
      await validateSessionData();
      
      // Navigate to ProductScreen with register/session info
      navigation.navigate('Product', { register, sessionId });
      setPendingSession(null);

    } catch (e) {
      console.error('❌ Error in handleCashModalConfirm:', e);
      Alert.alert('Error', 'Failed to open register.');
      setActioning(null);
      setPendingSession(null);
    }
  };

  const loadStats = React.useCallback(async () => {
    try {
      console.log('🔄 Loading dashboard statistics...');
      
      // Try to get stats from Odoo if online and user is logged in
      const netInfo = await NetInfo.fetch();
      if (netInfo.isConnected) {
        try {
          const dashboardStatsService = DashboardStatsService.getInstance();
          const odooStats = await dashboardStatsService.getDashboardStats();
          
          // Update stats with Odoo data
          setStats({
            today: {
              orderCount: odooStats.today.orderCount,
              totalSales: odooStats.today.totalSales,
            },
            monthly: {
              orderCount: odooStats.monthly.orderCount,
              totalSales: odooStats.monthly.totalSales,
            },
          });
          
          console.log('✅ Dashboard stats loaded from Odoo successfully');
          return;
        } catch (odooError) {
          console.log('⚠️ Failed to fetch from Odoo, falling back to local data:', odooError);
          // Don't throw here, fall back to local data
        }
      }

      // Fallback to local data if Odoo fails or offline
      console.log('📱 Loading stats from local database...');
      const orderService = OrderService.getInstance();

      // Check if we have the required session info before attempting to sync
      const { serverAddress, session_id } = await getSessionInfo();
      const config_id = await AsyncStorage.getItem('config_id');

      // Only proceed with local sync if we have all required info
      if (serverAddress && session_id && config_id) {
        console.log('📊 Have session info - syncing with local database...');
        try {
          await orderService.syncWithServer();
        } catch (syncError) {
          console.log('⚠️ Local sync failed (expected on first login):', syncError);
          // Don't throw here, just continue with existing local data
        }
      } else {
        console.log('⚠️ Missing session info - using existing local data only');
      }

      // Get statistics from local data
      try {
        const todayStats = await orderService.getTodayStats();
        const monthlyStats = await orderService.getMonthlyStats();
        const lastSync = await orderService.getLastSyncTimestamp();

        console.log('📊 Local stats loaded:', {
          today: todayStats,
          monthly: monthlyStats,
          lastSync,
        });

        setLastOrderSync(lastSync);
        setStats({
          today: {
            orderCount: todayStats.orderCount,
            totalSales: todayStats.totalSales,
          },
          monthly: {
            orderCount: monthlyStats.orderCount,
            totalSales: monthlyStats.totalSales,
          },
        });
      } catch (statsError) {
        console.log('⚠️ Error getting local stats:', statsError);
        // Set default stats if local stats fail too
        setStats({
          today: { orderCount: 0, totalSales: 0 },
          monthly: { orderCount: 0, totalSales: 0 },
        });
      }
    } catch (error) {
      console.error('❌ Error loading stats:', error);
      // Set default stats and don't show alert on first login
      setStats({
        today: { orderCount: 0, totalSales: 0 },
        monthly: { orderCount: 0, totalSales: 0 },
      });

      // Only show alert for unexpected errors, not first login scenarios
      if (error instanceof Error &&
        !error.message.includes('Network') &&
        !error.message.includes('Missing server address, session ID, or config ID') &&
        !error.message.includes('Missing basic session info') &&
        !error.message.includes('Missing server address, session ID, or user ID')) {
        Alert.alert('Error', 'Failed to load order statistics');
      }
    }
  }, []);

  // Add refresh control to the ScrollView
  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      // Run operations sequentially to avoid database writer conflicts
      await fetchRegisters();
      await loadStats();
      await fetchAndStorePricelists(); // Run pricelist sync sequentially
    } catch (error) {
      console.error('Error during refresh:', error);
    } finally {
      setRefreshing(false);
    }
  }, [fetchRegisters, loadStats, fetchAndStorePricelists]);

  // Add network status monitoring
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      
      // DISABLED: Automatic stats reload when network comes online
      if (online) {
        console.log('🚫 DashboardScreen - Network came online, but automatic stats reload is DISABLED');
        // Automatic stats reload has been disabled to prevent API request storms
      }
    });

    return () => unsubscribe();
  }, []); // Dependencies removed since automatic reload is disabled

  // Initial load and refresh
  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    let retryTimeout: NodeJS.Timeout;
    const tryFetchRegisters = async () => {
      const { serverAddress, session_id } = await getSessionInfo();
      if (serverAddress && session_id) {
        fetchRegisters();
      } else {
        setRegisters([]);
        retryTimeout = setTimeout(tryFetchRegisters, 500); // retry after 500ms
      }
    };
    tryFetchRegisters();
    return () => clearTimeout(retryTimeout);
  }, [fetchRegisters]);

  useEffect(() => {
    const findActiveRegister = () => {
      const active = registers.find(r => r.current_session_id);
      setActiveRegister(active || null);
    };
    findActiveRegister();
  }, [registers]);

  useFocusEffect(
    React.useCallback(() => {
      onRefresh();
    }, [onRefresh])
  );

  // � DISABLED: Auto-navigation check
  // User must manually click "Continue Session" or "New Session" button
  /*
  useEffect(() => {
    const checkAutoNavigation = async () => {
      // Prevent repeated checks
      if (autoNavigationAttempted.current) {
        console.log('🚫 AUTO-NAVIGATION: Already attempted, skipping...');
        return;
      }
      
      try {
        autoNavigationAttempted.current = true;
        console.log('🔍 AUTO-NAVIGATION: Checking for opened session...');
        
        // Show loading during auto-navigation check
        setLoading(true);
        setLoadingMessage('Checking for active session...');
        
        // Check network status first
        const netInfo = await NetInfo.fetch();
        console.log('🌐 AUTO-NAVIGATION: Network status:', { isOnline: netInfo.isConnected });
        
        if (netInfo.isConnected && registers.length > 0) {
          // ONLINE: Use fetched registers data
          console.log('📡 AUTO-NAVIGATION: Online - checking fetched registers');
          
          const openedRegister = registers.find(register => 
            register.current_session_id && 
            register.current_session_state === 'opened'
          );
          
          if (openedRegister) {
            console.log('✅ AUTO-NAVIGATION: Found opened session from server:', {
              registerName: openedRegister.name,
              sessionId: openedRegister.current_session_id[0],
              sessionState: openedRegister.current_session_state
            });
            
            // Store session info in Redux
            const sessionInfo = {
              sessionId: openedRegister.current_session_id[0].toString(),
              register: openedRegister
            };
            dispatch(setSessionInfo(sessionInfo));
            
            const hasLocalData = await DataAvailabilityService.hasMinimumData();
            
            if (hasLocalData) {
              console.log('🚀 AUTO-NAVIGATION: Online + Local data available - ensuring payment methods loaded');
              setLoadingMessage('Verifying payment methods...');
              
              // 🔧 CRITICAL FIX: Ensure payment methods are loaded before auto-navigation
              try {
                const sessionIdNum = openedRegister.current_session_id[0];
                const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                console.log(`✅ Auto-navigation: Verified ${paymentMethods.length} payment methods`);
              } catch (paymentError) {
                console.error('❌ Auto-navigation: Failed to load payment methods:', paymentError);
              }
              
              setLoadingMessage('Navigating to POS...');
              
              // Small delay to show the navigation message
              setTimeout(() => {
                setLoading(false);
                navigation.navigate('Product', {
                  sessionId: openedRegister.current_session_id[0],
                  register: openedRegister,
                });
              }, 500);
            } else {
              console.log('⚠️ AUTO-NAVIGATION: Online but no local data - user can manually continue');
              setLoading(false);
              setLoadingMessage('');
            }
          } else {
            console.log('ℹ️ AUTO-NAVIGATION: Online but no opened session found');
            setLoading(false);
            setLoadingMessage('');
          }
        } else {
          // OFFLINE: Check saved session info from AsyncStorage/Redux
          console.log('📱 AUTO-NAVIGATION: Offline - checking saved session info');
          
          // Try to get saved session from Redux first
          const savedSessionInfo = savedSession;
          let sessionToUse = null;
          
          if (savedSessionInfo?.sessionId && savedSessionInfo?.register) {
            console.log('✅ AUTO-NAVIGATION: Found saved session in Redux:', {
              sessionId: savedSessionInfo.sessionId,
              registerName: savedSessionInfo.register?.name
            });
            sessionToUse = savedSessionInfo;
          } else {
            // Try to get session info from AsyncStorage as fallback
            console.log('🔍 AUTO-NAVIGATION: Checking AsyncStorage for session info...');
            
            const [storedSessionId, storedConfigId, storedSessionRouteId] = await Promise.all([
              AsyncStorage.getItem('pos_session_id'),
              AsyncStorage.getItem('config_id'),
              AsyncStorage.getItem('session_route_id')
            ]);
            
            if (storedSessionId && storedConfigId) {
              console.log('✅ AUTO-NAVIGATION: Found session info in AsyncStorage:', {
                sessionId: storedSessionId,
                configId: storedConfigId,
                routeId: storedSessionRouteId
              });
              
              // Create minimal register object from stored data
              const mockRegister = {
                id: parseInt(storedConfigId),
                name: 'Saved Session',
                current_session_id: [parseInt(storedSessionId), `POS/${storedSessionId}`],
                current_session_state: 'opened', // Assume opened since it was saved
                cash_control: false,
                session_route_id: storedSessionRouteId ? [parseInt(storedSessionRouteId), 'Saved Route'] : false
              };
              
              sessionToUse = {
                sessionId: storedSessionId,
                register: mockRegister
              };
              
              // Store in Redux for future use
              dispatch(setSessionInfo(sessionToUse));
            }
          }
          
          if (sessionToUse) {
            const hasLocalData = await DataAvailabilityService.hasMinimumData();
            
            console.log('📊 AUTO-NAVIGATION: Offline status check:', {
              hasSession: !!sessionToUse,
              hasLocalData: hasLocalData,
              sessionId: sessionToUse.sessionId
            });
            
            if (hasLocalData) {
              console.log('🚀 AUTO-NAVIGATION: Offline + Local data available - ensuring payment methods');
              setLoadingMessage('Verifying offline payment methods...');
              
              // 🔧 CRITICAL OFFLINE FIX: Ensure payment methods are available for offline operations
              try {
                const sessionIdNum = sessionToUse.sessionId ? parseInt(sessionToUse.sessionId) : 0;
                const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                console.log(`✅ Offline auto-navigation: Verified ${paymentMethods.length} payment methods`);
              } catch (paymentError) {
                console.error('❌ Offline auto-navigation: Failed to load payment methods:', paymentError);
              }
              
              setLoadingMessage('Navigating to POS...');
              
              // Small delay to show the navigation message
              setTimeout(() => {
                setLoading(false);
                navigation.navigate('Product', {
                  sessionId: sessionToUse.sessionId ? parseInt(sessionToUse.sessionId) : 0,
                  register: sessionToUse.register,
                });
              }, 500);
            } else {
              console.log('⚠️ AUTO-NAVIGATION: Offline but no local data - user can try manual continue');
              setLoading(false);
              setLoadingMessage('');
            }
          } else {
            console.log('ℹ️ AUTO-NAVIGATION: Offline and no saved session found');
            setLoading(false);
            setLoadingMessage('');
          }
        }
      } catch (error) {
        console.error('❌ AUTO-NAVIGATION: Error checking auto-navigation:', error);
        setLoading(false);
        setLoadingMessage('');
      }
    };
    
    // Run check after initial load and when registers are available
    // Only run once by checking registers length as the trigger
    if (registers.length > 0 || savedSession) {
      // Add small delay to ensure UI is ready
      const timeoutId = setTimeout(() => {
        checkAutoNavigation();
      }, 1500);
      
      return () => clearTimeout(timeoutId);
    }
  }, [registers, savedSession, navigation, dispatch]); // Removed 'loading' and 'refreshing' from dependencies
  */

  const handleLogout = async () => {
    try {
      setLoading(true);
      setLoadingMessage('Clearing cached data...');

      const keysToRemove = [
        'username',
        'user_id',
        'company_id',
        'session_id',
        'password',
        'employee_profile',
        'company_details',
        'config_id',
        'pos_session_id',
        'session_route_id',
        'lastServerAddress',
        'lastDatabase',
        'lastOrderSync',
        '@pos_orders',
        'currentOrderItems',
        'currentSessionInfo',
        'auto_sync_enabled',
        'manual_offline_mode',
        'serverHistory',
        'usernameHistory',
      ];

      await AsyncStorage.multiRemove(keysToRemove);

      await Promise.all([
        CompanyService.clearCompanyData().catch(() => {}),
        EmployeeService.clearEmployeeProfile().catch(() => {}),
        JournalService.clearPaymentData().catch(() => {}),
      ]);

      dispatch(setCurrentItems([]));
    } catch (error) {
      console.warn('Logout cleanup failed:', error);
    } finally {
      setLoading(false);
      setLoadingMessage('');
      dispatch(logout());
      navigation.replace('Login');
    }
  };

  // Helper function to load essential data from server
  const loadEssentialDataFromServer = async (sessionId: string, register: any, isNewSession: boolean = true) => {
    console.log(`🔄 Loading ${isNewSession ? 'fresh' : 'missing'} data from server...`);
    
    try {
      // Always sync products and categories
      setLoadingMessage('Syncing products and categories...');
      console.log('📦 Syncing products and categories...');
      await syncProductsAndCategories();

      // Always load payment methods for the session
      setLoadingMessage('Loading payment methods...');
      console.log('💳 Loading payment methods...');
      const sessionIdNum = parseInt(sessionId, 10);
      const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
      console.log(`✅ Loaded ${paymentMethods.length} payment methods`);

      // Load config orders
      setLoadingMessage('Loading POS config orders...');
      console.log('📋 Loading POS config orders...');
      const orderService = OrderService.getInstance();
      const configOrders = await orderService.loadConfigOrders(register.id);
      console.log(`✅ Loaded ${configOrders.length} orders for config ${register.id}`);

      // Load additional data
      setLoadingMessage('Loading additional data...');
      console.log('🎁 Loading free issue data...');
      await FreeIssueService.fetchAndStoreFreeIssueData();
      
      console.log('💰 Loading pricelists...');
      await fetchAndStorePricelists();

      setLoadingMessage('Finalizing setup...');
      console.log('✅ All data loaded successfully');
    } catch (error) {
      console.error('❌ Error loading data:', error);
      setLoadingMessage('');
      throw error;
    } finally {
      setLoadingMessage('');
    }
  };

  const handleContinueSelling = async () => {
    if (!savedSession.sessionId || !savedSession.register) {
      Alert.alert('No active session', 'Please start a new session.');
      return;
    }

    // Show route confirmation for continue button too
    const routeDisplayName = savedSession.register.session_route_id && Array.isArray(savedSession.register.session_route_id) && savedSession.register.session_route_id.length > 1
      ? savedSession.register.session_route_id[1]
      : 'No Route Assigned';

    Alert.alert(
      'Continue Selling',
      `Assigned Route: ${routeDisplayName}\n\nIs this the correct route?`,
      [
        {
          text: 'Wrong Route - Refresh Page',
          style: 'destructive',
          onPress: async () => {
            console.log('🔄 Refreshing dashboard to reload routes...');
            await onRefresh();
            Alert.alert('Page Refreshed', 'Dashboard has been refreshed. Please select the correct route.');
          },
        },
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'OK - Continue',
          style: 'default',
          onPress: async () => {
            await proceedWithContinueSelling();
          },
        },
      ],
      { cancelable: false }
    );
  };

  const proceedWithContinueSelling = async () => {
    if (!savedSession.sessionId || !savedSession.register) {
      return;
    }

    try {
      setLoading(true);
      setLoadingMessage('Checking local data...');
      console.log('🔄 CONTINUE SESSION - Checking local data availability...');
      console.log('Session Info:', {
        sessionId: savedSession.sessionId,
        registerName: savedSession.register?.name,
        registerId: savedSession.register?.id
      });

      // Quick check: Do we have basic data locally?
      const hasLocalData = await DataAvailabilityService.hasMinimumData();
      
      if (hasLocalData) {
        console.log('✅ CONTINUE: Local data available - ensuring payment methods are loaded');
        setLoadingMessage('Verifying payment methods...');
        
        // 🔧 CRITICAL FIX: Always ensure payment methods are loaded even with local data
        try {
          const sessionIdNum = parseInt(savedSession.sessionId, 10);
          const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
          console.log(`✅ Verified ${paymentMethods.length} payment methods for continue selling`);
        } catch (paymentError) {
          console.error('❌ Failed to load payment methods for continue selling:', paymentError);
        }
        
        setLoadingMessage('Opening POS...');
        
        // Navigate directly to ProductScreen
        navigation.navigate('Product', {
          sessionId: savedSession.sessionId,
          register: savedSession.register,
        });
      } else {
        console.log('⚠️ CONTINUE: Missing local data - loading from server first');
        setLoadingMessage('Loading missing data...');
        
        // Load missing data from server
        await loadEssentialDataFromServer(savedSession.sessionId, savedSession.register, false);
        
        setLoadingMessage('Opening POS...');
        navigation.navigate('Product', {
          sessionId: savedSession.sessionId,
          register: savedSession.register,
        });
      }
    } catch (error) {
      console.error('❌ Error in handleContinueSelling:', error);
      Alert.alert(
        'Error',
        'Failed to continue session. Please try again or start a new session.',
        [
          { text: 'Try Again', onPress: () => handleContinueSelling(), style: 'default' },
          { text: 'Cancel', style: 'cancel' }
        ]
      );
    } finally {
      setLoading(false);
      setLoadingMessage('');
    }
  };

  const getSessionStatusColor = (state?: string, duration?: number) => {
    if (state === 'opened' && duration && duration > 3) { return '#dc3545'; } // red for long sessions
    if (state === 'opened' && duration && duration > 1) { return '#ffc107'; } // yellow for medium sessions
    if (state === 'opened') { return '#28a745'; } // green for normal sessions
    if (state === 'opening_control') { return '#17a2b8'; } // blue for opening control
    if (state === 'closing_control') { return '#6c757d'; } // gray for closing control
    return '#6c757d'; // default gray
  };

  const getSessionStatusIcon = (state?: string) => {
    switch (state) {
      case 'opened': return 'point-of-sale';
      case 'opening_control': return 'lock-open';
      case 'closing_control': return 'lock-outline';
      default: return 'store';
    }
  };

  const renderRegisterCard = (register: POSRegister) => {
    const hasActiveSession = register.current_session_id &&
      (register.current_session_state === 'opened' ||
        register.current_session_state === 'opening_control');

    const lastBalance = register.last_session_closing_cash !== undefined
      ? `Last balance: LKR ${register.last_session_closing_cash.toFixed(2)}`
      : 'No previous session';

    // Get route name from session_route_id
    const routeName = register.session_route_id && Array.isArray(register.session_route_id) && register.session_route_id.length > 1
      ? register.session_route_id[1]
      : 'No Route Assigned';

    const getSessionStatusText = () => {
      if (hasActiveSession) {
        if (register.current_session_state === 'opened') {
          return 'Session Active';
        } else if (register.current_session_state === 'opening_control') {
          return 'Opening Control';
        }
      }
      return 'No Active Session';
    };

    const getSessionStatusColor = () => {
      if (hasActiveSession) {
        if (register.current_session_state === 'opened') {
          return '#28a745'; // Green for active
        } else if (register.current_session_state === 'opening_control') {
          return '#ffc107'; // Yellow for opening control
        }
      }
      return '#6c757d'; // Gray for inactive
    };

    return (
      <View style={styles.registerCard}>
        <View style={styles.registerInfo}>
          <View style={styles.registerHeader}>
            <Text style={styles.cashierText}>
              {register.name}
            </Text>
            <View style={[styles.statusBadge, { backgroundColor: getSessionStatusColor() }]}>
              <Text style={styles.statusText}>{getSessionStatusText()}</Text>
            </View>
          </View>
          <Text style={styles.balanceText}>{lastBalance}</Text>
          {hasActiveSession && register.current_session_id && (
            <Text style={styles.sessionInfo}>
              Session ID: {register.current_session_id[0]}
            </Text>
          )}
          <View style={styles.routeContainer}>
            <Text style={styles.routeLabel}>Route:</Text>
            <Text style={[styles.routeText, !register.session_route_id && styles.noRouteText]}>
              {routeName}
            </Text>
          </View>
        </View>
        <TouchableOpacity
          style={[
            styles.sessionButton,
            hasActiveSession ? styles.continueSessionButton : styles.newSessionButton,
            actioning === register.id && styles.buttonLoading,
          ]}
          onPress={async () => {
            // Show route confirmation dialog
            const routeDisplayName = register.session_route_id && Array.isArray(register.session_route_id) && register.session_route_id.length > 1
              ? register.session_route_id[1]
              : 'No Route Assigned';

            Alert.alert(
              hasActiveSession ? 'Continue Session' : 'Start New Session',
              `Assigned Route: ${routeDisplayName}\n\nIs this the correct route?`,
              [
                {
                  text: 'Wrong Route - Refresh Page',
                  style: 'destructive',
                  onPress: async () => {
                    console.log('🔄 Refreshing dashboard to reload routes...');
                    await onRefresh();
                    Alert.alert('Page Refreshed', 'Dashboard has been refreshed. Please select the correct route.');
                  },
                },
                {
                  text: 'Cancel',
                  style: 'cancel',
                },
                {
                  text: 'OK - Continue',
                  style: 'default',
                  onPress: async () => {
                    // Original button logic
                    if (hasActiveSession && register.current_session_id) {
              // Clear blocked customers from previous session if session ID changed
              try {
                const previousSessionId = await AsyncStorage.getItem('pos_session_id');
                const newSessionId = register.current_session_id[0].toString();
                if (previousSessionId && previousSessionId !== newSessionId) {
                  console.log('🧹 Clearing blocked customers from previous session:', previousSessionId);
                  const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
                  await NotVisitReasonsService.clearBlockedCustomersForSession(parseInt(previousSessionId, 10));
                }
              } catch (error) {
                console.warn('⚠️ Failed to clear previous session blocked customers:', error);
              }
              
              await AsyncStorage.setItem('pos_session_id', register.current_session_id[0].toString());
              await AsyncStorage.setItem('config_id', register.id.toString());

              // Store the session_route_id when continuing a session
              if (register.session_route_id && Array.isArray(register.session_route_id) && register.session_route_id.length > 0) {
                await AsyncStorage.setItem('session_route_id', register.session_route_id[0].toString());
                console.log('✅ Stored session_route_id for continuing session:', register.session_route_id[0]);
              }

              // 🔧 Validate session data after storing
              await validateSessionData();

              try {
                await syncProductsAndCategories();
                
                // 🔧 CRITICAL FIX: Load payment methods for continuing session
                console.log('💳 Loading payment methods for continuing session...');
                const sessionIdNum = register.current_session_id[0];
                const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                console.log(`✅ Loaded ${paymentMethods.length} payment methods for continuing session`);
                
                navigation.navigate('Product', {
                  register,
                  sessionId: register.current_session_id[0],
                });
              } catch (syncError) {
                console.error('Sync failed for continuing session:', syncError);
                
                // Even if sync fails, try to load payment methods
                try {
                  console.log('💳 Attempting to load payment methods despite sync error...');
                  const sessionIdNum = register.current_session_id[0];
                  const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                  console.log(`✅ Loaded ${paymentMethods.length} payment methods as fallback`);
                } catch (paymentError) {
                  console.error('❌ Failed to load payment methods:', paymentError);
                }
                
                // Don't block continuing session if sync fails - user can try to sync manually
                navigation.navigate('Product', {
                  register,
                  sessionId: register.current_session_id[0],
                });
              }
            } else {
                      await handleRegisterAction(register);
                    }
                  },
                },
              ],
              { cancelable: false }
            );
          }}
          disabled={loading || actioning === register.id}
        >
          {actioning === register.id ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Text style={styles.sessionButtonText}>
                {hasActiveSession ? 'Continue Session' : 'New Session'}
              </Text>
              {!hasActiveSession && (
                <Text style={styles.sessionButtonSubtext}>
                  Tap to start a new POS session
                </Text>
              )}
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  const syncProductsAndCategories = React.useCallback(async () => {
    try {
      setLoading(true);

      console.log('🔄 Starting product and category sync...');

      // Run operations sequentially to avoid database writer conflicts
      console.log('📦 Syncing products and categories...');
      const { products, categories, lots } = await ProductService.syncWithServer();
      console.log(`✅ Synced ${products.length} products, ${categories.length} categories, ${lots.length} lots`);

      // Wait for products to complete before starting free issue data
      console.log('🎁 Syncing free issue data...');
      await FreeIssueService.fetchAndStoreFreeIssueData();
      console.log('✅ Free issue data synced');

      console.log('🎉 Product sync completed successfully');
    } catch (e) {
      console.error('❌ Product sync failed:', e);
      Alert.alert('Sync Error', 'Failed to sync products and categories. Please check your internet connection and try again.');
      throw e; // Re-throw to prevent navigation if sync fails
    } finally {
      setLoading(false);
    }
  }, []);

  // 🆕 Test function for new order reference format
  const testOrderReference = async () => {
    try {
      const sessionInfo = await AsyncStorage.getItem('session_id');
      const configInfo = await AsyncStorage.getItem('config_id');

      const sessionId = sessionInfo ? parseInt(sessionInfo, 10) : 1;
      const configId = configInfo ? parseInt(configInfo, 10) : 1;

      console.log('🔢 Testing order reference generation...');

      // Generate a test reference
      const newReference = await OrderReferenceService.generateOrderReference(sessionId, configId);

      // Get current stats
      const referenceStats = await OrderReferenceService.getReferenceStats();

      Alert.alert(
        'Order Reference Test',
        `Generated Reference: ${newReference}\n\n` +
        `Current Day Sequence: ${referenceStats.daySequence}\n` +
        `Last Date: ${referenceStats.lastDate || 'None'}\n` +
        `Today's Orders: ${referenceStats.todayOrderCount}\n\n` +
        'Format: Order [Session]-[Day]-[OrderNum]\n' +
        `Session: ${String(sessionId).padStart(5, '0')}\n` +
        `Day: ${String(referenceStats.daySequence).padStart(3, '0')}\n` +
        `Order: ${String(referenceStats.todayOrderCount + 1).padStart(4, '0')}`,
        [
          {
            text: 'Reset Day Sequence',
            style: 'destructive',
            onPress: async () => {
              await OrderReferenceService.resetDaySequence();
              Alert.alert('Success', 'Day sequence reset to 001');
            },
          },
          { text: 'OK', style: 'default' },
        ]
      );
    } catch (error) {
      console.error('❌ Error testing order reference:', error);
      Alert.alert('Error', 'Failed to test order reference generation');
    }
  };

  return (
    <OfflineWrapper 
      screenName="Dashboard" 
      requiresData={['customers', 'products', 'paymentMethods']}
      showOfflineIndicator={false} // We handle offline indicator manually
    >
      <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity style={styles.menuButton}>
            <UserIcon width={28} height={28} color="#fff" />
          </TouchableOpacity>
        </View>
        <Text style={styles.headerTitle}>hi, {username}</Text>
        <View style={styles.headerRight}>
          {!isOnline && (
            <View style={styles.offlineIndicator}>
              <WifiOffIcon width={16} height={16} color="#fff" />
              <Text style={styles.offlineText}>Offline</Text>
            </View>
          )}
          <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
            <LogOutIcon width={30} height={30} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#875A7B']}
            tintColor="#875A7B"
          />
        }
      >
        {/* Date and Sync Info */}
        <View style={styles.dateContainer}>
          <View style={styles.dateLeft}>
            <CalendarIcon width={24} height={24} color="#666" />
            <Text style={styles.dateText}>
              {formatDate(new Date())}
            </Text>
          </View>
          {lastOrderSync && (
            <Text style={styles.syncText}>
              Last sync: {formatSriLankanDateTime(lastOrderSync, 'time')}
            </Text>
          )}
        </View>

        {/* Stats Section */}
        <View style={styles.statsContainer}>
          <View style={styles.statsCard}>
            <Text style={styles.statsTitle}>Today's Orders</Text>
            <Text style={styles.statsValue}>{stats.today.orderCount}</Text>
            <Text style={styles.statsSubtitle}>Total Sales</Text>
            <Text style={styles.statsAmount}>{stats.today.totalSales.toFixed(2)} Rs</Text>
          </View>
          <View style={styles.statsCard}>
            <Text style={styles.statsTitle}>Monthly Orders</Text>
            <Text style={styles.statsValue}>{stats.monthly.orderCount}</Text>
            <Text style={styles.statsSubtitle}>Total Sales</Text>
            <Text style={styles.statsAmount}>{stats.monthly.totalSales.toFixed(2)} Rs</Text>
          </View>
        </View>

        {/* Register Cards */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#875A7B" />
            <Text style={styles.loadingText}>
              {loadingMessage || 'Loading registers...'}
            </Text>
          </View>
        ) : registers.length > 0 ? (
          registers.map(register => (
            <React.Fragment key={register.id}>
              {renderRegisterCard(register)}
            </React.Fragment>
          ))
        ) : (
          <View style={styles.noRegistersContainer}>
            <ShoppingCartIcon width={48} height={48} color="#ccc" />
            <Text style={styles.noRegistersText}>No registers found</Text>
          </View>
        )}
      </ScrollView>

      {/* Opening Cash Modal */}
      <Modal
        visible={showCashModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowCashModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Opening Control</Text>
            <Text style={styles.modalLabel}>Opening cash</Text>
            <TextInput
              style={styles.modalInput}
              keyboardType="numeric"
              value={cashInput}
              onChangeText={setCashInput}
              placeholder="0"
              autoFocus
            />
            <Text style={styles.modalLabel}>Opening note</Text>
            <TextInput
              style={[styles.modalInput, { height: 100, textAlignVertical: 'top' }]}
              value={noteInput}
              onChangeText={setNoteInput}
              placeholder="Add an opening note..."
              multiline
            />
            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                style={styles.openButton}
                onPress={handleCashModalConfirm}
                disabled={isNaN(parseFloat(cashInput))}
              >
                <Text style={styles.buttonText}>Open Register</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      {currentItems.length > 0 && savedSession.sessionId && (
        <TouchableOpacity
          style={styles.continueButton}
          onPress={handleContinueSelling}
        >
          <ShoppingCartIcon width={24} height={24} color="#fff" />
          <Text style={styles.buttonText}>Continue Order ({currentItems.length} items)</Text>
        </TouchableOpacity>
      )}
    </SafeAreaView>
    </OfflineWrapper>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  scrollContent: {
    flex: 1,
  },
  header: {
    backgroundColor: '#875A7B',
    paddingVertical: 16,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeft: {
    width: 60,
    alignItems: 'flex-start',
  },
  headerRight: {
    width: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    color: '#fff',
    fontWeight: '500',
    textAlign: 'center',
    flex: 1,
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  dateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateText: {
    marginLeft: 8,
    fontSize: 16,
    color: '#444',
  },
  syncText: {
    fontSize: 12,
    color: '#666',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 8,
  },
  offlineText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  statsContainer: {
    flexDirection: 'row',
    padding: 16,
    justifyContent: 'space-between',
  },
  statsCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 16,
    marginHorizontal: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  statsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#875A7B',
    marginBottom: 8,
  },
  statsValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 8,
  },
  statsSubtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  statsAmount: {
    fontSize: 18,
    fontWeight: '600',
    color: '#4a90e2',
  },
  registerCard: {
    backgroundColor: '#fff',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e9ecef',
  },
  registerInfo: {
    marginBottom: 12,
  },
  registerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cashierText: {
    fontSize: 16,
    color: '#444',
    marginBottom: 4,
  },
  balanceText: {
    fontSize: 14,
    color: '#666',
  },
  sessionInfo: {
    fontSize: 12,
    color: '#888',
    marginTop: 4,
  },
  routeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#e9ecef',
  },
  routeLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#875A7B',
    marginRight: 8,
  },
  routeText: {
    fontSize: 14,
    color: '#444',
    fontWeight: '500',
  },
  noRouteText: {
    color: '#dc3545',
    fontStyle: 'italic',
  },
  sessionButton: {
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12,
  },
  newSessionButton: {
    backgroundColor: '#28a745',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  sessionButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  sessionButtonSubtext: {
    color: '#fff',
    fontSize: 12,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 20,
    width: '85%',
    maxWidth: 400,
    alignItems: 'stretch',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '500',
    color: '#875A7B',
    marginBottom: 20,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    padding: 12,
    marginBottom: 16,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  modalButtonRow: {
    marginTop: 20,
  },
  openButton: {
    backgroundColor: '#28a745',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  continueButton: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: '#4a90e2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  continueSessionButton: {
    backgroundColor: '#875A7B',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12,
  },
  menuButton: {
    padding: 8,
  },
  logoutButton: {
    padding: 2,
    borderWidth: 1,
    borderColor: '#fff',
    borderRadius: 10,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#875A7B',
    fontSize: 16,
    marginTop: 16,
  },
  noRegistersContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noRegistersText: {
    color: '#666',
    fontSize: 16,
    marginTop: 16,
  },
  statusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  statusText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  buttonLoading: {
    opacity: 0.7,
  },
});

export default DashboardScreen;

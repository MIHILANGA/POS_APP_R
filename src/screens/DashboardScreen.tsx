import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Alert, Modal, TextInput, RefreshControl, Platform, BackHandler } from 'react-native';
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
import database from '../database';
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
import { appColors, appRadii, appShadows, appSpacing, appTypography } from '../theme/appTheme';
import { scale, moderateScale } from '../utils/responsive';
import { useAppTheme } from '../theme/ThemeProvider';
import AppUpdateService, { AppUpdateInfo } from '../services/AppUpdateService';
import MobileFeatureConfigService from '../services/MobileFeatureConfigService';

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
  const { isDarkMode, toggleTheme } = useAppTheme();
  const dispatch = useDispatch();
  const username = useSelector((state: RootState) => state.auth.username);
  const selectedConfigId = useSelector((state: RootState) => state.auth.selectedConfigId);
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
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadProgressText, setDownloadProgressText] = useState('');
  const [downloadedApkPath, setDownloadedApkPath] = useState<string | null>(null);

  const autoNavigationAttempted = useRef(false);
  const hasCheckedUpdateRef = useRef(false);
  const currentItems = useSelector(selectCurrentItems);
  const savedSession = useSelector(selectSessionInfo);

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

  const fetchAndStorePricelists = React.useCallback(async () => {
    console.log('?? Starting pricelist sync...');
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) {
        console.log('?? Missing server or session info, skipping pricelist sync');
        return;
      }

      const pricelistService = PricelistService.getInstance();
      const { pricelists, pricelistItems } = await pricelistService.fetchAndStorePricelists();

      console.log(`? Pricelist sync completed: ${pricelists.length} pricelists, ${pricelistItems.length} items`);

      const pricelistStats = await pricelistService.getPricelistStats();
      console.log('?? Pricelist Stats:', pricelistStats);

    } catch (e) {
      console.error('? Error fetching/storing pricelists:', e);
    }
  }, []);

  useEffect(() => {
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

          // ?? DISABLED: Auto-navigation to ProductScreen
          // User must click "Continue Session" or "New Session" button to navigate
          // if (savedItems && sessionInfo.sessionId && sessionInfo.register) {
          //   navigation.replace('Product', {
          //     sessionId: sessionInfo.sessionId,
          //     register: sessionInfo.register,
          //   });
          // }
        }
        await fetchAndStorePricelists();
      } catch (error) {
        console.error('Error loading saved state:', error);
      }
    };

    checkSavedState();
  }, [dispatch, navigation, fetchAndStorePricelists]);

  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    return { serverAddress, session_id };
  };

  const validateSessionData = async () => {
    const [posSessionId, configId, sessionRouteId, serverAddress, sessionId] = await Promise.all([
      AsyncStorage.getItem('pos_session_id'),
      AsyncStorage.getItem('config_id'),
      AsyncStorage.getItem('session_route_id'),
      AsyncStorage.getItem('lastServerAddress'),
      AsyncStorage.getItem('session_id'),
    ]);

    console.log('?? Session Data Validation:', {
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

  const fetchRegisters = React.useCallback(async () => {
    setLoading(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) { throw new Error('Missing server or session info'); }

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

        // Filter by selectedConfigId if available
        const filteredRegisters = selectedConfigId
          ? registersWithSessions.filter(r => r.id === selectedConfigId)
          : registersWithSessions;

        setRegisters(filteredRegisters);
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

  const handleRegisterAction = async (register: any) => {
    setActioning(register.id);
    try {
      const netInfo = await NetInfo.fetch();
      const connectionType = netInfo.type;
      const effectiveType = (netInfo.details as any)?.cellularGeneration;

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
        console.log('? Network quality check passed:', effectiveType);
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
      if (!serverAddress || !session_id) { throw new Error('Missing server or session info'); }

      let sessionId = register.current_session_id ? register.current_session_id[0] : null;
      let sessionState = register.current_session_state;
      let cashControl = register.cash_control;

      await AsyncStorage.setItem('config_id', register.id.toString());
      try {
        await MobileFeatureConfigService.fetchAndStoreConfig(register.id);
      } catch (cfgErr) {
        console.log('MobileFeatureConfigService fetch error:', cfgErr);
      }

      if (register.session_route_id && Array.isArray(register.session_route_id) && register.session_route_id.length > 0) {
        await AsyncStorage.setItem('session_route_id', register.session_route_id[0].toString());
        console.log('? Stored session_route_id:', register.session_route_id[0]);
      } else {
        console.log('?? No session_route_id found for register:', register.name);
      }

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

      if (sessionState === 'opening_control' && cashControl) {
        setPendingSession({ sessionId, register });
        setShowCashModal(true);
        setActioning(null);
        return;
      }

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

      const verifiedOpen = await ensureBackendSessionOpened(serverAddress, session_id, sessionId);
      if (!verifiedOpen.ok) {
        Alert.alert(
          'Session Not Started',
          verifiedOpen.error || 'Could not confirm the session started in Odoo (missing start date). Please try again.'
        );
        setActioning(null);
        return;
      }

      console.log('?? Storing session ID in AsyncStorage:', sessionId);

      try {
        const previousSessionId = await AsyncStorage.getItem('pos_session_id');
        if (previousSessionId && previousSessionId !== sessionId.toString()) {
          console.log('?? Clearing blocked customers from previous session:', previousSessionId);
          const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
          await NotVisitReasonsService.clearBlockedCustomersForSession(parseInt(previousSessionId, 10));
        }
      } catch (error) {
        console.warn('?? Failed to clear previous session blocked customers:', error);
      }

      await AsyncStorage.setItem('pos_session_id', sessionId.toString());

      console.log('?? NEW SESSION - Loading fresh data from server...');
      console.log('New Session Info:', {
        sessionId: sessionId,
        registerName: register.name,
        registerId: register.id
      });
      setLoadingMessage('Loading fresh data from server...');

      try {
        await loadEssentialDataFromServer(sessionId.toString(), register, true);
        console.log('? NEW SESSION: Fresh data loaded successfully');
      } catch (dataError) {
        console.error('? Failed to load data from server:', dataError);
        Alert.alert(
          'Data Loading Failed',
          'Failed to load data from server. You can continue but some features may not work properly.',
          [
            { text: 'Continue Anyway', style: 'default' },
            { text: 'Retry', onPress: () => handleRegisterAction(register), style: 'cancel' }
          ]
        );
      }

      await validateSessionData();
      navigation.navigate('Product', { register, sessionId });

    } catch (e) {
      console.error('? Error in handleRegisterAction:', e);
      Alert.alert('Error', 'Failed to open register.');
      setActioning(null);
    }
  };

  const handleCashModalConfirm = async () => {
    if (!pendingSession) { return; }
    setShowCashModal(false);
    setActioning(pendingSession.register.id);

    try {
      const netInfo = await NetInfo.fetch();
      const connectionType = netInfo.type;
      const effectiveType = (netInfo.details as any)?.cellularGeneration;

      if (connectionType === 'cellular') {
        if (effectiveType === '2g' || !effectiveType) {
          Alert.alert(
            'Poor Network Connection',
            'Session cannot be started with 2G or weak signal. Please ensure you have at least 3G, 4G, or 5G connection to properly sync products, customers, payment methods, and session details.',
            [{ text: 'OK' }]
          );
          setActioning(null);
          setPendingSession(null);
          setShowCashModal(true);
          return;
        }
        console.log('? Network quality check passed:', effectiveType);
      } else if (connectionType === 'none' || connectionType === 'unknown') {
        Alert.alert(
          'No Internet Connection',
          'Session cannot be started without internet connection. Please connect to mobile data (3G+) or WiFi to sync data properly.',
          [{ text: 'OK' }]
        );
        setActioning(null);
        setPendingSession(null);
        setShowCashModal(true);
        return;
      }

      const { serverAddress, session_id } = await getSessionInfo();
      const { sessionId, register } = pendingSession;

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

      const verifiedOpen = await ensureBackendSessionOpened(serverAddress, session_id, sessionId);
      if (!verifiedOpen.ok) {
        Alert.alert(
          'Session Not Started',
          verifiedOpen.error || 'Could not confirm the session started in Odoo (missing start date). Please try again.'
        );
        setActioning(null);
        setPendingSession(null);
        return;
      }
      console.log('?? Storing session ID in AsyncStorage:', sessionId);

      try {
        const previousSessionId = await AsyncStorage.getItem('pos_session_id');
        if (previousSessionId && previousSessionId !== sessionId.toString()) {
          console.log('?? Clearing blocked customers from previous session:', previousSessionId);
          const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
          await NotVisitReasonsService.clearBlockedCustomersForSession(parseInt(previousSessionId, 10));
        }
      } catch (error) {
        console.warn('?? Failed to clear previous session blocked customers:', error);
      }

      await AsyncStorage.setItem('pos_session_id', sessionId.toString());

      console.log('?? Loading fresh data from server for new session with cash control...');
      try {
        await loadEssentialDataFromServer(sessionId.toString(), pendingSession.register, true);
        console.log('? All fresh data loaded successfully for new session with cash control');
      } catch (dataError) {
        console.error('? Failed to load essential data from server:', dataError);
        Alert.alert(
          'Data Loading Error',
          'Failed to load essential data from server. This may affect POS functionality.',
          [
            { text: 'Continue Anyway', style: 'default' },
            { text: 'Retry', onPress: () => handleCashModalConfirm(), style: 'cancel' }
          ]
        );
      }

      await validateSessionData();

      navigation.navigate('Product', { register, sessionId });
      setPendingSession(null);

    } catch (e) {
      console.error('? Error in handleCashModalConfirm:', e);
      Alert.alert('Error', 'Failed to open register.');
      setActioning(null);
      setPendingSession(null);
    }
  };

  const ensureBackendSessionOpened = async (
    serverAddress: string | null,
    session_id: string | null,
    sessionId: number
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!serverAddress || !session_id) {
      return { ok: false, error: 'Missing server address or session cookie.' };
    }
    const readSession = async () => {
      const res = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.session',
            method: 'read',
            args: [[sessionId]],
            kwargs: { fields: ['id', 'state', 'start_at'] },
          },
          id: new Date().getTime(),
        }),
        credentials: 'include',
      });
      const data = await res.json();
      return data?.result?.[0] || null;
    };

    try {
      let sessionRecord = await readSession();
      if (sessionRecord && sessionRecord.state === 'opened' && sessionRecord.start_at) {
        return { ok: true };
      }

      // Retry action_pos_session_open if state is not 'opened' or start_at is missing
      const openRes = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/action_pos_session_open`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.session',
            method: 'action_pos_session_open',
            args: [[sessionId]],
            kwargs: {},
          },
          id: new Date().getTime(),
        }),
        credentials: 'include',
      });
      const openData = await openRes.json();
      if (openData?.error) {
        return {
          ok: false,
          error: openData.error?.data?.message || 'Backend failed to open POS session.',
        };
      }

      sessionRecord = await readSession();
      if (sessionRecord && sessionRecord.state === 'opened' && sessionRecord.start_at) {
        return { ok: true };
      }

      return {
        ok: false,
        error: `Backend session state is "${sessionRecord?.state || 'unknown'}" without a start date.`,
      };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Network error while verifying session start in Odoo.',
      };
    }
  };

  const loadStats = React.useCallback(async () => {
    try {
      console.log('?? Loading dashboard statistics...');
      const netInfo = await NetInfo.fetch();
      if (netInfo.isConnected) {
        try {
          const dashboardStatsService = DashboardStatsService.getInstance();
          const odooStats = await dashboardStatsService.getDashboardStats();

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

          console.log('? Dashboard stats loaded from Odoo successfully');
          return;
        } catch (odooError) {
          console.log('?? Failed to fetch from Odoo, falling back to local data:', odooError);
        }
      }

      console.log('?? Loading stats from local database...');
      const orderService = OrderService.getInstance();
      const { serverAddress, session_id } = await getSessionInfo();
      const config_id = await AsyncStorage.getItem('config_id');


      if (serverAddress && session_id && config_id) {
        console.log('?? Have session info - syncing with local database...');
        try {
          await orderService.syncWithServer();
        } catch (syncError) {
          console.log('?? Local sync failed (expected on first login):', syncError);
        }
      } else {
        console.log('?? Missing session info - using existing local data only');
      }

      try {
        const todayStats = await orderService.getTodayStats();
        const monthlyStats = await orderService.getMonthlyStats();
        const lastSync = await orderService.getLastSyncTimestamp();

        console.log('?? Local stats loaded:', {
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
        console.log('?? Error getting local stats:', statsError);
        setStats({
          today: { orderCount: 0, totalSales: 0 },
          monthly: { orderCount: 0, totalSales: 0 },
        });
      }
    } catch (error) {
      console.error('? Error loading stats:', error);
      setStats({
        today: { orderCount: 0, totalSales: 0 },
        monthly: { orderCount: 0, totalSales: 0 },
      });

      if (error instanceof Error &&
        !error.message.includes('Network') &&
        !error.message.includes('Missing server address, session ID, or config ID') &&
        !error.message.includes('Missing basic session info') &&
        !error.message.includes('Missing server address, session ID, or user ID')) {
        Alert.alert('Error', 'Failed to load order statistics');
      }
    }
  }, []);

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchRegisters();
      await loadStats();
      await fetchAndStorePricelists();
    } catch (error) {
      console.error('Error during refresh:', error);
    } finally {
      setRefreshing(false);
    }
  }, [fetchRegisters, loadStats, fetchAndStorePricelists]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);

      if (online) {
        console.log('?? DashboardScreen - Network came online, but automatic stats reload is DISABLED');
      }
    });

    return () => unsubscribe();
  }, []);



  useEffect(() => {
    const findActiveRegister = () => {
      const active = registers.find(r => r.current_session_id);
      setActiveRegister(active || null);
    };
    findActiveRegister();
  }, [registers]);

  const checkForUpdates = React.useCallback(async () => {
    try {
      const info = await AppUpdateService.checkForUpdate();
      if (info.hasUpdate && info.apkUrl) {
        setUpdateInfo(info);
        setShowUpdateModal(true);
      }
    } catch (e) {
      console.log('Update check error (non-blocking):', e);
    }
  }, []);

  const handleStartDownload = async () => {
    if (!updateInfo?.apkUrl) return;
    setIsDownloadingUpdate(true);
    setDownloadProgress(0);
    setDownloadProgressText('Connecting...');
    setDownloadedApkPath(null);

    const result = await AppUpdateService.downloadAndInstall(
      updateInfo.apkUrl,
      (percent, writtenMb, totalMb) => {
        setDownloadProgress(percent);
        setDownloadProgressText(`${writtenMb} MB / ${totalMb} MB (${percent}%)`);
      }
    );

    setIsDownloadingUpdate(false);
    if (result.success && result.filePath) {
      setDownloadedApkPath(result.filePath);
      setDownloadProgress(100);
      setDownloadProgressText('Download Complete!');
    } else {
      Alert.alert(
        'In-App Download Failed',
        'Could not complete in-app download. Open in browser instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Browser', onPress: () => AppUpdateService.openDownloadUrl(updateInfo.apkUrl!) },
        ]
      );
    }
  };

  const handleInstallDownloadedApk = async () => {
    if (downloadedApkPath) {
      await AppUpdateService.installLocalApk(downloadedApkPath);
    } else if (updateInfo?.apkUrl) {
      await handleStartDownload();
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      onRefresh();
      if (!hasCheckedUpdateRef.current) {
        hasCheckedUpdateRef.current = true;
        checkForUpdates();
      }
    }, [onRefresh, checkForUpdates])
  );

  useEffect(() => {
    const unsubscribeBeforeRemove = navigation.addListener('beforeRemove', (event: any) => {
      event.preventDefault();
    });

    return unsubscribeBeforeRemove;
  }, [navigation]);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    const onBackPress = () => true;
    const backHandlerSubscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => backHandlerSubscription.remove();
  }, []);

  // ? DISABLED: Auto-navigation check
  // User must manually click "Continue Session" or "New Session" button
  /*
  useEffect(() => {
    const checkAutoNavigation = async () => {
      // Prevent repeated checks
      if (autoNavigationAttempted.current) {
        console.log('?? AUTO-NAVIGATION: Already attempted, skipping...');
        return;
      }
      
      try {
        autoNavigationAttempted.current = true;
        console.log('?? AUTO-NAVIGATION: Checking for opened session...');
        
        // Show loading during auto-navigation check
        setLoading(true);
        setLoadingMessage('Checking for active session...');
        
        // Check network status first
        const netInfo = await NetInfo.fetch();
        console.log('?? AUTO-NAVIGATION: Network status:', { isOnline: netInfo.isConnected });
        
        if (netInfo.isConnected && registers.length > 0) {
          // ONLINE: Use fetched registers data
          console.log('?? AUTO-NAVIGATION: Online - checking fetched registers');
          
          const openedRegister = registers.find(register => 
            register.current_session_id && 
            register.current_session_state === 'opened'
          );
          
          if (openedRegister) {
            console.log('? AUTO-NAVIGATION: Found opened session from server:', {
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
              console.log('?? AUTO-NAVIGATION: Online + Local data available - ensuring payment methods loaded');
              setLoadingMessage('Verifying payment methods...');
              
              // ?? CRITICAL FIX: Ensure payment methods are loaded before auto-navigation
              try {
                const sessionIdNum = openedRegister.current_session_id[0];
                const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                console.log(`? Auto-navigation: Verified ${paymentMethods.length} payment methods`);
              } catch (paymentError) {
                console.error('? Auto-navigation: Failed to load payment methods:', paymentError);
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
              console.log('?? AUTO-NAVIGATION: Online but no local data - user can manually continue');
              setLoading(false);
              setLoadingMessage('');
            }
          } else {
            console.log('?? AUTO-NAVIGATION: Online but no opened session found');
            setLoading(false);
            setLoadingMessage('');
          }
        } else {
          // OFFLINE: Check saved session info from AsyncStorage/Redux
          console.log('?? AUTO-NAVIGATION: Offline - checking saved session info');
          
          // Try to get saved session from Redux first
          const savedSessionInfo = savedSession;
          let sessionToUse = null;
          
          if (savedSessionInfo?.sessionId && savedSessionInfo?.register) {
            console.log('? AUTO-NAVIGATION: Found saved session in Redux:', {
              sessionId: savedSessionInfo.sessionId,
              registerName: savedSessionInfo.register?.name
            });
            sessionToUse = savedSessionInfo;
          } else {
            // Try to get session info from AsyncStorage as fallback
            console.log('?? AUTO-NAVIGATION: Checking AsyncStorage for session info...');
            
            const [storedSessionId, storedConfigId, storedSessionRouteId] = await Promise.all([
              AsyncStorage.getItem('pos_session_id'),
              AsyncStorage.getItem('config_id'),
              AsyncStorage.getItem('session_route_id')
            ]);
            
            if (storedSessionId && storedConfigId) {
              console.log('? AUTO-NAVIGATION: Found session info in AsyncStorage:', {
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
            
            console.log('?? AUTO-NAVIGATION: Offline status check:', {
              hasSession: !!sessionToUse,
              hasLocalData: hasLocalData,
              sessionId: sessionToUse.sessionId
            });
            
            if (hasLocalData) {
              console.log('?? AUTO-NAVIGATION: Offline + Local data available - ensuring payment methods');
              setLoadingMessage('Verifying offline payment methods...');
              
              // ?? CRITICAL OFFLINE FIX: Ensure payment methods are available for offline operations
              try {
                const sessionIdNum = sessionToUse.sessionId ? parseInt(sessionToUse.sessionId) : 0;
                const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                console.log(`? Offline auto-navigation: Verified ${paymentMethods.length} payment methods`);
              } catch (paymentError) {
                console.error('? Offline auto-navigation: Failed to load payment methods:', paymentError);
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
              console.log('?? AUTO-NAVIGATION: Offline but no local data - user can try manual continue');
              setLoading(false);
              setLoadingMessage('');
            }
          } else {
            console.log('?? AUTO-NAVIGATION: Offline and no saved session found');
            setLoading(false);
            setLoadingMessage('');
          }
        }
      } catch (error) {
        console.error('? AUTO-NAVIGATION: Error checking auto-navigation:', error);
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
      const { Q } = await import('@nozbe/watermelondb');
      const [unsyncedOrdersCount, unsyncedPaymentsCount] = await Promise.all([
        database.collections.get('orders').query(Q.where('is_synced', false)).fetchCount(),
        database.collections.get('customer_payments').query(Q.where('is_synced', false)).fetchCount(),
      ]);

      if (unsyncedOrdersCount > 0 || unsyncedPaymentsCount > 0) {
        Alert.alert(
          'Unsynced Data Warning',
          `You have ${unsyncedOrdersCount} unsynced order(s) and ${unsyncedPaymentsCount} unsynced payment(s) on this device.\n\nLogging out is not recommended until you sync them.`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Logout Anyway', style: 'destructive', onPress: () => performLogout() },
          ]
        );
        return;
      }
    } catch (checkError) {
      console.warn('Could not check unsynced data before logout:', checkError);
    }

    await performLogout();
  };

  const performLogout = async () => {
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
        CompanyService.clearCompanyData().catch(() => { }),
        EmployeeService.clearEmployeeProfile().catch(() => { }),
        JournalService.clearPaymentData().catch(() => { }),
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

  const loadEssentialDataFromServer = async (sessionId: string, register: any, isNewSession: boolean = true) => {
    console.log(`?? Loading ${isNewSession ? 'fresh' : 'missing'} data from server...`);

    try {
      setLoadingMessage('Syncing products and categories...');
      console.log('?? Syncing products and categories...');
      await syncProductsAndCategories();

      setLoadingMessage('Loading payment methods...');
      console.log('?? Loading payment methods...');
      const sessionIdNum = parseInt(sessionId, 10);
      const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
      console.log(`? Loaded ${paymentMethods.length} payment methods`);

      setLoadingMessage('Loading POS config orders...');
      console.log('?? Loading POS config orders...');
      const orderService = OrderService.getInstance();
      const configOrders = await orderService.loadConfigOrders(register.id);
      console.log(`? Loaded ${configOrders.length} orders for config ${register.id}`);
      setLoadingMessage('Loading additional data...');
      console.log('?? Loading free issue data...');
      await FreeIssueService.fetchAndStoreFreeIssueData();

      console.log('?? Loading pricelists...');
      await fetchAndStorePricelists();

      setLoadingMessage('Finalizing setup...');
      console.log('? All data loaded successfully');
    } catch (error) {
      console.error('? Error loading data:', error);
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
            console.log('?? Refreshing dashboard to reload routes...');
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
      console.log('?? CONTINUE SESSION - Checking local data availability...');
      console.log('Session Info:', {
        sessionId: savedSession.sessionId,
        registerName: savedSession.register?.name,
        registerId: savedSession.register?.id
      });

      const hasLocalData = await DataAvailabilityService.hasMinimumData();

      if (hasLocalData) {
        console.log('? CONTINUE: Local data available - ensuring payment methods are loaded');
        setLoadingMessage('Verifying payment methods...');

        try {
          const sessionIdNum = parseInt(savedSession.sessionId, 10);
          const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
          console.log(`? Verified ${paymentMethods.length} payment methods for continue selling`);
        } catch (paymentError) {
          console.error('? Failed to load payment methods for continue selling:', paymentError);
        }

        setLoadingMessage('Opening POS...');

        navigation.navigate('Product', {
          sessionId: savedSession.sessionId,
          register: savedSession.register,
        });
      } else {
        console.log('?? CONTINUE: Missing local data - loading from server first');
        setLoadingMessage('Loading missing data...');

        await loadEssentialDataFromServer(savedSession.sessionId, savedSession.register, false);

        setLoadingMessage('Opening POS...');
        navigation.navigate('Product', {
          sessionId: savedSession.sessionId,
          register: savedSession.register,
        });
      }
    } catch (error) {
      console.error('? Error in handleContinueSelling:', error);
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
    if (state === 'opened' && duration && duration > 3) { return '#C0394A'; }
    if (state === 'opened' && duration && duration > 1) { return '#ffc107'; }
    if (state === 'opened') { return '#4F9D69'; }
    if (state === 'opening_control') { return '#875A7B'; }
    if (state === 'closing_control') { return '#6c757d'; }
    return '#6c757d';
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
      register.current_session_state === 'opened';

    const lastBalance = register.last_session_closing_cash !== undefined
      ? `Last balance: LKR ${register.last_session_closing_cash.toFixed(2)}`
      : 'No previous session';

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
          return '#4F9D69';
        } else if (register.current_session_state === 'opening_control') {
          return '#ffc107';
        }
      }
      return '#6c757d';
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
                    console.log('?? Refreshing dashboard to reload routes...');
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
                    if (hasActiveSession && register.current_session_id) {
                      try {
                        const previousSessionId = await AsyncStorage.getItem('pos_session_id');
                        const newSessionId = register.current_session_id[0].toString();
                        if (previousSessionId && previousSessionId !== newSessionId) {
                          console.log('?? Clearing blocked customers from previous session:', previousSessionId);
                          const NotVisitReasonsService = (await import('../services/NotVisitReasonsService')).default;
                          await NotVisitReasonsService.clearBlockedCustomersForSession(parseInt(previousSessionId, 10));
                        }
                      } catch (error) {
                        console.warn('?? Failed to clear previous session blocked customers:', error);
                      }

                      await AsyncStorage.setItem('pos_session_id', register.current_session_id[0].toString());
                      await AsyncStorage.setItem('config_id', register.id.toString());
                      try {
                        await MobileFeatureConfigService.fetchAndStoreConfig(register.id);
                      } catch (cfgErr) {
                        console.log('MobileFeatureConfigService fetch error:', cfgErr);
                      }
                      if (register.session_route_id && Array.isArray(register.session_route_id) && register.session_route_id.length > 0) {
                        await AsyncStorage.setItem('session_route_id', register.session_route_id[0].toString());
                        console.log('? Stored session_route_id for continuing session:', register.session_route_id[0]);
                      }

                      await validateSessionData();

                      try {
                        await syncProductsAndCategories();

                        console.log('?? Loading payment methods for continuing session...');
                        const sessionIdNum = register.current_session_id[0];
                        const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                        console.log(`? Loaded ${paymentMethods.length} payment methods for continuing session`);

                        navigation.navigate('Product', {
                          register,
                          sessionId: register.current_session_id[0],
                        });
                      } catch (syncError) {
                        console.error('Sync failed for continuing session:', syncError);

                        try {
                          console.log('?? Attempting to load payment methods despite sync error...');
                          const sessionIdNum = register.current_session_id[0];
                          const paymentMethods = await PaymentMethodService.getPaymentMethodsWithFallback(sessionIdNum);
                          console.log(`? Loaded ${paymentMethods.length} payment methods as fallback`);
                        } catch (paymentError) {
                          console.error('? Failed to load payment methods:', paymentError);
                        }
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

      console.log('?? Starting product and category sync...');
      console.log('?? Syncing products and categories...');
      const { products, categories, lots } = await ProductService.syncWithServer();
      console.log(`? Synced ${products.length} products, ${categories.length} categories, ${lots.length} lots`);
      console.log('?? Syncing free issue data...');
      await FreeIssueService.fetchAndStoreFreeIssueData();
      console.log('? Free issue data synced');

      console.log('?? Product sync completed successfully');
    } catch (e) {
      console.error('? Product sync failed:', e);
      Alert.alert('Sync Error', 'Failed to sync products and categories. Please check your internet connection and try again.');
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const testOrderReference = async () => {
    try {
      const sessionInfo = await AsyncStorage.getItem('session_id');
      const configInfo = await AsyncStorage.getItem('config_id');

      const sessionId = sessionInfo ? parseInt(sessionInfo, 10) : 1;
      const configId = configInfo ? parseInt(configInfo, 10) : 1;

      console.log('?? Testing order reference generation...');

      const newReference = await OrderReferenceService.generateOrderReference(sessionId, configId);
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
      console.error('? Error testing order reference:', error);
      Alert.alert('Error', 'Failed to test order reference generation');
    }
  };

  return (
    <OfflineWrapper
      screenName="Dashboard"
      requiresData={['customers', 'products', 'paymentMethods']}
      showOfflineIndicator={false}
    >
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.avatarPill}>
              <UserIcon width={20} height={20} color="#fff" />
            </View>
          </View>
          <View style={styles.headerCenter}>
            <Text style={styles.headerMicroLabel}>RICHI POS TERMINAL</Text>
            <Text style={styles.headerTitle} numberOfLines={1}>hi, {username}</Text>
          </View>
          <View style={styles.headerRight}>
            <View style={[styles.statusPill, { backgroundColor: isOnline ? 'rgba(16, 185, 129, 0.22)' : 'rgba(239, 68, 68, 0.28)' }]}>
              <View style={[styles.statusDot, { backgroundColor: isOnline ? '#34D399' : '#F87171' }]} />
              <Text style={styles.statusPillText}>{isOnline ? 'LIVE' : 'OFFLINE'}</Text>
            </View>

            <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
              <LogOutIcon width={20} height={20} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          style={styles.scrollContent}
          contentContainerStyle={{ paddingBottom: currentItems.length > 0 ? 100 : 28 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#875A7B']}
              tintColor="#875A7B"
            />
          }
        >
          <View style={styles.dateContainer}>
            <View style={styles.dateLeft}>
              <CalendarIcon width={24} height={24} color="#6B7280" />
              <Text style={styles.dateText}>
                {formatDate(new Date())}
              </Text>
            </View>
            {lastOrderSync && (
              <Text style={styles.syncText}>
                Last sync: {lastOrderSync ? formatSriLankanDateTime(lastOrderSync) : 'Never'}
              </Text>
            )}
          </View>
          <View style={styles.statsContainer}>
            <View style={[styles.statsCard, styles.statsCardPrimary]}>
              <View style={[styles.statsAccentBar, { backgroundColor: appColors.primary }]} />
              <Text style={styles.statsTitle}>Today's Orders</Text>
              <Text style={styles.statsValue}>{stats.today.orderCount}</Text>
              <Text style={styles.statsSubtitle}>Total Sales</Text>
              <View style={styles.statsAmountPill}>
                <Text style={styles.statsAmount}>{stats.today.totalSales.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Rs</Text>
              </View>
            </View>
            <View style={[styles.statsCard, styles.statsCardSecondary]}>
              <View style={[styles.statsAccentBar, { backgroundColor: appColors.secondary }]} />
              <Text style={styles.statsTitle}>Monthly Orders</Text>
              <Text style={styles.statsValue}>{stats.monthly.orderCount}</Text>
              <Text style={styles.statsSubtitle}>Total Sales</Text>
              <View style={[styles.statsAmountPill, { backgroundColor: 'rgba(109, 40, 217, 0.08)' }]}>
                <Text style={[styles.statsAmount, { color: appColors.secondary }]}>{stats.monthly.totalSales.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Rs</Text>
              </View>
            </View>
          </View>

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
              <ShoppingCartIcon width={48} height={48} color="#D0C6CC" />
              <Text style={styles.noRegistersText}>No registers found</Text>
            </View>
          )}
        </ScrollView>

        {showCashModal && (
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
        )}

        {showUpdateModal && updateInfo && (
          <Modal
            visible={showUpdateModal}
            transparent={true}
            animationType="fade"
            onRequestClose={() => {
              if (!updateInfo.isMandatory && !isDownloadingUpdate) {
                setShowUpdateModal(false);
              }
            }}
          >
            <View style={styles.modalOverlay}>
              <View style={[styles.modalContent, { maxWidth: 400, padding: 24, borderRadius: 20 }]}>
                {/* Header */}
                <View style={{ alignItems: 'center', marginBottom: 14 }}>
                  <Text style={{ fontSize: 34, marginBottom: 6 }}>🚀</Text>
                  <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#111827', textAlign: 'center' }}>
                    {updateInfo.isMandatory ? 'Mandatory Update Required' : 'New Update Available'}
                  </Text>
                  <View style={{ backgroundColor: '#EDE9FE', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, marginTop: 6 }}>
                    <Text style={{ color: '#7C3AED', fontWeight: 'bold', fontSize: 13 }}>
                      Version {updateInfo.latestVersion} (Current: v{updateInfo.currentVersion})
                    </Text>
                  </View>
                </View>

                {/* Release Notes */}
                {updateInfo.releaseNotes ? (
                  <View style={{ backgroundColor: '#F9FAFB', borderRadius: 12, padding: 12, marginBottom: 14, maxHeight: 110 }}>
                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: '#4B5563', marginBottom: 4 }}>What's New:</Text>
                    <ScrollView nestedScrollEnabled style={{ maxHeight: 80 }}>
                      <Text style={{ fontSize: 12, color: '#6B7280', lineHeight: 18 }}>
                        {updateInfo.releaseNotes.replace(/<[^>]*>?/gm, '').trim()}
                      </Text>
                    </ScrollView>
                  </View>
                ) : null}

                {/* Progress Bar when Downloading */}
                {isDownloadingUpdate && (
                  <View style={{ marginBottom: 16, width: '100%' }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151' }}>Downloading update...</Text>
                      <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#7C3AED' }}>{downloadProgress}%</Text>
                    </View>
                    <View style={{ height: 10, backgroundColor: '#E5E7EB', borderRadius: 5, overflow: 'hidden' }}>
                      <View style={{ height: '100%', width: `${downloadProgress}%`, backgroundColor: '#7C3AED', borderRadius: 5 }} />
                    </View>
                    <Text style={{ fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 6 }}>
                      {downloadProgressText}
                    </Text>
                  </View>
                )}

                {/* Downloaded Success state */}
                {downloadedApkPath && !isDownloadingUpdate && (
                  <View style={{ backgroundColor: '#ECFDF5', borderRadius: 12, padding: 12, marginBottom: 14, alignItems: 'center' }}>
                    <Text style={{ color: '#059669', fontWeight: 'bold', fontSize: 14 }}>✅ Update Downloaded!</Text>
                    <Text style={{ color: '#047857', fontSize: 12, textAlign: 'center', marginTop: 4 }}>
                      Tap Install Now to start installation.
                    </Text>
                  </View>
                )}

                {/* Action Buttons */}
                <View style={{ width: '100%' }}>
                  {downloadedApkPath ? (
                    <TouchableOpacity
                      style={{ backgroundColor: '#059669', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginBottom: 8 }}
                      onPress={handleInstallDownloadedApk}
                    >
                      <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 15 }}>📦 Install Now</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[
                        { backgroundColor: '#7C3AED', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginBottom: 8 },
                        isDownloadingUpdate && { opacity: 0.6 }
                      ]}
                      onPress={handleStartDownload}
                      disabled={isDownloadingUpdate}
                    >
                      <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 15 }}>
                        {isDownloadingUpdate ? 'Downloading...' : '⬇️ Download & Install'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* Browser fallback link */}
                  <TouchableOpacity
                    style={{ paddingVertical: 6, alignItems: 'center' }}
                    onPress={() => AppUpdateService.openDownloadUrl(updateInfo.apkUrl!)}
                    disabled={isDownloadingUpdate}
                  >
                    <Text style={{ color: '#6B7280', fontSize: 12, textDecorationLine: 'underline' }}>
                      Or download directly in Browser ↗
                    </Text>
                  </TouchableOpacity>

                  {/* Later button (only if not mandatory and not currently downloading) */}
                  {!updateInfo.isMandatory && !isDownloadingUpdate && (
                    <TouchableOpacity
                      style={{ paddingVertical: 8, alignItems: 'center', marginTop: 4 }}
                      onPress={() => setShowUpdateModal(false)}
                    >
                      <Text style={{ color: '#9CA3AF', fontSize: 14 }}>Later</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          </Modal>
        )}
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
    backgroundColor: appColors.background,
  },
  scrollContent: {
    flex: 1,
  },
  header: {
    backgroundColor: '#7E4A75',
    paddingTop: appSpacing.md,
    paddingBottom: appSpacing.lg,
    paddingHorizontal: appSpacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...appShadows.premium,
  },
  headerLeft: {
    width: scale(46),
    alignItems: 'flex-start',
  },
  avatarPill: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  headerMicroLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.75)',
    letterSpacing: 1.4,
    marginBottom: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: appRadii.round,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 5,
  },
  statusPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  headerTitle: {
    fontSize: appTypography.section,
    color: appColors.surface,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: appSpacing.lg,
    marginTop: appSpacing.md,
    paddingHorizontal: appSpacing.md,
    paddingVertical: appSpacing.sm,
    backgroundColor: appColors.surface,
    borderRadius: appRadii.lg,
    borderWidth: 1,
    borderColor: appColors.border,
  },
  dateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateText: {
    marginLeft: appSpacing.xs,
    fontSize: appTypography.body,
    color: appColors.text,
  },
  syncText: {
    fontSize: appTypography.caption,
    color: appColors.textMuted,
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: appColors.danger,
    paddingHorizontal: appSpacing.sm,
    paddingVertical: 6,
    borderRadius: appRadii.round,
    marginRight: appSpacing.xs,
  },
  offlineText: {
    color: appColors.surface,
    fontSize: appTypography.caption,
    marginLeft: 4,
  },
  statsContainer: {
    flexDirection: 'row',
    paddingHorizontal: appSpacing.lg,
    paddingVertical: appSpacing.md,
    justifyContent: 'space-between',
  },
  statsCard: {
    flex: 1,
    backgroundColor: appColors.surface,
    borderRadius: 18,
    padding: appSpacing.md,
    marginHorizontal: appSpacing.xxs,
    borderWidth: 1,
    borderColor: appColors.border,
    overflow: 'hidden',
    ...appShadows.card,
  },
  statsCardPrimary: {
    backgroundColor: '#FFFFFF',
  },
  statsCardSecondary: {
    backgroundColor: '#FFFFFF',
  },
  statsAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3.5,
  },
  statsTitle: {
    fontSize: appTypography.caption,
    fontWeight: '700',
    color: appColors.textMuted,
    marginTop: 4,
    marginBottom: appSpacing.xxs,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  statsValue: {
    fontSize: moderateScale(24),
    fontWeight: '800',
    color: appColors.text,
    marginBottom: appSpacing.xs,
    fontVariant: ['tabular-nums'],
  },
  statsSubtitle: {
    fontSize: appTypography.caption,
    color: appColors.textSoft,
    marginBottom: 4,
  },
  statsAmountPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(126, 74, 117, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statsAmount: {
    fontSize: moderateScale(13),
    fontWeight: '800',
    color: appColors.primary,
    fontVariant: ['tabular-nums'],
  },
  registerCard: {
    backgroundColor: appColors.surface,
    marginHorizontal: appSpacing.lg,
    marginVertical: appSpacing.sm,
    padding: appSpacing.lg,
    borderRadius: appRadii.xl,
    borderWidth: 1,
    borderColor: appColors.border,
    ...appShadows.elevated,
  },
  registerInfo: {
    marginBottom: appSpacing.md,
  },
  registerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: appSpacing.xs,
  },
  cashierText: {
    fontSize: moderateScale(18),
    fontWeight: '800',
    color: appColors.text,
    flex: 1,
    marginRight: appSpacing.sm,
  },
  balanceText: {
    fontSize: appTypography.body,
    color: appColors.textMuted,
    fontWeight: '500',
  },
  sessionInfo: {
    fontSize: appTypography.caption,
    color: appColors.textSoft,
    marginTop: 6,
    letterSpacing: 0.3,
  },
  routeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: appSpacing.xs,
    paddingTop: appSpacing.xs,
    borderTopWidth: 1,
    borderTopColor: appColors.border,
  },
  routeLabel: {
    fontSize: appTypography.body,
    fontWeight: '700',
    color: appColors.text,
    marginRight: appSpacing.xs,
  },
  routeText: {
    fontSize: appTypography.body,
    color: appColors.text,
    fontWeight: '600',
    flex: 1,
    flexShrink: 1,
  },
  noRouteText: {
    color: appColors.danger,
    fontStyle: 'italic',
  },
  sessionButton: {
    padding: appSpacing.lg,
    borderRadius: appRadii.lg,
    alignItems: 'center',
    marginTop: appSpacing.sm,
  },
  newSessionButton: {
    backgroundColor: appColors.success,
    padding: appSpacing.lg,
    borderRadius: appRadii.lg,
    alignItems: 'center',
  },
  sessionButtonText: {
    color: appColors.surface,
    fontSize: appTypography.body,
    fontWeight: '700',
  },
  sessionButtonSubtext: {
    color: appColors.surface,
    fontSize: appTypography.caption,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: appColors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: appColors.surface,
    borderRadius: appRadii.xl,
    padding: appSpacing.lg,
    width: '85%',
    maxWidth: 400,
    alignItems: 'stretch',
    ...appShadows.elevated,
  },
  modalTitle: {
    fontSize: appTypography.heading,
    fontWeight: '800',
    color: appColors.text,
    marginBottom: appSpacing.lg,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: appTypography.label,
    color: appColors.textMuted,
    marginBottom: appSpacing.xs,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: appColors.border,
    borderRadius: appRadii.md,
    padding: appSpacing.md,
    marginBottom: appSpacing.md,
    fontSize: appTypography.body,
    backgroundColor: appColors.surfaceMuted,
  },
  modalButtonRow: {
    marginTop: appSpacing.lg,
  },
  openButton: {
    backgroundColor: appColors.success,
    margin: appSpacing.lg,
    padding: appSpacing.lg,
    borderRadius: appRadii.lg,
    alignItems: 'center',
  },
  continueButton: {
    position: 'absolute',
    bottom: 16,
    left: appSpacing.lg,
    right: appSpacing.lg,
    backgroundColor: '#6D28D9',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: appSpacing.lg,
    borderRadius: 18,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  },
  buttonText: {
    color: appColors.surface,
    fontSize: appTypography.body,
    fontWeight: '700',
    marginLeft: appSpacing.xs,
  },
  continueSessionButton: {
    backgroundColor: appColors.primary,
    padding: appSpacing.lg,
    borderRadius: appRadii.lg,
    alignItems: 'center',
    marginTop: appSpacing.sm,
  },
  menuButton: {
    padding: appSpacing.xs,
  },
  logoutButton: {
    padding: 2,
    borderWidth: 1,
    borderColor: '#fff',
    borderRadius: 16,
  },
  themeToggleButton: {
    borderWidth: 1,
    borderColor: '#fff',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 8,
  },
  themeToggleText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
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
    color: '#6B7280',
    fontSize: 16,
    marginTop: 16,
  },
  statusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 18,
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



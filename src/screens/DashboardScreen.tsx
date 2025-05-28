import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Alert, Modal, TextInput, RefreshControl, BackHandler } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { logout } from '../store/authSlice';
import { RootState } from '../store/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { setCurrentItems, setSessionInfo, selectCurrentItems, selectSessionInfo } from '../store/orderSlice';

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
}

const formatDate = (date: Date) => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  
  return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
};

const ODOO_CONFIG_FIELDS = [
  'id', 'name', 'current_session_id', 'current_session_state', 'pos_session_username', 'pos_session_state', 'pos_session_duration', 'last_session_closing_date', 'last_session_closing_cash', 'currency_id', 'cash_control'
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
  const [salesStats, setSalesStats] = useState({
    monthlyTotal: 0,
    todaysOrders: 0,
    todaysSales: 0
  });
  const [activeRegister, setActiveRegister] = useState<any>(null);
  
  // Use memoized selectors
  const currentItems = useSelector(selectCurrentItems);
  const savedSession = useSelector(selectSessionInfo);

  // Check for saved state when app opens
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
          
          // If we have items and session info, navigate to ProductScreen
          if (savedItems && sessionInfo.sessionId && sessionInfo.register) {
            navigation.replace('Product', {
              sessionId: sessionInfo.sessionId,
              register: sessionInfo.register
            });
          }
        }
      } catch (error) {
        console.error('Error loading saved state:', error);
      }
    };
    
    checkSavedState();
  }, [dispatch, navigation]);

  // Helper to get login/session info from AsyncStorage
  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    return { serverAddress, session_id };
  };

  // Fetch POS registers (pos.config)
  const fetchRegisters = async () => {
    setLoading(true);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) throw new Error('Missing server or session info');

      // First fetch registers to get their current state
      const registerPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.config',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'current_session_id', 'current_session_state', 'pos_session_username', 'last_session_closing_cash', 'cash_control']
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
                  fields: ['id', 'name', 'state', 'config_id', 'start_at', 'stop_at', 'user_id']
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
                    current_session_state: session.state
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
  };

  const fetchSalesStats = async () => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) throw new Error('Missing server or session info');
      
      const today = new Date();
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.order',
          method: 'get_sales_statistics',
          args: [],
          kwargs: {
            date: formatDate(today)
          },
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.order/get_sales_statistics`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      if (data.result) {
        setSalesStats({
          monthlyTotal: data.result.monthly_total || 0,
          todaysOrders: data.result.todays_orders || 0,
          todaysSales: data.result.todays_sales || 0
        });
      }
    } catch (e) {
      console.error('Error fetching sales stats:', e);
    }
  };

  // Open POS register/session and navigate to ProductScreen
  const handleRegisterAction = async (register: any) => {
    setActioning(register.id);
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      if (!serverAddress || !session_id) throw new Error('Missing server or session info');
      let sessionId = register.current_session_id ? register.current_session_id[0] : null;
      let sessionState = register.current_session_state;
      let cashControl = register.cash_control;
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
      // Navigate to ProductScreen with register/session info
      // @ts-ignore
      navigation.navigate('Product', { register, sessionId });
    } catch (e) {
      Alert.alert('Error', 'Failed to open register.');
      setActioning(null);
    }
  };

  // Handle cash modal confirm
  const handleCashModalConfirm = async () => {
    if (!pendingSession) return;
    setShowCashModal(false);
    setActioning(pendingSession.register.id);
    try {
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
      // Navigate to ProductScreen with register/session info
      // @ts-ignore
      navigation.navigate('Product', { register, sessionId });
      setPendingSession(null);
    } catch (e) {
      Alert.alert('Error', 'Failed to open register.');
      setActioning(null);
      setPendingSession(null);
    }
  };

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchRegisters(),
        fetchSalesStats()
      ]);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchRegisters();
    fetchSalesStats();
  }, []);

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

  // Add back button handler
  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      // Don't allow going back, direct users to use logout
      Alert.alert(
        'Not Allowed',
        'Please use the logout button (🚪) to exit the application.',
        [
          { text: 'OK', style: 'default' }
        ]
      );
      return true; // Prevent default back action
    });

    return () => backHandler.remove();
  }, []);

  const handleLogout = async () => {
    // Add confirmation before logout
    Alert.alert(
      'Confirm Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Logout', 
          style: 'destructive',
          onPress: async () => {
            await AsyncStorage.removeItem('username');
            dispatch(logout());
          }
        }
      ]
    );
  };

  const handleContinueSelling = () => {
    if (savedSession.sessionId && savedSession.register) {
      navigation.navigate('Product', {
        sessionId: savedSession.sessionId,
        register: savedSession.register
      });
    } else {
      Alert.alert('No active session', 'Please start a new session.');
    }
  };

  const getSessionStatusColor = (state?: string, duration?: number) => {
    if (state === 'opened' && duration && duration > 3) return '#dc3545'; // red for long sessions
    if (state === 'opened' && duration && duration > 1) return '#ffc107'; // yellow for medium sessions
    if (state === 'opened') return '#28a745'; // green for normal sessions
    if (state === 'opening_control') return '#17a2b8'; // blue for opening control
    if (state === 'closing_control') return '#6c757d'; // gray for closing control
    return '#6c757d'; // default gray
  };

  const getSessionStatusIcon = (state?: string) => {
    switch (state) {
      case 'opened': return '🏪';
      case 'opening_control': return '🔓';
      case 'closing_control': return '🔒';
      default: return '🏬';
    }
  };

  const renderRegisterCard = (register: POSRegister) => {
    const hasActiveSession = register.current_session_id && 
                           (register.current_session_state === 'opened' || 
                            register.current_session_state === 'opening_control');
    
    console.log('Register card render:', {
      name: register.name,
      hasActiveSession,
      sessionId: register.current_session_id,
      sessionState: register.current_session_state
    });

    const lastBalance = register.last_session_closing_cash !== undefined 
      ? `Last balance: ${register.last_session_closing_cash}`
      : 'No previous session';

    return (
      <View style={styles.registerCard} key={register.id}>
        <View style={styles.registerInfo}>
          <Text style={styles.cashierText}>
            Cashier [{register.name}]
          </Text>
          <Text style={styles.balanceText}>{lastBalance}</Text>
        </View>
        <TouchableOpacity
          style={[styles.sessionButton, hasActiveSession ? styles.continueSessionButton : styles.newSessionButton]}
          onPress={() => {
            if (hasActiveSession && register.current_session_id) {
              console.log('Continuing session:', register.current_session_id[0]);
              navigation.navigate('Product', {
                register,
                sessionId: register.current_session_id[0]
              });
            } else {
              console.log('Creating new session');
              handleRegisterAction(register);
            }
          }}
          disabled={loading}
        >
          <Text style={styles.sessionButtonText}>
            {hasActiveSession ? 'Continue Session' : 'New Session'}
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity style={styles.menuButton}>
            <Text style={styles.iconText}>🏪</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.headerTitle}>hi, {username}</Text>
        <View style={styles.headerRight}>
          <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
            <Text style={styles.iconText}>🚪</Text>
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
        {/* Date Display */}
        <View style={styles.dateContainer}>
          <Text style={styles.iconText}>📅</Text>
          <Text style={styles.dateText}>
            {formatDate(new Date())}
          </Text>
        </View>

        {/* Sales Statistics */}
        <View style={styles.statsContainer}>
          <View style={styles.statsHeader}>
            <Text style={styles.statsTitle}>Monthly Sales</Text>
            <TouchableOpacity>
              <Text style={styles.viewAllText}>View All</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.totalRevenueCard}>
            <Text style={styles.totalRevenueLabel}>Total Revenue</Text>
            <Text style={styles.totalRevenueAmount}>
              Rs. {salesStats.monthlyTotal.toLocaleString()}
            </Text>
          </View>

          <View style={styles.dailyStats}>
            <View style={styles.statBox}>
              <Text style={styles.iconText}>📊</Text>
              <Text style={styles.statLabel}>Today's Orders</Text>
              <Text style={styles.statValue}>{salesStats.todaysOrders}</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.iconText}>💰</Text>
              <Text style={styles.statLabel}>Today's Sales</Text>
              <Text style={styles.statValue}>
                Rs. {salesStats.todaysSales.toLocaleString()}
              </Text>
            </View>
          </View>
        </View>

        {/* Register Card */}
        <View style={styles.registerCard}>
          <View style={styles.registerInfo}>
            <Text style={styles.cashierText}>
              Cashier [{registers[0]?.name || 'RF-009'}]
            </Text>
            <Text style={styles.balanceText}>
              Last balance: {registers[0]?.last_session_closing_cash || 0}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.newSessionButton}
            onPress={() => {
              const availableRegister = registers.find(r => !r.current_session_id);
              if (availableRegister) {
                handleRegisterAction(availableRegister);
              } else {
                Alert.alert('No Available Registers', 'All registers are currently in use.');
              }
            }}
          >
            <Text style={styles.buttonText}>New Session</Text>
          </TouchableOpacity>
        </View>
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
          <Text style={styles.buttonIcon}>🛒</Text>
          <Text style={styles.buttonText}>Continue Order ({currentItems.length} items)</Text>
        </TouchableOpacity>
      )}
    </View>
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
  iconText: {
    fontSize: 24,
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  dateText: {
    marginLeft: 8,
    fontSize: 16,
    color: '#444',
  },
  statsContainer: {
    padding: 16,
    backgroundColor: '#fff',
  },
  statsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  statsTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#444',
  },
  viewAllText: {
    color: '#875A7B',
    fontSize: 14,
  },
  totalRevenueCard: {
    backgroundColor: '#002366',
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
  },
  totalRevenueLabel: {
    color: '#fff',
    fontSize: 14,
    opacity: 0.9,
  },
  totalRevenueAmount: {
    color: '#fff',
    fontSize: 24,
    fontWeight: 'bold',
  },
  dailyStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    color: '#666',
    fontSize: 14,
    marginBottom: 4,
  },
  statValue: {
    color: '#444',
    fontSize: 18,
    fontWeight: '600',
  },
  registerCard: {
    backgroundColor: '#fff',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e9ecef',
  },
  registerHeader: {
    marginBottom: 16,
  },
  registerInfo: {
    marginBottom: 12,
  },
  registerName: {
    fontSize: 18,
    fontWeight: '500',
    color: '#444',
    marginLeft: 8,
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
  buttonIcon: {
    marginRight: 8,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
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
    padding: 8,
  },
});

export default DashboardScreen; 
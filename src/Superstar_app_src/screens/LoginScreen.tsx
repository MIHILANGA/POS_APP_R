import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Image, Alert, Modal, FlatList, ActivityIndicator, Keyboard, useColorScheme, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useDispatch } from 'react-redux';
import { login } from '../store/authSlice';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  UserIcon,
  LockIcon,
  EyeIcon,
  EyeOffIcon,
  ServerIcon,
  DatabaseIcon,
  ArrowRightIcon,
  LoaderIcon,
  CheckIcon,
  CloseIcon,
} from '../components/common/SvgIcons';
import { CompanyService } from '../services/CompanyService';
import { EmployeeService } from '../services/EmployeeService';
import { JournalService } from '../services/JournalService';
import FreeIssueService from '../services/FreeIssueService';
import CustomerDiscountService from '../services/CustomerDiscountService';
import CustomerService from '../services/CustomerService';

const LoginScreen = () => {
  const colorScheme = useColorScheme(); // 🎨 Detect dark/light theme
  const isDark = colorScheme === 'dark';
  
  const [serverAddress, setServerAddress] = useState('');
  const [database, setDatabase] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showDatabaseModal, setShowDatabaseModal] = useState(false);
  const [databaseList, setDatabaseList] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [serverHistory, setServerHistory] = useState<string[]>([]);
  const [usernameHistory, setUsernameHistory] = useState<string[]>([]);
  const [showServerDropdown, setShowServerDropdown] = useState(false);
  const [showUsernameDropdown, setShowUsernameDropdown] = useState(false);
  const dispatch = useDispatch();
  const navigation = useNavigation();

  useEffect(() => {
    // Load history from AsyncStorage
    const loadHistory = async () => {
      const servers = await AsyncStorage.getItem('serverHistory');
      const usernames = await AsyncStorage.getItem('usernameHistory');
      if (servers) { setServerHistory(JSON.parse(servers)); }
      if (usernames) { setUsernameHistory(JSON.parse(usernames)); }
    };
    loadHistory();
  }, []);

  const saveToHistory = async (key: string, value: string) => {
    let history = [];
    try {
      const existing = await AsyncStorage.getItem(key);
      if (existing) { history = JSON.parse(existing); }
      if (!history.includes(value)) {
        history.unshift(value);
        if (history.length > 5) { history = history.slice(0, 5); }
        await AsyncStorage.setItem(key, JSON.stringify(history));
      }
    } catch { }
  };

  // Function to fetch available databases from the server
  const fetchDatabases = async () => {
    if (!serverAddress) {
      Alert.alert('Error', 'Please enter a server address');
      return;
    }

    setIsLoading(true);

    try {
      // Format the server address with http:// if not present
      let formattedAddress = serverAddress;
      if (!formattedAddress.startsWith('http://') && !formattedAddress.startsWith('https://')) {
        formattedAddress = `http://${formattedAddress}`;
      }

      const response = await fetch(`${formattedAddress}/web/database/list`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'call',
          params: {},
          id: new Date().getTime(),
        }),
      });

      const data = await response.json();

      // For demonstration purposes, if the server doesn't respond with databases
      // or if there's an error, we'll show some sample databases
      if (data && data.result) {
        setDatabaseList(data.result);
      } else {
        // Mock data for testing
        setDatabaseList(['demo', 'production', 'test', 'development']);
      }

      setShowDatabaseModal(true);
    } catch (error) {
      console.error('Error fetching databases:', error);
      // Mock data for testing
      setDatabaseList(['demo', 'production', 'test', 'development']);
      setShowDatabaseModal(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDatabaseSelect = (selectedDatabase: string) => {
    setDatabase(selectedDatabase);
    setShowDatabaseModal(false);
  };

  const handleLogin = async () => {
    if (serverAddress && database && username && password) {
      setIsLoggingIn(true);
      try {
        let formattedAddress = serverAddress;
        if (!formattedAddress.startsWith('http://') && !formattedAddress.startsWith('https://')) {
          formattedAddress = `http://${formattedAddress}`;
        }

        const payload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            db: database,
            login: username,
            password: password,
          },
          id: new Date().getTime(),
        };

        const response = await fetch(`${formattedAddress}/web/session/authenticate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          credentials: 'include',
        });

        // Try to extract session_id from response headers
        let session_id = null;
        if (response.headers && response.headers.get) {
          const setCookie = response.headers.get('set-cookie') || response.headers.get('Set-Cookie');
          if (setCookie) {
            const match = setCookie.match(/session_id=([^;]+)/);
            if (match) { session_id = match[1]; }
          }
        }

        const data = await response.json();
        console.log('Odoo login response:', data);

        // Fallback: Try to get session_id from response JSON
        if (!session_id && data.result && data.result.session_id) {
          session_id = data.result.session_id;
        }

        if (data.result && data.result.uid && session_id) {
          const userId = data.result.uid;
          const companyId = data.result.company_id || 1;

          dispatch(login(username));
          await AsyncStorage.setItem('username', username);
          await AsyncStorage.setItem('user_id', userId.toString());
          await AsyncStorage.setItem('company_id', companyId.toString());
          await AsyncStorage.setItem('lastServerAddress', formattedAddress);
          await AsyncStorage.setItem('lastDatabase', database);
          await AsyncStorage.setItem('session_id', session_id);
          await AsyncStorage.setItem('password', password); // Store for API calls

          // Fetch and store company details
          try {
            console.log('🏢 Fetching company details after login...');
            await CompanyService.fetchAndStoreCompanyDetails(companyId);
            console.log('✅ Company details stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch company details:', error);
            // Don't fail login if company fetch fails
          }

          // Fetch and store employee profile
          try {
            console.log('👤 Fetching employee profile after login...');
            await EmployeeService.fetchAndStoreEmployeeProfile(userId);
            console.log('✅ Employee profile stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch employee profile:', error);
            // Don't fail login if employee profile fetch fails
          }

          // Fetch and store payment data (journals and payment methods)
          try {
            console.log('💳 Fetching payment data after login...');
            await JournalService.syncAllPaymentData();
            console.log('✅ Payment data stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch payment data:', error);
            // Don't fail login if payment data fetch fails
          }

          // Fetch and store customer outstanding balances
          try {
            console.log('💰 Fetching customer outstanding balances after login...');
            await CustomerService.syncCustomerOutstandingBalances();
            console.log('✅ Customer outstanding balances stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch customer outstanding balances:', error);
            // Don't fail login if customer outstanding fetch fails
          }

          // Fetch and store free issue data
          try {
            console.log('🎁 Fetching free issue data after login...');
            await FreeIssueService.syncAllFreeIssueData();
            console.log('✅ Free issue data stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch free issue data:', error);
            // Don't fail login if free issue data fetch fails
          }

          // Initialize customer discount service
          try {
            console.log('💰 Initializing customer discount service...');
            await CustomerDiscountService.initialize();
            console.log('✅ Customer discount service initialized successfully');
          } catch (error) {
            console.warn('⚠️ Failed to initialize customer discount service:', error);
            // Don't fail login if discount service initialization fails
          }

          saveToHistory('serverHistory', serverAddress);
          saveToHistory('usernameHistory', username);
          Keyboard.dismiss();
          // navigation will be handled by App.tsx based on Redux state
        } else {
          if (data.error) {
            console.log('Odoo login error:', data.error);
            Alert.alert('Login Failed', data.error.data && data.error.data.message ? data.error.data.message : 'Invalid credentials or server error.');
          } else {
            Alert.alert('Login Failed', 'Invalid credentials or server error.');
          }
        }
      } catch (error) {
        Alert.alert('Login Error', 'Could not connect to Odoo server.');
      } finally {
        setIsLoggingIn(false);
      }
    } else {
      Alert.alert('Error', 'Please fill in all fields');
    }
  };

  const handleLogoutCleanup = async () => {
    await AsyncStorage.removeItem('username');
    await AsyncStorage.removeItem('user_id');
    await AsyncStorage.removeItem('company_id');
    await AsyncStorage.removeItem('session_id');
    await AsyncStorage.removeItem('password');
    await AsyncStorage.removeItem('employee_profile');
    await AsyncStorage.removeItem('company_details');
    await CompanyService.clearCompanyData();
    await EmployeeService.clearEmployeeProfile();
  };

  // For DashboardScreen: call handleLogoutCleanup on logout

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
    >
      <ScrollView 
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.logoContainer}>
          {/* <Image
            source={require('./assets/odoo_logo.png')}
            style={styles.logo}
          /> */}
          <Text style={styles.title}>🛒 Odoo POS</Text>
          <Text style={styles.subtitle}>Point of Sale System</Text>
        </View>

      <View style={styles.inputContainer}>
        <Text style={[styles.label, { color: isDark ? '#cccccc' : '#666666' }]}>Server address</Text>
        <View>
          <View style={styles.inputWithIcon}>
            <ServerIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
            <TextInput
              style={[styles.inputField, { color: isDark ? '#000000' : '#000000' }]}
              placeholder="Server address"
              placeholderTextColor={isDark ? '#666666' : '#999999'}
              value={serverAddress}
              onChangeText={setServerAddress}
              onFocus={() => setShowServerDropdown(true)}
              onBlur={() => setTimeout(() => setShowServerDropdown(false), 200)}
            />
          </View>
          {showServerDropdown && serverHistory.length > 0 && (
            <View style={styles.dropdown}>
              {serverHistory.map((item, idx) => (
                <TouchableOpacity key={idx} onPress={() => { setServerAddress(item); setShowServerDropdown(false); }}>
                  <Text style={[styles.dropdownItem, { color: isDark ? '#000000' : '#000000' }]}>{item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={styles.inputContainer}>
        <Text style={[styles.label, { color: isDark ? '#cccccc' : '#666666' }]}>Database</Text>
        <TouchableOpacity
          style={styles.inputWithIcon}
          onPress={fetchDatabases}
          disabled={isLoading}
        >
          <DatabaseIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
          <Text style={[
            styles.databaseText, 
            !database && styles.placeholderText,
            { color: database ? '#000000' : (isDark ? '#666666' : '#999999') }
          ]}>
            {database || 'Tap to select database'}
          </Text>
          {isLoading ? (
            <LoaderIcon width={20} height={20} color="#C77BAD" />
          ) : (
            <ArrowRightIcon width={16} height={16} color={isDark ? '#cccccc' : '#999'} />
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.inputContainer}>
        <Text style={[styles.label, { color: isDark ? '#cccccc' : '#666666' }]}>Username</Text>
        <View>
          <View style={styles.inputWithIcon}>
            <UserIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
            <TextInput
              style={[styles.inputField, { color: '#000000' }]}
              placeholder="Username"
              placeholderTextColor={isDark ? '#666666' : '#999999'}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              onFocus={() => setShowUsernameDropdown(true)}
              onBlur={() => setTimeout(() => setShowUsernameDropdown(false), 200)}
            />
          </View>
          {showUsernameDropdown && usernameHistory.length > 0 && (
            <View style={styles.dropdown}>
              {usernameHistory.map((item, idx) => (
                <TouchableOpacity key={idx} onPress={() => { setUsername(item); setShowUsernameDropdown(false); }}>
                  <Text style={[styles.dropdownItem, { color: '#000000' }]}>{item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={styles.inputContainer}>
        <Text style={[styles.label, { color: isDark ? '#cccccc' : '#666666' }]}>Password</Text>
        <View style={styles.inputWithIcon}>
          <LockIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
          <TextInput
            style={[styles.inputField, { color: '#000000' }]}
            placeholder="Password"
            placeholderTextColor={isDark ? '#666666' : '#999999'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
          />
          <TouchableOpacity
            onPress={() => setShowPassword(!showPassword)}
            style={styles.eyeButton}
          >
            {showPassword ? (
              <EyeOffIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
            ) : (
              <EyeIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
            )}
          </TouchableOpacity>
        </View>
      </View>

        <TouchableOpacity
          style={[styles.loginButton, isLoggingIn && styles.loginButtonDisabled]}
          onPress={handleLogin}
          disabled={isLoggingIn}
        >
          {isLoggingIn ? (
            <>
              <ActivityIndicator size="small" color="#fff" style={styles.loader} />
              <Text style={styles.loginButtonText}>Logging In...</Text>
            </>
          ) : (
            <>
              <Text style={styles.loginButtonText}>Log In</Text>
              <ArrowRightIcon width={20} height={20} color="#fff" />
            </>
          )}
        </TouchableOpacity>
      </ScrollView>

      {/* Database Selection Modal */}
      <Modal
        visible={showDatabaseModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowDatabaseModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Database</Text>
              <TouchableOpacity onPress={() => setShowDatabaseModal(false)} style={styles.closeButton}>
                <CloseIcon width={20} height={20} color={isDark ? '#cccccc' : '#666'} />
              </TouchableOpacity>
            </View>

            <FlatList
              data={databaseList}
              keyExtractor={(item) => item}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.databaseItem}
                  onPress={() => handleDatabaseSelect(item)}
                >
                  <Text style={[styles.databaseItemText, { color: '#000000' }]}>{item}</Text>
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => <View style={styles.separator} />}
              style={styles.databaseList}
            />
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 20,
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: 60,
    marginBottom: 40,
  },
  logo: {
    width: 100,
    height: 100,
    marginBottom: 20,
    borderRadius: 50,
    shadowColor: '#875A7B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: '#875A7B',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 14,
    color: '#A0AEC0',
    marginTop: 8,
    fontWeight: '500',
  },
  inputContainer: {
    marginBottom: 24,
    paddingHorizontal: 20,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4A5568',
    marginBottom: 8,
    marginLeft: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
    paddingHorizontal: 16,
  },
  inputField: {
    flex: 1,
    height: 54,
    fontSize: 16,
    paddingHorizontal: 12,
    color: '#2D3748',
  },
  databaseText: {
    flex: 1,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 16,
    color: '#2D3748',
  },
  placeholderText: {
    color: '#A0AEC0',
  },
  loginButton: {
    backgroundColor: '#875A7B',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginTop: 24,
    marginHorizontal: 20,
    shadowColor: '#875A7B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  loginButtonDisabled: {
    backgroundColor: '#CBD5E0',
    shadowOpacity: 0.1,
  },
  loginButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  loader: {
    marginRight: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    maxHeight: '70%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#F7FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#875A7B',
    letterSpacing: 0.3,
  },
  closeButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#F7FAFC',
  },
  databaseList: {
    maxHeight: 350,
  },
  databaseItem: {
    padding: 18,
    backgroundColor: '#FFFFFF',
  },
  databaseItemText: {
    fontSize: 16,
    color: '#2D3748',
    fontWeight: '500',
  },
  separator: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginLeft: 18,
  },
  dropdown: {
    position: 'absolute',
    top: 56,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    zIndex: 10,
    maxHeight: 200,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
  },
  dropdownItem: {
    padding: 14,
    fontSize: 16,
    color: '#2D3748',
    borderBottomWidth: 1,
    borderBottomColor: '#F7FAFC',
  },
  eyeButton: {
    padding: 12,
  },
});

export default LoginScreen;

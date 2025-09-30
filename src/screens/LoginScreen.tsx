import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Image, Alert, Modal, FlatList, ActivityIndicator, Keyboard } from 'react-native';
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

const Separator = () => <View style={styles.separator} />;

const LoginScreen = () => {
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
    <View style={styles.container}>
      <View style={styles.logoContainer}>
        {/* <Image
          source={require('./assets/odoo_logo.png')}
          style={styles.logo}
        /> */}
        <Text style={styles.title}>Odoo POS</Text>
      </View>

      <View style={styles.inputContainer}>
        <Text style={styles.label}>Server address</Text>
        <View>
          <View style={styles.inputWithIcon}>
            <ServerIcon width={20} height={20} color="#666" />
            <TextInput
              style={styles.inputField}
              placeholder="Server address"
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
                  <Text style={styles.dropdownItem}>{item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={styles.inputContainer}>
        <Text style={styles.label}>Database</Text>
        <TouchableOpacity
          style={styles.inputWithIcon}
          onPress={fetchDatabases}
          disabled={isLoading}
        >
          <DatabaseIcon width={20} height={20} color="#666" />
          <Text style={[styles.databaseText, !database && styles.placeholderText]}>
            {database || 'Tap to select database'}
          </Text>
          {isLoading ? (
            <LoaderIcon width={20} height={20} color="#C77BAD" />
          ) : (
            <ArrowRightIcon width={16} height={16} color="#999" />
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.inputContainer}>
        <Text style={styles.label}>Username</Text>
        <View>
          <View style={styles.inputWithIcon}>
            <UserIcon width={20} height={20} color="#666" />
            <TextInput
              style={styles.inputField}
              placeholder="Username"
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
                  <Text style={styles.dropdownItem}>{item}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={styles.inputContainer}>
        <Text style={styles.label}>Password</Text>
        <View style={styles.inputWithIcon}>
          <LockIcon width={20} height={20} color="#666" />
          <TextInput
            style={styles.inputField}
            placeholder="Password"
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
              <EyeOffIcon width={20} height={20} color="#666" />
            ) : (
              <EyeIcon width={20} height={20} color="#666" />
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
                <CloseIcon width={20} height={20} color="#666" />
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
                  <Text style={styles.databaseItemText}>{item}</Text>
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={Separator}
              style={styles.databaseList}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: 'white',
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: 50,
    marginBottom: 30,
  },
  logo: {
    width: 80,
    height: 80,
    marginBottom: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#C77BAD',
  },
  inputContainer: {
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    color: '#666666',
    marginBottom: 5,
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 5,
    backgroundColor: '#F9F9F9',
  },
  inputField: {
    flex: 1,
    height: 50,
    paddingHorizontal: 15,
  },
  databaseText: {
    flex: 1,
    color: '#000000',
  },
  placeholderText: {
    color: '#999999',
  },
  loginButton: {
    backgroundColor: '#C77BAD',
    padding: 15,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginTop: 10,
  },
  loginButtonDisabled: {
    backgroundColor: '#D3B3C8',
    opacity: 0.7,
  },
  loginButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  loader: {
    marginRight: 10,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '80%',
    backgroundColor: 'white',
    borderRadius: 10,
    overflow: 'hidden',
    maxHeight: '70%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#C77BAD',
  },
  closeButton: {
    padding: 15,
  },
  databaseList: {
    maxHeight: 300,
  },
  databaseItem: {
    padding: 15,
  },
  databaseItemText: {
    fontSize: 16,
  },
  separator: {
    height: 1,
    backgroundColor: '#E5E5E5',
  },
  dropdown: {
    position: 'absolute',
    top: 50,
    left: 0,
    right: 0,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 5,
    zIndex: 10,
    maxHeight: 150,
  },
  dropdownItem: {
    padding: 12,
    fontSize: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5E5',
  },
  eyeButton: {
    padding: 15,
  },
});

export default LoginScreen;

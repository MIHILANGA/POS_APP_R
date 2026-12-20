import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, Modal, FlatList, ActivityIndicator, Keyboard, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useDispatch } from 'react-redux';
import { login } from '../store/authSlice';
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
  CloseIcon,
} from '../components/common/SvgIcons';
import { CompanyService } from '../services/CompanyService';
import { EmployeeService } from '../services/EmployeeService';
import { JournalService } from '../services/JournalService';
import FreeIssueService from '../services/FreeIssueService';
import CustomerDiscountService from '../services/CustomerDiscountService';
import CustomerService from '../services/CustomerService';
import { appColors, appRadii, appSpacing, appTypography } from '../theme/appTheme';
import { useAppTheme } from '../theme/ThemeProvider';

const LoginScreen = () => {
  const { isDarkMode, toggleTheme, themeColors } = useAppTheme();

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

  useEffect(() => {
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

  const fetchDatabases = async () => {
    if (!serverAddress) {
      Alert.alert('Error', 'Please enter a server address');
      return;
    }

    setIsLoading(true);

    try {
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

      if (data && data.result) {
        setDatabaseList(data.result);
      } else {
        setDatabaseList(['demo', 'production', 'test', 'development']);
      }

      setShowDatabaseModal(true);
    } catch (error) {
      console.error('Error fetching databases:', error);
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

        if (!session_id && data.result && data.result.session_id) {
          session_id = data.result.session_id;
        }

        if (data.result && data.result.uid && session_id) {
          const userId = data.result.uid;
          const companyId = data.result.company_id || 1;

          await AsyncStorage.setItem('username', username);
          await AsyncStorage.setItem('user_id', userId.toString());
          await AsyncStorage.setItem('company_id', companyId.toString());
          await AsyncStorage.setItem('lastServerAddress', formattedAddress);
          await AsyncStorage.setItem('lastDatabase', database);
          await AsyncStorage.setItem('session_id', session_id);
          await AsyncStorage.setItem('password', password);
          try {
            console.log('🏢 Fetching company details after login...');
            await CompanyService.fetchAndStoreCompanyDetails(companyId);
            console.log('✅ Company details stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch company details:', error);
          }

          try {
            console.log('👤 Fetching employee profile after login...');
            await EmployeeService.fetchAndStoreEmployeeProfile(userId);
            console.log('✅ Employee profile stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch employee profile:', error);
          }
          try {
            console.log('💳 Fetching payment data after login...');
            await JournalService.syncAllPaymentData();
            console.log('✅ Payment data stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch payment data:', error);
          }
          try {
            console.log('💰 Fetching customer outstanding balances after login...');
            await CustomerService.syncCustomerOutstandingBalances();
            console.log('✅ Customer outstanding balances stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch customer outstanding balances:', error);
          }
          try {
            console.log('🎁 Fetching free issue data after login...');
            await FreeIssueService.syncAllFreeIssueData();
            console.log('✅ Free issue data stored successfully');
          } catch (error) {
            console.warn('⚠️ Failed to fetch free issue data:', error);
          }

          try {
            console.log('💰 Initializing customer discount service...');
            await CustomerDiscountService.initialize();
            console.log('✅ Customer discount service initialized successfully');
          } catch (error) {
            console.warn('⚠️ Failed to initialize customer discount service:', error);
          }

          dispatch(login(username));
          saveToHistory('serverHistory', serverAddress);
          saveToHistory('usernameHistory', username);
          Keyboard.dismiss();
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

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.logoContainer}>
          {/* <TouchableOpacity style={styles.themeToggleButton} onPress={toggleTheme}>
            <Text style={styles.themeToggleText}>{isDarkMode ? 'Light Mode' : 'Dark Mode'}</Text>
          </TouchableOpacity> */}
          <Text style={styles.title}>🛒 Odoo POS</Text>
          <Text style={styles.subtitle}>Point of Sale System</Text>
        </View>

        <View style={styles.inputContainer}>
          <Text style={[styles.label, { color: themeColors.textMuted }]}>Server address</Text>
          <View>
            <View style={styles.inputWithIcon}>
              <ServerIcon width={20} height={20} color={themeColors.textMuted} />
              <TextInput
                style={[styles.inputField, { color: '#000000' }]}
                placeholder="Server address"
                placeholderTextColor={themeColors.textSoft}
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
                    <Text style={[styles.dropdownItem, { color: '#000000' }]}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </View>

        <View style={styles.inputContainer}>
          <Text style={[styles.label, { color: themeColors.textMuted }]}>Database</Text>
          <TouchableOpacity
            style={styles.inputWithIcon}
            onPress={fetchDatabases}
            disabled={isLoading}
          >
            <DatabaseIcon width={20} height={20} color={themeColors.textMuted} />
            <Text style={[
              styles.databaseText,
              !database && styles.placeholderText,
              { color: database ? '#000000' : themeColors.textSoft }
            ]}>
              {database || 'Tap to select database'}
            </Text>
            {isLoading ? (
              <LoaderIcon width={20} height={20} color="#875A7B" />
            ) : (
              <ArrowRightIcon width={16} height={16} color={themeColors.textSoft} />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.inputContainer}>
          <Text style={[styles.label, { color: themeColors.textMuted }]}>Username</Text>
          <View>
            <View style={styles.inputWithIcon}>
              <UserIcon width={20} height={20} color={themeColors.textMuted} />
              <TextInput
                style={[styles.inputField, { color: '#000000' }]}
                placeholder="Username"
                placeholderTextColor={themeColors.textSoft}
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
          <Text style={[styles.label, { color: themeColors.textMuted }]}>Password</Text>
          <View style={styles.inputWithIcon}>
            <LockIcon width={20} height={20} color={themeColors.textMuted} />
            <TextInput
              style={[styles.inputField, { color: '#000000' }]}
              placeholder="Password"
              placeholderTextColor={themeColors.textSoft}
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
                <EyeOffIcon width={20} height={20} color={themeColors.textMuted} />
              ) : (
                <EyeIcon width={20} height={20} color={themeColors.textMuted} />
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
                <CloseIcon width={20} height={20} color={themeColors.textMuted} />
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
    backgroundColor: appColors.background,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 40,
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: appSpacing.xxl,
    marginBottom: appSpacing.xl,
  },
  themeToggleButton: {
    position: 'absolute',
    top: -22,
    right: 0,
    borderWidth: 1,
    borderColor: appColors.borderStrong,
    borderRadius: appRadii.round,
    paddingHorizontal: appSpacing.md,
    paddingVertical: appSpacing.xs,
    backgroundColor: appColors.surface,
  },
  themeToggleText: {
    color: appColors.primary,
    fontSize: appTypography.caption,
    fontWeight: '700',
  },
  logo: {
    width: 100,
    height: 100,
    marginBottom: appSpacing.md,
    borderRadius: 28,
    shadowColor: appColors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
  title: {
    fontSize: appTypography.title,
    fontWeight: '800',
    color: appColors.text,
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: appTypography.body,
    color: appColors.textMuted,
    marginTop: appSpacing.xs,
    fontWeight: '500',
  },
  inputContainer: {
    marginBottom: appSpacing.lg,
    paddingHorizontal: appSpacing.lg,
  },
  label: {
    fontSize: appTypography.label,
    fontWeight: '600',
    color: appColors.textMuted,
    marginBottom: appSpacing.xs,
    marginLeft: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: appColors.border,
    borderRadius: appRadii.lg,
    backgroundColor: appColors.surface,
    shadowColor: appColors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
    paddingHorizontal: appSpacing.md,
  },
  inputField: {
    flex: 1,
    height: 54,
    fontSize: appTypography.body,
    paddingHorizontal: appSpacing.sm,
    color: appColors.text,
  },
  databaseText: {
    flex: 1,
    fontSize: appTypography.body,
    paddingHorizontal: appSpacing.sm,
    paddingVertical: appSpacing.md,
    color: appColors.text,
  },
  placeholderText: {
    color: appColors.textSoft,
  },
  loginButton: {
    backgroundColor: appColors.primary,
    padding: appSpacing.md,
    borderRadius: appRadii.round,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginTop: appSpacing.lg,
    marginHorizontal: appSpacing.lg,
    shadowColor: appColors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 6,
  },
  loginButtonDisabled: {
    backgroundColor: appColors.borderStrong,
    shadowOpacity: 0.12,
  },
  loginButtonText: {
    color: appColors.surface,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  loader: {
    marginRight: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: appColors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '85%',
    backgroundColor: appColors.surface,
    borderRadius: appRadii.xl,
    overflow: 'hidden',
    maxHeight: '70%',
    shadowColor: appColors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: appSpacing.lg,
    backgroundColor: appColors.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: appColors.border,
  },
  modalTitle: {
    fontSize: appTypography.heading,
    fontWeight: '800',
    color: appColors.text,
    letterSpacing: 0.3,
  },
  closeButton: {
    padding: appSpacing.xs,
    borderRadius: appRadii.md,
    backgroundColor: appColors.surfaceMuted,
  },
  databaseList: {
    maxHeight: 350,
  },
  databaseItem: {
    padding: appSpacing.lg,
    backgroundColor: appColors.surface,
  },
  databaseItemText: {
    fontSize: appTypography.body,
    color: appColors.text,
    fontWeight: '500',
  },
  separator: {
    height: 1,
    backgroundColor: appColors.border,
    marginLeft: appSpacing.lg,
  },
  dropdown: {
    position: 'absolute',
    top: 56,
    left: 0,
    right: 0,
    backgroundColor: appColors.surface,
    borderWidth: 2,
    borderColor: appColors.border,
    borderRadius: appRadii.lg,
    zIndex: 10,
    maxHeight: 200,
    shadowColor: appColors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 10,
  },
  dropdownItem: {
    padding: appSpacing.md,
    fontSize: appTypography.body,
    color: appColors.text,
    borderBottomWidth: 1,
    borderBottomColor: appColors.surfaceMuted,
  },
  eyeButton: {
    padding: appSpacing.sm,
  },
});

export default LoginScreen;




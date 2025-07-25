import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Modal, Alert, FlatList, Image, SafeAreaView, ScrollView, ActivityIndicator, RefreshControl, BackHandler } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDispatch, useSelector } from 'react-redux';
import { setCurrentItems, setSessionInfo, clearOrder } from '../store/orderSlice';
import { RootState } from '../store/store';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import ProductService, { OdooProduct, POSCategory } from '../services/ProductService';
import CustomerService from '../services/CustomerService';
import { FreeIssueService } from '../services/FreeIssueService';
import PricelistService from '../services/PricelistService';
import OrderService from '../services/OrderService';
import { OrderState } from '../utils/constants';
import { OdooSyncService } from '../services/SyncService';
import {
  WifiOffIcon,
  MenuIcon,
  PlusIcon,
  MinusIcon,
  ShoppingCartIcon,
  CheckIcon,
  RefreshIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  PackageIcon,
} from '../components/common/SvgIcons';
import database from '../database';
import Product from '../database/models/Product';

interface OrderItem extends OdooProduct {
  quantity: number;
  total: number;
}

const ProductScreen = ({ route, navigation }: any) => {
  const { register, sessionId } = route.params;
  const dispatch = useDispatch();
  const currentItems = useSelector((state: RootState) => state.order.currentItems);
  const username = useSelector((state: RootState) => state.auth.username);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [cashCount, setCashCount] = useState('0');
  const [closeNote, setCloseNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [closingBalance, setClosingBalance] = useState('0.00');
  const [products, setProducts] = useState<OdooProduct[]>([]);
  const [quantities, setQuantities] = useState<{ [id: number]: number }>({});
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [categories, setCategories] = useState<POSCategory[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<OdooProduct | null>(null);
  const [quantityInput, setQuantityInput] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [showActionModal, setShowActionModal] = useState(false);
  const [showTargetsModal, setShowTargetsModal] = useState(false);
  const [todayCompleted, setTodayCompleted] = useState(0);
  const [monthCompleted, setMonthCompleted] = useState(0);
  const dailyTarget = 10;
  const monthlyTarget = 200;
  const [availableLots, setAvailableLots] = useState<any[]>([]);
  const [selectedLot, setSelectedLot] = useState<any | null>(null);
  const [showLotDropdown, setShowLotDropdown] = useState(false);
  const [autoSyncToast, setAutoSyncToast] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Update orderItems to use Redux state
  const orderItems = useMemo(() => {
    return products.filter(p => quantities[p.id] > 0).map(p => ({
      ...p,
      quantity: quantities[p.id],
      total: p.lst_price * quantities[p.id],
    }));
  }, [products, quantities]);

  // Save session info when component mounts
  useEffect(() => {
    dispatch(setSessionInfo({ sessionId, register }));
  }, [dispatch, sessionId, register]);

  // Load quantities from currentItems when component mounts
  useEffect(() => {
    if (currentItems.length > 0) {
      const loadedQuantities = currentItems.reduce((acc, item) => ({
        ...acc,
        [item.id]: item.quantity,
      }), {});
      setQuantities(loadedQuantities);
    }
  }, [currentItems]);

  const totalAmount = useMemo(() => {
    return orderItems.reduce((sum, item) => sum + item.total, 0);
  }, [orderItems]);

  const loadData = useCallback(async () => {
    setLoadingProducts(true);
    try {
      console.log('🔄 Loading data from local database...');

      // Load products from local database
      const dbProducts = await loadProductsFromDB();
      setProducts(dbProducts);

      // Load categories from local storage
      const localCategories = await ProductService.loadLocalCategories();
      setCategories(localCategories);

      // Get last sync time
      const lastSync = await ProductService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);

      console.log('✅ Local data loaded successfully');
    } catch (error) {
      console.error('❌ Error loading local data:', error);
      Alert.alert('Error', 'Failed to load products from local database');
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  const syncWithServer = useCallback(async (isAutoSync: boolean = false) => {
    // Prevent concurrent sync operations
    if (isSyncing) {
      console.log('⚠️ Sync already in progress, skipping...');
      return;
    }

    // Check if online first
    if (!isOnline) {
      if (!isAutoSync) {
        Alert.alert(
          'No Connection',
          'Cannot sync with server while offline. Please check your internet connection and try again.',
          [{ text: 'OK' }]
        );
      }
      return;
    }

    setIsSyncing(true);
    setRefreshing(true);
    try {
      // Show loading indicator to user only for manual sync
      if (!isAutoSync) {
        Alert.alert('Syncing', 'Fetching latest data from server...', [], { cancelable: false });
      } else {
        // For auto-sync, show a brief toast notification
        setAutoSyncToast('Auto-syncing products and pricelists...');
        setTimeout(() => setAutoSyncToast(null), 3000);
      }

      // Use ProductService to sync with serveru
      const syncResult = await ProductService.syncWithServer();
      console.log('📊 Server sync result:', {
        products: syncResult.products.length,
        categories: syncResult.categories.length,
        lots: syncResult.lots?.length || 0,
      });

      // Also sync pricelist data when connection is available
      console.log('💰 Syncing pricelist data...');
      try {
        const pricelistService = PricelistService.getInstance();
        const pricelistSyncResult = await pricelistService.fetchAndStorePricelists();
        console.log('✅ Pricelist data synced:', {
          pricelists: pricelistSyncResult.pricelists.length,
          pricelistItems: pricelistSyncResult.pricelistItems.length,
        });
      } catch (pricelistError) {
        console.error('❌ Error syncing pricelist data:', pricelistError);
        // Don't fail the entire sync if pricelist sync fails
      }

      // The ProductService.syncWithServer() already:
      // 1. Fetches fresh data from server
      // 2. Updates WatermelonDB with products and lots via replaceAllProducts() and replaceAllProductLots()
      // 3. Updates AsyncStorage with categories
      // 4. Returns the synced data

      // Now reload data from database to update UI
      console.log('🔄 Reloading data from updated database...');
      const dbProducts = await loadProductsFromDB();
      const localCategories = await ProductService.loadLocalCategories();

      // Update state with fresh data
      setProducts(dbProducts);
      setCategories(localCategories);

      // Update last sync time
      const lastSync = await ProductService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);

      console.log('✅ UI updated with:', {
        products: dbProducts.length,
        categories: localCategories.length,
      });

      // Dismiss loading alert and show success message
      if (!isAutoSync) {
        setTimeout(() => {
          Alert.alert(
            'Sync Complete',
            `Successfully synced ${dbProducts.length} products, ${localCategories.length} categories, and pricelist data from server.`,
            [{ text: 'OK' }]
          );
        }, 100);
      } else {
        // For auto-sync, show success toast
        setAutoSyncToast('Products and pricelists updated automatically');
        setTimeout(() => setAutoSyncToast(null), 2000);
      }

    } catch (error) {
      console.error('❌ ========== SERVER SYNC ERROR ==========');
      console.error('❌ Error syncing with server:', error);
      console.error('❌ Error details:', JSON.stringify(error, null, 2));

      // Show error message
      if (!isAutoSync) {
        setTimeout(() => {
          const errorMessage = error instanceof Error ? error.message : 'Unknown error';
          Alert.alert(
            'Sync Failed',
            `Failed to sync with server: ${errorMessage}. Please try again.`,
            [{ text: 'OK' }]
          );
        }, 100);
      } else {
        // For auto-sync, show error toast
        setAutoSyncToast('Auto-sync failed');
        setTimeout(() => setAutoSyncToast(null), 2000);
      }
    } finally {
      setRefreshing(false);
      setIsSyncing(false);
      console.log('🏁 Server sync process finished');
    }
  }, [isOnline, isSyncing]); // Added isSyncing as dependency

  // Network status monitoring with auto-sync and periodic sync
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      const wasOffline = !isOnline;
      setIsOnline(online);

      // Auto-sync when coming back online
      if (online && wasOffline) {
        console.log('📶 Device came back online, auto-syncing products...');
        // Small delay to ensure connection is stable
        setTimeout(() => {
          syncWithServer(true); // Pass true to indicate this is an auto-sync
        }, 1000);
      }
    });

    return () => unsubscribe();
  }, [isOnline, syncWithServer]); // Added syncWithServer as dependency

  // Periodic sync when online (every 30 minutes)
  useEffect(() => {
    let periodicSyncInterval: NodeJS.Timeout | null = null;

    if (isOnline) {
      console.log('📅 Setting up periodic sync (every 30 minutes)...');
      periodicSyncInterval = setInterval(() => {
        console.log('📅 Performing periodic sync...');
        syncWithServer(true); // Auto-sync mode
      }, 30 * 60 * 1000); // 30 minutes in milliseconds
    }

    return () => {
      if (periodicSyncInterval) {
        console.log('📅 Clearing periodic sync interval');
        clearInterval(periodicSyncInterval);
      }
    };
  }, [isOnline, syncWithServer]);

  // Hardware back button handler
  useEffect(() => {
    const handleBackPress = () => {
      Alert.alert(
        'Session Active',
        'You cannot go back while a session is active. Please close the session first.',
        [{ text: 'OK' }]
      );
      return true; // Prevent default back behavior
    };

    const backHandler = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
    return () => backHandler.remove();
  }, []);

  // Initial load
  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = React.useCallback(async () => {
    // Prevent concurrent refresh operations
    if (isSyncing) {
      console.log('⚠️ Sync already in progress, skipping refresh...');
      return;
    }

    setIsSyncing(true);
    setRefreshing(true);
    try {
      console.log('🔄 Starting comprehensive refresh...');

      // Check if online for server sync
      const netInfo = await NetInfo.fetch();
      const isConnected = netInfo.isConnected ?? false;

      if (isConnected) {
        console.log('🌐 Online - Syncing all data with Odoo server...');

        // Show sync status to user
        setAutoSyncToast('Syncing with Odoo server...');

        // 1. Sync Products and Categories
        console.log('📦 Syncing products and categories...');
        try {
          const productSyncResult = await ProductService.syncWithServer();
          console.log('✅ Products synced:', {
            products: productSyncResult.products.length,
            categories: productSyncResult.categories.length,
            lots: productSyncResult.lots?.length || 0,
          });
        } catch (error) {
          console.error('❌ Error syncing products:', error);
        }

        // 2. Sync Customers
        console.log('👥 Syncing customers...');
        try {
          // Add small delay to reduce database pressure
          await new Promise(resolve => setTimeout(resolve, 500));
          const customerSyncResult = await CustomerService.syncWithServer();
          console.log('✅ Customers synced:', {
            customers: customerSyncResult.customers.length,
            pending: customerSyncResult.pendingCustomers.length,
          });
        } catch (error) {
          console.error('❌ Error syncing customers:', error);
        }

        // 3. Sync Free Issue Data
        console.log('🎁 Syncing free issue data...');
        try {
          // Add small delay to reduce database pressure
          await new Promise(resolve => setTimeout(resolve, 500));
          await FreeIssueService.fetchAndStoreFreeIssueData();
          console.log('✅ Free issue data synced');
        } catch (error) {
          console.error('❌ Error syncing free issue data:', error);
        }

        // 4. Sync Pricelist Data
        console.log('💰 Syncing pricelist data...');
        try {
          // Add small delay to reduce database pressure
          await new Promise(resolve => setTimeout(resolve, 500));
          const pricelistService = PricelistService.getInstance();
          const pricelistSyncResult = await pricelistService.fetchAndStorePricelists();
          console.log('✅ Pricelist data synced:', {
            pricelists: pricelistSyncResult.pricelists.length,
            pricelistItems: pricelistSyncResult.pricelistItems.length,
          });
        } catch (error) {
          console.error('❌ Error syncing pricelist data:', error);
        }

        setAutoSyncToast('All data synced successfully!');
        setTimeout(() => setAutoSyncToast(null), 2000);
      } else {
        console.log('� Offline - Loading from local database only...');
        setAutoSyncToast('Offline - Using cached data');
        setTimeout(() => setAutoSyncToast(null), 2000);
      }

      // Always reload local data (whether synced or not)
      console.log('🔄 Reloading data from local database...');
      // Add small delay before loading local data to reduce database pressure
      await new Promise(resolve => setTimeout(resolve, 300));
      const dbProducts = await loadProductsFromDB();
      const localCategories = await ProductService.loadLocalCategories();

      setProducts(dbProducts);
      setCategories(localCategories);

      // Update last sync time
      const lastSync = await ProductService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);

      console.log('✅ Refresh completed with:', {
        products: dbProducts.length,
        categories: localCategories.length,
        isOnline: isConnected,
      });

    } catch (error) {
      console.error('❌ Error during refresh:', error);
      setAutoSyncToast('Refresh failed - using cached data');
      setTimeout(() => setAutoSyncToast(null), 3000);

      // Fallback: try to load local data
      try {
        const dbProducts = await loadProductsFromDB();
        const localCategories = await ProductService.loadLocalCategories();
        setProducts(dbProducts);
        setCategories(localCategories);
      } catch (localError) {
        console.error('❌ Error loading local data:', localError);
        Alert.alert('Error', 'Failed to load data from local database');
      }
    } finally {
      setRefreshing(false);
      setIsSyncing(false);
    }
  }, [isSyncing]);

  // Enhanced network monitoring with comprehensive auto-sync
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      const wasOffline = !isOnline;
      setIsOnline(online);

      // Auto-sync when coming back online - use comprehensive sync
      if (online && wasOffline) {
        console.log('📶 Device came back online, performing comprehensive auto-sync...');
        // Small delay to ensure connection is stable
        setTimeout(() => {
          onRefresh(); // Use our comprehensive sync function
        }, 1000);
      }
    });

    return () => unsubscribe();
  }, [isOnline, onRefresh]);

  // Comprehensive periodic sync when online (every 30 minutes)
  useEffect(() => {
    let periodicSyncInterval: NodeJS.Timeout | null = null;

    if (isOnline) {
      console.log('📅 Setting up comprehensive periodic sync (every 30 minutes)...');
      periodicSyncInterval = setInterval(() => {
        console.log('📅 Performing comprehensive periodic sync...');
        onRefresh(); // Use our comprehensive sync function
      }, 30 * 60 * 1000); // 30 minutes in milliseconds
    }

    return () => {
      if (periodicSyncInterval) {
        console.log('📅 Clearing comprehensive periodic sync interval');
        clearInterval(periodicSyncInterval);
      }
    };
  }, [isOnline, onRefresh]);

  // Filter products by selected category
  const filteredProducts = useMemo(() => {
    let filtered = products;
    if (selectedCategory) {
      const category = categories.find(c => c.id === selectedCategory);
      if (category) {
        // Get all child categories
        const getChildCategories = (categoryId: number): number[] => {
          const category = categories.find(c => c.id === categoryId);
          if (!category) { return []; }
          return [categoryId, ...category.child_ids.flatMap(childId => getChildCategories(childId))];
        };
        const categoryIds = getChildCategories(selectedCategory);
        filtered = products.filter(product =>
          product.pos_categ_ids?.some(catId => categoryIds.includes(catId))
        );
      }
    }
    // Sort by available quantity descending
    return [...filtered].sort((a, b) => (b.qty_available ?? 0) - (a.qty_available ?? 0));
  }, [products, selectedCategory, categories]);

  const handleAdd = (id: number) => {
    // Always open the product modal for lot selection
    const product = products.find(p => p.id === id);
    if (product) {
      handleProductPress(product);
    }
  };

  const handleRemove = (id: number) => {
    // Get all items for this product
    const productItems = currentItems.filter(item => item.id === id);

    if (productItems.length === 0) { return; }

    if (productItems.length === 1) {
      // Only one item for this product, decrease its quantity or remove it
      const item = productItems[0];
      if (item.quantity > 1) {
        // Decrease quantity
        const updatedItems = currentItems.map(orderItem =>
          orderItem.id === id && orderItem.lot_id === item.lot_id
            ? { ...orderItem, quantity: orderItem.quantity - 1, total: (orderItem.quantity - 1) * orderItem.lst_price }
            : orderItem
        );
        dispatch(setCurrentItems(updatedItems));
      } else {
        // Remove item completely
        const updatedItems = currentItems.filter(orderItem =>
          !(orderItem.id === id && orderItem.lot_id === item.lot_id)
        );
        dispatch(setCurrentItems(updatedItems));
      }
    } else {
      // Multiple items for this product (different lots), show selection modal
      Alert.alert(
        'Multiple Lots',
        'This product has multiple lots in the cart. Please use the Review modal to modify specific lot quantities.',
        [{ text: 'OK' }]
      );
      return;
    }

    // Update UI quantities
    const newTotalQuantity = currentItems
      .filter(item => item.id === id)
      .reduce((sum, item) => {
        if (productItems.length === 1 && item.lot_id === productItems[0].lot_id) {
          return sum + Math.max(item.quantity - 1, 0);
        }
        return sum + item.quantity;
      }, 0);

    setQuantities(q => ({ ...q, [id]: newTotalQuantity }));
  };

  const handlePayment = async () => {
    // Save order to local storage
    const orderService = OrderService.getInstance();
    const order = {
      id: Date.now(),
      name: `Order ${Date.now()}`,
      date_order: new Date().toISOString(),
      amount_total: totalAmount,
      state: 'draft' as OrderState,
      config_id: [register.id, register.name] as [number, string],
      session_id: [sessionId, register.name] as [number, string],
      user_id: [1, username || 'Admin'] as [number, string],
    };
    await orderService.saveOrder(order);

    navigation.navigate('OrderLine', {
      orderItems,
      totalAmount,
      cashierName: username || 'Admin',
    });
  };

  const handleReview = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'No products selected to review.');
      return;
    }
    setShowReviewModal(true);
  };

  // Helper to get session info from AsyncStorage
  const getSessionInfo = async (): Promise<{ serverAddress: string; session_id: string }> => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return { serverAddress, session_id };
  };

  // Helper to clear all inventory data from WatermelonDB and AsyncStorage
  const clearInventoryData = async () => {
    console.log('🗑️ Clearing inventory data from local database...');
    try {
      await database.write(async () => {
        // Clear products
        const productsCollection = database.collections.get('products');
        const allProducts = await productsCollection.query().fetch();

        // Clear product lots
        const lotsCollection = database.collections.get('product_lots');
        const allLots = await lotsCollection.query().fetch();

        // Batch delete all products and lots
        const deleteOperations = [
          ...allProducts.map(product => product.prepareDestroyPermanently()),
          ...allLots.map(lot => lot.prepareDestroyPermanently())
        ];

        if (deleteOperations.length > 0) {
          await database.batch(deleteOperations);
        }

        console.log(`✅ Cleared ${allProducts.length} products and ${allLots.length} lots from database`);
      });

      // Also clear categories and sync data from AsyncStorage
      await Promise.all([
        AsyncStorage.removeItem('pos_categories'),
        AsyncStorage.removeItem('last_sync_timestamp'),
        AsyncStorage.removeItem('product_sync_timestamp'),
      ]);

      console.log('✅ Cleared all inventory data and sync timestamps');
      return { success: true };
    } catch (error) {
      console.error('❌ Error clearing inventory data:', error);
      return { success: false, error };
    }
  };

  // Handle closing register with sync validation
  const handleCloseRegister = async () => {
    setClosing(true);
    try {
      // 1. Check internet connection first
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected) {
        Alert.alert(
          'No Internet Connection',
          'Cannot close session while offline. Please connect to the internet and try again.',
          [{ text: 'OK' }]
        );
        setClosing(false);
        return;
      }

      // 2. Check for unsynced data
      console.log('🔍 Checking for unsynced data before closing session...');
      const syncStatus = await OdooSyncService.getSyncStatus();

      if (syncStatus.unsyncedOrders > 0) {
        Alert.alert(
          'Unsynced Data Found',
          `Found ${syncStatus.unsyncedOrders} unsynced orders. Syncing data before closing session...`,
          [{ text: 'OK' }]
        );

        // 3. Sync unsynced orders
        console.log('🔄 Syncing unsynced orders before closing...');
        const syncResult = await OdooSyncService.syncUnsyncedOrders();

        if (syncResult.failed > 0) {
          Alert.alert(
            'Sync Failed',
            `Failed to sync ${syncResult.failed} orders. Cannot close session with unsynced data. Please try again.`,
            [{ text: 'OK' }]
          );
          setClosing(false);
          return;
        }

        console.log(`✅ Successfully synced ${syncResult.success} orders`);
      }

      // 4. Proceed with normal session closing process
      const { serverAddress, session_id } = await getSessionInfo();

      // 4.1. post_closing_cash_details
      const postCashPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'post_closing_cash_details',
          args: [sessionId],
          kwargs: { counted_cash: parseFloat(cashCount) },
        },
        id: new Date().getTime(),
      };

      const postCashResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/post_closing_cash_details`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(postCashPayload),
        credentials: 'include',
      });

      const postCashData = await postCashResponse.json();
      if (postCashData.error) {
        Alert.alert('Error', postCashData.error.data && postCashData.error.data.message ? postCashData.error.data.message : 'Failed to post closing cash.');
        setClosing(false);
        return;
      }

      // 4.2. update_closing_control_state_session
      const updateNotePayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'update_closing_control_state_session',
          args: [sessionId, closeNote],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const updateNoteResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/update_closing_control_state_session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(updateNotePayload),
        credentials: 'include',
      });

      const updateNoteData = await updateNoteResponse.json();
      if (updateNoteData.error) {
        Alert.alert('Error', updateNoteData.error.data && updateNoteData.error.data.message ? updateNoteData.error.data.message : 'Failed to update closing note.');
        setClosing(false);
        return;
      }

      // 4.3. close_session_from_ui
      const closeSessionPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'close_session_from_ui',
          args: [sessionId, []],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const closeSessionResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/close_session_from_ui`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(closeSessionPayload),
        credentials: 'include',
      });

      const closeSessionData = await closeSessionResponse.json();
      if (closeSessionData.error || (closeSessionData.result && closeSessionData.result.successful === false)) {
        Alert.alert('Error', closeSessionData.error?.data?.message || closeSessionData.result?.message || 'Failed to close session.');
        setClosing(false);
        return;
      }

      // 5. Clear the current order items and session info from Redux and AsyncStorage
      dispatch(clearOrder());
      await AsyncStorage.removeItem('currentOrderItems');
      await AsyncStorage.removeItem('currentSessionInfo');

      // 6. Clear all inventory data from WatermelonDB
      const clearResult = await clearInventoryData();
      if (!clearResult.success) {
        console.warn('⚠️ Failed to clear inventory data, but session was closed successfully');
      }

      setShowCloseModal(false);
      setClosing(false);

      Alert.alert('Success', 'Session closed successfully. All data has been synced and cleared.', [
        {
          text: 'OK',
          onPress: () => navigation.reset({
            index: 0,
            routes: [{ name: 'Dashboard' }],
          }),
        },
      ]);

    } catch (error) {
      console.error('❌ Error closing session:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to close session: ${errorMessage}`);
      setClosing(false);
    }
  };

  const handleProductPress = async (product: OdooProduct) => {
    setSelectedProduct(product);
    setShowLotDropdown(false);

    try {
      // Wrap database operations in a single read operation
      const productLots = await database.read(async () => {
        // Fetch lots for this product from WatermelonDB
        const lotsCollection = database.collections.get('product_lots');
        const allLots = await lotsCollection.query().fetch();

        // Filter lots for this specific product
        return allLots.filter((lot: any) => {
          const lotProductId = lot._raw.product_id; // Access raw data
          const hasQuantity = (lot._raw.quantity || 0) > 0;
          return lotProductId === product.id && hasQuantity;
        });
      });

      if (productLots.length > 0) {
        // Format lots properly - use correct field names from your model
        const formattedLots = productLots.map((lot: any) => ({
          id: lot._raw.odoo_id, // Use odoo_id as the identifier
          name: lot._raw.name, // Use 'name' field, not 'lot_name'
          quantity: lot._raw.quantity || 0,
          product_id: lot._raw.product_id,
          expiration_date: lot._raw.expiration_date || null,
        }));

        setAvailableLots(formattedLots);
        setSelectedLot(formattedLots[0]);
        console.log('✅ Found lots for product:', formattedLots);
      } else {
        console.log('❌ No lots found for product:', product.id);
        setAvailableLots([]);
        setSelectedLot(null);
      }
    } catch (error) {
      console.error('Error fetching lots from database:', error);
      setAvailableLots([]);
      setSelectedLot(null);
    }

    setQuantityInput('');
    setShowQuantityModal(true);
  };

  const handleQuantitySubmit = () => {
    if (selectedProduct) {
      const qty = parseInt(quantityInput) || 0;
      setQuantities(prev => ({
        ...prev,
        [selectedProduct.id]: qty,
      }));
    }
    setShowQuantityModal(false);
  };

  const handleBackPress = () => {
    Alert.alert(
      'Session Active',
      'You cannot go back while a session is active. Please close the session first.',
      [{ text: 'OK' }]
    );
  };

  useEffect(() => {
    if (showTargetsModal) {
      const fetchStats = async () => {
        const todayStats = await OrderService.getInstance().getTodayStats();
        const monthStats = await OrderService.getInstance().getMonthlyStats();
        setTodayCompleted(todayStats.orderCount);
        setMonthCompleted(monthStats.orderCount);
      };
      fetchStats();
    }
  }, [showTargetsModal]);

  const loadProductsFromDB = async () => {
    // Wrap the entire operation in a single database read operation
    return await database.read(async () => {
      // Fetch all products from WatermelonDB
      const productsCollection = database.collections.get<Product>('products');
      const dbProducts = await productsCollection.query().fetch();

      // Fetch all lots from WatermelonDB to calculate total quantities
      const lotsCollection = database.collections.get('product_lots');
      const allLots = await lotsCollection.query().fetch();

      // Create a map of product ID to total quantity from lots
      const productQuantityMap: { [productId: number]: number } = {};

      allLots.forEach((lot: any) => {
        const productId = lot._raw.product_id;
        const lotQuantity = lot._raw.quantity || 0;

        if (productId && lotQuantity > 0) {
          productQuantityMap[productId] = (productQuantityMap[productId] || 0) + lotQuantity;
        }
      });

      console.log('📊 Product quantity map from lots:', productQuantityMap);

      // Convert WatermelonDB models to plain JS objects with proper field mapping
      const convertedProducts = dbProducts.map((p: any) => {
        const productId = p._raw.odoo_id || p._raw.id;
        const totalQuantityFromLots = productQuantityMap[productId] || 0;

        return {
          id: productId,
          name: p._raw.name || '',
          display_name: p._raw.display_name || '',
          lst_price: p._raw.lst_price || 0,
          standard_price: p._raw.standard_price || 0,
          categ_id: p._raw.categ_id ? JSON.parse(p._raw.categ_id) : null,
          pos_categ_ids: p._raw.pos_categ_ids ? JSON.parse(p._raw.pos_categ_ids) : [],
          qty_available: totalQuantityFromLots, // Use total from lots instead of original qty_available
          original_qty_available: p._raw.qty_available || 0, // Keep original for reference
          image_128: p._raw.image_128 || null,
          has_image: !!(p._raw.image_128),
          barcode: p._raw.barcode || '',
          default_code: p._raw.default_code || '',
          uom_id: p._raw.uom_id ? JSON.parse(p._raw.uom_id) : null,
          tracking: p._raw.tracking || '',
          type: p._raw.type || '',
          taxes_id: p._raw.taxes_id ? JSON.parse(p._raw.taxes_id) : [],
          to_weight: p._raw.to_weight ?? false,
          product_tmpl_id: p._raw.product_tmpl_id ? JSON.parse(p._raw.product_tmpl_id) : null,
          write_date: p._raw.write_date || '',
          available_in_pos: p._raw.available_in_pos ?? true,
          description_sale: p._raw.description_sale || '',
          description: p._raw.description || '',
        };
      });

      // Log converted products
      console.log('✅ Converted products with lot quantities:', convertedProducts.length);
      console.log('✅ First 3 converted products with quantities:',
        convertedProducts.slice(0, 3).map(p => ({
          id: p.id,
          name: p.name,
          qty_available: p.qty_available,
          original_qty_available: p.original_qty_available,
        }))
      );

      return convertedProducts;
    });
  };

  useEffect(() => {
    const fetchProducts = async () => {
      setLoadingProducts(true);
      try {
        console.log('🔄 Starting to fetch products from database...');
        const dbProducts = await loadProductsFromDB();

        // Log the dbProducts before setting
        console.log('📦 Products from loadProductsFromDB:', dbProducts.length);
        console.log('🎯 Sample product structure:', dbProducts[0]);

        // Use the convertedProducts directly since loadProductsFromDB already returns properly formatted products
        setProducts(dbProducts);
      } catch (error) {
        console.error('❌ Error loading products from DB:', error);
        Alert.alert('Error', 'Failed to load products from local database');
      } finally {
        setLoadingProducts(false);
      }
    };
    fetchProducts();
  }, []);

  // Add state for validation
  const [quantityError, setQuantityError] = useState('');

  // Add validation function
  const validateQuantity = (inputQty: string, selectedLotData: any) => {
    const qty = parseInt(inputQty) || 0;

    if (qty <= 0) {
      setQuantityError('Quantity must be greater than 0');
      return false;
    }

    if (selectedLotData && qty > selectedLotData.quantity) {
      setQuantityError(`Maximum available quantity for this lot is ${selectedLotData.quantity}`);
      return false;
    }

    setQuantityError('');
    return true;
  };

  // Update the quantity input handler
  const handleQuantityInputChange = (value: string) => {
    setQuantityInput(value);
    if (availableLots.length > 0 && selectedLot) {
      validateQuantity(value, selectedLot);
    } else if (availableLots.length === 0) {
      // For products without lots, validate against total available quantity
      const qty = parseInt(value) || 0;
      if (qty > (selectedProduct?.qty_available || 0)) {
        setQuantityError(`Maximum available quantity is ${selectedProduct?.qty_available || 0}`);
      } else if (qty <= 0) {
        setQuantityError('Quantity must be greater than 0');
      } else {
        setQuantityError('');
      }
    }
  };

  // Update the lot selection handler
  const handleLotSelection = (lot: any) => {
    setSelectedLot(lot);
    setShowLotDropdown(false);
    // Re-validate quantity when lot changes
    if (quantityInput) {
      validateQuantity(quantityInput, lot);
    }
  };

  // Check if confirm button should be disabled
  const isConfirmDisabled = () => {
    const qty = parseInt(quantityInput) || 0;

    if (!quantityInput || qty <= 0) { return true; }
    if (availableLots.length > 0 && !selectedLot) { return true; }
    if (quantityError) { return true; }

    return false;
  };

  // Fetch closing balance from Odoo
  const calculateClosingBalance = useCallback(async () => {
    // Helper function to calculate balance from cash statement lines
    const calculateFromCashStatements = async (serverAddress: string, session_id: string, startBalance: number) => {
      try {
        console.log('💰 Calculating from cash statement lines...');

        // Get cash statement lines for this session
        const statementsPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'account.bank.statement.line',
            method: 'search_read',
            args: [
              [['pos_session_id', '=', sessionId], ['journal_id.type', '=', 'cash']],
              ['amount'],
            ],
            kwargs: {},
          },
          id: new Date().getTime(),
        };

        const statementsResponse = await fetch(`${serverAddress}/web/dataset/call_kw/account.bank.statement.line/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(statementsPayload),
          credentials: 'include',
        });

        const statementsData = await statementsResponse.json();

        if (statementsData.error) {
          console.error('❌ Error fetching statement lines:', statementsData.error);
          // Fallback to start balance if we can't get statements
          setClosingBalance(startBalance.toFixed(2));
          return;
        }

        // Calculate total cash movements
        const totalCashMovements = statementsData.result?.reduce((total: number, line: any) => {
          return total + (line.amount || 0);
        }, 0) || 0;

        // Expected closing balance = start balance + cash movements
        const expectedClosingBalance = startBalance + totalCashMovements;

        setClosingBalance(expectedClosingBalance.toFixed(2));
        console.log('💰 Calculated closing balance from statements:', {
          startBalance,
          totalCashMovements,
          expectedClosingBalance,
          statementLinesCount: statementsData.result?.length || 0,
        });

      } catch (error) {
        console.error('❌ Error calculating from cash statements:', error);
        // Fallback to start balance
        setClosingBalance(startBalance.toFixed(2));
      }
    };

    try {
      console.log('💰 Fetching closing balance from Odoo...');

      // Get session info for API call
      const { serverAddress, session_id } = await getSessionInfo();

      // First, try to get session details
      const sessionDetailsPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.session',
          method: 'read',
          args: [sessionId, ['cash_register_balance_start', 'cash_register_balance_end', 'cash_register_difference']],
          kwargs: {},
        },
        id: new Date().getTime(),
      };

      const response = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(sessionDetailsPayload),
        credentials: 'include',
      });

      const data = await response.json();

      if (data.error) {
        console.error('❌ Error fetching session details from Odoo:', data.error);
        throw new Error(data.error.data?.message || 'Failed to fetch session details');
      }

      if (data.result && data.result.length > 0) {
        const sessionData = data.result[0];
        const startBalance = sessionData.cash_register_balance_start || 0;
        const endBalance = sessionData.cash_register_balance_end || 0;

        // If we have an end balance already calculated, use it
        // Otherwise, try to calculate from cash statements
        if (endBalance && endBalance !== 0) {
          setClosingBalance(endBalance.toFixed(2));
          console.log('💰 Using pre-calculated end balance from Odoo:', endBalance);
        } else {
          // Try to calculate from cash statement lines
          await calculateFromCashStatements(serverAddress, session_id, startBalance);
        }
      } else {
        console.warn('⚠️ No session data returned from Odoo');
        setClosingBalance('0.00');
      }
    } catch (error) {
      console.error('❌ Error fetching closing balance from Odoo:', error);

      // Fallback to local calculation if Odoo fetch fails
      try {
        console.log('🔄 Falling back to local calculation...');
        // Use simple fallback since we can't get proper total amount
        const fallbackBalance = 0;
        setClosingBalance(fallbackBalance.toFixed(2));
        console.log('💰 Fallback closing balance set to:', fallbackBalance.toFixed(2));
      } catch (fallbackError) {
        console.error('❌ Fallback calculation also failed:', fallbackError);
        setClosingBalance('0.00');
      }
    }
  }, [sessionId]);



  // Calculate closing balance when modal opens
  useEffect(() => {
    if (showCloseModal) {
      calculateClosingBalance();
    }
  }, [showCloseModal, calculateClosingBalance]);

  return (
    <SafeAreaView style={styles.container}>
      {/* Header Section */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.closeSessionButton}
            onPress={() => setShowCloseModal(true)}
          >
            <Text style={styles.closeSessionButtonText}>Close Session</Text>
          </TouchableOpacity>
          <Text style={styles.cashierName}>hi, {username}</Text>
          {!isOnline && (
            <View style={styles.offlineIndicator}>
              <WifiOffIcon width={24} height={24} color="#fff" />
              <Text style={styles.offlineText}>Offline</Text>
            </View>
          )}
          {refreshing && isOnline && (
            <View style={styles.syncingIndicator}>
              <ActivityIndicator size="small" color="#fff" />
              <Text style={styles.syncingText}>Syncing...</Text>
            </View>
          )}
          {lastSyncTime && !refreshing && (
            <Text style={styles.lastSyncText}>
              Last sync: {new Date(lastSyncTime).toLocaleTimeString()}
            </Text>
          )}
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.orderSummaryButton}
            onPress={() => setShowTargetsModal(true)}
          >
            <Text style={styles.orderSummaryText}>T</Text>
            {orderItems.length > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{orderItems.length}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.menuIcon} onPress={() => setShowActionModal(true)}>
            <MenuIcon width={24} height={24} color="#875A7B" />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.title}>Products</Text>
      {/* <Text style={styles.info}>Register: {register.name}</Text>
      <Text style={styles.info}>Session ID: {sessionId}</Text> */}

      {/* Categories */}
      <View style={styles.categoriesContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryGrid}
        >
          <TouchableOpacity
            style={[
              styles.categoryButton,
              !selectedCategory && styles.selectedCategory,
            ]}
            onPress={() => setSelectedCategory(null)}
          >
            <Text style={[
              styles.categoryText,
              !selectedCategory && styles.selectedCategoryText,
            ]}>
              All
            </Text>
          </TouchableOpacity>
          {categories.map((category) => (
            <TouchableOpacity
              key={category.id}
              style={[
                styles.categoryButton,
                selectedCategory === category.id && styles.selectedCategory,
              ]}
              onPress={() => setSelectedCategory(category.id)}
            >
              {category.has_image && category.image_128 && (
                <Image
                  source={{ uri: `data:image/png;base64,${category.image_128}` }}
                  style={styles.categoryImage}
                />
              )}
              <Text style={[
                styles.categoryText,
                selectedCategory === category.id && styles.selectedCategoryText,
              ]}>
                {category.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Product Grid */}
      {loadingProducts ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#875A7B" />
          <Text style={styles.loadingText}>Loading products...</Text>
        </View>
      ) : !products || products.length === 0 ? (
        <View style={styles.noProductsContainer}>
          <PackageIcon width={48} height={48} color="#ccc" />
          <Text style={styles.noProductsText}>No products found</Text>
          <TouchableOpacity style={styles.retryButton} onPress={onRefresh}>
            <RefreshIcon width={20} height={20} color="#875A7B" />
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filteredProducts}
          keyExtractor={item => item.id.toString()}
          numColumns={2}
          contentContainerStyle={{ paddingBottom: 120 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#875A7B']}
            />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              onPress={() => {
                // Only allow press if quantity is available
                if ((item.qty_available || 0) > 0) {
                  handleProductPress(item);
                }
              }}
              style={[
                styles.productCard,
                quantities[item.id] > 0 && styles.selectedProduct,
                // Add disabled style when no quantity available
                (item.qty_available || 0) === 0 && styles.disabledProduct,
              ]}
              disabled={(item.qty_available || 0) === 0} // Disable touch when no quantity
            >
              <View style={styles.productImageContainer}>
                {item.image_128 ? (
                  <Image
                    source={{ uri: `data:image/png;base64,${item.image_128}` }}
                    style={[
                      styles.productImage,
                      // Make image grayscale when no quantity
                      (item.qty_available || 0) === 0 && { opacity: 0.5 },
                    ]}
                  />
                ) : (
                  <View style={[
                    styles.productImagePlaceholder,
                    (item.qty_available || 0) === 0 && { opacity: 0.5 },
                  ]} />
                )}

                {/* Available Quantity Badge */}
                <View style={[
                  styles.qtyBadge,
                  { backgroundColor: (item.qty_available || 0) > 0 ? '#28a745' : '#dc3545' },
                ]}>
                  <Text style={styles.qtyBadgeText}>
                    {item.qty_available || 0}
                  </Text>
                </View>
              </View>

              <Text style={[
                styles.productName,
                (item.qty_available || 0) === 0 && styles.disabledText,
              ]}>
                {item.name}
              </Text>

              <Text style={[
                styles.productPrice,
                (item.qty_available || 0) === 0 && styles.disabledText,
              ]}>
                {item.lst_price} Rs
              </Text>

              {/* Add Tracking Type Display */}
              {item.tracking && (
                <View style={[
                  styles.trackingContainer,
                  { backgroundColor: getTrackingBackgroundColor(item.tracking) },
                  (item.qty_available || 0) === 0 && { opacity: 0.5 },
                ]}>
                  <Text style={[
                    styles.trackingText,
                    { color: getTrackingColor(item.tracking) },
                    (item.qty_available || 0) === 0 && styles.disabledText,
                  ]}>
                    {getTrackingDisplayText(item.tracking)}
                  </Text>
                </View>
              )}

              {/* Disable quantity buttons when no stock */}
              <View style={styles.qtyRow}>
                <TouchableOpacity
                  onPress={() => handleRemove(item.id)}
                  style={[
                    styles.qtyButton,
                    (item.qty_available || 0) === 0 && styles.disabledButton,
                  ]}
                  disabled={(item.qty_available || 0) === 0}
                >
                  <MinusIcon width={16} height={16} color={(item.qty_available || 0) === 0 ? '#ccc' : '#875A7B'} />
                </TouchableOpacity>

                <Text style={[
                  styles.qtyText,
                  (item.qty_available || 0) === 0 && styles.disabledText,
                ]}>
                  {quantities[item.id] || 0}
                </Text>

                <TouchableOpacity
                  onPress={() => handleAdd(item.id)}
                  style={[
                    styles.qtyButton,
                    (item.qty_available || 0) === 0 && styles.disabledButton,
                  ]}
                  disabled={(item.qty_available || 0) === 0}
                >
                  <PlusIcon width={16} height={16} color={(item.qty_available || 0) === 0 ? '#ccc' : '#875A7B'} />
                </TouchableOpacity>
              </View>

              <View style={styles.qtyRow}>
                <Text style={[
                  styles.qtyText,
                  (item.qty_available || 0) === 0 ? styles.disabledQtyText : styles.qtySelectedText,
                ]}>
                  {quantities[item.id] ? `${quantities[item.id]} Selected` :
                    (item.qty_available || 0) === 0 ? 'Out of Stock' : ''}
                </Text>
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      {/* Quantity Input Modal */}
      <Modal
        visible={showQuantityModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => {
          setShowQuantityModal(false);
          setShowLotDropdown(false);
          setQuantityError(''); // Clear error when closing
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.quantityModalContent, { width: '90%', maxWidth: 400 }]}>
            <Text style={styles.modalTitle}>
              Select {availableLots.length > 0 ? 'Lot/Serial & ' : ''}Quantity
            </Text>
            <Text style={styles.productNameInModal}>{selectedProduct?.name}</Text>

            {/* Enhanced Lot Selection Dropdown */}
            {availableLots.length > 0 && (
              <View style={{ width: '100%', marginBottom: 16 }}>
                <Text style={styles.lotSerialLabel}>Lot/Serial Number:</Text>
                <TouchableOpacity
                  style={styles.dropdownButton}
                  onPress={() => setShowLotDropdown(!showLotDropdown)}
                >
                  <Text style={styles.dropdownButtonText}>
                    {selectedLot ? `${selectedLot.name} (Qty: ${selectedLot.quantity})` : 'Select Lot/Serial'}
                  </Text>
                  {showLotDropdown ?
                    <ChevronUpIcon width={24} height={24} color="#666" /> :
                    <ChevronDownIcon width={24} height={24} color="#666" />
                  }
                </TouchableOpacity>

                {showLotDropdown && (
                  <View style={styles.dropdownContent}>
                    <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled={true}>
                      {availableLots.map((lot, index) => (
                        <TouchableOpacity
                          key={lot.id}
                          style={[
                            styles.dropdownItem,
                            selectedLot?.id === lot.id && styles.selectedDropdownItem,
                            index === availableLots.length - 1 && { borderBottomWidth: 0 },
                          ]}
                          onPress={() => handleLotSelection(lot)}
                        >
                          <View style={styles.lotItemContent}>
                            <Text style={[
                              styles.lotName,
                              selectedLot?.id === lot.id && styles.selectedLotText,
                            ]}>
                              {lot.name}
                            </Text>
                            <Text style={[
                              styles.lotQuantity,
                              selectedLot?.id === lot.id && styles.selectedLotText,
                            ]}>
                              Available: {lot.quantity}
                            </Text>
                            {lot.expiration_date && (
                              <Text style={[
                                styles.lotExpiry,
                                selectedLot?.id === lot.id && styles.selectedLotText,
                              ]}>
                                Exp: {new Date(lot.expiration_date).toLocaleDateString()}
                              </Text>
                            )}
                          </View>
                          {selectedLot?.id === lot.id && (
                            <CheckIcon width={20} height={20} color="#C77BAD" />
                          )}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </View>
            )}

            {/* Quantity Input with Validation */}
            <View style={{ width: '100%' }}>
              <Text style={[styles.lotSerialLabel, { marginTop: 0 }]}>Quantity:</Text>

              {/* Show available quantity info */}
              {selectedLot && (
                <Text style={styles.availableQtyInfo}>
                  Available in selected lot: {selectedLot.quantity}
                </Text>
              )}
              {!selectedLot && availableLots.length === 0 && selectedProduct && (
                <Text style={styles.availableQtyInfo}>
                  Total available: {selectedProduct.qty_available || 0}
                </Text>
              )}

              <TextInput
                style={[
                  styles.quantityInput,
                  quantityError ? styles.quantityInputError : null,
                ]}
                keyboardType="numeric"
                value={quantityInput}
                onChangeText={handleQuantityInputChange}
                placeholder="Enter quantity"
                autoFocus={availableLots.length === 0}
              />

              {/* Error Message */}
              {quantityError ? (
                <Text style={styles.errorText}>{quantityError}</Text>
              ) : null}
            </View>

            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => {
                  setShowQuantityModal(false);
                  setShowLotDropdown(false);
                  setQuantityError('');
                  setQuantityInput('');
                }}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.confirmButton,
                  isConfirmDisabled() && styles.disabledConfirmButton,
                ]}
                onPress={() => {
                  if (selectedProduct && quantityInput && !isConfirmDisabled()) {
                    const newQuantity = parseInt(quantityInput);

                    // Create a unique identifier for product-lot combination
                    const productLotKey = selectedLot
                      ? `${selectedProduct.id}_${selectedLot.id}`
                      : `${selectedProduct.id}_no_lot`;

                    // Check if this exact product-lot combination already exists in currentItems
                    const existingItemIndex = currentItems.findIndex(item => {
                      if (selectedLot) {
                        // For lot-tracked products, match both product ID and lot ID
                        return item.id === selectedProduct.id && item.lot_id === selectedLot.id;
                      } else {
                        // For non-lot products, match product ID and ensure no lot
                        return item.id === selectedProduct.id && !item.lot_id;
                      }
                    });

                    if (existingItemIndex !== -1) {
                      // Update existing item quantity (same product + same lot)
                      const updatedItems = [...currentItems];
                      const existingItem = updatedItems[existingItemIndex];

                      updatedItems[existingItemIndex] = {
                        ...existingItem,
                        quantity: newQuantity, // Replace with new quantity (not add)
                        total: selectedProduct.lst_price * newQuantity,
                      };

                      dispatch(setCurrentItems(updatedItems));
                      console.log(`✅ Updated existing order line for ${selectedProduct.name} - Lot: ${selectedLot?.name || 'No Lot'} - New Qty: ${newQuantity}`);
                    } else {
                      // Add as new order line (different product or different lot)
                      const newOrderItem = {
                        ...selectedProduct,
                        quantity: newQuantity,
                        total: selectedProduct.lst_price * newQuantity,
                        lot_id: selectedLot ? selectedLot.id : null,
                        lot_name: selectedLot ? selectedLot.name : null,
                        lot_qty_available: selectedLot ? selectedLot.quantity : null,
                        pack_lot_ids: selectedLot ? [{
                          lot_id: selectedLot.id,
                          lot_name: selectedLot.name,
                          quantity: newQuantity,
                        }] : [],
                        // Add unique identifier for easier tracking
                        order_line_key: productLotKey,
                      };

                      dispatch(setCurrentItems([...currentItems, newOrderItem]));
                      console.log(`✅ Added new order line for ${selectedProduct.name} - Lot: ${selectedLot?.name || 'No Lot'} - Qty: ${newQuantity}`);
                    }

                    // Update UI quantities (sum all quantities for this product across all lots)
                    const totalQuantityForProduct = currentItems
                      .filter(item => item.id === selectedProduct.id)
                      .reduce((sum, item) => {
                        if (existingItemIndex !== -1 && currentItems.indexOf(item) === existingItemIndex) {
                          return sum + newQuantity; // Use new quantity for updated item
                        }
                        return sum + item.quantity;
                      }, existingItemIndex === -1 ? newQuantity : 0); // Add new quantity if it's a new item

                    setQuantities(prev => ({
                      ...prev,
                      [selectedProduct.id]: totalQuantityForProduct,
                    }));

                    // Close modal and reset states
                    setShowQuantityModal(false);
                    setShowLotDropdown(false);
                    setQuantityInput('');
                    setSelectedLot(null);
                    setAvailableLots([]);
                    setQuantityError('');
                  }
                }}
                disabled={isConfirmDisabled()}
              >
                <Text style={[
                  styles.confirmButtonText,
                  isConfirmDisabled() && styles.disabledConfirmButtonText,
                ]}>
                  Confirm
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Bottom Navigation */}
      <View style={styles.bottomNav}>
        <TouchableOpacity style={styles.reviewButton} onPress={handleReview}>
          <Text style={styles.buttonText}>Review</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.paymentButton} onPress={handlePayment}>
          <ShoppingCartIcon width={20} height={20} color="#fff" />
          <Text style={styles.buttonText}>Payment</Text>
        </TouchableOpacity>
      </View>

      {/* Review Modal */}
      <Modal
        visible={showReviewModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowReviewModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.reviewModalContent}>
            <Text style={styles.modalTitle}>Order Review</Text>
            <FlatList
              data={currentItems}
              keyExtractor={(item, index) => `${item.id}_${item.lot_id || 'no_lot'}_${index}`}
              renderItem={({ item, index }) => (
                <View style={styles.orderItem}>
                  <View style={{ flex: 2 }}>
                    <Text style={styles.orderItemName}>{item.name}</Text>
                    {item.lot_name && (
                      <Text style={styles.lotInfoText}>
                        Lot: {item.lot_name}
                      </Text>
                    )}
                    {item.tracking && (
                      <Text style={styles.lotInfoText}>
                        Tracking: {getTrackingDisplayText(item.tracking)}
                      </Text>
                    )}
                  </View>
                  <View style={{ flex: 1, alignItems: 'center' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <TouchableOpacity
                        onPress={() => {
                          if (item.quantity > 1) {
                            const updatedItems = [...currentItems];
                            updatedItems[index] = {
                              ...item,
                              quantity: item.quantity - 1,
                              total: (item.quantity - 1) * item.lst_price,
                            };
                            dispatch(setCurrentItems(updatedItems));
                          } else {
                            // Remove item
                            const updatedItems = currentItems.filter((_, i) => i !== index);
                            dispatch(setCurrentItems(updatedItems));
                          }

                          // Update UI quantities
                          const newTotal = currentItems
                            .filter(orderItem => orderItem.id === item.id)
                            .reduce((sum, orderItem) => {
                              if (orderItem === item) {
                                return sum + Math.max(item.quantity - 1, 0);
                              }
                              return sum + orderItem.quantity;
                            }, 0);
                          setQuantities(prev => ({ ...prev, [item.id]: newTotal }));
                        }}
                        style={{ padding: 4 }}
                      >
                        <MinusIcon width={16} height={16} color="#C77BAD" />
                      </TouchableOpacity>
                      <Text style={[styles.orderItemQty, { marginHorizontal: 8 }]}>
                        {item.quantity}
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          const updatedItems = [...currentItems];
                          updatedItems[index] = {
                            ...item,
                            quantity: item.quantity + 1,
                            total: (item.quantity + 1) * item.lst_price,
                          };
                          dispatch(setCurrentItems(updatedItems));

                          // Update UI quantities
                          const newTotal = currentItems
                            .filter(orderItem => orderItem.id === item.id)
                            .reduce((sum, orderItem) => {
                              if (orderItem === item) {
                                return sum + item.quantity + 1;
                              }
                              return sum + orderItem.quantity;
                            }, 0);
                          setQuantities(prev => ({ ...prev, [item.id]: newTotal }));
                        }}
                        style={{ padding: 4 }}
                      >
                        <PlusIcon width={16} height={16} color="#C77BAD" />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={styles.orderItemPrice}>{item.total.toFixed(2)} Rs</Text>
                </View>
              )}
            />
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total:</Text>
              <Text style={styles.totalAmount}>
                {currentItems.reduce((sum, item) => sum + item.total, 0).toFixed(2)} Rs
              </Text>
            </View>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => setShowReviewModal(false)}
            >
              <Text style={styles.closeButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Closing Register Modal */}
      <Modal
        visible={showCloseModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowCloseModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Closing Register</Text>

            {/* Closing Balance Display */}
            <View style={styles.balanceContainer}>
              <Text style={styles.balanceLabel}>Expected Closing Balance:</Text>
              <Text style={styles.balanceAmount}>LKR {closingBalance}</Text>
            </View>

            <Text style={styles.modalLabel}>Cash Count</Text>
            <TextInput
              style={styles.modalInput}
              keyboardType="numeric"
              value={cashCount}
              onChangeText={setCashCount}
              placeholder="Enter closing cash count"
              autoFocus
            />

            {/* Show difference if cash count is entered */}
            {cashCount && !isNaN(parseFloat(cashCount)) && (
              <View style={styles.differenceContainer}>
                <Text style={styles.differenceLabel}>
                  Difference: LKR {(parseFloat(cashCount) - parseFloat(closingBalance)).toFixed(2)}
                </Text>
              </View>
            )}

            <Text style={styles.modalLabel}>Closing note</Text>
            <TextInput
              style={[styles.modalInput, { height: 60 }]}
              value={closeNote}
              onChangeText={setCloseNote}
              placeholder="Add a closing note..."
              multiline
            />
            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                style={[styles.closeButton, { flex: 1, marginRight: 8 }]}
                onPress={handleCloseRegister}
                disabled={closing || isNaN(parseFloat(cashCount))}
              >
                <Text style={styles.closeButtonText}>{closing ? 'Closing...' : 'Close Register'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.cancelButton, { flex: 1 }]}
                onPress={() => setShowCloseModal(false)}
                disabled={closing}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Action Modal for menu icon */}
      <Modal
        visible={showActionModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowActionModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { alignItems: 'stretch', padding: 0 }]}>
            <TouchableOpacity
              style={{ padding: 20, borderBottomWidth: 1, borderBottomColor: '#eee' }}
              onPress={() => {
                setShowActionModal(false);
                navigation.navigate('OrderList', { register, sessionId });
              }}
            >
              <Text style={{ fontSize: 18, color: '#875A7B', textAlign: 'center' }}>Orders</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{ padding: 20, borderBottomWidth: 1, borderBottomColor: '#eee' }}
              onPress={() => {
                setShowActionModal(false);
                navigation.navigate('PaymentValidation');
              }}
            >
              <Text style={{ fontSize: 18, color: '#875A7B', textAlign: 'center' }}>Direct Payment</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{ padding: 20, borderBottomWidth: 1, borderBottomColor: '#eee' }}
              onPress={() => {
                setShowActionModal(false);
                navigation.navigate('PaymentList');
              }}
            >
              <Text style={{ fontSize: 18, color: '#875A7B', textAlign: 'center' }}>Payment History</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                padding: 20,
                borderBottomWidth: 1,
                borderBottomColor: '#eee',
                backgroundColor: isOnline ? 'transparent' : '#f5f5f5',
              }}
              onPress={() => {
                setShowActionModal(false);
                syncWithServer(false); // Manual sync
              }}
              disabled={!isOnline}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                {!isOnline && (
                  <WifiOffIcon color="#ccc" />
                )}
                <Text style={{
                  fontSize: 18,
                  color: isOnline ? '#875A7B' : '#ccc',
                  textAlign: 'center',
                  marginStart: isOnline ? 0 : 10,
                }}>
                  Sync Data {!isOnline && '(Offline)'}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={{ padding: 10 }}
              onPress={() => setShowActionModal(false)}
            >
              <Text style={{ fontSize: 16, color: '#aaa', textAlign: 'center' }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Targets Modal */}
      <Modal
        visible={showTargetsModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowTargetsModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.reviewModalContent}>
            <Text style={styles.modalTitle}>Order Targets</Text>
            <View style={{ marginBottom: 24 }}>
              <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily Target</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                  <View style={{ width: `${Math.min(todayCompleted / dailyTarget * 100, 100)}%`, height: 10, backgroundColor: '#4a90e2', borderRadius: 5 }} />
                </View>
                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>{todayCompleted}/{dailyTarget}</Text>
              </View>
              <Text style={{ fontSize: 14, color: '#666' }}>Completed {todayCompleted} of {dailyTarget} orders today</Text>
            </View>
            <View style={{ marginBottom: 24 }}>
              <Text style={styles.monthlyTargetTitle}>Monthly Target</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                  <View style={{ width: `${Math.min(monthCompleted / monthlyTarget * 100, 100)}%`, height: 10, backgroundColor: '#C77BAD', borderRadius: 5 }} />
                </View>
                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>{monthCompleted}/{monthlyTarget}</Text>
              </View>
              <Text style={{ fontSize: 14, color: '#666' }}>Completed {monthCompleted} of {monthlyTarget} orders this month</Text>
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={() => setShowTargetsModal(false)}>
              <Text style={styles.closeButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Auto-sync Toast Notification */}
      {autoSyncToast && (
        <View style={styles.toastContainer}>
          <View style={styles.toastContent}>
            <ActivityIndicator size="small" color="#fff" style={styles.toastIcon} />
            <Text style={styles.toastText}>{autoSyncToast}</Text>
          </View>
        </View>
      )}

    </SafeAreaView>
  );
};

const getColorFromNumber = (colorNumber: number): string => {
  const colors: { [key: number]: string } = {
    1: '4D4D4D',  // gray
    2: '875A7B',  // purple
    3: '8F8F8F',  // light gray
    4: '7C7BAD',  // blue
    5: '3388BB',  // light blue
    6: '4D8E4D',  // green
    7: 'B22222',  // red
    8: 'FF8C00',  // orange
    9: '009EFB',  // sky blue
    10: 'C77BAD', // pink
    11: '668B8B', // aqua
  };
  return colors[colorNumber] || 'FFFFFF';
};

const styles = StyleSheet.create({
  monthlyTargetTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  closeSessionButton: {
    backgroundColor: '#dc3545',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
  },
  closeSessionButtonText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '600',
  },
  cashierName: {
    fontSize: 14,
    color: '#6c757d',
    marginLeft: 12,
  },
  menuIcon: {
    padding: 8,
    marginLeft: 8,
    borderWidth: 1,
    borderColor: '#875A7B',
    borderRadius: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#212529',
    marginTop: 16,
    marginBottom: 8,
    marginHorizontal: 16,
  },
  info: {
    fontSize: 14,
    color: '#6c757d',
    marginHorizontal: 16,
    marginBottom: 4,
  },
  categoriesContainer: {
    height: 54,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  categoryGrid: {
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  categoryButton: {
    height: 40,
    paddingHorizontal: 16,
    marginHorizontal: 4,
    borderRadius: 20,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  categoryImage: {
    width: 24,
    height: 24,
    marginRight: 8,
    borderRadius: 12,
  },
  selectedCategory: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  categoryText: {
    fontSize: 14,
    color: '#212529',
  },
  selectedCategoryText: {
    color: '#fff',
    fontWeight: '500',
  },
  orderSummaryButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f8a51d',
    justifyContent: 'center',
    alignItems: 'center',
  },
  orderSummaryText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#dc3545',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  badgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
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
    fontWeight: 'bold',
    color: '#C77BAD',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 5,
    padding: 10,
    marginBottom: 12,
    backgroundColor: '#F9F9F9',
    fontSize: 16,
  },
  modalButtonRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  closeButton: {
    backgroundColor: '#C77BAD',
    padding: 15,
    borderRadius: 5,
    alignItems: 'center',
  },
  closeButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  cancelButton: {
    backgroundColor: '#E5E5E5',
    padding: 15,
    borderRadius: 5,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#666',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  productCard: {
    flex: 1,
    margin: 8,
    maxWidth: '47%',
    backgroundColor: '#fff',
    borderRadius: 10,
    alignItems: 'center',
    padding: 10,
    elevation: 2,
  },
  productImageContainer: {
    position: 'relative',
    width: '50%', // Changed to 50%
    aspectRatio: 1,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 8,
    alignSelf: 'center', // Add this to center the smaller image
  },
  productImage: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
    backgroundColor: '#eee',
  },
  productImagePlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
    backgroundColor: '#eee',
  },
  qtyBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  qtyBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  productName: {
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 4,
  },
  productPrice: {
    color: '#C77BAD',
    marginBottom: 8,
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  qtyButton: {
    backgroundColor: '#C77BAD',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginHorizontal: 8,
  },
  qtyText: {
    fontSize: 16,
    minWidth: 24,
    textAlign: 'center',
  },
  selectedProduct: {
    backgroundColor: '#f0f0f0',
    borderColor: '#C77BAD',
    borderWidth: 2,
  },
  disabledProduct: {
    backgroundColor: '#f8f9fa',
    borderColor: '#ddd',
  },
  bottomNav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    height: 60,
    backgroundColor: '#fff',
    elevation: 5,
  },
  reviewButton: {
    flex: 1,
    backgroundColor: '#4a90e2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  paymentButton: {
    flex: 1,
    backgroundColor: '#2c3e50',
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    marginLeft: 8,
  },
  reviewModalContent: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 20,
    width: '85%',
    maxWidth: 400,
    maxHeight: '80%',
  },
  orderItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  orderItemName: {
    flex: 2,
    fontSize: 16,
  },
  orderItemQty: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16,
  },
  orderItemPrice: {
    flex: 1,
    textAlign: 'right',
    fontSize: 16,
    fontWeight: 'bold',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
    paddingTop: 10,
    borderTopWidth: 2,
    borderTopColor: '#eee',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#C77BAD',
  },
  quantityModalContent: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 20,
    width: '80%',
    maxWidth: 300,
    alignItems: 'center',
  },
  productNameInModal: {
    fontSize: 16,
    color: '#666',
    marginBottom: 15,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    padding: 10,
    width: '100%',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 20,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 5,
    marginHorizontal: 5,
  },
  confirmButton: {
    backgroundColor: '#C77BAD',
  },
  confirmButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  noProductsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  noProductsText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#875A7B',
  },
  retryText: {
    marginLeft: 8,
    color: '#875A7B',
    fontSize: 14,
    fontWeight: '500',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  offlineText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  syncingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#28a745',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  syncingText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  lastSyncText: {
    fontSize: 12,
    color: '#666',
    marginLeft: 8,
  },
  lotSerialLabel: {
    marginBottom: 8,
  },
  dropdownButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dropdownButtonText: {
    fontSize: 16,
    color: '#333',
  },
  dropdownContent: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 5,
    zIndex: 1000,
  },
  dropdownItem: {
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  selectedDropdownItem: {
    backgroundColor: '#f0f0f0',
  },
  lotItemContent: {
    flex: 1,
    flexDirection: 'column',
  },
  lotName: {
    fontSize: 16,
    color: '#333',
  },
  lotQuantity: {
    fontSize: 14,
    color: '#666',
  },
  lotExpiry: {
    fontSize: 12,
    color: '#999',
  },
  selectedLotText: {
    fontWeight: 'bold',
    color: '#875A7B',
  },
  lotInfoText: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 2,
  },
  disabledText: {
    backgroundColor: '#f8f9fa',
  },
  disabledQtyText: {
    backgroundColor: '#ffebee',
    color: '#d32f2f',
    fontSize: 12,
    paddingEnd: 2,
    paddingStart: 4,
    borderRadius: 5,
  },
  availableQtyInfo: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
    fontStyle: 'italic',
  },
  quantityInputError: {
    borderColor: '#dc3545',
    borderWidth: 2,
  },
  errorText: {
    color: '#dc3545',
    fontSize: 12,
    marginTop: 4,
    marginBottom: 8,
    fontWeight: '500',
  },
  disabledConfirmButton: {
    backgroundColor: '#ccc',
    opacity: 0.6,
  },
  disabledConfirmButtonText: {
    color: '#999',
  },
  ordersList: {
    maxHeight: 350,
    marginBottom: 16,
  },
  orderLineItemText: {
    marginLeft: 8,
  },
  orderListItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  qtySelectedText: {
    fontSize: 12,
    backgroundColor: '#e8f5e8',
    color: '#28a745',
    marginTop: 4,
  },
  trackingContainer: {
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  trackingText: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  disabledButton: {
    backgroundColor: '#ccc',
    opacity: 0.6,
  },
  balanceContainer: {
    backgroundColor: '#f8f9fa',
    padding: 16,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#28a745',
  },
  balanceLabel: {
    fontSize: 14,
    color: '#6c757d',
    marginBottom: 4,
  },
  balanceAmount: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#28a745',
  },
  differenceContainer: {
    backgroundColor: '#fff3cd',
    padding: 8,
    borderRadius: 4,
    marginTop: 8,
    marginBottom: 8,
  },
  differenceLabel: {
    fontSize: 14,
    color: '#856404',
    textAlign: 'center',
    fontWeight: '500',
  },
  toastContainer: {
    position: 'absolute',
    top: 100,
    left: 16,
    right: 16,
    zIndex: 1000,
    alignItems: 'center',
  },
  toastContent: {
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '90%',
  },
  toastIcon: {
    marginRight: 8,
  },
  toastText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
});

// Add helper function to convert tracking type to display text
const getTrackingDisplayText = (tracking: string): string => {
  switch (tracking) {
    case 'none':
      return 'No Tracking';
    case 'lot':
      return 'Lot/Batch';
    case 'serial':
      return 'Serial Numbers';
    default:
      return tracking || 'Unknown';
  }
};

// Add helper function to get tracking color
const getTrackingColor = (tracking: string): string => {
  switch (tracking) {
    case 'none':
      return '#6c757d'; // Gray
    case 'lot':
      return '#17a2b8'; // Blue
    case 'serial':
      return '#28a745'; // Green
    default:
      return '#6c757d';
  }
};

// Add helper function for background colors
const getTrackingBackgroundColor = (tracking: string): string => {
  switch (tracking) {
    case 'none':
      return '#f8f9fa'; // Light gray
    case 'lot':
      return '#e8f4f8'; // Light blue
    case 'serial':
      return '#e8f5e8'; // Light green
    default:
      return '#f8f9fa';
  }
};

export default ProductScreen;

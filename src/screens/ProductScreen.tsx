import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Modal, Alert, FlatList, Image, SafeAreaView, ScrollView, ActivityIndicator, RefreshControl, Dimensions, StatusBar, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonActions, useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDispatch, useSelector } from 'react-redux';
import { setCurrentItems, setSessionInfo, clearOrder } from '../store/orderSlice';
import { RootState } from '../store/store';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import ProductService, { OdooProduct, POSCategory } from '../services/ProductService';
import CustomerService from '../services/CustomerService';
import CustomerDiscountService from '../services/CustomerDiscountService';
import NotVisitReasonsService from '../services/NotVisitReasonsService';
import { FreeIssueService } from '../services/FreeIssueService';
import PricelistService from '../services/PricelistService';
import OrderService from '../services/OrderService';
import { OrderState } from '../utils/constants';
import { OdooSyncService } from '../services/SyncService';
import { PosOrderService } from '../services/PosOrderService';
import PerformanceService from '../services/PerformanceService';
import ProductReportService from '../services/ProductReportService';
import { CompanyService } from '../services/CompanyService';
import SalesTargetService, { SalesAchievement, ComprehensiveAchievement } from '../services/SalesTargetService';
import DirectPaymentService from '../services/DirectPaymentService';
import PaymentService from '../services/PaymentService';
import { PaymentMethodService } from '../services/PaymentMethodService';
import MobileFeatureConfigService, { MobileFeatureConfig, DEFAULT_FEATURE_CONFIG } from '../services/MobileFeatureConfigService';
import {
  MenuIcon,
  PlusIcon,
  MinusIcon,
  ShoppingCartIcon,
  CheckIcon,
  RefreshIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  PackageIcon,
  TrashIcon,
  SearchIcon,
  PrintIcon,
} from '../components/common/SvgIcons';
import CustomerNotVisitModal from '../components/CustomerNotVisitModal';
import CustomerListModal from '../components/CustomerListModal';
import CustomerOutstandingModal from '../components/CustomerOutstandingModal';
import ChequePaymentsModal from '../components/ChequePaymentsModal';
import database from '../database';
import Product from '../database/models/Product';
import Order from '../database/models/Order';
import OrderLine from '../database/models/OrderLine';
import PaymentLine from '../database/models/PaymentLine';
import CustomerPayment from '../database/models/CustomerPayment';
import { Q } from '@nozbe/watermelondb'; // 🚀 Add Q import
import bluetoothPrinterService, { BluetoothPrinter, PrinterStatus } from '../services/BluetoothPrinterService';
import {
  appColors,
  appRadii,
  appShadows,
  appSpacing,
  appTypography,
} from '../theme/appTheme';
import { scale, moderateScale, verticalScale } from '../utils/responsive';
import MemoryOptimizer from '../utils/MemoryOptimizer';

interface OrderItem extends OdooProduct {
  quantity: number;
  total: number;
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  has_lot?: boolean;
  pack_lot_ids?: any[];
}

const ProductScreen = ({ route, navigation }: any) => {
  const { register, sessionId } = route.params;
  const dispatch = useDispatch();
  const currentItems = useSelector((state: RootState) => state.order.currentItems);
  const username = useSelector((state: RootState) => state.auth.username);
  const insets = useSafeAreaInsets();

  const [screenData, setScreenData] = useState(Dimensions.get('window'));

  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => {
      setScreenData(window);
    });
    return () => sub?.remove();
  }, []);

  const [showCloseModal, setShowCloseModal] = useState(false);
  const [basicPrintCount, setBasicPrintCount] = useState<number>(0);
  const [advancedPrintCount, setAdvancedPrintCount] = useState<number>(0);

  useEffect(() => {
    if (showCloseModal) {
      const loadCounts = async () => {
        try {
          const basicKey = `stock_report_print_count_${sessionId}`;
          const advancedKey = `advanced_print_count_${sessionId}`;
          const [basicVal, advancedVal] = await Promise.all([
            AsyncStorage.getItem(basicKey),
            AsyncStorage.getItem(advancedKey),
          ]);
          setBasicPrintCount(basicVal ? parseInt(basicVal, 10) : 0);
          setAdvancedPrintCount(advancedVal ? parseInt(advancedVal, 10) : 0);
        } catch (e) {
          console.warn('Failed to load print counts:', e);
        }
      };
      loadCounts();
    }
  }, [showCloseModal, sessionId]);

  const [cashCount, setCashCount] = useState('0');
  const [closeNote, setCloseNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [closingBalance, setClosingBalance] = useState('0.00');
  const [posCashBalance, setPosCashBalance] = useState('0.00');
  const [posChequeBalance, setPosChequeBalance] = useState('0.00');
  const [directPaymentCashBalance, setDirectPaymentCashBalance] = useState('0.00');
  const [directPaymentChequeBalance, setDirectPaymentChequeBalance] = useState('0.00');
  const [calculatingClosingBalance, setCalculatingClosingBalance] = useState(false);

  const formatLKR = useCallback((val: string | number) => {
    const num = typeof val === 'string' ? parseFloat(val) : val;
    if (isNaN(num)) return '0.00';
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, []);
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
  const [showCustomerNotVisitModal, setShowCustomerNotVisitModal] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [salesAchievement, setSalesAchievement] = useState<SalesAchievement | null>(null);
  const [comprehensiveAchievement, setComprehensiveAchievement] = useState<ComprehensiveAchievement | null>(null);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [targetsError, setTargetsError] = useState<string | null>(null);
  const [selectedTargetTab, setSelectedTargetTab] = useState<'sales' | 'bills' | 'sku'>('sales');
  const [availableLots, setAvailableLots] = useState<any[]>([]);
  const [selectedLot, setSelectedLot] = useState<any | null>(null);
  const [featureConfig, setFeatureConfig] = useState<MobileFeatureConfig>(DEFAULT_FEATURE_CONFIG);

  useEffect(() => {
    const loadFeatureConfig = async () => {
      const cached = await MobileFeatureConfigService.getConfig();
      setFeatureConfig(cached);

      const cfgId = register?.id || (Array.isArray(register?.config_id) ? register.config_id[0] : register?.config_id);
      try {
        const fresh = await MobileFeatureConfigService.fetchAndStoreConfig(cfgId);
        setFeatureConfig(fresh);
      } catch (err) {
        console.log('Error refreshing feature config on mount:', err);
      }
    };
    loadFeatureConfig();
  }, [register]);
  const [showLotDropdown, setShowLotDropdown] = useState(false);
  const [autoSyncToast, setAutoSyncToast] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const hasPreloadedRef = React.useRef(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [showCustomerListModalForUpdate, setShowCustomerListModalForUpdate] = useState(false);
  const [showCustomerOutstandingModal, setShowCustomerOutstandingModal] = useState(false);
  const [showChequePaymentsModal, setShowChequePaymentsModal] = useState(false);
  const [pendingNotVisitCount, setPendingNotVisitCount] = useState(0);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [availablePrinters, setAvailablePrinters] = useState<BluetoothPrinter[]>([]);
  const [printerStatus, setPrinterStatus] = useState<PrinterStatus>({ isConnected: false });
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const [connectingPrinter, setConnectingPrinter] = useState(false);
  const [customersPreloaded, setCustomersPreloaded] = useState(false);
  const [paymentMethodsPreloaded, setPaymentMethodsPreloaded] = useState(false);
  const [preloadingStatus, setPreloadingStatus] = useState<string | null>(null);
  const { width: screenWidth, height: screenHeight } = screenData;
  const isSmallScreen = screenWidth < 400;
  const isMediumScreen = screenWidth >= 400 && screenWidth < 600;

  const getNumColumns = () => {
    if (screenWidth < 360) return 2;
    if (screenWidth < 500) return 2;
    if (screenWidth < 700) return 3;
    return 4;
  };

  const numColumns = getNumColumns();
  const orderItems = useMemo(() => {
    const items = [];
    for (const [productId, quantity] of Object.entries(quantities)) {
      if (quantity > 0) {
        const product = products.find(p => p.id === parseInt(productId));
        if (product) {
          items.push({
            ...product,
            quantity,
            total: product.lst_price * quantity,
          });
        }
      }
    }
    return items;
  }, [quantities, products]);

  const preloadCustomers = useCallback(async () => {
    if (customersPreloaded) {
      console.log('✅ Customers already preloaded');
      return;
    }

    try {
      console.log('🚀 Preloading customers and discount rules...');

      await CustomerService.initialize();
      console.log('💰 Preloading customer discount rules for offline use...');
      await CustomerDiscountService.preloadAllCustomerDiscountRules();

      const discountStats = CustomerDiscountService.getDiscountStatistics();
      const allCachedRules = CustomerDiscountService.getCachedDiscountRules();
      console.log('📊 Discount cache statistics:', discountStats);
      console.log('📋 Customers with discount rules:', Object.keys(allCachedRules).map(customerId => {
        const rules = allCachedRules[parseInt(customerId)];
        return `Customer ${customerId}: ${rules.length} rules - ${rules.map(rule => `${rule.required_amount} ${rule.formula} ${rule.discount_percentage}%`).join(', ')}`;
      }));

      setCustomersPreloaded(true);
      console.log('✅ Customers and discount rules preloaded successfully');
    } catch (error) {
      console.error('❌ Error preloading customers and discount rules:', error);
    } finally {
      setPreloadingStatus(null);
    }
  }, [customersPreloaded]);

  const preloadPaymentMethods = useCallback(async () => {
    if (paymentMethodsPreloaded || !sessionId) {
      console.log('✅ Payment methods already preloaded or no session');
      return;
    }

    try {
      console.log('🚀 Preloading payment methods...');
      await PaymentMethodService.getPaymentMethodsWithFallback(sessionId);

      setPaymentMethodsPreloaded(true);
      console.log('✅ Payment methods preloaded successfully');
    } catch (error) {
      console.error('❌ Error preloading payment methods:', error);
    } finally {
      setPreloadingStatus(null);
    }
  }, [paymentMethodsPreloaded, sessionId]);
  const loadCustomersForModal = useCallback(async () => {
    try {
      console.log('🚀 Loading customers for Not Visit modal...');
      const { customers: customerList } = await CustomerService.loadLocalData();
      setCustomers(customerList);
      console.log(`✅ Loaded ${customerList.length} customers for Not Visit modal`);
    } catch (error) {
      console.error('❌ Error loading customers for modal:', error);
      setCustomers([]);
    }
  }, []);

  const updatePendingCount = useCallback(async () => {
    try {
      const count = await NotVisitReasonsService.getPendingCount();
      setPendingNotVisitCount(count);
    } catch (error) {
      console.error('Error updating pending count:', error);
    }
  }, []);

  const testNotVisitReasonsService = useCallback(async () => {
    try {
      console.log('🧪 Testing NotVisitReasonsService...');
      const reasons = await NotVisitReasonsService.getNotVisitingReasons();
      console.log('🧪 Test result - reasons:', reasons);
    } catch (error) {
      console.error('🧪 Test failed:', error);
    }
  }, []);

  const isPreloadingComplete = useMemo(() => {
    return customersPreloaded && paymentMethodsPreloaded;
  }, [customersPreloaded, paymentMethodsPreloaded]);

  useEffect(() => {
    if (isPreloadingComplete) {
      console.log('✅ All preloading complete! Customer modal and payment validation will be faster now.');
    }
  }, [isPreloadingComplete]);
  const handleError = useCallback((error: any, operation: string) => {
    console.error(`❌ Error in ${operation}:`, {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      timestamp: new Date().toISOString(),
      operation,
    });

    const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
    Alert.alert(
      'Error',
      `${operation} failed: ${errorMessage}`,
      [{ text: 'OK' }]
    );

    setLoadingProducts(false);
    setLoadingTargets(false);
    setRefreshing(false);
    setIsSyncing(false);
  }, []);

  useEffect(() => {
    const setupImmersiveMode = async () => {
      try {
        if (Platform.OS === 'android') {
          const { default: SystemNavigationBar } = await import('react-native-system-navigation-bar');
          StatusBar.setHidden(true);
          StatusBar.setTranslucent(true);

          try {
            await SystemNavigationBar.setNavigationColor('rgba(0, 0, 0, 0.3)', 'light');
            await SystemNavigationBar.immersive();
            console.log('✅ Immersive mode enabled');
          } catch (navError) {
            console.warn('⚠️ Could not set immersive navigation mode:', navError);
          }
        } else {
          StatusBar.setHidden(true);
        }
      } catch (error) {
        console.warn('⚠️ Error setting immersive mode:', error);
      }
    };

    setupImmersiveMode();

    return () => {
      try {
        if (Platform.OS === 'android') {
          StatusBar.setHidden(true);
          StatusBar.setTranslucent(false);
          import('react-native-system-navigation-bar').then(({ default: SystemNavigationBar }) => {
            SystemNavigationBar.setNavigationColor('#000000', 'dark').catch(console.warn);
          });
        } else {
          StatusBar.setHidden(true);
        }
      } catch (error) {
        console.warn('⚠️ Error restoring normal mode:', error);
      }
    };
  }, []);

  useEffect(() => {
    let subscription: any = null;

    try {
      subscription = Dimensions.addEventListener('change', ({ window }) => {
        try {
          setScreenData(window);
        } catch (error) {
          console.warn('⚠️ Error updating screen dimensions:', error);
        }
      });
    } catch (error) {
      console.warn('⚠️ Error setting up dimension listener:', error);
    }

    return () => {
      try {
        subscription?.remove();
      } catch (error) {
        console.warn('⚠️ Error removing dimension listener:', error);
      }
    };
  }, []);

  useEffect(() => {
    let memoryOptimizer: any = null;
    let isComponentMounted = true;

    const initializeMemoryOptimization = async () => {
      try {
        memoryOptimizer = MemoryOptimizer.getInstance();
        const unsubscribe = memoryOptimizer.onMemoryPressure(() => {
          if (isComponentMounted) {
            console.log('⚠️ Memory pressure detected in ProductScreen, cleaning up...');
            setAvailableLots([]);
            setAutoSyncToast(null);
            if (global.gc && typeof global.gc === 'function') {
              global.gc();
            }
          }
        });

        return unsubscribe;
      } catch (error) {
        console.warn('⚠️ Memory optimizer not available:', error);
        return () => { };
      }
    };

    initializeMemoryOptimization().then(unsubscribe => {
      if (!isComponentMounted) unsubscribe();
    });

    return () => {
      isComponentMounted = false;
      if (memoryOptimizer) {
        try {
          memoryOptimizer.cleanup();
        } catch (error) {
          console.warn('⚠️ Error during memory cleanup:', error);
        }
      }
    };
  }, []);

  useEffect(() => {
    dispatch(setSessionInfo({ sessionId, register }));
  }, [dispatch, sessionId, register]);

  useEffect(() => {
    const autoConnectPrinter = async () => {
      try {
        console.log('🔄 Attempting to auto-connect to saved printer...');
        const success = await bluetoothPrinterService.autoConnect();

        if (success) {
          const status = await bluetoothPrinterService.getPrinterStatus();
          setPrinterStatus(status);
          console.log('✅ Auto-connected to saved printer:', status.printerName);
        } else {
          console.log('ℹ️ No saved printer found or connection failed');
        }
      } catch (error) {
        console.error('❌ Error auto-connecting to printer:', error);
      }
    };

    autoConnectPrinter();
  }, []);

  useEffect(() => {
    if (showActionModal) {
      updatePendingCount();
    }
  }, [showActionModal, updatePendingCount]);

  useEffect(() => {
    if (currentItems.length === 0) {
      setQuantities(prev => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const timeoutId = setTimeout(() => {
      const calculatedQuantities: { [id: number]: number } = {};
      currentItems.forEach(item => {
        calculatedQuantities[item.id] = (calculatedQuantities[item.id] || 0) + item.quantity;
      });

      setQuantities(prev => {
        const hasChanges = Object.keys(calculatedQuantities).some(id =>
          calculatedQuantities[parseInt(id, 10)] !== (prev[parseInt(id, 10)] || 0)
        ) || Object.keys(prev).some(id =>
          (prev[parseInt(id, 10)] || 0) !== (calculatedQuantities[parseInt(id, 10)] || 0)
        );

        return hasChanges ? calculatedQuantities : prev;
      });
    }, 100);

    return () => clearTimeout(timeoutId);
  }, [currentItems]);

  const totalAmount = useMemo(() => {
    let sum = 0;
    for (const item of orderItems) {
      sum += item.total;
    }
    return sum;
  }, [orderItems]);

  const loadProductsFromDB = useCallback(async () => {
    return await database.read(async () => {
      try {
        const [dbProducts, allLots] = await Promise.all([
          database.collections.get<Product>('products').query().fetch(),
          database.collections.get('product_lots').query().fetch()
        ]);
        const productQuantityMap: { [productId: number]: number } = {};
        for (const lot of allLots) {
          const productId = (lot as any)._raw.product_id;
          const lotQuantity = (lot as any)._raw.quantity || 0;

          if (productId && lotQuantity > 0) {
            productQuantityMap[productId] = (productQuantityMap[productId] || 0) + lotQuantity;
          }
        }

        const convertedProducts = dbProducts
          .map((p: any) => {
            const productId = p._raw.odoo_id || p._raw.id;
            const totalQuantityFromLots = productQuantityMap[productId] || 0;
            const originalQty = p._raw.qty_available || 0;
            const finalQuantity = totalQuantityFromLots > 0 ? totalQuantityFromLots : originalQty;

            return {
              id: productId,
              name: p._raw.name || '',
              display_name: p._raw.display_name || '',
              lst_price: p._raw.lst_price || 0,
              standard_price: p._raw.standard_price || 0,
              categ_id: p._raw.categ_id ? JSON.parse(p._raw.categ_id) : null,
              pos_categ_ids: p._raw.pos_categ_ids ? JSON.parse(p._raw.pos_categ_ids) : [],
              qty_available: finalQuantity,
              original_qty_available: originalQty,
              lot_based_qty: totalQuantityFromLots,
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
          })
          .sort((a, b) => {
            if (a.qty_available > 0 && b.qty_available === 0) return -1;
            if (a.qty_available === 0 && b.qty_available > 0) return 1;
            if (a.qty_available !== b.qty_available) return b.qty_available - a.qty_available;
            return a.name.localeCompare(b.name);
          });

        console.log('✅ Converted and sorted products:', convertedProducts.length);
        console.log('✅ Products with stock:', convertedProducts.filter(p => p.qty_available > 0).length);

        return convertedProducts;
      } catch (error) {
        console.error('❌ Error in loadProductsFromDB:', error);
        throw error;
      }
    });
  }, []);
  const loadData = useCallback(async () => {
    console.log('🔍 loadData called with state:', {
      loadingProducts,
      isDataLoaded,
      currentProductCount: products.length,
      timestamp: new Date().toISOString(),
    });
    if (loadingProducts) {
      console.log('⚠️ Load already in progress, skipping...');
      return;
    }

    const hasValidQuantities = products.length > 0 && products.some(p => (p.qty_available || 0) >= 0);
    if (isDataLoaded && hasValidQuantities) {
      console.log('✅ Data already loaded with valid quantities, skipping reload...');
      return;
    } else if (isDataLoaded && !hasValidQuantities) {
      console.log('⚠️ Data marked as loaded but quantities are invalid, forcing reload...');
      setIsDataLoaded(false);
    }

    setLoadingProducts(true);

    try {
      console.log('🔄 Loading data from local database...');

      let memoryOptimizer: any = null;
      try {
        memoryOptimizer = MemoryOptimizer.getInstance();
        const memoryStats = memoryOptimizer.getMemoryStats();

        if (memoryStats.cacheUtilization > 90) {
          console.log('⚠️ High memory usage detected, cleaning caches before data load...');
          memoryOptimizer.cleanup();
        }
      } catch (memoryError) {
        console.warn('⚠️ Memory optimizer not available:', memoryError);
      }
      let products: OdooProduct[] = [];
      let categories: POSCategory[] = [];
      let lastSyncTime: string | null = null;

      try {
        console.log('📦 Starting product load from database...');
        const dbProducts = await loadProductsFromDB();
        if (Array.isArray(dbProducts)) {
          products = dbProducts;
          console.log('✅ Products loaded successfully:', {
            total: products.length,
            withQuantities: products.filter(p => (p.qty_available || 0) > 0).length,
            sampleProduct: products[0] ? {
              name: products[0].name,
              qty_available: products[0].qty_available || 0,
              lot_based_qty: (products[0] as any).lot_based_qty || 0,
              original_qty_available: (products[0] as any).original_qty_available || 0
            } : null
          });
        } else {
          console.error('❌ loadProductsFromDB returned non-array:', typeof dbProducts);
          products = [];
        }
      } catch (productError) {
        console.error('❌ Error loading products:', productError);
        handleError(productError, 'Loading products');
        products = [];
      }

      try {
        const localCategories = await ProductService.loadLocalCategories();
        if (Array.isArray(localCategories)) {
          categories = localCategories;
        }
      } catch (categoryError) {
        console.error('❌ Error loading categories:', categoryError);
        categories = [];
      }

      try {
        const lastSync = await ProductService.getLastSyncTimestamp();
        if (typeof lastSync === 'string' || lastSync === null) {
          lastSyncTime = lastSync;
        }
      } catch (syncError) {
        console.error('❌ Error getting last sync:', syncError);
        lastSyncTime = null;
      }

      setProducts(products);
      setCategories(categories);
      setLastSyncTime(lastSyncTime);
      setIsDataLoaded(true);

      console.log('✅ Local data loaded successfully:', {
        products: products.length,
        categories: categories.length,
        lastSync: lastSyncTime,
      });

      if (products.length > 100 && global.gc) {
        setTimeout(() => {
          try {
            if (global.gc) {
              global.gc();
              console.log('🗑️ Garbage collection completed after data load');
            }
          } catch (gcError) {
            console.warn('⚠️ Garbage collection failed:', gcError);
          }
        }, 1000);
      }

      if (!hasPreloadedRef.current) {
        hasPreloadedRef.current = true;
        setTimeout(() => {
          console.log('🚀 Starting background preload of customers and payment methods...');

          preloadCustomers().catch(error => {
            console.warn('⚠️ Customer preload failed (non-critical):', error);
          });

          preloadPaymentMethods().catch(error => {
            console.warn('⚠️ Payment method preload failed (non-critical):', error);
          });

          testNotVisitReasonsService().catch(error => {
            console.warn('⚠️ NotVisitReasonsService test failed (non-critical):', error);
          });
        }, 500);
      }

    } catch (error) {
      handleError(error, 'Loading local data');
      setProducts([]);
      setCategories([]);
      setLastSyncTime(null);

    } finally {
      setLoadingProducts(false);
    }
  }, [handleError, preloadCustomers, preloadPaymentMethods, loadProductsFromDB]);

  const syncWithServer = useCallback(async () => {
    if (isSyncing) {
      console.log('⚠️ Sync already in progress, skipping...');
      return;
    }
    try {
      const { NetworkService } = await import('../services/NetworkService');
      const networkService = NetworkService.getInstance();
      await networkService.ensureInitialized();

      if (networkService.getManualOfflineMode()) {
        console.log('📵 Manual offline mode active - sync blocked');
        setAutoSyncToast('Cannot sync in offline mode - switch to Auto mode first');
        setTimeout(() => {
          setAutoSyncToast(null);
        }, 3000);
        return;
      }
    } catch (error) {
      console.error('❌ Error checking manual offline mode:', error);
    }

    if (!isOnline) {
      setAutoSyncToast('No internet connection - sync canceled');
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 3000);
      return;
    }

    setIsSyncing(true);
    setRefreshing(true);
    try {
      console.log('� Starting comprehensive sync (same as refresh)...');
      setAutoSyncToast('Step 1/7: Syncing customers and orders...');

      let ordersSynced = 0;

      try {
        console.log('📋 PHASE 2: Syncing unsynced orders...');
        console.log('🧹 Smart validation: Checking payment method compatibility...');
        setAutoSyncToast('Step 2/7: Validating payment methods...');
        await OdooSyncService.cleanupInvalidPaymentMethodIds();

        setAutoSyncToast('Step 2/7: Syncing offline orders...');
        const syncStatus = await OdooSyncService.getSyncStatus();

        if (syncStatus.orders.unsyncedOrders > 0 || syncStatus.customers.pendingCustomers > 0) {
          console.log(`Found ${syncStatus.orders.unsyncedOrders} unsynced orders to sync`);

          const orderSyncResult = await OdooSyncService.syncUnsyncedOrders();
          ordersSynced = orderSyncResult.success || 0;
          console.log(`✅ Regular sync completed: ${ordersSynced} orders synced`);

          if (orderSyncResult.failed > 0) {
            console.log('🔄 Attempting alternative sync for remaining orders...');
            setAutoSyncToast('Step 2/7: Alternative sync for completed orders...');

            const alternativeResult = await OdooSyncService.syncCompletedOrdersWithInvalidPayments();
            if (alternativeResult.success > 0) {
              ordersSynced += alternativeResult.success;
              console.log(`✅ Alternative sync completed: ${alternativeResult.success} additional orders synced`);
            }
          }
        } else {
          console.log('✅ No unsynced orders found');
        }
      } catch (error) {
        console.error('❌ Error in order sync phase:', error);

        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('payment_method_id') || errorMessage.includes('payment method')) {
          console.log('🔍 Payment method error detected during sync, listing available payment methods...');
          try {
            await OdooSyncService.listAvailablePaymentMethods();
          } catch (debugError) {
            console.error('❌ Error listing payment methods:', debugError);
          }
        }
      }

      setAutoSyncToast('Step 3/7: Syncing offline payments...');
      let paymentsSynced = 0;

      try {
        console.log('💳 PHASE 3: Syncing unsynced payments...');
        const unsyncedPaymentCount = await DirectPaymentService.getUnsyncedPaymentsCount();

        if (unsyncedPaymentCount > 0) {
          console.log(`Found ${unsyncedPaymentCount} unsynced payments to sync`);
          paymentsSynced = await DirectPaymentService.syncUnsyncedPayments();
          console.log(`✅ Payment sync completed: ${paymentsSynced} payments synced`);
        } else {
          console.log('✅ No unsynced payments found');
        }
      } catch (error) {
        console.error('❌ Error in payment sync phase:', error);
      }

      setAutoSyncToast('Step 4/7: Syncing customer not visit reasons...');
      let notVisitReasonsSynced = 0;

      try {
        console.log('📝 PHASE 4: Syncing not visit reasons...');
        const syncResult = await NotVisitReasonsService.syncPendingNotVisitReasons();
        notVisitReasonsSynced = syncResult.syncedCount;
        console.log(`✅ Not visit reasons sync completed: ${syncResult.syncedCount}/${syncResult.totalCount} reasons synced - ${syncResult.message}`);

        if (syncResult.syncedCount > 0) {
          await updatePendingCount();
        }
      } catch (error) {
        console.error('❌ Error in not visit reasons sync phase:', error);
      }

      setAutoSyncToast('Step 5/7: Fetching products and categories...');
      console.log('📦 PHASE 5: Syncing products and categories...');

      const syncResult = await ProductService.syncWithServer();
      console.log('📊 Server sync result:', {
        products: syncResult.products.length,
        categories: syncResult.categories.length,
        lots: syncResult.lots?.length || 0,
      });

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
      }

      setAutoSyncToast('Step 6/7: Syncing pricelists and payment methods...');
      try {
        console.log('💰 PHASE 5: Syncing pricelist data...');
        const pricelistService = PricelistService.getInstance();
        const pricelistSyncResult = await pricelistService.fetchAndStorePricelists();
        console.log('✅ Pricelist data synced:', {
          pricelists: pricelistSyncResult.pricelists.length,
          pricelistItems: pricelistSyncResult.pricelistItems.length,
        });

        console.log('🏦💳 Syncing journals and payment methods...');
        const { JournalService } = await import('../services/JournalService');
        const syncResult = await JournalService.syncAllPaymentData();
        console.log('✅ Journals and payment methods synced:', syncResult);
        console.log(`📊 Sync summary: ${syncResult.journalsSynced} journals from Odoo, ${syncResult.journalsStored} stored locally, ${syncResult.allowedJournals} allowed for app`);
        console.log(`💳 Payment Methods: ${syncResult.paymentMethodsSynced} INBOUND methods from Odoo, ${syncResult.paymentMethodsStored} stored locally`);
        console.log('💳 Syncing POS payment methods for validation screen...');
        await PaymentMethodService.fetchAndStorePaymentMethods(sessionId);
        console.log('✅ POS payment methods synced for validation screen');
      } catch (error) {
        console.error('❌ Error in pricelist and payment methods sync phase:', error);
      }

      setAutoSyncToast('Step 7/7: Syncing additional data...');
      try {
        console.log('🎁 PHASE 6: Syncing free issue data...');
        await FreeIssueService.fetchAndStoreFreeIssueData();
        console.log('✅ Free issue data synced');

        console.log('💰 PHASE 7: Syncing customer outstanding balances...');
        await CustomerService.syncCustomerOutstandingBalances();
        console.log('✅ Customer outstanding balances synced');

        console.log('👥 Fetching customers from Odoo...');
        const customers = await CustomerService.fetchCustomers();
        console.log('✅ Customers fetched from Odoo:', {
          customers: customers.length,
        });

        if (customers.length > 0) {
          console.log('💰 Starting discount data preload for customers...');

          setTimeout(async () => {
            try {
              const customerIds = customers.map(customer => customer.id).filter(id => id);

              if (customerIds.length > 0) {
                const chunkSize = 50;
                const chunks = [];
                for (let i = 0; i < customerIds.length; i += chunkSize) {
                  chunks.push(customerIds.slice(i, i + chunkSize));
                }

                for (const chunk of chunks) {
                  await CustomerDiscountService.fetchMultipleCustomerDiscountRules(chunk);
                  console.log('✅ Discount data loaded for chunk:', chunk.length, 'customers');
                  await new Promise(resolve => setTimeout(resolve, 500));
                }

                console.log('✅ Customer discount data preloaded for', customerIds.length, 'customers');
              }
            } catch (error) {
              console.warn('⚠️ Error preloading customer discount data:', error);
            }
          }, 2000);
        }
      } catch (error) {
        console.error('❌ Error in additional data sync phase:', error);
      }

      try {
        console.log('📱 Syncing POS feature config from server...');
        const cfgId = register?.id || (Array.isArray(register?.config_id) ? register.config_id[0] : register?.config_id);
        const freshConfig = await MobileFeatureConfigService.fetchAndStoreConfig(cfgId);
        setFeatureConfig(freshConfig);
        console.log('✅ Feature config refreshed in syncWithServer:', freshConfig);
      } catch (cfgError) {
        console.warn('⚠️ Error syncing feature config in syncWithServer:', cfgError);
      }

      console.log('🔄 Reloading data from local database...');
      await new Promise(resolve => setTimeout(resolve, 300));
      const dbProducts = await loadProductsFromDB();
      const localCategories = await ProductService.loadLocalCategories();

      setProducts(dbProducts);
      setCategories(localCategories);
      const lastSync = await ProductService.getLastSyncTimestamp();
      setLastSyncTime(lastSync);

      console.log('✅ Sync completed with:', {
        products: dbProducts.length,
        categories: localCategories.length,
      });

      setAutoSyncToast('All data synced successfully!');
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 2000);

    } catch (error) {
      console.error('❌ Error during comprehensive sync:', error);
      setAutoSyncToast('Sync failed - please try again');
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 3000);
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
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 3000);

      console.log('🏁 Comprehensive sync process finished');
    }
  }, [isOnline, isSyncing]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online) {
        console.log('📶 Device came back online');
      } else {
        console.log('📵 Device went offline');
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
  }, []);

  useEffect(() => {
    const loadManualOfflineState = async () => {
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();

        const isManualOffline = networkService.getManualOfflineMode();
        if (isManualOffline) {
          console.log('🔧 Manual offline mode is active on mount');
          setIsOnline(false);
        }
      } catch (error) {
        console.error('❌ Error loading manual offline mode state:', error);
      }
    };

    loadManualOfflineState();
  }, []);


  useFocusEffect(
    useCallback(() => {
      console.log('📱 ProductScreen focused - checking data freshness...');
      console.log('🔄 Reloading products to reflect any inventory changes (e.g., from refunds)...');
      setIsDataLoaded(false);
      loadData();

      const cfgId = register?.id || (Array.isArray(register?.config_id) ? register.config_id[0] : register?.config_id);
      MobileFeatureConfigService.fetchAndStoreConfig(cfgId).then(cfg => {
        setFeatureConfig(cfg);
      }).catch(err => console.log('Error refreshing feature config on focus:', err));
    }, [loadData, register])
  );

  const onRefresh = React.useCallback(async () => {
    if (isSyncing) {
      console.log('⚠️ Sync already in progress, skipping refresh...');
      return;
    }

    setIsSyncing(true);
    setRefreshing(true);
    setIsDataLoaded(false);
    try {
      console.log('🔄 Starting optimized refresh...');
      const netInfo = await NetInfo.fetch();
      const isConnected = netInfo.isConnected ?? false;

      if (isConnected) {
        console.log('🌐 Online - Starting smart sync (only changed data)...');

        // Customers + orders via unified sync (customers always first)
        setAutoSyncToast('Step 1/5: Syncing customers and orders...');
        let ordersSynced = 0;
        try {
          console.log('📋 PHASE 2: Syncing unsynced orders...');
          await OdooSyncService.cleanupInvalidPaymentMethodIds();

          const syncStatus = await OdooSyncService.getSyncStatus();

          if (syncStatus.orders.unsyncedOrders > 0 || syncStatus.customers.pendingCustomers > 0) {
            console.log(`Found ${syncStatus.orders.unsyncedOrders} unsynced orders to sync`);
            const orderSyncResult = await OdooSyncService.syncUnsyncedOrders();
            ordersSynced = orderSyncResult.success || 0;
            console.log(`✅ Regular sync completed: ${ordersSynced} orders synced`);
            if (orderSyncResult.failed > 0) {
              const alternativeResult = await OdooSyncService.syncCompletedOrdersWithInvalidPayments();
              if (alternativeResult.success > 0) {
                ordersSynced += alternativeResult.success;
                console.log(`✅ Alternative sync: ${alternativeResult.success} additional orders synced`);
              }
            }
          } else {
            console.log('✅ No unsynced orders found');
          }
        } catch (error) {
          console.error('❌ Error in order sync phase:', error);
        }

        // PHASE 3: Sync offline payments (critical)
        setAutoSyncToast('Step 3/5: Syncing offline payments...');
        let paymentsSynced = 0;
        try {
          console.log('💳 PHASE 3: Syncing unsynced payments...');
          const unsyncedPaymentCount = await DirectPaymentService.getUnsyncedPaymentsCount();

          if (unsyncedPaymentCount > 0) {
            console.log(`Found ${unsyncedPaymentCount} unsynced payments to sync`);
            paymentsSynced = await DirectPaymentService.syncUnsyncedPayments();
            console.log(`✅ Payment sync completed: ${paymentsSynced} payments synced`);
          } else {
            console.log('✅ No unsynced payments found');
          }
        } catch (error) {
          console.error('❌ Error in payment sync phase:', error);
        }

        // PHASE 4: Sync not visit reasons (critical)
        let notVisitReasonsSynced = 0;
        try {
          console.log('📝 PHASE 4: Syncing not visit reasons...');
          const syncResult = await NotVisitReasonsService.syncPendingNotVisitReasons();
          notVisitReasonsSynced = syncResult.syncedCount;
          console.log(`✅ Not visit reasons: ${syncResult.syncedCount}/${syncResult.totalCount} synced`);

          if (syncResult.syncedCount > 0) {
            await updatePendingCount();
          }
        } catch (error) {
          console.error('❌ Error in not visit reasons sync phase:', error);
        }

        // PHASE 5: Sync products (always needed for stock changes)
        setAutoSyncToast('Step 4/5: Fetching products...');
        console.log('📦 PHASE 5: Syncing products and categories...');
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

        // PHASE 6: Sync customers (cached for 5 mins - frequently changing data)
        setAutoSyncToast('Step 5/7: Syncing customers...');
        try {
          const lastCustomerSync = await AsyncStorage.getItem('lastManualCustomerSync');
          const customerSyncAge = lastCustomerSync ? Date.now() - parseInt(lastCustomerSync) : Infinity;
          const CUSTOMER_CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

          if (customerSyncAge > CUSTOMER_CACHE_DURATION) {
            // Get session route ID to filter customers
            const sessionRouteId = await AsyncStorage.getItem('session_route_id');
            const routeId = sessionRouteId ? parseInt(sessionRouteId, 10) : undefined;

            if (routeId) {
              console.log(`👥 Fetching customers for route ${routeId} from Odoo...`);
            } else {
              console.log('👥 Fetching all customers from Odoo (no route assigned)...');
            }

            const customers = await CustomerService.fetchCustomers(routeId);
            console.log('✅ Customers fetched:', customers.length);
            await AsyncStorage.setItem('lastManualCustomerSync', Date.now().toString());
          } else {
            const minutesRemaining = Math.floor((CUSTOMER_CACHE_DURATION - customerSyncAge) / 60000);
            console.log(`⏭️ Skipping customer fetch (cache valid for ${minutesRemaining} more minutes)`);
          }
        } catch (error) {
          console.error('❌ Error fetching customers:', error);
        }

        // PHASE 7: Conditional sync of static data (cached for 30 mins)
        setAutoSyncToast('Step 6/7: Checking master data...');
        try {
          const lastStaticSync = await AsyncStorage.getItem('lastStaticDataSync');
          const staticSyncAge = lastStaticSync ? Date.now() - parseInt(lastStaticSync) : Infinity;
          const STATIC_CACHE_DURATION = 30 * 60 * 1000; // 30 minutes

          if (staticSyncAge > STATIC_CACHE_DURATION) {
            console.log('💾 Static data cache expired, refreshing...');

            // Pricelists (rarely change)
            console.log('💰 Syncing pricelist data...');
            const pricelistService = PricelistService.getInstance();
            const pricelistSyncResult = await pricelistService.fetchAndStorePricelists();
            console.log('✅ Pricelists synced:', {
              pricelists: pricelistSyncResult.pricelists.length,
              items: pricelistSyncResult.pricelistItems.length,
            });

            // Journals & Payment Methods (rarely change)
            console.log('🏦 Syncing journals and payment methods...');
            const { JournalService } = await import('../services/JournalService');
            const syncResult = await JournalService.syncAllPaymentData();
            console.log('✅ Journals synced:', {
              journals: syncResult.journalsSynced,
              paymentMethods: syncResult.paymentMethodsSynced,
            });

            // Free Issue (changes occasionally)
            console.log('🎁 Syncing free issue data...');
            await FreeIssueService.fetchAndStoreFreeIssueData();
            console.log('✅ Free issue data synced');

            // POS payment methods for validation
            await PaymentMethodService.fetchAndStorePaymentMethods(sessionId);
            console.log('✅ POS payment methods synced');

            await AsyncStorage.setItem('lastStaticDataSync', Date.now().toString());
          } else {
            const minutesRemaining = Math.floor((STATIC_CACHE_DURATION - staticSyncAge) / 60000);
            console.log(`⏭️ Skipping static data sync (cache valid for ${minutesRemaining} more minutes)`);
          }
        } catch (error) {
          console.error('❌ Error in static data sync phase:', error);
        }

        setAutoSyncToast('Step 7/7: Preloading discount rules...');
        // Preload discount rules for the fetched customers
        try {
          await CustomerDiscountService.preloadAllCustomerDiscountRules();
          console.log('✅ Customer discount rules preloaded');
        } catch (error) {
          console.error('❌ Error preloading discount rules:', error);
        }

        setAutoSyncToast('All data synced!');
        setTimeout(() => setAutoSyncToast(null), 2000);
      } else {
        console.log('📱 Offline - Loading from local database only...');
        setAutoSyncToast('Offline - Using cached data');
        setTimeout(() => setAutoSyncToast(null), 2000);
      }

      try {
        console.log('📱 Refreshing POS feature config from server...');
        const cfgId = register?.id || (Array.isArray(register?.config_id) ? register.config_id[0] : register?.config_id);
        const freshConfig = await MobileFeatureConfigService.fetchAndStoreConfig(cfgId);
        setFeatureConfig(freshConfig);
        console.log('✅ Feature config refreshed in onRefresh:', freshConfig);
      } catch (cfgError) {
        console.warn('⚠️ Error refreshing feature config in onRefresh:', cfgError);
      }

      // Reload local data
      console.log('🔄 Reloading data from local database...');
      await new Promise(resolve => setTimeout(resolve, 300));
      const dbProducts = await loadProductsFromDB();
      const localCategories = await ProductService.loadLocalCategories();

      setProducts(dbProducts);
      setCategories(localCategories);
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
      // Mark customers as preloaded since we just fetched them
      setCustomersPreloaded(true);
      // Preload payment methods (happens in background)
      setTimeout(() => {
        console.log('🚀 Triggering background preload...');
        preloadPaymentMethods().catch(error => {
          console.warn('⚠️ Payment method preload failed:', error);
        });
      }, 500);
    }
  }, [isSyncing, preloadPaymentMethods, sessionId]);

  const filteredProducts = useMemo(() => {
    let filtered = products;
    if (searchText.trim()) {
      const searchLower = searchText.toLowerCase().trim();
      filtered = filtered.filter(product =>
        product.display_name?.toLowerCase().includes(searchLower) ||
        product.name?.toLowerCase().includes(searchLower) ||
        product.default_code?.toLowerCase().includes(searchLower)
      );
    }

    if (selectedCategory) {
      const category = categories.find(c => c.id === selectedCategory);
      if (category) {
        const getChildCategories = (categoryId: number): number[] => {
          const category = categories.find(c => c.id === categoryId);
          if (!category) { return []; }
          return [categoryId, ...category.child_ids.flatMap(childId => getChildCategories(childId))];
        };
        const categoryIds = getChildCategories(selectedCategory);
        filtered = filtered.filter(product =>
          product.pos_categ_ids?.some(catId => categoryIds.includes(catId))
        );
      }
    }

    return [...filtered].sort((a, b) => (b.qty_available ?? 0) - (a.qty_available ?? 0));
  }, [products, selectedCategory, categories, searchText]);

  const handlePayment = useCallback(() => {
    setIsProcessingPayment(true);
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

    setTimeout(() => {
      navigation.navigate('OrderLine', {
        orderItems,
        totalAmount,
        cashierName: username || 'Admin',
      });

      setIsProcessingPayment(false);
    }, 50);

    const orderService = OrderService.getInstance();
    orderService.saveOrder(order).catch(error => {
      console.error('❌ Error saving order to local storage:', error);
    });
  }, [orderItems, totalAmount, register.id, register.name, sessionId, username, navigation]);

  const handleReview = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'No products selected to review.');
      return;
    }
    setShowReviewModal(true);
  };

  const handleRemoveItem = useCallback((index: number, itemId: number) => {
    const updatedItems = currentItems.filter((_, i) => i !== index);
    dispatch(setCurrentItems(updatedItems));
    const newTotal = updatedItems
      .filter(orderItem => orderItem.id === itemId)
      .reduce((sum, orderItem) => sum + orderItem.quantity, 0);

    setQuantities(prev => ({ ...prev, [itemId]: newTotal }));
  }, [currentItems, dispatch]);

  const handleClearCache = useCallback(() => {
    Alert.alert(
      'Clear App Cache',
      'This will clear temporary cache and any unsaved cart items.\n\nYour pending offline orders, payments, and login session will NOT be deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear Cache',
          style: 'destructive',
          onPress: async () => {
            try {
              setShowActionModal(false);
              const cfgId =
                register?.id ||
                (Array.isArray(register?.config_id) ? register.config_id[0] : register?.config_id);

              const cacheKeys = [
                'currentOrderItems',
                'orderLineData',
                'pendingChanges',
                'freeItemSelection',
                'pos_categories',
                'last_sync_timestamp',
                'product_sync_timestamp',
                'customer_sync_timestamp',
                'order_sync_timestamp',
                ...(cfgId ? [`config_orders_${cfgId}`] : []),
              ];

              await AsyncStorage.multiRemove(cacheKeys);
              dispatch(clearOrder());
              if (sessionId && register) {
                dispatch(setSessionInfo({ sessionId, register }));
              }
              setQuantities({});
              await loadData();
              Alert.alert('Cache Cleared', 'Temporary cache and cart were cleared successfully.');
            } catch (error) {
              console.error('❌ Error clearing cache:', error);
              Alert.alert('Error', 'Failed to clear app cache. Please try again.');
            }
          },
        },
      ]
    );
  }, [dispatch, loadData, register, sessionId]);

  const getSessionInfo = async (): Promise<{ serverAddress: string; session_id: string }> => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) {
      throw new Error('Missing server address or session ID');
    }
    return { serverAddress, session_id };
  };

  const clearInventoryData = async () => {
    console.log('🗑️ Clearing inventory data from local database...');
    try {
      await database.write(async () => {
        const productsCollection = database.collections.get('products');
        const allProducts = await productsCollection.query().fetch();
        const lotsCollection = database.collections.get('product_lots');
        const allLots = await lotsCollection.query().fetch();
        const deleteOperations = [
          ...allProducts.map(product => product.prepareDestroyPermanently()),
          ...allLots.map(lot => lot.prepareDestroyPermanently())
        ];

        if (deleteOperations.length > 0) {
          await database.batch(deleteOperations);
        }

        console.log(`✅ Cleared ${allProducts.length} products and ${allLots.length} lots from database`);
      });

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

  const handleDownloadReport = async () => {
    setDownloadingReport(true);
    try {
      console.log('📊 Starting stock report generation...');

      const productReportService = ProductReportService.getInstance();
      const result = await productReportService.downloadProductReport();

      if (result.success) {
        Alert.alert(
          'Print Dialog Opened',
          'Stock report has been generated and the print dialog is now open. You can save as PDF or print directly.',
          [{ text: 'OK' }]
        );
      } else {
        Alert.alert(
          'Report Generation Error',
          result.error || 'Failed to generate stock report. Please try again.',
          [{ text: 'OK' }]
        );
      }
    } catch (error) {
      console.error('❌ Error generating stock report:', error);
      Alert.alert(
        'Report Generation Error',
        'An unexpected error occurred while generating the stock report. Please try again.',
        [{ text: 'OK' }]
      );
    } finally {
      setDownloadingReport(false);
    }
  };

  const handleBluetoothStockReport = async () => {
    const printCountKey = `stock_report_print_count_${sessionId}`;
    const currentCount = parseInt(await AsyncStorage.getItem(printCountKey) || '0', 10);
    if (currentCount >= 5) {
      Alert.alert('Limit Exceeded', 'You have already printed the Stock Report 5 times for this session.');
      return;
    }

    setDownloadingReport(true);
    try {
      console.log('🖨️ Bluetooth stock report button pressed');

      const status = await bluetoothPrinterService.getPrinterStatus();
      console.log('📱 Printer status:', status);

      if (!status.isConnected) {
        console.log('❌ Printer not connected');
        Alert.alert(
          'Printer Not Connected',
          'Please connect to a Bluetooth printer first.\n\nTap the Printer icon to connect.',
          [{ text: 'OK' }]
        );
        setDownloadingReport(false);
        return;
      }

      console.log('📡 Checking synchronization status before printing...');
      // 1. Check for unsynced orders
      const unsyncedOrders = await PosOrderService.getUnsyncedOrders();
      if (unsyncedOrders.length > 0) {
        console.log(`⚠️ Blocked: ${unsyncedOrders.length} unsynced orders found`);
        Alert.alert(
          'Synchronization Required',
          `There are ${unsyncedOrders.length} unsynced orders. Please sync all orders before printing the stock report.`,
          [{ text: 'OK' }]
        );
        setDownloadingReport(false);
        return;
      }

      // 2. Check for unsynced customer payments
      const unsyncedPayments = await database.get<CustomerPayment>('customer_payments')
        .query(Q.where('needs_sync', true))
        .fetch();
      if (unsyncedPayments.length > 0) {
        console.log(`⚠️ Blocked: ${unsyncedPayments.length} unsynced payments found`);
        Alert.alert(
          'Synchronization Required',
          `There are ${unsyncedPayments.length} unsynced customer payments. Please sync all payments before printing the stock report.`,
          [{ text: 'OK' }]
        );
        setDownloadingReport(false);
        return;
      }

      // 3. Check for pending customers
      const pendingCustomersJson = await AsyncStorage.getItem('pendingCustomers');
      const pendingCustomers = pendingCustomersJson ? JSON.parse(pendingCustomersJson) : [];
      const strictlyPending = pendingCustomers.filter((c: any) => c.status === 'pending' || c.status === 'error');
      if (strictlyPending.length > 0) {
        console.log(`⚠️ Blocked: ${strictlyPending.length} pending customers found`);
        Alert.alert(
          'Synchronization Required',
          `There are ${strictlyPending.length} pending/unsynced customers. Please sync all customers before printing the stock report.`,
          [{ text: 'OK' }]
        );
        setDownloadingReport(false);
        return;
      }

      console.log('✅ All data synchronized. Proceeding with report...');
      console.log('📊 Generating Bluetooth stock report...');
      const ProductReportService = (await import('../services/ProductReportService')).default;
      const reportService = ProductReportService.getInstance();
      console.log('📦 Fetching product report data...');
      const reportData = await (reportService as any).fetchProductReportData();
      console.log('📊 Report data fetched:', { totalProducts: reportData?.length });

      // Include all products that were loaded (have any qty or sales activity)
      const availableProducts = reportData.filter((p: any) =>
        p.qty_available > 0 || p.sold_quantity > 0 || p.free_issue_quantity > 0
      );
      console.log('📦 Loaded products filtered:', { count: availableProducts.length });

      if (availableProducts.length === 0) {
        console.log('⚠️ No products with stock activity');
        Alert.alert('No Data', 'No products with stock activity to print.');
        setDownloadingReport(false);
        return;
      }

      const salesRepName = await AsyncStorage.getItem('username') || 'Sales Representative';
      console.log('👤 Sales rep:', salesRepName);

      // --- Bill count queries from local database ---
      let billCount = 0;
      let cancelledBillCount = 0;
      let returnBillCount = 0;
      let freeBillCount = 0;
      let discBillCount = 0;
      try {
        const allOrders = await database.get<Order>('orders')
          .query(Q.where('session_id', sessionId))
          .fetch();

        cancelledBillCount = allOrders.filter(o => o.state === 'cancel').length;
        returnBillCount = allOrders.filter(o => o.refundedOrderId !== null && o.refundedOrderId !== undefined).length;
        // Normal bills: not cancelled and not a refund order
        const normalOrders = allOrders.filter(o => o.state !== 'cancel' && !o.refundedOrderId);
        billCount = normalOrders.length;

        // Get WatermelonDB internal IDs of normal orders
        const normalOrderWmIds = new Set(normalOrders.map(o => o.id));

        // Orders with free items
        const freeLines = await database.get<OrderLine>('order_lines')
          .query(Q.where('is_free_item', true))
          .fetch();
        const freeOrderWmIds = new Set(freeLines.map(l => l.orderId).filter(id => normalOrderWmIds.has(id)));
        freeBillCount = freeOrderWmIds.size;

        // Orders with discount
        const discLines = await database.get<OrderLine>('order_lines')
          .query(Q.where('discount', Q.gt(0)))
          .fetch();
        const discOrderWmIds = new Set(discLines.map(l => l.orderId).filter(id => normalOrderWmIds.has(id)));
        discBillCount = discOrderWmIds.size;
      } catch (orderErr) {
        console.warn('⚠️ Could not fetch order counts:', orderErr);
      }

      // --- Print count: increment each time the report is printed ---
      const printCountKey = `stock_report_print_count_${sessionId}`;
      const prevCount = parseInt(await AsyncStorage.getItem(printCountKey) || '0', 10);
      const printCount = prevCount + 1;
      await AsyncStorage.setItem(printCountKey, String(printCount));

      const totalAvailable = availableProducts.reduce((sum: number, item: any) => sum + item.qty_available, 0);
      const totalReturned = availableProducts.reduce((sum: number, item: any) => sum + item.returned_quantity, 0);
      const totalFreeIssue = availableProducts.reduce((sum: number, item: any) => sum + item.free_issue_quantity, 0);

      // --- Journal wise payment totals (POS bills + customer direct payments, kept separate) ---
      let paymentSummaries: Array<{ paymentMethodName: string; totalAmount: number; count: number }> = [];
      let directPaymentSummaries: Array<{ paymentMethodName: string; totalAmount: number; count: number }> = [];

      try {
        const { NetworkService } = await import('../services/NetworkService');
        const isOnline = await NetworkService.getInstance().isConnected();

        if (isOnline) {
          console.log('🌐 Online: Fetching POS payments from Odoo backend...');
          try {
            const { default: PaymentService } = await import('../services/PaymentService');
            const odooPayments = await PaymentService.fetchSessionPayments(sessionId);

            if (odooPayments && odooPayments.length > 0) {
              const paymentMap = new Map<string, { totalAmount: number; count: number }>();
              for (const p of odooPayments) {
                const methodName = Array.isArray(p.payment_method_id) ? p.payment_method_id[1] : 'Unknown';
                const amount = p.amount || 0;

                if (paymentMap.has(methodName)) {
                  const existing = paymentMap.get(methodName)!;
                  existing.totalAmount += amount;
                  existing.count += 1;
                } else {
                  paymentMap.set(methodName, { totalAmount: amount, count: 1 });
                }
              }

              paymentSummaries = Array.from(paymentMap.entries())
                .map(([name, val]) => ({ paymentMethodName: name, totalAmount: val.totalAmount, count: val.count }))
                .sort((a, b) => b.totalAmount - a.totalAmount);

              console.log('✅ Odoo POS payments fetched:', paymentSummaries.length);
            }
          } catch (odooPayErr) {
            console.warn('⚠️ Error fetching POS payments from Odoo:', odooPayErr);
          }
        }

        // --- Local fallback / Direct payments ---
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);

        // If Odoo fetch failed or returned nothing, fall back to local for POS bills
        if (paymentSummaries.length === 0) {
          console.log('📱 Using local database for POS payment summaries...');
          const paidOrders = await database.get<Order>('orders')
            .query(
              Q.where('session_id', sessionId),
              Q.where('date_order', Q.gte(today.getTime())),
              Q.where('date_order', Q.lte(todayEnd.getTime())),
              Q.where('state', Q.oneOf(['paid', 'done', 'invoiced']))
            ).fetch();
          const paidOrderIds = new Set(paidOrders.map(o => o.id));
          const allPaymentLines = await database.get<PaymentLine>('payment_lines').query().fetch();
          const sessionPaymentLines = allPaymentLines.filter(pl => paidOrderIds.has(pl.orderId));

          const billMap: Record<string, { totalAmount: number; count: number }> = {};
          for (const pl of sessionPaymentLines) {
            const name = pl.paymentMethodName || 'Unknown';
            if (!billMap[name]) billMap[name] = { totalAmount: 0, count: 0 };
            billMap[name].totalAmount += pl.amount || 0;
            billMap[name].count += 1;
          }
          paymentSummaries = Object.entries(billMap)
            .map(([name, val]) => ({ paymentMethodName: name, totalAmount: val.totalAmount, count: val.count }))
            .sort((a, b) => b.totalAmount - a.totalAmount);
        }

        // Build paymentMethodOdooId → journalName map from local DB for Direct Payments
        const allPM = await DirectPaymentService.getAvailablePaymentMethods();
        const pmToJournal: Record<number, string> = {};
        for (const pm of allPM) {
          const jId = (pm as any).journalId;
          if (jId) {
            const journal = await DirectPaymentService.getJournalById(jId);
            if (journal) pmToJournal[(pm as any).odooId] = (journal as any).name;
          }
        }

        // Customer direct payments from session start_at → now (current user, non-cancelled)
        const userId = await AsyncStorage.getItem('user_id');
        const currentUserId = userId ? parseInt(userId, 10) : null;
        const nowMs = Date.now();

        // Fetch session start_at from Odoo backend for direct payment filtering
        let sessionStartMs: number = today.getTime();
        try {
          const serverAddress = await AsyncStorage.getItem('lastServerAddress');
          const odooSessionId = await AsyncStorage.getItem('session_id');
          const posSessionId = await AsyncStorage.getItem('pos_session_id');
          if (serverAddress && odooSessionId && posSessionId) {
            const resp = await fetch(`${serverAddress}/web/dataset/call_kw/pos.session/read`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: `session_id=${odooSessionId}` },
              body: JSON.stringify({
                jsonrpc: '2.0', method: 'call',
                params: {
                  model: 'pos.session', method: 'read',
                  args: [[parseInt(posSessionId, 10)], ['start_at']],
                  kwargs: {},
                },
                id: Date.now(),
              }),
            });
            const json = await resp.json();
            const startAt: string | undefined = json?.result?.[0]?.start_at;
            if (startAt) {
              sessionStartMs = new Date(startAt.replace(' ', 'T') + 'Z').getTime();
            }
          }
        } catch (sessionErr) {
          console.warn('⚠️ Could not fetch session start_at:', sessionErr);
        }

        // --- Fetch Direct Payments from Backend ---
        console.log('🌐 Online: Fetching customer direct payments from Odoo backend...');
        try {
          directPaymentSummaries = await DirectPaymentService.fetchSessionDirectPayments(sessionStartMs);
          console.log(`✅ Odoo direct payments fetched: ${directPaymentSummaries.length} summaries`);
        } catch (odooDirectErr) {
          console.warn('⚠️ Error fetching direct payments from Odoo backend:', odooDirectErr);
          const errorMsg = odooDirectErr instanceof Error ? odooDirectErr.message : String(odooDirectErr);
          console.warn(`⚠️ Odoo Direct Payment Fetch Failure: ${errorMsg}. Falling back to local...`);

          // Local fallback for Direct payments
          const allCustomerPayments = await database.get<CustomerPayment>('customer_payments').query().fetch();
          const sessionDirectPayments = allCustomerPayments.filter(cp => {
            const ts: number = (cp as any)._raw?.payment_date ?? (cp as any).paymentDate ?? 0;
            const tsMs = ts > 1e10 ? ts : ts * 1000;
            const status: string = (cp as any)._raw?.status ?? (cp as any).status ?? '';
            const cpUserId: number = (cp as any)._raw?.user_id ?? (cp as any).userId;
            return (
              tsMs >= sessionStartMs &&
              tsMs <= nowMs &&
              status !== 'cancelled' &&
              (!currentUserId || cpUserId === currentUserId)
            );
          });

          const directMap: Record<string, { totalAmount: number; count: number }> = {};
          for (const cp of sessionDirectPayments) {
            const pmId: number = (cp as any)._raw?.payment_method_id ?? (cp as any).paymentMethodId ?? 0;
            const journalName: string = (pmId && pmToJournal[pmId])
              ? pmToJournal[pmId]
              : ((cp as any)._raw?.payment_method_name ?? (cp as any).paymentMethodName ?? 'Unknown');
            const amount: number = (cp as any)._raw?.amount ?? (cp as any).amount ?? 0;
            if (!directMap[journalName]) directMap[journalName] = { totalAmount: 0, count: 0 };
            directMap[journalName].totalAmount += amount;
            directMap[journalName].count += 1;
          }
          directPaymentSummaries = Object.entries(directMap)
            .map(([name, val]) => ({ paymentMethodName: name, totalAmount: val.totalAmount, count: val.count }))
            .sort((a, b) => b.totalAmount - a.totalAmount);
        }

      } catch (payErr) {
        console.warn('⚠️ Could not fetch payment summaries:', payErr);
      }

      const stockReportData = {
        products: availableProducts.map((product: any) => ({
          name: product.name,
          default_code: product.default_code,
          qty_available: product.qty_available,
          load_quantity: product.load_quantity,
          sold_quantity: product.sold_quantity,
          returned_quantity: product.returned_quantity,
          good_returned_quantity: product.good_returned_quantity,
          free_issue_quantity: product.free_issue_quantity,
        })),
        salesRepName: salesRepName,
        totalAvailable,
        totalReturned,
        totalFreeIssue,
        billCount,
        printCount,
        paymentSummaries,
        directPaymentSummaries,
      };

      console.log('🖨️ Calling printStockReport with data...', {
        paymentMethods: paymentSummaries.length,
        directMethods: directPaymentSummaries.length,
      });

      const success = await bluetoothPrinterService.printStockReport(stockReportData);
      console.log('✅ Print result:', success);

      if (success) {
        setBasicPrintCount(printCount);
        if (printCount >= 5) {
          await AsyncStorage.setItem(`has_printed_basic_report_${sessionId}`, 'true');
        }
        Alert.alert('Success', 'Stock report printed successfully via Bluetooth!');
      }
    } catch (error) {
      console.error('❌ Error printing stock report via Bluetooth:', error);
      console.error('❌ Error details:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
      Alert.alert('Print Error', `Failed to print stock report via Bluetooth.\n\nError: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      console.log('🏁 Setting downloadingReport to false');
      setDownloadingReport(false);
    }
  };

  const handleAdvancedBluetoothStockReport = async () => {
    const printCountKey = `advanced_print_count_${sessionId}`;
    const currentCount = parseInt(await AsyncStorage.getItem(printCountKey) || '0', 10);
    if (currentCount >= 5) {
      Alert.alert('Limit Exceeded', 'You have already printed the Advanced Report 5 times for this session.');
      return;
    }

    setDownloadingReport(true);
    try {
      console.log('🖨️ Advanced Bluetooth stock report button pressed');

      const status = await bluetoothPrinterService.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert('Printer Not Connected', 'Please connect to a Bluetooth printer first.\n\nTap the Printer icon to connect.', [{ text: 'OK' }]);
        setDownloadingReport(false);
        return;
      }

      console.log('📡 Fetching advanced report data from Odoo...');
      const ProductReportService = (await import('../services/ProductReportService')).default;
      const reportService = ProductReportService.getInstance();

      const advancedData = await (reportService as any).fetchAdvancedStockReportData();

      if (!advancedData || advancedData.length === 0) {
        Alert.alert('No Data', 'No data found for the advanced stock report.');
        setDownloadingReport(false);
        return;
      }

      const salesRepName = await AsyncStorage.getItem('username') || 'Sales Representative';

      let printCountStr = await AsyncStorage.getItem(`advanced_print_count_${sessionId}`);
      let currentPrintCount = printCountStr ? parseInt(printCountStr, 10) : 0;
      currentPrintCount += 1;
      await AsyncStorage.setItem(`advanced_print_count_${sessionId}`, currentPrintCount.toString());

      const success = await bluetoothPrinterService.printAdvancedStockReport({
        products: advancedData,
        salesRepName,
        printCount: currentPrintCount
      });

      if (success) {
        setAdvancedPrintCount(currentPrintCount);
        if (currentPrintCount >= 5) {
          await AsyncStorage.setItem(`has_printed_advanced_report_${sessionId}`, 'true');
        }
        Alert.alert('Success', 'Advanced stock report printed successfully via Bluetooth!');
      }
    } catch (error) {
      console.error('❌ Error printing advanced stock report:', error);
      Alert.alert('Print Error', `Failed to print advanced report.\n\nError: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setDownloadingReport(false);
    }
  };

  const handleCloseRegister = async () => {
    const now = new Date();
    const earliestHour = featureConfig.app_earliest_close_time ?? 17.0;
    const currentHourDecimal = now.getHours() + (now.getMinutes() / 60);
    if (currentHourDecimal < earliestHour) {
      const h = Math.floor(earliestHour);
      const m = Math.round((earliestHour - h) * 60);
      const timeStr = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
      Alert.alert(
        'Session Closing Restricted',
        `You cannot close the session before ${timeStr} (5:00 PM).`,
        [{ text: 'OK' }]
      );
      return;
    }

    if (calculatingClosingBalance) {
      Alert.alert('Calculating Balances', 'Please wait until session balances are fully calculated before closing.');
      return;
    }

    const enteredCash = parseFloat(cashCount);
    const expectedCash = parseFloat(closingBalance);

    if (isNaN(enteredCash)) {
      Alert.alert('Invalid Cash Count', 'Please enter a valid cash count before closing.');
      return;
    }

    if (enteredCash < expectedCash) {
      Alert.alert(
        'Cash Shortage Warning',
        `Counted cash (LKR ${enteredCash.toFixed(2)}) is less than the expected closing cash (LKR ${expectedCash.toFixed(2)}).\n\nDifference: LKR ${(enteredCash - expectedCash).toFixed(2)}\n\nYou cannot close the register with a cash shortage. Please recount and verify.`,
        [{ text: 'OK' }]
      );
      return;
    }

    // Confirmation alert before closing
    Alert.alert(
      'Confirm Close Register',
      `Are you sure you want to close this session?\n\n` +
      `Expected Cash: LKR ${expectedCash.toFixed(2)}\n` +
      `Counted Cash: LKR ${enteredCash.toFixed(2)}\n` +
      `Difference: LKR ${(enteredCash - expectedCash).toFixed(2)}\n\n` +
      `This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Yes, Close Register',
          style: 'destructive',
          onPress: () => executeCloseRegister(),
        },
      ]
    );
  };

  const executeCloseRegister = async () => {
    const now = new Date();
    const earliestHour = featureConfig.app_earliest_close_time ?? 17.0;
    const currentHourDecimal = now.getHours() + (now.getMinutes() / 60);
    if (currentHourDecimal < earliestHour) {
      const h = Math.floor(earliestHour);
      const m = Math.round((earliestHour - h) * 60);
      const timeStr = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
      Alert.alert(
        'Session Closing Restricted',
        `You cannot close the session before ${timeStr} (5:00 PM).`,
        [{ text: 'OK' }]
      );
      setClosing(false);
      return;
    }
    setClosing(true);
    try {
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
      console.log('🔍 Checking for unsynced data before closing session...');
      const syncStatus = await OdooSyncService.getSyncStatus();

      if (syncStatus.orders.unsyncedOrders > 0 || syncStatus.customers.pendingCustomers > 0) {
        Alert.alert(
          'Unsynced Data Found',
          `Found ${syncStatus.orders.unsyncedOrders} unsynced orders. Syncing data before closing session...`,
          [{ text: 'OK' }]
        );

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

      const { serverAddress, session_id } = await getSessionInfo();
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

      console.log('🗑️ Starting comprehensive data cleanup...');
      dispatch(clearOrder());
      const sessionKeys = [
        'currentOrderItems',
        'currentSessionInfo',
        'session_not_visit_reasons',
        'pos_session_id',
        'config_id',
        'session_route_id',
        'pendingCustomers',
        'pendingOrders',
        'pendingPayments',
        'pos_categories',
        'last_sync_timestamp',
        'product_sync_timestamp',
        'customer_sync_timestamp',
        'order_sync_timestamp',
        'lastSyncTime',
      ];

      await Promise.all(sessionKeys.map(key => AsyncStorage.removeItem(key)));
      console.log(`✅ Cleared ${sessionKeys.length} session-related items from AsyncStorage`);
      const clearResult = await clearInventoryData();
      if (!clearResult.success) {
        console.warn('⚠️ Failed to clear inventory data, but session was closed successfully');
      }
      if (database) {
        try {
          await database.write(async () => {
            const customersCollection = database.collections.get('customers');
            const ordersCollection = database.collections.get('orders');
            const orderLinesCollection = database.collections.get('order_lines');
            const paymentsCollection = database.collections.get('payments');
            const pricelistsCollection = database.collections.get('pricelists');
            const pricelistItemsCollection = database.collections.get('pricelist_items');

            const [customers, orders, orderLines, payments, pricelists, pricelistItems] = await Promise.all([
              customersCollection.query().fetch(),
              ordersCollection.query().fetch(),
              orderLinesCollection.query().fetch(),
              paymentsCollection.query().fetch(),
              pricelistsCollection.query().fetch(),
              pricelistItemsCollection.query().fetch(),
            ]);

            const additionalDeleteOps = [
              ...customers.map(item => item.prepareDestroyPermanently()),
              ...orders.map(item => item.prepareDestroyPermanently()),
              ...orderLines.map(item => item.prepareDestroyPermanently()),
              ...payments.map(item => item.prepareDestroyPermanently()),
              ...pricelists.map(item => item.prepareDestroyPermanently()),
              ...pricelistItems.map(item => item.prepareDestroyPermanently()),
            ];

            if (additionalDeleteOps.length > 0) {
              await database.batch(additionalDeleteOps);
            }

            console.log(`✅ Cleared ${additionalDeleteOps.length} additional records from WatermelonDB`);
          });
        } catch (dbError) {
          console.warn('⚠️ Error clearing additional database records:', dbError);
        }
      } else {
        console.log('ℹ️ Database not available, skipping additional database cleanup');
      }

      setShowCloseModal(false);
      setClosing(false);

      Alert.alert('Success', 'Session closed successfully. All data has been synced and cleared. Dashboard will fully sync when reopened.', [
        {
          text: 'OK',
          onPress: () => {
            redirectToDashboard();
          },
        },
      ]);

    } catch (error) {
      console.error('❌ Error closing session:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);

      if (errorMessage.includes('payment_method_id') || errorMessage.includes('payment method')) {
        console.log('🔍 Payment method error detected during session close, listing available payment methods...');
        try {
          await OdooSyncService.listAvailablePaymentMethods();
        } catch (debugError) {
          console.error('❌ Error listing payment methods:', debugError);
        }
      }

      Alert.alert('Error', `Failed to close session: ${errorMessage}`);
      setClosing(false);
    }
  };

  const handleProductPress = useCallback(async (product: OdooProduct) => {
    setSelectedProduct(product);
    setShowLotDropdown(false);
    setQuantityInput('');
    setQuantityError('');
    setShowQuantityModal(true);
    try {
      const cacheKey = `lots_${product.id}`;
      const cachedLots = PerformanceService.getInstance().getCache(cacheKey);

      if (cachedLots) {
        setAvailableLots(cachedLots);
        setSelectedLot(cachedLots[0] || null);
        return;
      }

      const productLots = await database.read(async () => {
        const lotsCollection = database.collections.get('product_lots');
        const productSpecificLots = await lotsCollection
          .query(
            Q.where('product_id', product.id),
            Q.where('quantity', Q.gt(0))
          )
          .fetch();

        return productSpecificLots;
      });

      if (productLots.length > 0) {
        const formattedLots = productLots.map((lot: any) => ({
          id: lot._raw.odoo_id,
          name: lot._raw.name,
          quantity: lot._raw.quantity || 0,
          product_id: lot._raw.product_id,
          expiration_date: lot._raw.expiration_date || null,
        }));
        PerformanceService.getInstance().setCache(cacheKey, formattedLots, 60000); // Cache for 1 minute

        setAvailableLots(formattedLots);
        setSelectedLot(formattedLots[0]);
      } else {
        setAvailableLots([]);
        setSelectedLot(null);
      }
    } catch (error) {
      console.error('Error fetching lots from database:', error);
      setAvailableLots([]);
      setSelectedLot(null);
    }
  }, []);

  const handleAdd = useCallback((id: number) => {
    const product = filteredProducts.find(p => p.id === id);
    if (!product) {
      return;
    }

    const existingItems = currentItems.filter(item => item.id === id);

    if (existingItems.length === 0) {
      const newItem = {
        id: product.id,
        name: product.name,
        quantity: 1,
        lst_price: product.lst_price || 0,
        total: product.lst_price || 0,
        image_128: product.image_128,
        tracking: product.tracking,
        lot_id: null,
        lot_name: null,
      };

      const updatedItems = [...currentItems, newItem];
      dispatch(setCurrentItems(updatedItems));

      setQuantities(prev => ({ ...prev, [id]: 1 }));
    } else if (existingItems.length === 1) {
      const item = existingItems[0];
      const updatedItems = currentItems.map(orderItem =>
        orderItem.id === id && orderItem.lot_id === item.lot_id
          ? { ...orderItem, quantity: orderItem.quantity + 1, total: (orderItem.quantity + 1) * orderItem.lst_price }
          : orderItem
      );
      dispatch(setCurrentItems(updatedItems));

      const newTotalQuantity = updatedItems
        .filter(orderItem => orderItem.id === id)
        .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
      setQuantities(prev => ({ ...prev, [id]: newTotalQuantity }));
    } else {
      handleProductPress(product);
    }
  }, [filteredProducts, currentItems, dispatch, handleProductPress]);

  const handleRemove = useCallback((id: number) => {
    const productItems = currentItems.filter(item => item.id === id);

    if (productItems.length === 0) { return; }
    if (productItems.length === 1) {
      const item = productItems[0];
      if (item.quantity > 1) {
        const updatedItems = currentItems.map(orderItem =>
          orderItem.id === id && orderItem.lot_id === item.lot_id
            ? { ...orderItem, quantity: orderItem.quantity - 1, total: (orderItem.quantity - 1) * orderItem.lst_price }
            : orderItem
        );
        dispatch(setCurrentItems(updatedItems));
        const newTotalQuantity = updatedItems
          .filter(orderItem => orderItem.id === id)
          .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
        setQuantities(prev => ({ ...prev, [id]: newTotalQuantity }));
      } else {
        const updatedItems = currentItems.filter(orderItem =>
          !(orderItem.id === id && orderItem.lot_id === item.lot_id)
        );
        dispatch(setCurrentItems(updatedItems));
        const newTotalQuantity = updatedItems
          .filter(orderItem => orderItem.id === id)
          .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
        setQuantities(prev => ({ ...prev, [id]: newTotalQuantity }));
      }
    } else {
      Alert.alert(
        'Multiple Lots',
        'This product has multiple lots in the cart. Please use the Review modal to modify specific lot quantities.',
        [{ text: 'OK' }]
      );
    }
  }, [currentItems, dispatch]);

  const ProductCard = React.memo(({ item, quantity }: { item: OdooProduct; quantity: number }) => {
    const isAvailable = (item.qty_available || 0) > 0;
    const isSelected = quantity > 0;

    const handleCardPress = useCallback(() => {
      if (isAvailable) {
        handleProductPress(item);
      }
    }, [isAvailable, item.id]);
    const handleMinusPress = useCallback(() => {
      handleRemove(item.id);
    }, [item.id]);
    const handlePlusPress = useCallback(() => {
      handleAdd(item.id);
    }, [item.id]);

    return (
      <TouchableOpacity
        onPress={handleCardPress}
        style={[
          styles.productCard,
          isSelected && styles.selectedProduct,
          !isAvailable && styles.disabledProduct,
        ]}
        disabled={!isAvailable}
      >
        <View style={styles.productImageContainer}>
          {item.image_128 ? (
            <Image
              source={{ uri: `data:image/png;base64,${item.image_128}` }}
              style={[
                styles.productImage,
                !isAvailable && { opacity: 0.5 },
              ]}
            />
          ) : (
            <View style={[
              styles.productImagePlaceholder,
              !isAvailable && { opacity: 0.5 },
            ]} />
          )}
          {/* Stock count badge hidden as requested - Uncomment to re-enable
          <View style={[
            styles.qtyBadge,
            { backgroundColor: isAvailable ? '#4F9D69' : '#C0394A' },
          ]}>
            <Text style={styles.qtyBadgeText}>
              {item.qty_available || 0}
            </Text>
            {item.tracking && item.tracking !== 'none' && (
              <View style={styles.lotIndicator}>
                <Text style={styles.lotIndicatorText}>L</Text>
              </View>
            )}
          </View>
          */}
        </View>

        <Text
          style={[
            styles.productName,
            !isAvailable && styles.disabledText,
          ]}
          numberOfLines={2}
          ellipsizeMode="tail"
        >
          {item.name}
        </Text>

        <Text style={[
          styles.productPrice,
          !isAvailable && styles.disabledText,
        ]}>
          {item.lst_price} Rs
        </Text>

        {item.tracking && (
          <View style={[
            styles.trackingContainer,
            { backgroundColor: getTrackingBackgroundColor(item.tracking) },
            !isAvailable && { opacity: 0.5 },
          ]}>
            <Text style={[
              styles.trackingText,
              { color: getTrackingColor(item.tracking) },
              !isAvailable && styles.disabledText,
            ]}>
              {getTrackingDisplayText(item.tracking)}
            </Text>
          </View>
        )}

        {isSelected && (
          <View style={styles.selectedBadge}>
            <Text style={styles.selectedBadgeText}>
              ✓ Selected ({quantity % 1 === 0 ? quantity.toString() : quantity.toFixed(2)})
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  }, (prevProps, nextProps) => {
    return (
      prevProps.item.id === nextProps.item.id &&
      prevProps.quantity === nextProps.quantity &&
      prevProps.item.qty_available === nextProps.item.qty_available
    );
  });

  const renderProduct = useCallback(({ item }: { item: OdooProduct }) => {
    const itemQuantity = quantities[item.id] || 0;
    return <ProductCard item={item} quantity={itemQuantity} />;
  }, [quantities]);

  const ReviewItem = React.memo(({ item, index, onRemove }: { item: any; index: number; onRemove: (idx: number, id: number) => void }) => (
    <View style={styles.orderItem}>
      <View style={styles.productInfoContainer}>
        <Text style={styles.orderItemName} numberOfLines={2}>{item.name}</Text>
        {item.lot_name && (
          <Text style={styles.lotInfoText}>
            Lot: {item.lot_name}
          </Text>
        )}
        <Text style={styles.inlineQuantityText}>
          Quantity: {item.quantity}
        </Text>
      </View>

      <View style={styles.removeButtonContainer}>
        <TouchableOpacity
          onPress={() => onRemove(index, item.id)}
          style={styles.removeItemButton}
          activeOpacity={0.7}
        >
          <TrashIcon width={16} height={16} color="#fff" strokeWidth={2} />
        </TouchableOpacity>
      </View>
    </View>
  ));

  const renderReviewItem = useCallback(({ item, index }: { item: any; index: number }) => (
    <ReviewItem item={item} index={index} onRemove={handleRemoveItem} />
  ), [handleRemoveItem]);

  const keyExtractor = useCallback((item: OdooProduct) => item.id.toString(), []);

  const handleBackPress = () => {
    Alert.alert(
      'Session Active',
      'You cannot go back while a session is active. Please close the session first.',
      [{ text: 'OK' }]
    );
  };

  const redirectToDashboard = useCallback(() => {
    try {
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: 'Dashboard' }],
        })
      );

      // Fallback for cases where reset is ignored by nested state transitions.
      setTimeout(() => {
        try {
          if (typeof navigation.replace === 'function') {
            navigation.replace('Dashboard');
          } else {
            navigation.navigate('Dashboard');
          }
        } catch (navError) {
          console.warn('⚠️ Fallback navigation to Dashboard failed:', navError);
        }
      }, 150);
    } catch (error) {
      console.warn('⚠️ Primary reset to Dashboard failed, trying navigate:', error);
      navigation.navigate('Dashboard');
    }
  }, [navigation]);

  useEffect(() => {
    if (showTargetsModal) {
      const fetchComprehensiveTargetData = async () => {
        setLoadingTargets(true);
        setTargetsError(null);

        try {
          const salesTargetService = SalesTargetService.getInstance();

          const cachedComprehensiveAchievement = await salesTargetService.getCachedComprehensiveAchievement();
          if (cachedComprehensiveAchievement) {
            setComprehensiveAchievement(cachedComprehensiveAchievement);
            setSalesAchievement({
              daily_achievement: cachedComprehensiveAchievement.sales_daily_achievement,
              monthly_achievement: cachedComprehensiveAchievement.sales_monthly_achievement,
              daily_target: cachedComprehensiveAchievement.sales_daily_target,
              monthly_target: cachedComprehensiveAchievement.sales_monthly_target,
              achievement_percentage_daily: cachedComprehensiveAchievement.sales_achievement_percentage_daily,
              achievement_percentage_monthly: cachedComprehensiveAchievement.sales_achievement_percentage_monthly,
            });
          }

          console.log('🔄 Force syncing all target data for debugging...');
          await salesTargetService.syncTargetData();
          const comprehensiveData = await salesTargetService.fetchComprehensiveAchievement();
          setComprehensiveAchievement(comprehensiveData);

          setSalesAchievement({
            daily_achievement: comprehensiveData.sales_daily_achievement,
            monthly_achievement: comprehensiveData.sales_monthly_achievement,
            daily_target: comprehensiveData.sales_daily_target,
            monthly_target: comprehensiveData.sales_monthly_target,
            achievement_percentage_daily: comprehensiveData.sales_achievement_percentage_daily,
            achievement_percentage_monthly: comprehensiveData.sales_achievement_percentage_monthly,
          });

          await salesTargetService.cacheComprehensiveAchievement(comprehensiveData);

        } catch (error) {
          console.error('❌ Error fetching comprehensive target data:', error);

          const errorMessage = error instanceof Error ? error.message : String(error);

          if (errorMessage.includes('404')) {
            setTargetsError('Target addons not found. Please install the required target addons.');
          } else {
            setTargetsError('Failed to load targets. Using cached data if available.');

            const salesTargetService = SalesTargetService.getInstance();
            const cachedComprehensiveAchievement = await salesTargetService.getCachedComprehensiveAchievement();
            if (cachedComprehensiveAchievement) {
              setComprehensiveAchievement(cachedComprehensiveAchievement);
              setSalesAchievement({
                daily_achievement: cachedComprehensiveAchievement.sales_daily_achievement,
                monthly_achievement: cachedComprehensiveAchievement.sales_monthly_achievement,
                daily_target: cachedComprehensiveAchievement.sales_daily_target,
                monthly_target: cachedComprehensiveAchievement.sales_monthly_target,
                achievement_percentage_daily: cachedComprehensiveAchievement.sales_achievement_percentage_daily,
                achievement_percentage_monthly: cachedComprehensiveAchievement.sales_achievement_percentage_monthly,
              });
            }
          }
        } finally {
          setLoadingTargets(false);
        }
      };

      fetchComprehensiveTargetData();
    }
  }, [showTargetsModal]);

  // NOTE: Commented out redundant product loading - using loadData() instead to avoid race conditions
  /*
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
  */

  const [quantityError, setQuantityError] = useState('');

  const validateQuantity = useCallback((inputQty: string, selectedLotData: any) => {
    const qty = parseFloat(inputQty) || 0;

    if (qty <= 0) {
      setQuantityError('Quantity must be greater than 0');
      return false;
    }

    if (selectedProduct) {
      const targetLotId = selectedLotData?.id || null;
      const alreadyInCart = currentItems
        .filter(item => item.id === selectedProduct.id && (targetLotId ? item.lot_id === targetLotId : !item.lot_id))
        .filter(item => (item.quantity || 0) > 0)
        .reduce((sum, item) => sum + (item.quantity || 0), 0);

      if (selectedLotData) {
        const totalLotQty = selectedLotData.quantity || 0;
        const maxAvailableForLot = Math.max(0, totalLotQty - alreadyInCart);
        if (qty > maxAvailableForLot) {
          if (alreadyInCart > 0) {
            setQuantityError(`Maximum additional quantity for this lot is ${maxAvailableForLot} (${alreadyInCart} already in cart)`);
          } else {
            setQuantityError(`Maximum available quantity for this lot is ${totalLotQty}`);
          }
          return false;
        }
      } else {
        const totalProductQty = selectedProduct.qty_available || 0;
        const maxAvailableProduct = Math.max(0, totalProductQty - alreadyInCart);
        if (qty > maxAvailableProduct) {
          if (alreadyInCart > 0) {
            setQuantityError(`Maximum additional quantity is ${maxAvailableProduct} (${alreadyInCart} already in cart)`);
          } else {
            setQuantityError(`Maximum available quantity is ${totalProductQty}`);
          }
          return false;
        }
      }
    }

    setQuantityError('');
    return true;
  }, [selectedProduct, currentItems]);

  const [validationTimeout, setValidationTimeout] = useState<NodeJS.Timeout | null>(null);
  const handleQuantityInputChange = useCallback((value: string) => {
    // Only allow whole numbers (digits)
    const finalValue = value.replace(/[^0-9]/g, '');
    setQuantityInput(finalValue);

    if (validationTimeout) {
      clearTimeout(validationTimeout);
    }

    const newTimeout = setTimeout(() => {
      if (availableLots.length > 0 && selectedLot) {
        validateQuantity(finalValue, selectedLot);
      } else if (availableLots.length === 0) {
        validateQuantity(finalValue, null);
      }
    }, 150);

    setValidationTimeout(newTimeout);
  }, [availableLots.length, selectedLot, validateQuantity, validationTimeout]);

  useEffect(() => {
    return () => {
      if (validationTimeout) {
        clearTimeout(validationTimeout);
      }
    };
  }, [validationTimeout]);

  const handleLotSelection = useCallback((lot: any) => {
    setSelectedLot(lot);
    setShowLotDropdown(false);
    setTimeout(() => {
      if (quantityInput) {
        validateQuantity(quantityInput, lot);
      }
    }, 0);
  }, [quantityInput, validateQuantity]);

  const isConfirmDisabled = useMemo(() => {
    const qty = parseFloat(quantityInput) || 0;
    if (!quantityInput || qty <= 0 || (availableLots.length > 0 && !selectedLot) || !!quantityError) {
      return true;
    }
    if (selectedProduct) {
      const targetLotId = selectedLot?.id || null;
      const alreadyInCart = currentItems
        .filter(item => item.id === selectedProduct.id && (targetLotId ? item.lot_id === targetLotId : !item.lot_id))
        .reduce((sum, item) => sum + (item.quantity || 0), 0);

      if (selectedLot) {
        const maxAvailable = Math.max(0, (selectedLot.quantity || 0) - alreadyInCart);
        if (qty > maxAvailable) return true;
      } else if (availableLots.length === 0) {
        const maxAvailable = Math.max(0, (selectedProduct.qty_available || 0) - alreadyInCart);
        if (qty > maxAvailable) return true;
      }
    }
    return false;
  }, [quantityInput, availableLots.length, selectedLot, quantityError, selectedProduct, currentItems]);

  const handleQuantityConfirm = useCallback(() => {
    if (!selectedProduct || !quantityInput || isConfirmDisabled) {
      return;
    }
    const productToProcess = selectedProduct;
    const quantityToProcess = parseFloat(quantityInput);
    const lotToProcess = selectedLot;

    setShowQuantityModal(false);
    setShowLotDropdown(false);
    setQuantityInput('');
    setSelectedLot(null);
    setAvailableLots([]);
    setQuantityError('');
    setQuantities(prev => ({
      ...prev,
      [productToProcess.id]: (prev[productToProcess.id] || 0) + quantityToProcess
    }));

    const hasLotTracking = productToProcess.tracking === 'lot' || productToProcess.tracking === 'serial';
    const existingItemIndex = currentItems.findIndex(item =>
      !item.isFreeItem &&
      item.quantity > 0 &&
      (lotToProcess
        ? (item.id === productToProcess.id && item.lot_id === lotToProcess.id)
        : (item.id === productToProcess.id && !item.lot_id))
    );

    if (existingItemIndex !== -1) {
      const updatedItems = [...currentItems];
      const existingItem = updatedItems[existingItemIndex];
      const combinedQuantity = (existingItem.quantity || 0) + quantityToProcess;
      const combinedTotal = existingItem.lst_price * combinedQuantity;

      updatedItems[existingItemIndex] = {
        ...existingItem,
        quantity: combinedQuantity,
        total: combinedTotal,
        has_lot: hasLotTracking,
        pack_lot_ids: lotToProcess ? [{
          lot_id: lotToProcess.id,
          lot_name: lotToProcess.name,
          quantity: combinedQuantity,
        }] : [],
      } as OrderItem;

      dispatch(setCurrentItems(updatedItems));
    } else {
      const newTotal = productToProcess.lst_price * quantityToProcess;
      const newOrderItem = {
        ...productToProcess,
        quantity: quantityToProcess,
        total: newTotal,
        lot_id: lotToProcess?.id || null,
        lot_name: lotToProcess?.name || null,
        lot_qty_available: lotToProcess?.quantity || null,
        has_lot: hasLotTracking,
        pack_lot_ids: lotToProcess ? [{
          lot_id: lotToProcess.id,
          lot_name: lotToProcess.name,
          quantity: quantityToProcess,
        }] : [],
        order_line_key: lotToProcess ? `${productToProcess.id}_${lotToProcess.id}` : `${productToProcess.id}_no_lot`,
      } as OrderItem;

      dispatch(setCurrentItems([...currentItems, newOrderItem]));
    }
  }, [selectedProduct, quantityInput, selectedLot, currentItems, isConfirmDisabled, dispatch]);

  const handleModalClose = useCallback(() => {
    if (validationTimeout) {
      clearTimeout(validationTimeout);
    }

    setShowQuantityModal(false);
    setShowLotDropdown(false);
    setQuantityError('');
    setQuantityInput('');
    setSelectedLot(null);
    setAvailableLots([]);
  }, [validationTimeout]);

  const calculateClosingBalance = useCallback(async () => {
    setCalculatingClosingBalance(true);

    const getPosChequeTotal = async (): Promise<number> => {
      try {
        const netInfo = await NetInfo.fetch();
        if (netInfo.isConnected) {
          try {
            const odooPosPayments = await PaymentService.fetchSessionPayments(sessionId);
            if (odooPosPayments && odooPosPayments.length > 0) {
              const chq = odooPosPayments.reduce((sum, p) => {
                const methodName = Array.isArray(p.payment_method_id) ? p.payment_method_id[1] : '';
                const nameLower = (methodName || '').toLowerCase();
                return (nameLower.includes('cheque') || nameLower.includes('check') || nameLower.includes('චෙක්'))
                  ? sum + (p.amount || 0)
                  : sum;
              }, 0);
              console.log('🌐 Fetched POS cheques online:', chq);
              return chq;
            }
          } catch (err) {
            console.warn('⚠️ Could not fetch POS payments online for cheque, checking cache/local:', err);
          }
        }

        // Try cache
        const cacheKey = `odoo_payments_cache_${sessionId}`;
        const cachedDataRaw = await AsyncStorage.getItem(cacheKey);
        if (cachedDataRaw) {
          try {
            const cachedData = JSON.parse(cachedDataRaw);
            if (cachedData.summaries && Array.isArray(cachedData.summaries)) {
              const cacheCheque = cachedData.summaries.reduce((sum: number, item: any) => {
                const nameLower = (item.paymentMethodName || '').toLowerCase();
                const typeLower = (item.paymentMethodType || '').toLowerCase();
                const isCheque = typeLower === 'cheque' || nameLower.includes('cheque') || nameLower.includes('check') || nameLower.includes('චෙක්');
                return isCheque ? sum + (item.totalAmount || 0) : sum;
              }, 0);
              if (cacheCheque > 0) {
                console.log('💾 Found POS cheque in cache:', cacheCheque);
                return cacheCheque;
              }
            }
          } catch (err) {
            console.warn('Error reading POS cheque cache:', err);
          }
        }

        // Fallback to local WatermelonDB
        let localCheque = 0;
        const orders = await database.collections.get('orders').query(
          Q.where('session_id', sessionId),
          Q.where('state', Q.oneOf(['paid', 'done', 'invoiced']))
        ).fetch();
        for (const ord of orders) {
          const pLines = await database.collections.get('payment_lines').query(
            Q.where('order_id', ord.id)
          ).fetch();
          for (const pl of pLines) {
            const raw = pl._raw as any;
            const name = (raw.payment_method_name || '').toLowerCase();
            const type = (raw.payment_method_type || '').toLowerCase();
            if (name.includes('cheque') || name.includes('check') || type === 'cheque' || name.includes('චෙක්')) {
              localCheque += (raw.amount || 0);
            }
          }
        }
        console.log('📱 Fetched local POS cheque:', localCheque);
        return localCheque;
      } catch (e) {
        console.error('❌ Error getting POS cheque total:', e);
        return 0;
      }
    };

    const getDirectPaymentTotals = async (sessionStartMs: number): Promise<{ cash: number; cheque: number }> => {
      try {
        let directPayments: Array<{ amount: number; journalName: string }> = [];

        const netInfo = await NetInfo.fetch();
        if (netInfo.isConnected) {
          try {
            directPayments = await DirectPaymentService.fetchSessionDirectPaymentDetails(sessionStartMs);
            console.log('🌐 Fetched direct payments from Odoo for closing balance:', directPayments.length);
          } catch (e) {
            console.warn('⚠️ Could not fetch direct payments online, checking cache/local:', e);
          }
        }

        if (!directPayments || directPayments.length === 0) {
          // Check cache first (matching PaymentsPreviewScreen cache logic)
          const cacheKey = `odoo_payments_cache_${sessionId}`;
          const cachedDataRaw = await AsyncStorage.getItem(cacheKey);
          if (cachedDataRaw) {
            try {
              const cachedData = JSON.parse(cachedDataRaw);
              if (cachedData.directSummaries && Array.isArray(cachedData.directSummaries)) {
                let cacheCash = 0;
                let cacheCheque = 0;
                for (const item of cachedData.directSummaries) {
                  const nameLower = (item.paymentMethodName || '').toLowerCase();
                  const typeLower = (item.paymentMethodType || '').toLowerCase();
                  const amt = Number(item.totalAmount) || 0;
                  if (typeLower === 'cash' || nameLower.includes('cash')) {
                    cacheCash += amt;
                  } else if (typeLower === 'cheque' || nameLower.includes('cheque') || nameLower.includes('check') || nameLower.includes('චෙක්')) {
                    cacheCheque += amt;
                  }
                }
                if (cacheCash > 0 || cacheCheque > 0) {
                  console.log('💾 Found direct payment cash & cheque in cache:', { cacheCash, cacheCheque });
                  return { cash: cacheCash, cheque: cacheCheque };
                }
              }
            } catch (err) {
              console.warn('Error parsing cached payments:', err);
            }
          }

          // Fallback to local WatermelonDB
          directPayments = await DirectPaymentService.fetchLocalDirectPaymentDetails(sessionStartMs);
          console.log('📱 Fetched local direct payments from WatermelonDB:', directPayments.length);
        }

        let cashTotal = 0;
        let chequeTotal = 0;
        for (const p of directPayments) {
          const jName = (p.journalName || '').toLowerCase();
          const amt = Number(p.amount) || 0;
          if (jName.includes('cash')) {
            cashTotal += amt;
          } else if (jName.includes('cheque') || jName.includes('check') || jName.includes('චෙක්')) {
            chequeTotal += amt;
          }
        }

        console.log('💵 Direct payment totals for closing balance:', { cashTotal, chequeTotal });
        return { cash: cashTotal, cheque: chequeTotal };
      } catch (err) {
        console.error('❌ Error getting direct payment totals:', err);
        return { cash: 0, cheque: 0 };
      }
    };

    const calculateFromCashStatements = async (
      serverAddress: string,
      session_id: string,
      startBalance: number,
      sessionStartMs: number,
      posCheque: number,
      directTotals: { cash: number; cheque: number }
    ) => {
      try {
        console.log('💰 Calculating from cash statement lines...');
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
          const expectedClosingBalance = startBalance + directTotals.cash;
          setPosCashBalance(startBalance.toFixed(2));
          setPosChequeBalance(posCheque.toFixed(2));
          setDirectPaymentCashBalance(directTotals.cash.toFixed(2));
          setDirectPaymentChequeBalance(directTotals.cheque.toFixed(2));
          setClosingBalance(expectedClosingBalance.toFixed(2));
          return;
        }

        const totalCashMovements = statementsData.result?.reduce((total: number, line: any) => {
          return total + (line.amount || 0);
        }, 0) || 0;

        const posCash = startBalance + totalCashMovements;
        const expectedClosingBalance = posCash + directTotals.cash;

        setPosCashBalance(posCash.toFixed(2));
        setPosChequeBalance(posCheque.toFixed(2));
        setDirectPaymentCashBalance(directTotals.cash.toFixed(2));
        setDirectPaymentChequeBalance(directTotals.cheque.toFixed(2));
        setClosingBalance(expectedClosingBalance.toFixed(2));
        console.log('💰 Calculated closing balance from statements + direct payments:', {
          startBalance,
          totalCashMovements,
          posCash,
          posCheque,
          directTotals,
          expectedClosingBalance,
          statementLinesCount: statementsData.result?.length || 0,
        });

      } catch (error) {
        console.error('❌ Error calculating from cash statements:', error);
        const expectedClosingBalance = startBalance + directTotals.cash;
        setPosCashBalance(startBalance.toFixed(2));
        setPosChequeBalance(posCheque.toFixed(2));
        setDirectPaymentCashBalance(directTotals.cash.toFixed(2));
        setDirectPaymentChequeBalance(directTotals.cheque.toFixed(2));
        setClosingBalance(expectedClosingBalance.toFixed(2));
      }
    };

    try {
      console.log('💰 Fetching closing balance from Odoo...');
      const sessionStartMs = await DirectPaymentService.getSessionStartTime(sessionId);
      const [posCheque, directTotals] = await Promise.all([
        getPosChequeTotal(),
        getDirectPaymentTotals(sessionStartMs),
      ]);

      const { serverAddress, session_id } = await getSessionInfo();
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
        if (endBalance && endBalance !== 0) {
          const totalClosing = endBalance + directTotals.cash;
          setPosCashBalance(endBalance.toFixed(2));
          setPosChequeBalance(posCheque.toFixed(2));
          setDirectPaymentCashBalance(directTotals.cash.toFixed(2));
          setDirectPaymentChequeBalance(directTotals.cheque.toFixed(2));
          setClosingBalance(totalClosing.toFixed(2));
          console.log('💰 Using pre-calculated end balance from Odoo + direct payments cash:', {
            posEndBalance: endBalance,
            posCheque,
            directTotals,
            totalClosing,
          });
        } else {
          await calculateFromCashStatements(serverAddress, session_id, startBalance, sessionStartMs, posCheque, directTotals);
        }
      } else {
        console.warn('⚠️ No session data returned from Odoo');
        setPosCashBalance('0.00');
        setPosChequeBalance(posCheque.toFixed(2));
        setDirectPaymentCashBalance(directTotals.cash.toFixed(2));
        setDirectPaymentChequeBalance(directTotals.cheque.toFixed(2));
        setClosingBalance(directTotals.cash.toFixed(2));
      }
    } catch (error) {
      console.error('❌ Error fetching closing balance from Odoo:', error);
      try {
        console.log('🔄 Falling back to local calculation...');
        const sessionStartMs = await DirectPaymentService.getSessionStartTime(sessionId);
        const [posCheque, directTotals] = await Promise.all([
          getPosChequeTotal(),
          getDirectPaymentTotals(sessionStartMs),
        ]);

        let localPosCash = 0;
        try {
          const orders = await database.collections.get('orders').query(
            Q.where('session_id', sessionId),
            Q.where('state', Q.oneOf(['paid', 'done', 'invoiced']))
          ).fetch();
          for (const ord of orders) {
            const pLines = await database.collections.get('payment_lines').query(
              Q.where('order_id', ord.id)
            ).fetch();
            for (const pl of pLines) {
              const raw = pl._raw as any;
              const name = (raw.payment_method_name || '').toLowerCase();
              const type = (raw.payment_method_type || '').toLowerCase();
              if (name.includes('cash') || type === 'cash') {
                localPosCash += (raw.amount || 0);
              }
            }
          }
        } catch (dbErr) {
          console.warn('Could not read local pos cash orders:', dbErr);
        }

        const totalFallback = localPosCash + directTotals.cash;
        setPosCashBalance(localPosCash.toFixed(2));
        setPosChequeBalance(posCheque.toFixed(2));
        setDirectPaymentCashBalance(directTotals.cash.toFixed(2));
        setDirectPaymentChequeBalance(directTotals.cheque.toFixed(2));
        setClosingBalance(totalFallback.toFixed(2));
        console.log('💰 Fallback closing balance set to:', totalFallback.toFixed(2));
      } catch (fallbackError) {
        console.error('❌ Fallback calculation also failed:', fallbackError);
        setPosCashBalance('0.00');
        setPosChequeBalance('0.00');
        setDirectPaymentCashBalance('0.00');
        setDirectPaymentChequeBalance('0.00');
        setClosingBalance('0.00');
      }
    } finally {
      setCalculatingClosingBalance(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (showCloseModal) {
      calculateClosingBalance();
    }
  }, [showCloseModal, calculateClosingBalance]);

  const handleScanPrinters = async () => {
    try {
      setScanningPrinters(true);
      console.log('🔍 Scanning for Bluetooth printers...');
      const devices = await bluetoothPrinterService.scanDevices();
      setAvailablePrinters(devices);
      console.log(`✅ Found ${devices.length} Bluetooth devices`);

      if (devices.length === 0) {
        Alert.alert('No Devices Found', 'Make sure Bluetooth is enabled and your printer is paired in device settings.');
      }
    } catch (error) {
      console.error('❌ Error scanning for printers:', error);
      Alert.alert('Scan Error', 'Failed to scan for Bluetooth devices. Please check permissions.');
    } finally {
      setScanningPrinters(false);
    }
  };

  const handleConnectPrinter = async (printer: { name: string; address: string }) => {
    try {
      setConnectingPrinter(true);
      console.log(`📱 Connecting to printer: ${printer.name} (${printer.address})`);

      const success = await bluetoothPrinterService.connectPrinter(printer);

      if (success) {
        setPrinterStatus({
          isConnected: true,
          printerName: printer.name,
          printerAddress: printer.address,
        });
        console.log(`✅ Connected to printer: ${printer.name}`);
        Alert.alert('Connected', `Successfully connected to ${printer.name}`);
      } else {
        Alert.alert('Connection Failed', 'Could not connect to the printer. Please try again.');
      }
    } catch (error) {
      console.error('❌ Error connecting to printer:', error);
      Alert.alert('Connection Error', 'Failed to connect to printer.');
    } finally {
      setConnectingPrinter(false);
    }
  };

  const handleDisconnectPrinter = async () => {
    try {
      console.log('🔌 Disconnecting printer...');
      await bluetoothPrinterService.disconnectPrinter();
      setPrinterStatus({ isConnected: false });
      console.log('✅ Printer disconnected');
      Alert.alert('Disconnected', 'Printer has been disconnected.');
    } catch (error) {
      console.error('❌ Error disconnecting printer:', error);
      Alert.alert('Error', 'Failed to disconnect printer.');
    }
  };

  const handleTestPrint = async () => {
    try {
      console.log('🖨️ Printing test receipt...');
      await bluetoothPrinterService.testPrint();
      console.log('✅ Test print completed');
      Alert.alert('Success', 'Test receipt printed successfully!');
    } catch (error) {
      console.error('❌ Error printing test receipt:', error);
      Alert.alert('Print Error', 'Failed to print test receipt. Please check printer connection.');
    }
  };

  useEffect(() => {
    const refreshPrinterStatus = async () => {
      if (showPrinterModal) {
        try {
          const status = await bluetoothPrinterService.getPrinterStatus();
          setPrinterStatus(status);
          console.log('🔄 Printer status refreshed:', status);
        } catch (error) {
          console.error('❌ Error refreshing printer status:', error);
        }
      }
    };

    refreshPrinterStatus();
  }, [showPrinterModal]);

  return (
    <SafeAreaView style={[styles.safeArea, {
      paddingTop: Platform.OS === 'android' ? insets.top : 0,
      paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom, 20) : 0,
    }]}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={[styles.headerLeft, { flex: 1, minWidth: 0 }]}>
            <TouchableOpacity
              style={[styles.closeSessionButton, isSmallScreen && styles.closeSessionButtonSmall]}
              onPress={() => setShowCloseModal(true)}
              activeOpacity={0.8}
            >
              <Text style={[styles.closeSessionButtonText, isSmallScreen && styles.closeSessionButtonTextSmall]}>
                🔒 Close
              </Text>
            </TouchableOpacity>

            <View style={styles.userInfoContainer}>
              <View style={styles.userInfoRow}>
                <Text style={[styles.cashierName, isSmallScreen && styles.cashierNameSmall]} numberOfLines={1}>
                  👋 Hi, <Text style={styles.cashierNameBold}>{username}</Text>
                </Text>

                {(refreshing || preloadingStatus) && (
                  <View style={styles.statusContainer}>
                    {refreshing && isOnline && (
                      <View style={[styles.syncingIndicator, isSmallScreen && styles.indicatorSmall]}>
                        <ActivityIndicator size="small" color="#fff" />
                        {!isSmallScreen && <Text style={styles.syncingText}>Syncing...</Text>}
                      </View>
                    )}
                    {preloadingStatus && isOnline && !refreshing && (
                      <View style={[styles.preloadingIndicator, isSmallScreen && styles.indicatorSmall]}>
                        <ActivityIndicator size="small" color="#fff" />
                        {!isSmallScreen && <Text style={styles.preloadingText}>{preloadingStatus}</Text>}
                      </View>
                    )}
                  </View>
                )}
              </View>

              {lastSyncTime && !refreshing && (
                <Text style={styles.lastSyncText} numberOfLines={1}>
                  🕐 Last sync: {new Date(lastSyncTime).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </Text>
              )}
            </View>
          </View>

          <View style={styles.headerRight}>


            {featureConfig.app_show_sales_target && (
              <TouchableOpacity
                style={[styles.orderSummaryButton, isSmallScreen && styles.orderSummaryButtonSmall]}
                onPress={() => setShowTargetsModal(true)}
                activeOpacity={0.8}
              >
                <Text style={[styles.orderSummaryText, isSmallScreen && styles.orderSummaryTextSmall]}>🎯</Text>
                {orderItems.length > 0 && (
                  <View style={[styles.badge, isSmallScreen && styles.badgeSmall]}>
                    <Text style={[styles.badgeText, isSmallScreen && styles.badgeTextSmall]}>{orderItems.length}</Text>
                  </View>
                )}
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.menuIcon, isSmallScreen && styles.menuIconSmall]}
              onPress={() => setShowActionModal(true)}
              activeOpacity={0.8}
            >
              <MenuIcon width={isSmallScreen ? 20 : 24} height={isSmallScreen ? 20 : 24} color="#7E4A75" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.titleContainer}>
          <Text style={[styles.title, isSmallScreen && styles.titleSmall]}>🛍️ Products</Text>
          <View style={styles.headerRightSection}>
            <TouchableOpacity
              style={[styles.searchIconButton, isSmallScreen && styles.searchIconButtonSmall]}
              onPress={() => {
                setShowSearchBar(!showSearchBar);
                if (showSearchBar) {
                  setSearchText('');
                }
              }}
              activeOpacity={0.7}
            >
              <SearchIcon
                width={isSmallScreen ? 18 : 20}
                height={isSmallScreen ? 18 : 20}
                color="#7E4A75"
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.printerIconButton, isSmallScreen && styles.printerIconButtonSmall]}
              onPress={() => setShowPrinterModal(true)}
              activeOpacity={0.7}
            >
              <PrintIcon
                width={isSmallScreen ? 18 : 20}
                height={isSmallScreen ? 18 : 20}
                color={printerStatus.isConnected ? '#4F9D69' : '#7E4A75'}
              />
              {printerStatus.isConnected && (
                <View style={styles.printerConnectedDot} />
              )}
            </TouchableOpacity>
            <View style={[styles.connectionIndicator, isSmallScreen && styles.connectionIndicatorSmall]}>
              <View style={[
                styles.connectionDot,
                { backgroundColor: isOnline ? '#4F9D69' : '#C0394A' }
              ]} />
              {!isSmallScreen && (
                <Text style={[styles.connectionText, { color: isOnline ? '#4F9D69' : '#C0394A' }]}>
                  {isOnline ? 'Online' : 'Offline'}
                </Text>
              )}
            </View>
          </View>
        </View>

        {showSearchBar && (
          <View style={[styles.searchBarContainer, isSmallScreen && styles.searchBarContainerSmall]}>
            <SearchIcon width={16} height={16} color="#6c757d" />
            <TextInput
              style={[styles.searchInput, isSmallScreen && styles.searchInputSmall]}
              placeholder="Search products by name or code..."
              placeholderTextColor="#adb5bd"
              value={searchText}
              onChangeText={setSearchText}
              autoFocus
            />
            {searchText.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchText('')}
                style={styles.clearButton}
                activeOpacity={0.7}
              >
                <Text style={styles.clearButtonText}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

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

        {loadingProducts ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#7E4A75" />
            <Text style={styles.loadingText}>Loading products...</Text>
          </View>
        ) : !products || products.length === 0 ? (
          <View style={styles.noProductsContainer}>
            <PackageIcon width={48} height={48} color="#D0C6CC" />
            <Text style={styles.noProductsText}>No products found</Text>
            <TouchableOpacity style={styles.retryButton} onPress={onRefresh}>
              <RefreshIcon width={20} height={20} color="#7E4A75" />
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={filteredProducts}
            keyExtractor={keyExtractor}
            numColumns={numColumns}
            key={`${numColumns}-${screenWidth}`}
            contentContainerStyle={{
              paddingBottom: 115,
              paddingHorizontal: 8,
              paddingTop: 8
            }}
            initialNumToRender={numColumns * 4}
            maxToRenderPerBatch={numColumns * 2}
            windowSize={10}
            getItemLayout={(data, index) => ({
              length: 190,
              offset: 190 * Math.floor(index / numColumns),
              index,
            })}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={['#7E4A75']}
              />
            }
            renderItem={renderProduct}
          />
        )}

        <Modal
          visible={showQuantityModal}
          transparent={true}
          animationType="none"
          onRequestClose={handleModalClose}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.quantityModalContent, { width: '90%', maxWidth: 400 }]}>
              <Text style={styles.modalTitle}>
                Select {availableLots.length > 0 ? 'Lot/Serial & ' : ''}Quantity
              </Text>
              <Text style={styles.productNameInModal}>{selectedProduct?.name}</Text>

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
                      <ChevronUpIcon width={24} height={24} color="#6B7280" /> :
                      <ChevronDownIcon width={24} height={24} color="#6B7280" />
                    }
                  </TouchableOpacity>

                  {showLotDropdown && (
                    <View style={styles.dropdownContent}>
                      <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled={true}>
                        {availableLots.map((lot, index) => {
                          const lotCartQty = currentItems
                            .filter(item => item.id === selectedProduct?.id && item.lot_id === lot.id)
                            .filter(item => (item.quantity || 0) > 0)
                            .reduce((sum, item) => sum + (item.quantity || 0), 0);
                          const remainingLotAvailable = Math.max(0, (lot.quantity || 0) - lotCartQty);

                          return (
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
                                {/* Stock count hidden as requested - Uncomment to re-enable
                                <Text style={[
                                  styles.lotQuantity,
                                  selectedLot?.id === lot.id && styles.selectedLotText,
                                ]}>
                                  Available: {remainingLotAvailable} {lotCartQty > 0 ? `(${lotCartQty} in cart)` : ''}
                                </Text>
                                */}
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
                                <CheckIcon width={20} height={20} color="#7E4A75" />
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  )}
                </View>
              )}

              <View style={{ width: '100%' }}>
                <Text style={[styles.lotSerialLabel, { marginTop: 0 }]}>Quantity:</Text>

                {/* Stock count hidden as requested - Uncomment to re-enable
                {selectedLot && (() => {
                  const lotCartQty = currentItems
                    .filter(item => item.id === selectedProduct?.id && item.lot_id === selectedLot.id)
                    .filter(item => (item.quantity || 0) > 0)
                    .reduce((sum, item) => sum + (item.quantity || 0), 0);
                  const remainingLotAvailable = Math.max(0, (selectedLot.quantity || 0) - lotCartQty);

                  return (
                    <Text style={styles.availableQtyInfo}>
                      Available in selected lot: {remainingLotAvailable} {lotCartQty > 0 ? `(${lotCartQty} already in cart)` : ''}
                    </Text>
                  );
                })()}
                {!selectedLot && availableLots.length === 0 && selectedProduct && (() => {
                  const productCartQty = currentItems
                    .filter(item => item.id === selectedProduct.id && !item.lot_id)
                    .filter(item => (item.quantity || 0) > 0)
                    .reduce((sum, item) => sum + (item.quantity || 0), 0);
                  const remainingProductAvailable = Math.max(0, (selectedProduct.qty_available || 0) - productCartQty);

                  return (
                    <Text style={styles.availableQtyInfo}>
                      Total available: {remainingProductAvailable} {productCartQty > 0 ? `(${productCartQty} already in cart)` : ''}
                    </Text>
                  );
                })()}
                */}

                <TextInput
                  style={[
                    styles.quantityInput,
                    quantityError ? styles.quantityInputError : null,
                  ]}
                  keyboardType="number-pad"
                  value={quantityInput}
                  onChangeText={handleQuantityInputChange}
                  placeholder="Enter quantity"
                  autoFocus={availableLots.length === 0}
                />

                {quantityError ? (
                  <Text style={styles.errorText}>{quantityError}</Text>
                ) : null}
              </View>

              <View style={styles.modalButtonRow}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelButton]}
                  onPress={handleModalClose}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.modalButton,
                    styles.confirmButton,
                    isConfirmDisabled && styles.disabledConfirmButton,
                  ]}
                  onPress={handleQuantityConfirm}
                  disabled={isConfirmDisabled}
                >
                  <Text style={[
                    styles.confirmButtonText,
                    isConfirmDisabled && styles.disabledConfirmButtonText,
                  ]}>
                    Confirm
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        <View style={styles.bottomNav}>
          <TouchableOpacity style={styles.reviewButton} onPress={handleReview}>
            <Text style={styles.buttonText}>Review</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.paymentButton,
              isProcessingPayment && styles.paymentButtonProcessing
            ]}
            onPress={handlePayment}
            disabled={isProcessingPayment}
          >
            {isProcessingPayment ? (
              <>
                <ActivityIndicator size="small" color="#fff" />
                <Text style={styles.buttonText}>Processing...</Text>
              </>
            ) : (
              <>
                <ShoppingCartIcon width={20} height={20} color="#fff" />
                <Text style={styles.buttonText}>Payment</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {showReviewModal && (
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
                  renderItem={renderReviewItem}
                  initialNumToRender={10}
                  maxToRenderPerBatch={10}
                  windowSize={5}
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
        )}

        <Modal
          visible={showCloseModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowCloseModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { maxHeight: '90%' }]}>
              <ScrollView
                style={{ width: '100%' }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
              <Text style={styles.modalTitle}>Closing Register</Text>
              {/* Compact Breakdown Summary Box */}
              <View style={styles.closingSummaryBox}>
                <View style={styles.closingSummaryHeader}>
                  <Text style={styles.closingSummaryHeaderText}>Session Payments Breakdown</Text>
                  {calculatingClosingBalance && (
                    <ActivityIndicator size="small" color="#4F9D69" style={{ marginLeft: 6 }} />
                  )}
                </View>

                {/* POS Orders */}
                <View style={styles.closingSection}>
                  <View style={styles.closingSectionHeader}>
                    <Text style={styles.closingSectionTitle}>🛒 POS Orders</Text>
                  </View>
                  <View style={styles.closingGrid}>
                    <View style={styles.closingColBox}>
                      <Text style={styles.closingColLabel}>💵 Cash</Text>
                      <Text 
                        style={styles.closingColValue}
                        numberOfLines={1}
                        adjustsFontSizeToFit={true}
                        minimumFontScale={0.7}
                      >
                        LKR {formatLKR(posCashBalance)}
                      </Text>
                    </View>
                    <View style={styles.closingGridDivider} />
                    <View style={styles.closingColBox}>
                      <Text style={styles.closingColLabel}>📑 Cheque</Text>
                      <Text 
                        style={styles.closingColValue}
                        numberOfLines={1}
                        adjustsFontSizeToFit={true}
                        minimumFontScale={0.7}
                      >
                        LKR {formatLKR(posChequeBalance)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Collections (Direct Payments) */}
                <View style={styles.closingSection}>
                  <View style={styles.closingSectionHeader}>
                    <Text style={styles.closingSectionTitle}>📥 Collections (Direct Payments)</Text>
                  </View>
                  <View style={styles.closingGrid}>
                    <View style={styles.closingColBox}>
                      <Text style={styles.closingColLabel}>💵 Cash</Text>
                      <Text 
                        style={styles.closingColValue}
                        numberOfLines={1}
                        adjustsFontSizeToFit={true}
                        minimumFontScale={0.7}
                      >
                        LKR {formatLKR(directPaymentCashBalance)}
                      </Text>
                    </View>
                    <View style={styles.closingGridDivider} />
                    <View style={styles.closingColBox}>
                      <Text style={styles.closingColLabel}>📑 Cheque</Text>
                      <Text 
                        style={styles.closingColValue}
                        numberOfLines={1}
                        adjustsFontSizeToFit={true}
                        minimumFontScale={0.7}
                      >
                        LKR {formatLKR(directPaymentChequeBalance)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Total Cash to Handover */}
                <View style={styles.closingTotalSection}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.closingTotalLabel}>Total Cash to Handover:</Text>
                    <Text style={styles.closingTotalSubLabel}>(POS Cash + Collection Cash)</Text>
                  </View>
                  {calculatingClosingBalance ? (
                    <ActivityIndicator size="small" color="#166534" />
                  ) : (
                    <Text 
                      style={styles.closingTotalValue}
                      numberOfLines={1}
                      adjustsFontSizeToFit={true}
                      minimumFontScale={0.7}
                    >
                      LKR {formatLKR(closingBalance)}
                    </Text>
                  )}
                </View>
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

              {cashCount && !isNaN(parseFloat(cashCount)) && (
                <View style={[
                  styles.differenceContainer,
                  !calculatingClosingBalance && parseFloat(cashCount) < parseFloat(closingBalance) && {
                    backgroundColor: '#fee2e2',
                    borderColor: '#f87171',
                    borderWidth: 1,
                  }
                ]}>
                  {calculatingClosingBalance ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <ActivityIndicator size="small" color="#64748b" style={{ marginRight: 6 }} />
                      <Text style={[styles.differenceLabel, { color: '#64748b' }]}>
                        Calculating expected balance...
                      </Text>
                    </View>
                  ) : (
                    <>
                      <Text 
                        style={[
                          styles.differenceLabel,
                          parseFloat(cashCount) < parseFloat(closingBalance) && {
                            color: '#b91c1c',
                            fontWeight: '700',
                          }
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit={true}
                        minimumFontScale={0.75}
                      >
                        Difference: LKR {formatLKR(parseFloat(cashCount) - parseFloat(closingBalance))}
                        {parseFloat(cashCount) < parseFloat(closingBalance) ? ' (Shortage - Not Allowed)' : ''}
                      </Text>
                      {parseFloat(cashCount) < parseFloat(closingBalance) && (
                        <Text style={{ fontSize: 11, color: '#dc2626', textAlign: 'center', marginTop: 2 }}>
                          ⚠️ Counted cash cannot be less than expected closing balance.
                        </Text>
                      )}
                    </>
                  )}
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

              {/* <TouchableOpacity
                style={[styles.reportButton, { marginBottom: 12 }]}
                onPress={handleDownloadReport}
                disabled={downloadingReport || closing}
              >
                <Text style={styles.reportButtonText}>
                  {downloadingReport ? 'Generating PDF...' : 'Download Stock Report (PDF)'}
                </Text>
              </TouchableOpacity> */}

              {/* Stock report buttons hidden as requested - Uncomment to re-enable
              {featureConfig.app_show_basic_stock_report && (
                <TouchableOpacity
                  style={[styles.reportButton, { backgroundColor: '#2196f3', marginBottom: 12 }]}
                  onPress={handleBluetoothStockReport}
                  disabled={downloadingReport || closing}
                >
                  <Text style={styles.reportButtonText}>
                    {downloadingReport ? 'Printing...' : `Print Stock Report (Bluetooth) (Print Count: ${basicPrintCount}/5)`}
                  </Text>
                </TouchableOpacity>
              )}

              {featureConfig.app_show_advanced_stock_report && (
                <TouchableOpacity
                  style={[styles.reportButton, { backgroundColor: '#9C27B0', marginBottom: 12 }]}
                  onPress={handleAdvancedBluetoothStockReport}
                  disabled={downloadingReport || closing}
                >
                  <Text style={styles.reportButtonText}>
                    {downloadingReport ? 'Printing...' : `Print Advanced Report (Bluetooth) (Print Count: ${advancedPrintCount}/5)`}
                  </Text>
                </TouchableOpacity>
              )}
              */}

              <View style={styles.modalButtonRow}>
                <TouchableOpacity
                  style={[
                    styles.closeButton,
                    { flex: 1, marginRight: 8 },
                    (closing || calculatingClosingBalance || isNaN(parseFloat(cashCount)) || parseFloat(cashCount) < parseFloat(closingBalance)) && styles.disabledButton,
                  ]}
                  onPress={handleCloseRegister}
                  disabled={closing || calculatingClosingBalance || isNaN(parseFloat(cashCount)) || parseFloat(cashCount) < parseFloat(closingBalance)}
                >
                  {calculatingClosingBalance ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                      <Text style={styles.closeButtonText}>Calculating...</Text>
                    </View>
                  ) : (
                    <Text style={styles.closeButtonText}>{closing ? 'Closing...' : 'Close Register'}</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.cancelButton, { flex: 1 }]}
                  onPress={() => setShowCloseModal(false)}
                  disabled={closing}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
              </View>
              </ScrollView>
            </View>
          </View>
        </Modal>

        <Modal
          visible={showActionModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowActionModal(false)}
        >
          <View style={styles.actionModalOverlay}>
            <TouchableOpacity 
              style={styles.actionModalBackdrop}
              activeOpacity={1}
              onPress={() => setShowActionModal(false)}
            />
            <View style={[styles.actionSheetContainer, { height: Math.round(screenData.height * 0.80), paddingBottom: Math.max(insets.bottom, 16) }]}>
              {/* Drag Handle */}
              <View style={styles.actionSheetHandle} />

              {/* Header */}
              <View style={styles.actionSheetHeader}>
                <View style={styles.actionSheetTitleBox}>
                  <View style={styles.actionSheetIconBadge}>
                    <Text style={{ fontSize: 18 }}>⚡</Text>
                  </View>
                  <View style={{ marginLeft: 12, flex: 1, minWidth: 0 }}>
                    <Text style={styles.actionSheetTitle} numberOfLines={1}>POS Operations Menu</Text>
                    <Text style={styles.actionSheetSubtitle} numberOfLines={1}>
                      {register?.name || 'POS Register'} • Session #{sessionId}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.actionSheetCloseBtn}
                  onPress={() => setShowActionModal(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.actionSheetCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              {/* Pending Not Visit Banner if any */}
              {pendingNotVisitCount > 0 && (
                <View style={[
                  styles.pendingBanner,
                  { backgroundColor: isOnline ? '#FFFBEB' : '#FEF2F2', borderColor: isOnline ? '#FDE68A' : '#FECACA' }
                ]}>
                  <Text style={{ fontSize: 16, marginRight: 8 }}>📋</Text>
                  <Text style={[styles.pendingBannerText, { color: isOnline ? '#92400E' : '#991B1B' }]}>
                    {pendingNotVisitCount} pending customer not visit reason{pendingNotVisitCount !== 1 ? 's' : ''}
                    {isOnline ? ' (syncing in background)' : ' (waiting for connection)'}
                  </Text>
                </View>
              )}

              {/* Grid of Action Cards */}
              <ScrollView 
                style={styles.actionSheetScroll}
                contentContainerStyle={styles.actionGridContainer}
                showsVerticalScrollIndicator={false}
              >
                {featureConfig.app_show_payments_preview && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      navigation.navigate('PaymentsPreview', { sessionId });
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#EEF2FF' }]}>
                      <Text style={{ fontSize: 22 }}>💳</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Payments Preview</Text>
                    <Text style={styles.actionCardSubtitle}>Cash summary & totals</Text>
                  </TouchableOpacity>
                )}

                {featureConfig.app_show_orders_list && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      navigation.navigate('OrderList', { register, sessionId });
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#F5F3FF' }]}>
                      <Text style={{ fontSize: 22 }}>🛍️</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Orders List</Text>
                    <Text style={styles.actionCardSubtitle}>Past & synced bills</Text>
                  </TouchableOpacity>
                )}

                {featureConfig.app_show_direct_payment && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      navigation.navigate('PaymentValidation');
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#ECFDF5' }]}>
                      <Text style={{ fontSize: 22 }}>⚡</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Direct Payment</Text>
                    <Text style={styles.actionCardSubtitle}>Instant collections</Text>
                  </TouchableOpacity>
                )}

                {featureConfig.app_show_payment_history && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      navigation.navigate('PaymentList');
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#FFFBEB' }]}>
                      <Text style={{ fontSize: 22 }}>📜</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Payment History</Text>
                    <Text style={styles.actionCardSubtitle}>All receipts & entries</Text>
                  </TouchableOpacity>
                )}

                {featureConfig.app_show_customer_not_visit && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={async () => {
                      setShowActionModal(false);
                      await loadCustomersForModal();
                      setShowCustomerNotVisitModal(true);
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#FFF1F2' }]}>
                      <Text style={{ fontSize: 22 }}>📍</Text>
                      {pendingNotVisitCount > 0 && (
                        <View style={styles.actionCardBadge}>
                          <Text style={styles.actionCardBadgeText}>{pendingNotVisitCount}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.actionCardTitle}>Customer Not Visit</Text>
                    <Text style={styles.actionCardSubtitle}>Record shop skip reason</Text>
                  </TouchableOpacity>
                )}

                {featureConfig.app_show_customer_outstanding && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      setShowCustomerOutstandingModal(true);
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#F0F9FF' }]}>
                      <Text style={{ fontSize: 22 }}>💰</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Outstanding Dues</Text>
                    <Text style={styles.actionCardSubtitle}>Credit & balances</Text>
                  </TouchableOpacity>
                )}

                {featureConfig.app_show_cheque_payments && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      navigation.navigate('ChequePayments');
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#F0FDFA' }]}>
                      <Text style={{ fontSize: 22 }}>🧾</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Cheque Register</Text>
                    <Text style={styles.actionCardSubtitle}>Verified cheques list</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.actionCard}
                  activeOpacity={0.7}
                  onPress={handleClearCache}
                >
                  <View style={[styles.actionCardIconBox, { backgroundColor: '#FEF2F2' }]}>
                    <Text style={{ fontSize: 22 }}>🧹</Text>
                  </View>
                  <Text style={styles.actionCardTitle}>Clear Cache</Text>
                  <Text style={styles.actionCardSubtitle}>Reset cart & temp cache</Text>
                </TouchableOpacity>

                {/* Update Customer action card disabled as requested - Uncomment to re-enable
                {featureConfig.app_show_update_customer && (
                  <TouchableOpacity
                    style={styles.actionCard}
                    activeOpacity={0.7}
                    onPress={() => {
                      setShowActionModal(false);
                      setShowCustomerListModalForUpdate(true);
                    }}
                  >
                    <View style={[styles.actionCardIconBox, { backgroundColor: '#FAF5FF' }]}>
                      <Text style={{ fontSize: 22 }}>👤</Text>
                    </View>
                    <Text style={styles.actionCardTitle}>Update Customer</Text>
                    <Text style={styles.actionCardSubtitle}>Edit shop info & route</Text>
                  </TouchableOpacity>
                )}
                */}
              </ScrollView>

              {/* Sync Footer Banner */}
              <View style={styles.actionSyncFooter}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={[styles.syncStatusDot, { backgroundColor: isOnline ? '#10B981' : '#EF4444' }]} />
                    <Text style={styles.syncStatusLabel}>
                      {isOnline ? 'Connected to Odoo' : 'Offline Mode'}
                    </Text>
                  </View>
                  <Text style={styles.syncStatusSub}>
                    {lastSyncTime ? `Last synced: ${lastSyncTime}` : 'Tap to refresh products & orders'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[
                    styles.actionSyncButton,
                    (!isOnline || isSyncing) && styles.actionSyncButtonDisabled
                  ]}
                  activeOpacity={0.8}
                  disabled={!isOnline || isSyncing}
                  onPress={() => {
                    setShowActionModal(false);
                    syncWithServer();
                  }}
                >
                  {isSyncing ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Text style={styles.actionSyncButtonIcon}>🔄</Text>
                      <Text style={styles.actionSyncButtonText}>Sync Now</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        <Modal
          visible={showTargetsModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowTargetsModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.reviewModalContent}>
              <Text style={styles.modalTitle}>Sales Targets & Achievement</Text>

              {loadingTargets ? (
                <View style={styles.loadingTargetsContainer}>
                  <ActivityIndicator size="large" color="#7E4A75" />
                  <Text style={styles.loadingTargetsText}>Loading targets...</Text>
                </View>
              ) : targetsError ? (
                <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                  <Text style={{ color: '#C0394A', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                    {targetsError}
                  </Text>
                  {targetsError && (
                    <View style={{ backgroundColor: '#e7f3ff', padding: 12, borderRadius: 14, marginBottom: 16 }}>
                      <Text style={{ color: '#0066cc', fontSize: 12, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                        📋 Comprehensive Targets Setup Required
                      </Text>
                      <Text style={{ color: '#0066cc', fontSize: 11, textAlign: 'center', lineHeight: 16 }}>
                        Install 'pos_sales_value_target' addon in Odoo:{'\n'}
                        • Go to Apps → Search → Install{'\n'}
                        • Create targets: Sales → Configuration → Sales Targets{'\n'}
                        • Set up: Sales Value (💰), Bill Count (📋), SKU Value (📦){'\n'}
                        • Assign targets to users and confirm them{'\n'}
                        • Restart this app to sync targets
                      </Text>
                      <TouchableOpacity
                        style={{
                          backgroundColor: '#0066cc',
                          padding: 8,
                          borderRadius: 16,
                          marginTop: 8,
                          alignSelf: 'center'
                        }}
                        onPress={() => {
                          console.log('📋 Checking addon installation status...');
                          const fetchComprehensiveTargetData = async () => {
                            const salesTargetService = SalesTargetService.getInstance();
                            try {
                              await salesTargetService.syncTargetData();
                              const comprehensiveData = await salesTargetService.fetchComprehensiveAchievement();
                              setComprehensiveAchievement(comprehensiveData);
                              setTargetsError(null);
                            } catch (error) {
                              console.log('Still having issues:', error);
                            }
                          };
                          fetchComprehensiveTargetData();
                        }}
                      >
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: 'bold' }}>
                          🔄 Retry Sync
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  {comprehensiveAchievement && (
                    <Text style={{ color: '#6B7280', fontSize: 12 }}>
                      {targetsError.includes('addon not found') ? 'Showing demo data' : 'Showing cached data'}
                    </Text>
                  )}
                </View>
              ) : null}

              {comprehensiveAchievement && (
                <>
                  <View style={styles.targetTabs}>
                    <TouchableOpacity
                      style={[styles.targetTab, selectedTargetTab === 'sales' && styles.activeTargetTab]}
                      onPress={() => setSelectedTargetTab('sales')}
                    >
                      <Text style={[styles.targetTabText, selectedTargetTab === 'sales' && styles.activeTargetTabText]}>
                        Sales Value
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.targetTab, selectedTargetTab === 'bills' && styles.activeTargetTab]}
                      onPress={() => setSelectedTargetTab('bills')}
                    >
                      <Text style={[styles.targetTabText, selectedTargetTab === 'bills' && styles.activeTargetTabText]}>
                        Bill Count
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.targetTab, selectedTargetTab === 'sku' && styles.activeTargetTab]}
                      onPress={() => setSelectedTargetTab('sku')}
                    >
                      <Text style={[styles.targetTabText, selectedTargetTab === 'sku' && styles.activeTargetTabText]}>
                        SKU Value
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {selectedTargetTab === 'sales' && (
                    <ScrollView style={styles.targetContent}>
                      {comprehensiveAchievement.sales_daily_target === 0 && comprehensiveAchievement.sales_monthly_target === 0 ? (
                        <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                          <Text style={{ color: '#C0394A', fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 }}>
                            No Sales Value Targets Set
                          </Text>
                          <Text style={{ color: '#6c757d', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                            No sales value targets have been assigned to your user account.
                          </Text>
                          <View style={{ backgroundColor: '#fff3cd', padding: 12, borderRadius: 14, marginBottom: 16 }}>
                            <Text style={{ color: '#856404', fontSize: 12, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                              � Your Current Sales Value:
                            </Text>
                            <Text style={{ color: '#856404', fontSize: 12, textAlign: 'center' }}>
                              Today: LKR {comprehensiveAchievement.sales_daily_achievement.toFixed(2)}{'\n'}
                              This Month: LKR {comprehensiveAchievement.sales_monthly_achievement.toFixed(2)}
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <>
                          {comprehensiveAchievement.sales_daily_target > 0 && (
                            <View style={{ marginBottom: 24 }}>
                              <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily Sales Value Target</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <View style={{ flex: 1, height: 10, backgroundColor: '#E3DCE1', borderRadius: 16, marginRight: 8 }}>
                                  <View
                                    style={{
                                      width: `${Math.min(comprehensiveAchievement.sales_achievement_percentage_daily, 100)}%`,
                                      height: 10,
                                      backgroundColor: comprehensiveAchievement.sales_achievement_percentage_daily >= 100 ? '#4F9D69' : '#7E4A75',
                                      borderRadius: 5
                                    }}
                                  />
                                </View>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                  {comprehensiveAchievement.sales_achievement_percentage_daily.toFixed(1)}%
                                </Text>
                              </View>
                              <Text style={{ fontSize: 14, color: '#6B7280', marginBottom: 4 }}>
                                Achieved: LKR {comprehensiveAchievement.sales_daily_achievement.toFixed(2)} / LKR {comprehensiveAchievement.sales_daily_target.toFixed(2)}
                              </Text>
                              <Text style={{ fontSize: 12, color: comprehensiveAchievement.sales_achievement_percentage_daily >= 100 ? '#4F9D69' : '#6c757d' }}>
                                {comprehensiveAchievement.sales_achievement_percentage_daily >= 100
                                  ? 'Daily target achieved!'
                                  : `LKR ${(comprehensiveAchievement.sales_daily_target - comprehensiveAchievement.sales_daily_achievement).toFixed(2)} remaining`}
                              </Text>
                            </View>
                          )}

                          {comprehensiveAchievement.sales_monthly_target > 0 && (
                            <View style={{ marginBottom: 24 }}>
                              <Text style={styles.monthlyTargetTitle}>Monthly Sales Value Target</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <View style={{ flex: 1, height: 10, backgroundColor: '#E3DCE1', borderRadius: 16, marginRight: 8 }}>
                                  <View
                                    style={{
                                      width: `${Math.min(comprehensiveAchievement.sales_achievement_percentage_monthly, 100)}%`,
                                      height: 10,
                                      backgroundColor: comprehensiveAchievement.sales_achievement_percentage_monthly >= 100 ? '#4F9D69' : '#7E4A75',
                                      borderRadius: 5
                                    }}
                                  />
                                </View>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                  {comprehensiveAchievement.sales_achievement_percentage_monthly.toFixed(1)}%
                                </Text>
                              </View>
                              <Text style={{ fontSize: 14, color: '#6B7280', marginBottom: 4 }}>
                                Achieved: LKR {comprehensiveAchievement.sales_monthly_achievement.toFixed(2)} / LKR {comprehensiveAchievement.sales_monthly_target.toFixed(2)}
                              </Text>
                              <Text style={{ fontSize: 12, color: comprehensiveAchievement.sales_achievement_percentage_monthly >= 100 ? '#4F9D69' : '#6c757d' }}>
                                {comprehensiveAchievement.sales_achievement_percentage_monthly >= 100
                                  ? 'Monthly target achieved!'
                                  : `LKR ${(comprehensiveAchievement.sales_monthly_target - comprehensiveAchievement.sales_monthly_achievement).toFixed(2)} remaining`}
                              </Text>
                            </View>
                          )}
                        </>
                      )}
                    </ScrollView>
                  )}

                  {selectedTargetTab === 'bills' && (
                    <ScrollView style={styles.targetContent}>
                      {comprehensiveAchievement.bill_daily_target === 0 && comprehensiveAchievement.bill_monthly_target === 0 ? (
                        <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                          <Text style={{ color: '#C0394A', fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 }}>
                            No Bill Count Targets Set
                          </Text>
                          <Text style={{ color: '#6c757d', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                            No bill count targets have been assigned to your user account.
                          </Text>
                          <View style={{ backgroundColor: '#fff3cd', padding: 12, borderRadius: 14, marginBottom: 16 }}>
                            <Text style={{ color: '#856404', fontSize: 12, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                              Your Current Bills:
                            </Text>
                            <Text style={{ color: '#856404', fontSize: 12, textAlign: 'center' }}>
                              Today: {comprehensiveAchievement.bill_daily_achievement} bills{'\n'}
                              This Month: {comprehensiveAchievement.bill_monthly_achievement} bills
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <>
                          {comprehensiveAchievement.bill_daily_target > 0 && (
                            <View style={{ marginBottom: 24 }}>
                              <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily Bill Count Target</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <View style={{ flex: 1, height: 10, backgroundColor: '#E3DCE1', borderRadius: 16, marginRight: 8 }}>
                                  <View
                                    style={{
                                      width: `${Math.min(comprehensiveAchievement.bill_achievement_percentage_daily, 100)}%`,
                                      height: 10,
                                      backgroundColor: comprehensiveAchievement.bill_achievement_percentage_daily >= 100 ? '#4F9D69' : '#7E4A75',
                                      borderRadius: 5
                                    }}
                                  />
                                </View>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                  {comprehensiveAchievement.bill_achievement_percentage_daily.toFixed(1)}%
                                </Text>
                              </View>
                              <Text style={{ fontSize: 14, color: '#6B7280', marginBottom: 4 }}>
                                Achieved: {comprehensiveAchievement.bill_daily_achievement} / {comprehensiveAchievement.bill_daily_target} bills
                              </Text>
                              <Text style={{ fontSize: 12, color: comprehensiveAchievement.bill_achievement_percentage_daily >= 100 ? '#4F9D69' : '#6c757d' }}>
                                {comprehensiveAchievement.bill_achievement_percentage_daily >= 100
                                  ? 'Daily target achieved!'
                                  : `${(comprehensiveAchievement.bill_daily_target - comprehensiveAchievement.bill_daily_achievement)} bills remaining`}
                              </Text>
                            </View>
                          )}

                          {comprehensiveAchievement.bill_monthly_target > 0 && (
                            <View style={{ marginBottom: 24 }}>
                              <Text style={styles.monthlyTargetTitle}>Monthly Bill Count Target</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <View style={{ flex: 1, height: 10, backgroundColor: '#E3DCE1', borderRadius: 16, marginRight: 8 }}>
                                  <View
                                    style={{
                                      width: `${Math.min(comprehensiveAchievement.bill_achievement_percentage_monthly, 100)}%`,
                                      height: 10,
                                      backgroundColor: comprehensiveAchievement.bill_achievement_percentage_monthly >= 100 ? '#4F9D69' : '#7E4A75',
                                      borderRadius: 5
                                    }}
                                  />
                                </View>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                  {comprehensiveAchievement.bill_achievement_percentage_monthly.toFixed(1)}%
                                </Text>
                              </View>
                              <Text style={{ fontSize: 14, color: '#6B7280', marginBottom: 4 }}>
                                Achieved: {comprehensiveAchievement.bill_monthly_achievement} / {comprehensiveAchievement.bill_monthly_target} bills
                              </Text>
                              <Text style={{ fontSize: 12, color: comprehensiveAchievement.bill_achievement_percentage_monthly >= 100 ? '#4F9D69' : '#6c757d' }}>
                                {comprehensiveAchievement.bill_achievement_percentage_monthly >= 100
                                  ? 'Monthly target achieved!'
                                  : `${(comprehensiveAchievement.bill_monthly_target - comprehensiveAchievement.bill_monthly_achievement)} bills remaining`}
                              </Text>
                            </View>
                          )}
                        </>
                      )}
                    </ScrollView>
                  )}

                  {selectedTargetTab === 'sku' && (
                    <ScrollView style={styles.targetContent}>
                      {comprehensiveAchievement.sku_daily_target === 0 && comprehensiveAchievement.sku_monthly_target === 0 ? (
                        <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                          <Text style={{ color: '#C0394A', fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 }}>
                            No SKU Value Targets Set
                          </Text>
                          <Text style={{ color: '#6c757d', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                            No SKU value targets have been assigned to your user account.
                          </Text>
                          <View style={{ backgroundColor: '#fff3cd', padding: 12, borderRadius: 14, marginBottom: 16 }}>
                            <Text style={{ color: '#856404', fontSize: 12, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                              Your Current SKU Performance:
                            </Text>
                            <Text style={{ color: '#856404', fontSize: 12, textAlign: 'center' }}>
                              Today: {comprehensiveAchievement.sku_daily_achievement.toFixed(1)} SKU{'\n'}
                              This Month: {comprehensiveAchievement.sku_monthly_achievement.toFixed(1)} SKU
                            </Text>
                            <Text style={{ color: '#856404', fontSize: 10, textAlign: 'center', marginTop: 4, fontStyle: 'italic' }}>
                              (Average unique products per order)
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <>
                          {comprehensiveAchievement.sku_daily_target > 0 && (
                            <View style={{ marginBottom: 24 }}>
                              <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily SKU Target</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <View style={{ flex: 1, height: 10, backgroundColor: '#E3DCE1', borderRadius: 16, marginRight: 8 }}>
                                  <View
                                    style={{
                                      width: `${Math.min(comprehensiveAchievement.sku_achievement_percentage_daily, 100)}%`,
                                      height: 10,
                                      backgroundColor: comprehensiveAchievement.sku_achievement_percentage_daily >= 100 ? '#4F9D69' : '#8b5cf6',
                                      borderRadius: 5
                                    }}
                                  />
                                </View>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                  {comprehensiveAchievement.sku_achievement_percentage_daily.toFixed(1)}%
                                </Text>
                              </View>
                              <Text style={{ fontSize: 14, color: '#6B7280', marginBottom: 4 }}>
                                Average SKU per Order: {comprehensiveAchievement.sku_daily_achievement.toFixed(1)} / {comprehensiveAchievement.sku_daily_target.toFixed(1)}
                              </Text>
                              <Text style={{ fontSize: 12, color: comprehensiveAchievement.sku_achievement_percentage_daily >= 100 ? '#4F9D69' : '#6c757d' }}>
                                {comprehensiveAchievement.sku_achievement_percentage_daily >= 100
                                  ? 'Daily target achieved!'
                                  : `${(comprehensiveAchievement.sku_daily_target - comprehensiveAchievement.sku_daily_achievement).toFixed(1)} more SKU per order needed`}
                              </Text>
                            </View>
                          )}

                          {comprehensiveAchievement.sku_monthly_target > 0 && (
                            <View style={{ marginBottom: 24 }}>
                              <Text style={styles.monthlyTargetTitle}>Monthly SKU Target</Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <View style={{ flex: 1, height: 10, backgroundColor: '#E3DCE1', borderRadius: 16, marginRight: 8 }}>
                                  <View
                                    style={{
                                      width: `${Math.min(comprehensiveAchievement.sku_achievement_percentage_monthly, 100)}%`,
                                      height: 10,
                                      backgroundColor: comprehensiveAchievement.sku_achievement_percentage_monthly >= 100 ? '#4F9D69' : '#8b5cf6',
                                      borderRadius: 5
                                    }}
                                  />
                                </View>
                                <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                  {comprehensiveAchievement.sku_achievement_percentage_monthly.toFixed(1)}%
                                </Text>
                              </View>
                              <Text style={{ fontSize: 14, color: '#6B7280', marginBottom: 4 }}>
                                Average SKU per Order: {comprehensiveAchievement.sku_monthly_achievement.toFixed(1)} / {comprehensiveAchievement.sku_monthly_target.toFixed(1)}
                              </Text>
                              <Text style={{ fontSize: 12, color: comprehensiveAchievement.sku_achievement_percentage_monthly >= 100 ? '#4F9D69' : '#6c757d' }}>
                                {comprehensiveAchievement.sku_achievement_percentage_monthly >= 100
                                  ? 'Monthly target achieved!'
                                  : `${(comprehensiveAchievement.sku_monthly_target - comprehensiveAchievement.sku_monthly_achievement).toFixed(1)} more SKU per order needed`}
                              </Text>
                            </View>
                          )}
                        </>
                      )}
                    </ScrollView>
                  )}

                  <View style={{ backgroundColor: '#FAF9FB', padding: 12, borderRadius: 14, marginBottom: 16 }}>
                    <Text style={{ fontSize: 12, color: '#6c757d', textAlign: 'center' }}>
                      Last updated: {new Date().toLocaleString()}
                    </Text>
                  </View>
                </>
              )}

              {!comprehensiveAchievement && !loadingTargets && !targetsError && (
                <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                  <Text style={{ color: '#6c757d', fontSize: 14 }}>No target data available</Text>
                  <Text style={{ color: '#6c757d', fontSize: 12, marginTop: 4 }}>
                    Contact your manager to set up comprehensive targets
                  </Text>
                </View>
              )}

              <TouchableOpacity style={styles.closeButton} onPress={() => setShowTargetsModal(false)}>
                <Text style={styles.closeButtonText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <CustomerNotVisitModal
          visible={showCustomerNotVisitModal}
          onClose={() => {
            setShowCustomerNotVisitModal(false);
            updatePendingCount();
          }}
          customers={customers}
        />

        <CustomerListModal
          visible={showCustomerListModalForUpdate}
          isUpdateMode={true}
          onClose={() => setShowCustomerListModalForUpdate(false)}
          onSelectCustomer={() => {
            setShowCustomerListModalForUpdate(false);
          }}
        />

        <CustomerOutstandingModal
          visible={showCustomerOutstandingModal}
          onClose={() => setShowCustomerOutstandingModal(false)}
        />

        {autoSyncToast && (
          <View style={styles.toastContainer}>
            <View style={styles.toastContent}>
              <ActivityIndicator size="small" color="#fff" style={styles.toastIcon} />
              <Text style={styles.toastText}>{autoSyncToast}</Text>
            </View>
          </View>
        )}

        {showPrinterModal && (
          <View style={styles.printerModalOverlay}>
            <View style={styles.printerModal}>
              <View style={styles.printerModalHeader}>
                <Text style={styles.printerModalTitle}>Bluetooth Printer Settings</Text>
                <TouchableOpacity onPress={() => setShowPrinterModal(false)}>
                  <Text style={styles.closeModalButton}>✕</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.printerStatusSection}>
                <Text style={styles.printerSectionTitle}>Current Status</Text>
                {printerStatus.isConnected ? (
                  <View style={styles.connectedPrinterInfo}>
                    <Text style={styles.connectedPrinterText}>✅ Connected to:</Text>
                    <Text style={styles.printerNameText}>{printerStatus.printerName}</Text>
                    <View style={styles.printerActions}>
                      <TouchableOpacity
                        style={styles.testPrintButton}
                        onPress={handleTestPrint}
                      >
                        <Text style={styles.testPrintButtonText}>Test Print</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.disconnectButton}
                        onPress={handleDisconnectPrinter}
                      >
                        <Text style={styles.disconnectButtonText}>Disconnect</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.notConnectedText}>❌ No printer connected</Text>
                )}
              </View>

              <View style={styles.availablePrintersSection}>
                <View style={styles.printerSectionHeader}>
                  <Text style={styles.printerSectionTitle}>Available Devices</Text>
                  <TouchableOpacity
                    style={styles.scanButton}
                    onPress={handleScanPrinters}
                    disabled={scanningPrinters}
                  >
                    <Text style={styles.scanButtonText}>
                      {scanningPrinters ? '🔄 Scanning...' : '🔍 Scan'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.printerList}>
                  {availablePrinters.length === 0 ? (
                    <Text style={styles.noPrintersText}>
                      No printers found. Tap "Scan" to search for Bluetooth devices.
                    </Text>
                  ) : (
                    availablePrinters.map((printer) => (
                      <TouchableOpacity
                        key={printer.address}
                        style={styles.printerItem}
                        onPress={() => handleConnectPrinter(printer)}
                        disabled={connectingPrinter}
                      >
                        <View>
                          <Text style={styles.printerItemName}>{printer.name}</Text>
                          <Text style={styles.printerItemAddress}>{printer.address}</Text>
                        </View>
                        {connectingPrinter ? (
                          <ActivityIndicator size="small" color="#7E4A75" />
                        ) : (
                          <Text style={styles.connectText}>Connect →</Text>
                        )}
                      </TouchableOpacity>
                    ))
                  )}
                </ScrollView>
              </View>
            </View>
          </View>
        )}

      </View>
    </SafeAreaView>
  );
};

const getColorFromNumber = (colorNumber: number): string => {
  const colors: { [key: number]: string } = {
    1: '4D4D4D',
    2: '875A7B',
    3: '8F8F8F',
    4: '7C7BAD',
    5: '3388BB',
    6: '4D8E4D',
    7: 'B22222',
    8: 'FF8C00',
    9: '009EFB',
    10: 'C77BAD',
    11: '668B8B',
  };
  return colors[colorNumber] || 'FFFFFF';
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FAF9FB',
  },
  monthlyTargetTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  targetTabs: {
    flexDirection: 'row',
    backgroundColor: '#FAF9FB',
    borderRadius: 14,
    marginBottom: 16,
    overflow: 'hidden',
  },
  targetTab: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    backgroundColor: '#FAF9FB',
  },
  activeTargetTab: {
    backgroundColor: '#7E4A75',
  },
  targetTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    textAlign: 'center',
  },
  activeTargetTabText: {
    color: '#fff',
  },
  targetContent: {
    maxHeight: 300,
    marginBottom: 16,
  },
  container: {
    flex: 1,
    backgroundColor: appColors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: appSpacing.md,
    paddingVertical: appSpacing.sm,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E6E1F0',
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    elevation: 3,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    zIndex: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  closeSessionButton: {
    backgroundColor: '#EF4444',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 2,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },
  closeSessionButtonText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  syncButton: {
    backgroundColor: '#FAF9FB',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
    borderWidth: 1,
    borderColor: '#7E4A75',
  },
  syncButtonSmall: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  syncButtonDisabled: {
    backgroundColor: '#E3DCE1',
    borderColor: '#E3DCE1',
  },
  syncButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  syncButtonText: {
    fontSize: 14,
    color: '#7E4A75',
    fontWeight: '600',
  },
  syncButtonTextSmall: {
    fontSize: 12,
  },
  userInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  cashierName: {
    fontSize: 15,
    color: '#495057',
    fontWeight: '400',
  },
  cashierNameBold: {
    fontWeight: '700',
    color: '#7E4A75',
  },
  menuIcon: {
    padding: 9,
    backgroundColor: '#FAF5FF',
    borderWidth: 1.5,
    borderColor: '#D8B4FE',
    borderRadius: 14,
    elevation: 3,
  },
  userInfoContainer: {
    flex: 1,
    marginLeft: 14,
    minWidth: 0,
    justifyContent: 'center',
  },
  statusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  connectionIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#E3DCE1',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 6,
  },
  connectionIndicatorSmall: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  connectionDot: {
    width: 10,
    height: 10,
    borderRadius: 16,
    marginRight: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 1,
    elevation: 8,
  },
  connectionText: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  closeSessionButtonSmall: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  closeSessionButtonTextSmall: {
    fontSize: 12,
  },
  cashierNameSmall: {
    fontSize: 12,
  },
  indicatorSmall: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 4,
  },
  orderSummaryButtonSmall: {
    width: 36,
    height: 36,
    marginRight: 6,
  },
  orderSummaryTextSmall: {
    fontSize: 14,
  },
  badgeSmall: {
    minWidth: 16,
    height: 16,
    borderRadius: 14,
    top: -6,
    right: -6,
  },
  badgeTextSmall: {
    fontSize: 10,
  },
  menuIconSmall: {
    padding: 6,
    marginLeft: 6,
  },
  titleContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 10,
    marginTop: 8,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    elevation: 2,
  },
  headerRightSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchIconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FAF9FB',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E3DCE1',
  },
  searchIconButtonSmall: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  printerIconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FAF9FB',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E3DCE1',
    position: 'relative',
  },
  printerIconButtonSmall: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  printerConnectedDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: 16,
    backgroundColor: '#4F9D69',
    borderWidth: 1,
    borderColor: 'white',
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    gap: 8,
  },
  searchBarContainerSmall: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    height: 40,
    backgroundColor: '#FAF9FB',
    borderRadius: 20,
    paddingHorizontal: 16,
    fontSize: 14,
    color: '#212529',
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  searchInputSmall: {
    height: 36,
    fontSize: 13,
    paddingHorizontal: 12,
  },
  clearButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#6c757d',
    justifyContent: 'center',
    alignItems: 'center',
  },
  clearButtonText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '600',
  },
  titleSmall: {
    fontSize: 18,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#212529',
    letterSpacing: 0.3,
  },
  info: {
    fontSize: 14,
    color: '#6c757d',
    marginHorizontal: 16,
    marginBottom: 4,
  },
  categoriesContainer: {
    height: verticalScale(54),
    backgroundColor: appColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: appColors.border,
  },
  categoryGrid: {
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  categoryButton: {
    height: verticalScale(38),
    paddingHorizontal: appSpacing.md,
    marginHorizontal: 4,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
  },
  categoryImage: {
    width: 22,
    height: 22,
    marginRight: 6,
    borderRadius: 11,
  },
  selectedCategory: {
    backgroundColor: '#7E4A75',
    borderColor: '#7E4A75',
    borderWidth: 1.5,
    elevation: 4,
    shadowColor: '#7E4A75',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  categoryText: {
    fontSize: moderateScale(14),
    color: appColors.text,
    fontWeight: '500',
  },
  selectedCategoryText: {
    color: appColors.surface,
    fontWeight: '700',
  },
  orderSummaryButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#7E4A75',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    elevation: 8,
    shadowColor: '#7E4A75',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },
  orderSummaryText: {
    fontSize: 20,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#C0394A',
    borderRadius: 16,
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
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 20,
    width: '85%',
    maxWidth: 400,
    alignItems: 'stretch',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#7E4A75',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 4,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 16,
    padding: 10,
    marginBottom: 12,
    backgroundColor: '#FAF9FB',
    fontSize: 16,
  },
  modalButtonRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  closeButton: {
    backgroundColor: '#7E4A75',
    padding: 15,
    borderRadius: 16,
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
    borderRadius: 16,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#6B7280',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  reportButton: {
    backgroundColor: '#4F9D69',
    padding: 12,
    borderRadius: 16,
    alignItems: 'center',
    width: '100%',
  },
  reportButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  productCard: {
    flex: 1,
    margin: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    alignItems: 'center',
    padding: appSpacing.sm,
    minHeight: verticalScale(185),
    borderWidth: 1,
    borderColor: '#E6E1F0',
    elevation: 2,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  productImageContainer: {
    position: 'relative',
    width: '80%',
    aspectRatio: 1,
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: appSpacing.xs,
    alignSelf: 'center',
    backgroundColor: '#F8FAFC',
  },
  productImage: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
    backgroundColor: '#E3DCE1',
  },
  productImagePlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
    backgroundColor: '#E3DCE1',
  },
  qtyBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 24,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 2,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  qtyBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  lotIndicator: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#7E4A75',
    borderRadius: 18,
    width: 12,
    height: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lotIndicatorText: {
    color: '#fff',
    fontSize: 8,
    fontWeight: 'bold',
  },
  productName: {
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 4,
    fontSize: moderateScale(14),
    lineHeight: moderateScale(18),
    color: appColors.text,
  },
  productPrice: {
    color: '#6D28D9',
    backgroundColor: '#F3EDF7',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: appSpacing.sm,
    fontSize: moderateScale(13),
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  qtyButton: {
    backgroundColor: '#7E4A75',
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
    backgroundColor: '#F3EEF2',
    borderColor: '#7E4A75',
    borderWidth: 2,
  },
  selectedBadge: {
    backgroundColor: '#7E4A75',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedBadgeText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  disabledProduct: {
    backgroundColor: '#FAF9FB',
    borderColor: '#E3DCE1',
  },
  bottomNav: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    right: 14,
    flexDirection: 'row',
    height: verticalScale(64),
    padding: 6,
    gap: 8,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: '#E6E1F0',
    elevation: 6,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
  },
  reviewButton: {
    flex: 1,
    backgroundColor: '#7E4A75',
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  paymentButton: {
    flex: 1,
    backgroundColor: '#5B2D56',
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  paymentButtonProcessing: {
    backgroundColor: '#6B7280',
    opacity: 0.8,
  },
  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    marginLeft: 8,
  },
  reviewModalContent: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 20,
    width: '85%',
    maxWidth: 400,
    maxHeight: '80%',
  },
  orderItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    minHeight: 60,
  },
  orderItemName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#2F2F2F',
    lineHeight: 20,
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
  removeItemButton: {
    backgroundColor: '#C0394A',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 18,
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeItemButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  productInfoContainer: {
    flex: 4,
    paddingRight: 10,
  },
  inlineQuantityText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginTop: 4,
  },
  removeButtonContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
    paddingTop: 10,
    borderTopWidth: 2,
    borderTopColor: '#E3DCE1',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#7E4A75',
  },
  quantityModalContent: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 20,
    width: '80%',
    maxWidth: 300,
    alignItems: 'center',
  },
  productNameInModal: {
    fontSize: 16,
    color: '#6B7280',
    marginBottom: 15,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 16,
    padding: 10,
    width: '100%',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 20,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 16,
    marginHorizontal: 5,
  },
  confirmButton: {
    backgroundColor: '#7E4A75',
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
    backgroundColor: '#FAF9FB',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#6B7280',
  },
  noProductsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FAF9FB',
  },
  noProductsText: {
    marginTop: 12,
    fontSize: 16,
    color: '#6B7280',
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
    borderColor: '#7E4A75',
  },
  retryText: {
    marginLeft: 8,
    color: '#7E4A75',
    fontSize: 14,
    fontWeight: '500',
  },
  syncingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4F9D69',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
    marginLeft: 8,
  },
  syncingText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  preloadingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#6c757d',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 18,
    marginLeft: 8,
  },
  preloadingText: {
    color: '#fff',
    fontSize: 12,
    marginLeft: 4,
  },
  lastSyncText: {
    fontSize: 12,
    color: '#6B7280',
    marginLeft: 8,
  },
  lotSerialLabel: {
    marginBottom: 8,
  },
  dropdownButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 16,
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dropdownButtonText: {
    fontSize: 16,
    color: '#2F2F2F',
  },
  dropdownContent: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 16,
    zIndex: 1000,
  },
  dropdownItem: {
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  selectedDropdownItem: {
    backgroundColor: '#F3EEF2',
  },
  lotItemContent: {
    flex: 1,
    flexDirection: 'column',
  },
  lotName: {
    fontSize: 16,
    color: '#2F2F2F',
  },
  lotQuantity: {
    fontSize: 14,
    color: '#6B7280',
  },
  lotExpiry: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  selectedLotText: {
    fontWeight: 'bold',
    color: '#7E4A75',
  },
  lotInfoText: {
    fontSize: 12,
    color: '#6B7280',
    fontStyle: 'italic',
    marginTop: 2,
  },
  disabledText: {
    backgroundColor: '#FAF9FB',
  },
  disabledQtyText: {
    backgroundColor: '#ffebee',
    color: '#d32f2f',
    fontSize: 12,
    paddingEnd: 2,
    paddingStart: 4,
    borderRadius: 16,
  },
  availableQtyInfo: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 8,
    fontStyle: 'italic',
  },
  quantityInputError: {
    borderColor: '#C0394A',
    borderWidth: 2,
  },
  errorText: {
    color: '#C0394A',
    fontSize: 12,
    marginTop: 4,
    marginBottom: 8,
    fontWeight: '500',
  },
  disabledConfirmButton: {
    backgroundColor: '#D0C6CC',
    opacity: 0.6,
  },
  disabledConfirmButtonText: {
    color: '#9CA3AF',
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
    borderBottomColor: '#E3DCE1',
  },
  qtySelectedText: {
    fontSize: 12,
    backgroundColor: '#e8f5e8',
    color: '#4F9D69',
    marginTop: 4,
  },
  trackingContainer: {
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 16,
  },
  trackingText: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  disabledButton: {
    backgroundColor: '#D0C6CC',
    opacity: 0.6,
  },
  balanceContainer: {
    backgroundColor: '#FAF9FB',
    padding: 16,
    borderRadius: 14,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#4F9D69',
  },
  balanceLabel: {
    fontSize: 14,
    color: '#6c757d',
    marginBottom: 4,
  },
  balanceAmount: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#4F9D69',
  },
  closingSummaryBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 10,
    marginBottom: 14,
  },
  closingSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 6,
    marginBottom: 8,
  },
  closingSummaryHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  closingSection: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    padding: 8,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  closingSectionHeader: {
    marginBottom: 4,
  },
  closingSectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  closingGrid: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  closingColBox: {
    flex: 1,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  closingColLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '500',
    marginBottom: 2,
  },
  closingColValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
  },
  closingGridItem: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  closingGridDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 6,
  },
  closingGridLabel: {
    fontSize: 11,
    color: '#64748b',
  },
  closingGridValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
  },
  closingTotalSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f0fdf4',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
  },
  closingTotalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#166534',
  },
  closingTotalSubLabel: {
    fontSize: 10,
    color: '#15803d',
  },
  closingTotalValue: {
    fontSize: 15,
    fontWeight: '800',
    color: '#15803d',
    textAlign: 'right',
  },
  differenceContainer: {
    backgroundColor: '#fff3cd',
    padding: 8,
    borderRadius: 16,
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

  printerModalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  printerModal: {
    backgroundColor: 'white',
    borderRadius: 18,
    padding: 20,
    width: '90%',
    maxHeight: '80%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 10,
  },
  printerModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    paddingBottom: 12,
  },
  printerModalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#7E4A75',
  },
  closeModalButton: {
    fontSize: 28,
    color: '#6B7280',
    fontWeight: 'bold',
    paddingHorizontal: 8,
  },
  printerStatusSection: {
    marginBottom: 20,
    padding: 12,
    backgroundColor: '#FAF9FB',
    borderRadius: 14,
  },
  printerSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 12,
  },
  connectedPrinterInfo: {
    padding: 12,
    backgroundColor: '#F3EEF2',
    borderRadius: 18,
    borderLeftWidth: 4,
    borderLeftColor: '#4F9D69',
  },
  connectedPrinterText: {
    fontSize: 14,
    color: '#155724',
    fontWeight: '600',
    marginBottom: 4,
  },
  printerNameText: {
    fontSize: 15,
    color: '#155724',
    fontWeight: 'bold',
    marginBottom: 12,
  },
  notConnectedText: {
    fontSize: 14,
    color: '#721c24',
    padding: 12,
    backgroundColor: '#f8d7da',
    borderRadius: 18,
    borderLeftWidth: 4,
    borderLeftColor: '#C0394A',
  },
  printerActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  testPrintButton: {
    flex: 1,
    backgroundColor: '#7E4A75',
    padding: 10,
    borderRadius: 18,
    alignItems: 'center',
  },
  testPrintButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  disconnectButton: {
    flex: 1,
    backgroundColor: '#C0394A',
    padding: 10,
    borderRadius: 18,
    alignItems: 'center',
  },
  disconnectButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  availablePrintersSection: {
    marginBottom: 20,
  },
  printerSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  scanButton: {
    backgroundColor: '#7E4A75',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 18,
  },
  scanButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  printerList: {
    maxHeight: 200,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 18,
    padding: 8,
  },
  noPrintersText: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    padding: 20,
    fontStyle: 'italic',
  },
  printerItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    marginBottom: 8,
    backgroundColor: '#FAF9FB',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  printerItemName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  printerItemAddress: {
    fontSize: 13,
    color: '#6B7280',
  },
  connectText: {
    fontSize: 14,
    color: '#7E4A75',
    fontWeight: '600',
  },
  instructionsSection: {
    padding: 12,
    backgroundColor: '#e7f3ff',
    borderRadius: 18,
    borderLeftWidth: 4,
    borderLeftColor: '#2196F3',
  },
  instructionsTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0d47a1',
    marginBottom: 8,
  },
  instructionsText: {
    fontSize: 13,
    color: '#1565c0',
    lineHeight: 20,
  },
  pendingNotVisitWarning: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingNotVisitText: {
    fontSize: 14,
    textAlign: 'center',
    fontWeight: '500',
  },
  modalSyncButton: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  modalSyncButtonDisabled: {
    backgroundColor: '#F7F5F8',
  },
  modalSyncButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSyncButtonText: {
    fontSize: 18,
    color: '#7E4A75',
    textAlign: 'center',
  },
  modalSyncButtonTextDisabled: {
    color: '#D0C6CC',
  },
  loadingTargetsContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  loadingTargetsText: {
    marginTop: 12,
    color: '#6B7280',
  },
  // Operations Action Sheet Modal Styles
  actionModalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
  },
  actionModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  actionSheetContainer: {
    backgroundColor: '#F5F4FA',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    borderTopWidth: 1,
    borderColor: '#E6E1F0',
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 24,
  },
  actionSheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#94A3B8',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  actionSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E6E1F0',
  },
  actionSheetTitleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  actionSheetIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#F5F4FA',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E6E1F0',
  },
  actionSheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#14111B',
    letterSpacing: -0.2,
  },
  actionSheetSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },
  actionSheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionSheetCloseText: {
    fontSize: 15,
    color: '#64748B',
    fontWeight: '700',
  },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  pendingBannerText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  actionSheetScroll: {
    flex: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  actionGridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingBottom: 24,
  },
  actionCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    borderLeftWidth: 3.5,
    borderLeftColor: '#7E4A75',
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  actionCardIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    position: 'relative',
  },
  actionCardBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  actionCardBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  actionCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 2,
  },
  actionCardSubtitle: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '400',
    lineHeight: 14,
  },
  actionSyncFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  syncStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  syncStatusLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  syncStatusSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  actionSyncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#7E4A75',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 14,
    elevation: 3,
    shadowColor: '#7E4A75',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  actionSyncButtonDisabled: {
    backgroundColor: '#94A3B8',
    elevation: 0,
  },
  actionSyncButtonIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  actionSyncButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});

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

const getTrackingColor = (tracking: string): string => {
  switch (tracking) {
    case 'none':
      return '#6c757d';
    case 'lot':
      return '#7E4A75';
    case 'serial':
      return '#4F9D69';
    default:
      return '#6c757d';
  }
};

const getTrackingBackgroundColor = (tracking: string): string => {
  switch (tracking) {
    case 'none':
      return '#FAF9FB';
    case 'lot':
      return '#e8f4f8';
    case 'serial':
      return '#e8f5e8';
    default:
      return '#FAF9FB';
  }
};

export default ProductScreen;






import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Modal, Alert, FlatList, Image, SafeAreaView, ScrollView, ActivityIndicator, RefreshControl, Dimensions, StatusBar, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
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
import PerformanceService from '../services/PerformanceService';
import ProductReportService from '../services/ProductReportService';
import { CompanyService } from '../services/CompanyService';
import SalesTargetService, { SalesAchievement, ComprehensiveAchievement } from '../services/SalesTargetService';
import { PaymentMethodService } from '../services/PaymentMethodService';
import DirectPaymentService from '../services/DirectPaymentService';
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
import database from '../database';
import Product from '../database/models/Product';
import {Q} from '@nozbe/watermelondb'; // 🚀 Add Q import
import bluetoothPrinterService, { BluetoothPrinter, PrinterStatus } from '../services/BluetoothPrinterService';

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
  
  // Get safe area insets for proper padding
  const insets = useSafeAreaInsets();
  
  // ALL useState hooks must come first before any useEffect
  const [screenData, setScreenData] = useState(Dimensions.get('window'));
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [cashCount, setCashCount] = useState('0');
  const [closeNote, setCloseNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);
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
  const [showCustomerNotVisitModal, setShowCustomerNotVisitModal] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [salesAchievement, setSalesAchievement] = useState<SalesAchievement | null>(null);
  const [comprehensiveAchievement, setComprehensiveAchievement] = useState<ComprehensiveAchievement | null>(null);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [targetsError, setTargetsError] = useState<string | null>(null);
  const [selectedTargetTab, setSelectedTargetTab] = useState<'sales' | 'bills' | 'sku'>('sales');
  const [availableLots, setAvailableLots] = useState<any[]>([]);
  const [selectedLot, setSelectedLot] = useState<any | null>(null);
  const [showLotDropdown, setShowLotDropdown] = useState(false);
  const [autoSyncToast, setAutoSyncToast] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDataLoaded, setIsDataLoaded] = useState(false); // Track if initial data is loaded
  const [isProcessingPayment, setIsProcessingPayment] = useState(false); // Payment button feedback
  const [pendingNotVisitCount, setPendingNotVisitCount] = useState(0); // Track pending submissions
  
  // Search states
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchText, setSearchText] = useState('');
  
  // �️ Bluetooth Printer States
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [availablePrinters, setAvailablePrinters] = useState<BluetoothPrinter[]>([]);
  const [printerStatus, setPrinterStatus] = useState<PrinterStatus>({ isConnected: false });
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const [connectingPrinter, setConnectingPrinter] = useState(false);
  
  // �💳 Customer and Payment Method preloading states
  const [customersPreloaded, setCustomersPreloaded] = useState(false);
  const [paymentMethodsPreloaded, setPaymentMethodsPreloaded] = useState(false);
  const [preloadingStatus, setPreloadingStatus] = useState<string | null>(null);
  
  // Calculate responsive values AFTER state declarations
  const { width: screenWidth, height: screenHeight } = screenData;
  const isSmallScreen = screenWidth < 400;
  const isMediumScreen = screenWidth >= 400 && screenWidth < 600;
  
  // Calculate number of columns based on screen width
  const getNumColumns = () => {
    if (screenWidth < 360) return 2; // Very small screens
    if (screenWidth < 500) return 2; // Small to medium screens  
    if (screenWidth < 700) return 3; // Medium screens
    return 4; // Large screens
  };
  
  const numColumns = getNumColumns();

  // Update orderItems to use Redux state
  // 🚀 OPTIMIZED: Only calculate orderItems for products with quantities > 0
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

  // NOW all useEffect hooks come after useState and useMemo
  
  // 💳 Preload customers in background for faster modal opening
  const preloadCustomers = useCallback(async () => {
    if (customersPreloaded) {
      console.log('✅ Customers already preloaded');
      return;
    }

    try {
      console.log('🚀 Preloading customers and discount rules...');
      
      // Initialize customers in background - this will load local data first
      // then sync with server in background if online
      await CustomerService.initialize();
      
      // 💰 Preload all customer discount rules for offline use
      console.log('💰 Preloading customer discount rules for offline use...');
      await CustomerDiscountService.preloadAllCustomerDiscountRules();
      
      // 📊 Log discount statistics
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
      // Don't fail the entire app if customer preloading fails
    } finally {
      setPreloadingStatus(null);
    }
  }, [customersPreloaded]);

  // 💳 Preload payment methods in background for faster validation screen
  const preloadPaymentMethods = useCallback(async () => {
    if (paymentMethodsPreloaded || !sessionId) {
      console.log('✅ Payment methods already preloaded or no session');
      return;
    }

    try {
      console.log('🚀 Preloading payment methods...');

      
      // Use the same method as ValidationScreen to preload payment methods
      await PaymentMethodService.getPaymentMethodsWithFallback(sessionId);
      
      setPaymentMethodsPreloaded(true);
      console.log('✅ Payment methods preloaded successfully');
    } catch (error) {
      console.error('❌ Error preloading payment methods:', error);
      // Don't fail the entire app if payment method preloading fails
    } finally {
      setPreloadingStatus(null);
    }
  }, [paymentMethodsPreloaded, sessionId]);

  // Load customers for the Not Visit modal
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

  // Update pending not visit submissions count
  const updatePendingCount = useCallback(async () => {
    try {
      const count = await NotVisitReasonsService.getPendingCount();
      setPendingNotVisitCount(count);
    } catch (error) {
      console.error('Error updating pending count:', error);
    }
  }, []);

  // Test function to check not visit reasons service
  const testNotVisitReasonsService = useCallback(async () => {
    try {
      console.log('🧪 Testing NotVisitReasonsService...');
      const reasons = await NotVisitReasonsService.getNotVisitingReasons();
      console.log('🧪 Test result - reasons:', reasons);
    } catch (error) {
      console.error('🧪 Test failed:', error);
    }
  }, []);

  // 💳 Helper function to check if preloading is complete
  const isPreloadingComplete = useMemo(() => {
    return customersPreloaded && paymentMethodsPreloaded;
  }, [customersPreloaded, paymentMethodsPreloaded]);

  // 💳 Log when preloading is complete
  useEffect(() => {
    if (isPreloadingComplete) {
      console.log('✅ All preloading complete! Customer modal and payment validation will be faster now.');
    }
  }, [isPreloadingComplete]);
  // 🚀 ERROR BOUNDARY: Comprehensive error handling for all operations
  const handleError = useCallback((error: any, operation: string) => {
    console.error(`❌ Error in ${operation}:`, {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      timestamp: new Date().toISOString(),
      operation,
    });

    // Show user-friendly error message
    const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
    Alert.alert(
      'Error',
      `${operation} failed: ${errorMessage}`,
      [{ text: 'OK' }]
    );

    // Reset loading states
    setLoadingProducts(false);
    setLoadingTargets(false);
    setRefreshing(false);
    setIsSyncing(false);
  }, []);

  // 🚀 IMMERSIVE MODE: Better full-screen experience using proper APIs
  useEffect(() => {
    const setupImmersiveMode = async () => {
      try {
        if (Platform.OS === 'android') {
          // Import the system navigation bar library
          const { default: SystemNavigationBar } = await import('react-native-system-navigation-bar');
          
          // Hide status bar completely for immersive experience
          StatusBar.setHidden(true);
          StatusBar.setTranslucent(true);
          
          // Make navigation bar translucent for immersive experience
          try {
            await SystemNavigationBar.setNavigationColor('rgba(0, 0, 0, 0.3)', 'light');
            await SystemNavigationBar.immersive();
            console.log('✅ Immersive mode enabled');
          } catch (navError) {
            console.warn('⚠️ Could not set immersive navigation mode:', navError);
          }
        } else {
          // On iOS, hide the status bar for immersive experience
          StatusBar.setHidden(true);
        }
      } catch (error) {
        console.warn('⚠️ Error setting immersive mode:', error);
      }
    };

    setupImmersiveMode();
    
    return () => {
      try {
        // Restore normal mode when leaving screen
        if (Platform.OS === 'android') {
          StatusBar.setHidden(true); // Keep status bar hidden globally
          StatusBar.setTranslucent(false);
          import('react-native-system-navigation-bar').then(({ default: SystemNavigationBar }) => {
            SystemNavigationBar.setNavigationColor('#000000', 'dark').catch(console.warn);
          });
        } else {
          StatusBar.setHidden(true); // Keep status bar hidden globally
        }
      } catch (error) {
        console.warn('⚠️ Error restoring normal mode:', error);
      }
    };
  }, []);

  // 🚀 SCREEN DIMENSIONS: Listen for screen dimension changes with error handling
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

  // 🚀 MEMORY OPTIMIZATION: Cleanup and error boundary for component
  useEffect(() => {
    let memoryOptimizer: any = null;
    let isComponentMounted = true;

    const initializeMemoryOptimization = async () => {
      try {
        const { default: MemoryOptimizer } = await import('../utils/MemoryOptimizer');
        memoryOptimizer = MemoryOptimizer.getInstance();

        // Register memory pressure callback
        const unsubscribe = memoryOptimizer.onMemoryPressure(() => {
          if (isComponentMounted) {
            console.log('⚠️ Memory pressure detected in ProductScreen, cleaning up...');
            // Clear non-essential state
            setAvailableLots([]);
            setAutoSyncToast(null);
            // Force garbage collection if available
            if (global.gc && typeof global.gc === 'function') {
              global.gc();
            }
          }
        });

        return unsubscribe;
      } catch (error) {
        console.warn('⚠️ Memory optimizer not available:', error);
        return () => {};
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

  // Save session info when component mounts
  useEffect(() => {
    dispatch(setSessionInfo({ sessionId, register }));
  }, [dispatch, sessionId, register]);

  // 🖨️ Auto-connect to saved Bluetooth printer on app start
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

  // Update pending count when action modal opens or after customer not visit modal closes
  useEffect(() => {
    if (showActionModal) {
      updatePendingCount();
    }
  }, [showActionModal, updatePendingCount]);

  // Debounced quantity sync to prevent performance issues
  useEffect(() => {
    // Debounce quantity calculation to prevent excessive re-renders
    const timeoutId = setTimeout(() => {
      console.log('🔄 Syncing quantities from currentItems:', currentItems.length);
      // Calculate total quantity for each product from all order items
      const calculatedQuantities: { [id: number]: number } = {};
      
      currentItems.forEach(item => {
        calculatedQuantities[item.id] = (calculatedQuantities[item.id] || 0) + item.quantity;
      });
      
      console.log('📊 Calculated quantities:', calculatedQuantities);
      
      // Use React.startTransition for non-urgent updates
      React.startTransition(() => {
        setQuantities(prev => {
          const hasChanges = Object.keys(calculatedQuantities).some(id => 
            calculatedQuantities[parseInt(id)] !== (prev[parseInt(id)] || 0)
          ) || Object.keys(prev).some(id => 
            (prev[parseInt(id)] || 0) !== (calculatedQuantities[parseInt(id)] || 0)
          );
          
          return hasChanges ? calculatedQuantities : prev;
        });
      });
    }, 500); // 500ms debounce

    return () => clearTimeout(timeoutId);
  }, [currentItems.length]); // Only trigger on length changes, not content changes

  // 🚀 OPTIMIZED: Cache total amount calculation
  const totalAmount = useMemo(() => {
    let sum = 0;
    for (const item of orderItems) {
      sum += item.total;
    }
    return sum;
  }, [orderItems]);

  // 🚀 OPTIMIZATION: Memoize loadProductsFromDB function
  const loadProductsFromDB = useCallback(async () => {
    // 🚀 OPTIMIZATION: Use memoized database operation with better error handling
    return await database.read(async () => {
      try {
        // 🚀 OPTIMIZATION: Use Promise.all for concurrent fetching
        const [dbProducts, allLots] = await Promise.all([
          database.collections.get<Product>('products').query().fetch(),
          database.collections.get('product_lots').query().fetch()
        ]);

        // 🚀 OPTIMIZATION: Create quantity map more efficiently
        const productQuantityMap: { [productId: number]: number } = {};

        // Use for...of loop for better performance with large datasets
        for (const lot of allLots) {
          const productId = (lot as any)._raw.product_id;
          const lotQuantity = (lot as any)._raw.quantity || 0;

          if (productId && lotQuantity > 0) {
            productQuantityMap[productId] = (productQuantityMap[productId] || 0) + lotQuantity;
            console.log(`🏷️ Lot for Product ${productId}: +${lotQuantity} (Total: ${productQuantityMap[productId]})`);
          }
        }

        console.log('📊 Product quantity map from lots:', Object.keys(productQuantityMap).length, 'products with stock');
        
        // 🔧 PRODUCTION DEBUG: Store quantity info for debugging in production
        try {
          await AsyncStorage.setItem('debug_quantity_map', JSON.stringify({
            totalProductsWithStock: Object.keys(productQuantityMap).length,
            totalLots: allLots.length,
            sampleQuantities: Object.entries(productQuantityMap).slice(0, 10)
              .map(([productId, qty]) => ({ productId, qty })),
            timestamp: new Date().toISOString()
          }));
        } catch (debugError) {
          console.warn('Failed to store debug info:', debugError);
        }
        
        // Debug: Show detailed quantity mapping for first few products
        const debugProducts = Object.entries(productQuantityMap).slice(0, 5);
        console.log('🔍 Sample product quantities from lots:', debugProducts.map(([productId, qty]) => `Product ${productId}: ${qty}`).join(', '));

        // 🚀 OPTIMIZATION: Use more efficient mapping with early filtering
        const convertedProducts = dbProducts
          .map((p: any) => {
            const productId = p._raw.odoo_id || p._raw.id;
            const totalQuantityFromLots = productQuantityMap[productId] || 0;
            const originalQty = p._raw.qty_available || 0;
            
            // 🔧 PRODUCTION FIX: Use lot quantities, but fallback to original if lots are empty
            const finalQuantity = totalQuantityFromLots > 0 ? totalQuantityFromLots : originalQty;

            return {
              id: productId,
              name: p._raw.name || '',
              display_name: p._raw.display_name || '',
              lst_price: p._raw.lst_price || 0,
              standard_price: p._raw.standard_price || 0,
              categ_id: p._raw.categ_id ? JSON.parse(p._raw.categ_id) : null,
              pos_categ_ids: p._raw.pos_categ_ids ? JSON.parse(p._raw.pos_categ_ids) : [],
              qty_available: finalQuantity, // Use calculated quantity with fallback
              original_qty_available: originalQty, // Keep original for reference
              lot_based_qty: totalQuantityFromLots, // Track lot-based quantity separately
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
          // 🚀 OPTIMIZATION: Sort by availability and name for better UX
          .sort((a, b) => {
            // First sort by availability (items with stock first)
            if (a.qty_available > 0 && b.qty_available === 0) return -1;
            if (a.qty_available === 0 && b.qty_available > 0) return 1;
            // Then sort by quantity descending
            if (a.qty_available !== b.qty_available) return b.qty_available - a.qty_available;
            // Finally sort by name
            return a.name.localeCompare(b.name);
          });

        console.log('✅ Converted and sorted products:', convertedProducts.length);
        console.log('✅ Products with stock:', convertedProducts.filter(p => p.qty_available > 0).length);

        return convertedProducts;
      } catch (error) {
        console.error('❌ Error in loadProductsFromDB:', error);
        throw error; // Re-throw to be handled by caller
      }
    });
  }, []);

  // 🚀 OPTIMIZED: Load data with comprehensive error handling and memory management
  const loadData = useCallback(async () => {
    console.log('🔍 loadData called with state:', {
      loadingProducts,
      isDataLoaded,
      currentProductCount: products.length,
      timestamp: new Date().toISOString(),
    });

    // Check if already loading or data already loaded
    if (loadingProducts) {
      console.log('⚠️ Load already in progress, skipping...');
      return;
    }

    // 🔧 PRODUCTION FIX: Check if products have valid quantities, not just if data is "loaded"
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

      // 🚀 MEMORY CHECK: Check available memory before large operations
      let memoryOptimizer: any = null;
      try {
        const { default: MemoryOptimizer } = await import('../utils/MemoryOptimizer');
        memoryOptimizer = MemoryOptimizer.getInstance();
        const memoryStats = memoryOptimizer.getMemoryStats();
        
        if (memoryStats.cacheUtilization > 90) {
          console.log('⚠️ High memory usage detected, cleaning caches before data load...');
          memoryOptimizer.cleanup();
        }
      } catch (memoryError) {
        console.warn('⚠️ Memory optimizer not available:', memoryError);
      }

      // 🚀 SAFE EXTRACTION: Extract results with fallbacks and proper typing
      let products: OdooProduct[] = [];
      let categories: POSCategory[] = [];
      let lastSyncTime: string | null = null;

      try {
        // Load products - this is the most critical data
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
        products = []; // Fallback to empty array
      }

      try {
        // Load categories - less critical, can fail gracefully
        const localCategories = await ProductService.loadLocalCategories();
        if (Array.isArray(localCategories)) {
          categories = localCategories;
        }
      } catch (categoryError) {
        console.error('❌ Error loading categories:', categoryError);
        categories = []; // Fallback to empty array
      }

      try {
        // Get last sync time - informational only
        const lastSync = await ProductService.getLastSyncTimestamp();
        if (typeof lastSync === 'string' || lastSync === null) {
          lastSyncTime = lastSync;
        }
      } catch (syncError) {
        console.error('❌ Error getting last sync:', syncError);
        lastSyncTime = null; // Fallback to null
      }

      // Update state with validated data
      setProducts(products);
      setCategories(categories);
      setLastSyncTime(lastSyncTime);
      setIsDataLoaded(true); // Mark data as loaded

      console.log('✅ Local data loaded successfully:', {
        products: products.length,
        categories: categories.length,
        lastSync: lastSyncTime,
      });

      // 🚀 PERFORMANCE: Suggest garbage collection after large data load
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

      // 💳 Start preloading customers and payment methods in background
      // This runs after the main data load to avoid delaying the UI
      setTimeout(() => {
        console.log('🚀 Starting background preload of customers and payment methods...');
        
        // Preload customers - runs in background, won't delay the UI
        preloadCustomers().catch(error => {
          console.warn('⚠️ Customer preload failed (non-critical):', error);
        });
        
        // Preload payment methods - runs in background, won't delay the UI
        preloadPaymentMethods().catch(error => {
          console.warn('⚠️ Payment method preload failed (non-critical):', error);
        });

        // Test not visit reasons service
        testNotVisitReasonsService().catch(error => {
          console.warn('⚠️ NotVisitReasonsService test failed (non-critical):', error);
        });
      }, 500); // Small delay to let the UI settle first

    } catch (error) {
      handleError(error, 'Loading local data');
      
      // 🚀 FALLBACK: Set minimal state to prevent crashes
      setProducts([]);
      setCategories([]);
      setLastSyncTime(null);
      
    } finally {
      setLoadingProducts(false);
    }
  }, [handleError, preloadCustomers, preloadPaymentMethods, loadProductsFromDB]); // Add loadProductsFromDB to dependencies

  const syncWithServer = useCallback(async () => {
    // Prevent concurrent sync operations
    if (isSyncing) {
      console.log('⚠️ Sync already in progress, skipping...');
      return;
    }

    // Check manual offline mode first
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

    // Check if online first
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
      
      // Use toast notifications instead of blocking alerts
      setAutoSyncToast('Step 1/7: Syncing offline customers...');

      // 🆕 PHASE 1: Sync offline customers first (dependency for orders and payments)
      let customersSynced = 0;
      try {
        console.log('� PHASE 1: Syncing unsynced customers...');
        const pendingCustomers = await AsyncStorage.getItem('pendingCustomers');
        if (pendingCustomers) {
          const customersToSync = JSON.parse(pendingCustomers);
          console.log(`Found ${customersToSync.length} offline customers to sync`);
          
          for (const customer of customersToSync) {
            try {
              const syncedCustomer = await CustomerService.createCustomer(customer);
              if (syncedCustomer) {
                customersSynced++;
                console.log(`✅ Synced customer: ${customer.name}`);
              }
            } catch (error) {
              console.error(`❌ Error syncing customer ${customer.name}:`, error);
            }
          }
        }
        console.log(`✅ Customer sync completed: ${customersSynced} customers synced`);
      } catch (error) {
        console.error('❌ Error in customer sync phase:', error);
      }

      // 🆕 PHASE 2: Sync offline orders (depends on customers being synced)
      setAutoSyncToast('Step 2/7: Syncing offline orders...');
      let ordersSynced = 0;
      
      try {
        console.log('📋 PHASE 2: Syncing unsynced orders...');
        
        // 🆕 SMART APPROACH: Multi-stage order sync process
        console.log('🧹 Smart validation: Checking payment method compatibility...');
        setAutoSyncToast('Step 2/7: Validating payment methods...');
        await OdooSyncService.cleanupInvalidPaymentMethodIds();
        
        setAutoSyncToast('Step 2/7: Syncing offline orders...');
        const syncStatus = await OdooSyncService.getSyncStatus();
        
        if (syncStatus.orders.unsyncedOrders > 0) {
          console.log(`Found ${syncStatus.orders.unsyncedOrders} unsynced orders to sync`);
          
          // 🔄 Regular sync for fixed orders
          const orderSyncResult = await OdooSyncService.syncUnsyncedOrders();
          ordersSynced = orderSyncResult.success || 0;
          console.log(`✅ Regular sync completed: ${ordersSynced} orders synced`);
          
          // 🔄 Alternative sync for completed orders with invalid payment methods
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
        
        // 🆕 If it's a payment method error, show helpful debug info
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

      // 🆕 PHASE 3: Sync offline payments (depends on customers being synced)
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

      // 🆕 PHASE 4: Sync customer not visit reasons
      setAutoSyncToast('Step 4/7: Syncing customer not visit reasons...');
      let notVisitReasonsSynced = 0;
      
      try {
        console.log('📝 PHASE 4: Syncing not visit reasons...');
        const syncResult = await NotVisitReasonsService.syncPendingNotVisitReasons();
        notVisitReasonsSynced = syncResult.syncedCount;
        console.log(`✅ Not visit reasons sync completed: ${syncResult.syncedCount}/${syncResult.totalCount} reasons synced - ${syncResult.message}`);
        
        // Update pending count after sync
        if (syncResult.syncedCount > 0) {
          await updatePendingCount();
        }
      } catch (error) {
        console.error('❌ Error in not visit reasons sync phase:', error);
      }

      // 🆕 PHASE 5: Sync products and categories
      setAutoSyncToast('Step 5/7: Fetching products and categories...');
      console.log('📦 PHASE 5: Syncing products and categories...');

      // Use ProductService to sync with server
      const syncResult = await ProductService.syncWithServer();
      console.log('📊 Server sync result:', {
        products: syncResult.products.length,
        categories: syncResult.categories.length,
        lots: syncResult.lots?.length || 0,
      });

      // 🆕 PHASE 5: Sync pricelist data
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

      // 🆕 PHASE 6: Sync pricelists and payment methods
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

        // 💳 Also sync POS payment methods for validation screen
        console.log('💳 Syncing POS payment methods for validation screen...');
        await PaymentMethodService.fetchAndStorePaymentMethods(sessionId);
        console.log('✅ POS payment methods synced for validation screen');
      } catch (error) {
        console.error('❌ Error in pricelist and payment methods sync phase:', error);
      }

      // 🆕 PHASE 7: Sync additional data (customers from Odoo, free issue data)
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

        // 💰 Preload discount data for customers (non-blocking)
        if (customers.length > 0) {
          console.log('💰 Starting discount data preload for customers...');
          
          // Run discount preloading in background without blocking the main sync
          setTimeout(async () => {
            try {
              // Get customer IDs for batch discount fetching
              const customerIds = customers.map(customer => customer.id).filter(id => id);
              
              if (customerIds.length > 0) {
                // Batch process customers in smaller chunks to avoid overwhelming the server
                const chunkSize = 50; // Process 50 customers at a time
                const chunks = [];
                for (let i = 0; i < customerIds.length; i += chunkSize) {
                  chunks.push(customerIds.slice(i, i + chunkSize));
                }
                
                for (const chunk of chunks) {
                  await CustomerDiscountService.fetchMultipleCustomerDiscountRules(chunk);
                  console.log('✅ Discount data loaded for chunk:', chunk.length, 'customers');
                  
                  // Small delay between chunks to be server-friendly
                  await new Promise(resolve => setTimeout(resolve, 500));
                }
                
                console.log('✅ Customer discount data preloaded for', customerIds.length, 'customers');
              }
            } catch (error) {
              console.warn('⚠️ Error preloading customer discount data:', error);
              // This runs in background, so errors don't affect main flow
            }
          }, 2000); // Start after 2 seconds to let main sync complete
        }
      } catch (error) {
        console.error('❌ Error in additional data sync phase:', error);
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

      console.log('✅ Sync completed with:', {
        products: dbProducts.length,
        categories: localCategories.length,
      });

      // Show completion status and auto-clear
      setAutoSyncToast('All data synced successfully!');
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 2000);

    } catch (error) {
      console.error('❌ Error during comprehensive sync:', error);
      
      // Show error status without modal
      setAutoSyncToast('Sync failed - please try again');
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 3000);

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
      // Always clear states and toast, regardless of success or failure
      setRefreshing(false);
      setIsSyncing(false);
      
      // Clear toast after a delay if it's still showing
      setTimeout(() => {
        setAutoSyncToast(null);
      }, 3000);
      
      console.log('🏁 Comprehensive sync process finished');
    }
  }, [isOnline, isSyncing]);

  // Network status monitoring - ONLY for status display, no auto-sync
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);

      // Just log the status change, no automatic syncing
      if (online) {
        console.log('📶 Device came back online');
      } else {
        console.log('📵 Device went offline');
      }
    });

    return () => unsubscribe();
  }, []);

  // Hardware back button handler
  useEffect(() => {
    // Removed session closing check and blocking Alert for customer outstanding
    // Default back behavior restored
  }, []);

  // Load manual offline mode state from NetworkService on mount
  useEffect(() => {
    const loadManualOfflineState = async () => {
      try {
        const { NetworkService } = await import('../services/NetworkService');
        const networkService = NetworkService.getInstance();
        await networkService.ensureInitialized();
        
        const isManualOffline = networkService.getManualOfflineMode();
        if (isManualOffline) {
          console.log('🔧 Manual offline mode is active on mount');
          // Note: In ProductScreen, we don't have explicit manualMode state
          // The mode control would be in a different part of the UI
          // For now, just ensure the network is marked offline if manual mode is on
          setIsOnline(false);
        }
      } catch (error) {
        console.error('❌ Error loading manual offline mode state:', error);
      }
    };
    
    loadManualOfflineState();
  }, []);

  // Initial load - run when component mounts or session changes
  useEffect(() => {
    console.log('🚀 Component mounted or session changed, loading data...');
    console.log('🔍 Current state:', {
      loadingProducts,
      products: products.length,
      sessionId,
      register: register?.id,
    });
    loadData();
  }, [sessionId, register?.id, loadData]); // Reload when session changes

  // 🔧 PRODUCTION FIX: Force data check when screen comes into focus
  useFocusEffect(
    useCallback(() => {
      console.log('📱 ProductScreen focused - checking data freshness...');
      
      // 🔄 ALWAYS reload products when returning to screen to reflect any refund updates
      console.log('🔄 Reloading products to reflect any inventory changes (e.g., from refunds)...');
      setIsDataLoaded(false);
      loadData();
    }, [loadData])
  );

  const onRefresh = React.useCallback(async () => {
    // Prevent concurrent refresh operations
    if (isSyncing) {
      console.log('⚠️ Sync already in progress, skipping refresh...');
      return;
    }

    setIsSyncing(true);
    setRefreshing(true);
    setIsDataLoaded(false); // 🔧 PRODUCTION FIX: Reset data loaded flag to force fresh load
    try {
      console.log('🔄 Starting comprehensive refresh...');

      // Check if online for server sync
      const netInfo = await NetInfo.fetch();
      const isConnected = netInfo.isConnected ?? false;

      if (isConnected) {
        console.log('🌐 Online - Starting comprehensive sync with Odoo server...');

        // Show sync status to user
        setAutoSyncToast('Step 1/7: Syncing offline customers...');

        // 🆕 PHASE 1: Sync offline customers first (dependency for orders and payments)
        let customersSynced = 0;
        try {
          console.log('👥 PHASE 1: Syncing unsynced customers...');
          const pendingCustomers = await AsyncStorage.getItem('pendingCustomers');
          if (pendingCustomers) {
            const customersToSync = JSON.parse(pendingCustomers);
            console.log(`Found ${customersToSync.length} offline customers to sync`);
            
            for (const customer of customersToSync) {
              try {
                const syncedCustomer = await CustomerService.createCustomer(customer);
                if (syncedCustomer) {
                  customersSynced++;
                  console.log(`✅ Synced customer: ${customer.name}`);
                }
              } catch (error) {
                console.error(`❌ Error syncing customer ${customer.name}:`, error);
              }
            }
          }
          console.log(`✅ Customer sync completed: ${customersSynced} customers synced`);
        } catch (error) {
          console.error('❌ Error in customer sync phase:', error);
        }

        // 🆕 PHASE 2: Sync offline orders (depends on customers being synced)
        setAutoSyncToast('Step 2/7: Syncing offline orders...');
        let ordersSynced = 0;
        
        try {
          console.log('📋 PHASE 2: Syncing unsynced orders...');
          
          // 🆕 SMART APPROACH: Multi-stage order sync process
          console.log('🧹 Smart validation: Checking payment method compatibility...');
          setAutoSyncToast('Step 2/7: Validating payment methods...');
          await OdooSyncService.cleanupInvalidPaymentMethodIds();
          
          setAutoSyncToast('Step 2/7: Syncing offline orders...');
          const syncStatus = await OdooSyncService.getSyncStatus();
          
          if (syncStatus.orders.unsyncedOrders > 0) {
            console.log(`Found ${syncStatus.orders.unsyncedOrders} unsynced orders to sync`);
            
            // 🔄 Regular sync for fixed orders
            const orderSyncResult = await OdooSyncService.syncUnsyncedOrders();
            ordersSynced = orderSyncResult.success || 0;
            console.log(`✅ Regular sync completed: ${ordersSynced} orders synced`);
            
            // 🔄 Alternative sync for completed orders with invalid payment methods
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
          
          // 🆕 If it's a payment method error, show helpful debug info
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage.includes('payment_method_id') || errorMessage.includes('payment method')) {
            console.log('🔍 Payment method error detected during auto-sync, listing available payment methods...');
            try {
              await OdooSyncService.listAvailablePaymentMethods();
            } catch (debugError) {
              console.error('❌ Error listing payment methods:', debugError);
            }
          }
        }

        // 🆕 PHASE 3: Sync offline payments (depends on customers being synced)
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

        // 🆕 PHASE 4: Sync customer not visit reasons
        setAutoSyncToast('Step 4/7: Syncing customer not visit reasons...');
        let notVisitReasonsSynced = 0;
        
        try {
          console.log('📝 PHASE 4: Syncing not visit reasons...');
          const syncResult = await NotVisitReasonsService.syncPendingNotVisitReasons();
          notVisitReasonsSynced = syncResult.syncedCount;
          console.log(`✅ Not visit reasons sync completed: ${syncResult.syncedCount}/${syncResult.totalCount} reasons synced - ${syncResult.message}`);
          
          // Update pending count after sync
          if (syncResult.syncedCount > 0) {
            await updatePendingCount();
          }
        } catch (error) {
          console.error('❌ Error in not visit reasons sync phase:', error);
        }

        // 🆕 PHASE 5: Sync products and categories
        setAutoSyncToast('Step 5/7: Fetching products and categories...');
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

        // 🆕 PHASE 6: Sync pricelists and payment methods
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

          // 💳 Also sync POS payment methods for validation screen
          console.log('💳 Syncing POS payment methods for validation screen...');
          await PaymentMethodService.fetchAndStorePaymentMethods(sessionId);
          console.log('✅ POS payment methods synced for validation screen');
        } catch (error) {
          console.error('❌ Error in pricelist and payment methods sync phase:', error);
        }

        // 🆕 PHASE 7: Sync additional data (customers from Odoo, free issue data)
        setAutoSyncToast('Step 7/7: Syncing additional data...');
        try {
          console.log('🎁 PHASE 6: Syncing free issue data...');
          await FreeIssueService.fetchAndStoreFreeIssueData();
          console.log('✅ Free issue data synced');

          console.log('👥 Fetching customers from Odoo...');
          const customers = await CustomerService.fetchCustomers();
          console.log('✅ Customers fetched from Odoo:', {
            customers: customers.length,
          });
        } catch (error) {
          console.error('❌ Error in additional data sync phase:', error);
        }
            console.log('💰 Syncing pricelist data...');
        setAutoSyncToast('All data synced successfully!');
        setTimeout(() => setAutoSyncToast(null), 2000);
      } else {
        console.log('📱 Offline - Loading from local database only...');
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
      
      // 💳 Trigger preloading after refresh completes
      setTimeout(() => {
        console.log('🚀 Triggering preload after refresh...');
        
        // Reset preload flags to allow fresh preloading
        setCustomersPreloaded(false);
        setPaymentMethodsPreloaded(false);
        
        // Start preloading
        preloadCustomers().catch(error => {
          console.warn('⚠️ Customer preload after refresh failed:', error);
        });
        
        preloadPaymentMethods().catch(error => {
          console.warn('⚠️ Payment method preload after refresh failed:', error);
        });
      }, 1000); // Small delay after refresh completes
    }
  }, [isSyncing, preloadCustomers, preloadPaymentMethods]);

  // Filter products by selected category
  const filteredProducts = useMemo(() => {
    let filtered = products;
    
    // Filter by search text
    if (searchText.trim()) {
      const searchLower = searchText.toLowerCase().trim();
      filtered = filtered.filter(product =>
        product.display_name?.toLowerCase().includes(searchLower) ||
        product.name?.toLowerCase().includes(searchLower) ||
        product.default_code?.toLowerCase().includes(searchLower)
      );
    }
    
    // Filter by category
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
        filtered = filtered.filter(product =>
          product.pos_categ_ids?.some(catId => categoryIds.includes(catId))
        );
      }
    }
    
    // Sort by available quantity descending
    return [...filtered].sort((a, b) => (b.qty_available ?? 0) - (a.qty_available ?? 0));
  }, [products, selectedCategory, categories, searchText]);

  const handlePayment = useCallback(() => {
    // Provide immediate visual feedback
    setIsProcessingPayment(true);
    
    // Create order data immediately without awaiting database save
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

    // Use setTimeout to ensure immediate UI response before navigation
    setTimeout(() => {
      // Navigate immediately for fast response
      navigation.navigate('OrderLine', {
        orderItems,
        totalAmount,
        cashierName: username || 'Admin',
      });
      
      // Reset feedback state after navigation
      setIsProcessingPayment(false);
    }, 50); // Very small delay to ensure UI updates

    // Save order to local storage in background (non-blocking)
    const orderService = OrderService.getInstance();
    orderService.saveOrder(order).catch(error => {
      console.error('❌ Error saving order to local storage:', error);
      // Order data is passed to OrderLine screen, so this error doesn't affect functionality
    });
  }, [orderItems, totalAmount, register.id, register.name, sessionId, username, navigation]);

  const handleReview = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'No products selected to review.');
      return;
    }
    setShowReviewModal(true);
  };

  // 🚀 OPTIMIZED: Fast remove item handler with useCallback
  const handleRemoveItem = useCallback((index: number, itemId: number) => {
    // Remove item immediately for fast UI response
    const updatedItems = currentItems.filter((_, i) => i !== index);
    dispatch(setCurrentItems(updatedItems));

    // Update UI quantities efficiently
    const newTotal = updatedItems
      .filter(orderItem => orderItem.id === itemId)
      .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
    
    setQuantities(prev => ({ ...prev, [itemId]: newTotal }));
  }, [currentItems, dispatch]);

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

  // Handle stock report download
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
  
  // 🖨️ Handle Bluetooth stock report printing
  const handleBluetoothStockReport = async () => {
    setDownloadingReport(true);
    try {
      const status = await bluetoothPrinterService.getPrinterStatus();
      if (!status.isConnected) {
        Alert.alert(
          'Printer Not Connected',
          'Please connect to a Bluetooth printer first.\n\nTap the Printer icon to connect.',
          [{ text: 'OK' }]
        );
        setDownloadingReport(false);
        return;
      }

      console.log('📊 Generating Bluetooth stock report...');
      
      // Import ProductReportService dynamically to get product data
      const ProductReportService = (await import('../services/ProductReportService')).default;
      const reportService = ProductReportService.getInstance();
      
      // Fetch product data (using the same method as HTML report)
      const reportData = await (reportService as any).fetchProductReportData();
      const availableProducts = reportData.filter((p: any) => p.qty_available > 0);
      
      if (availableProducts.length === 0) {
        Alert.alert('No Data', 'No products with available stock to print.');
        setDownloadingReport(false);
        return;
      }

      // Get sales rep name
      const salesRepName = await AsyncStorage.getItem('username') || 'Sales Representative';

      // Calculate summary totals
      const totalOnHand = availableProducts.reduce((sum: number, item: any) => sum + item.qty_available, 0);
      const totalSales = availableProducts.reduce((sum: number, item: any) => sum + item.sold_quantity, 0);
      const totalReturned = availableProducts.reduce((sum: number, item: any) => sum + item.returned_quantity, 0);
      const totalFreeIssue = availableProducts.reduce((sum: number, item: any) => sum + item.free_issue_quantity, 0);

      // Format data for stock report (matching original template exactly)
      const stockReportData = {
        products: availableProducts.map((product: any) => ({
          name: product.name,
          default_code: product.default_code,
          qty_available: product.qty_available,
          sold_quantity: product.sold_quantity,
          returned_quantity: product.returned_quantity,
          free_issue_quantity: product.free_issue_quantity,
        })),
        salesRepName: salesRepName,
        totalOnHand: totalOnHand,
        totalSales: totalSales,
        totalReturned: totalReturned,
        totalFreeIssue: totalFreeIssue,
      };

      // Print using the new stock report method
      const success = await bluetoothPrinterService.printStockReport(stockReportData);
      
      if (success) {
        Alert.alert('Success', 'Stock report printed successfully via Bluetooth!');
      }
    } catch (error) {
      console.error('❌ Error printing stock report via Bluetooth:', error);
      Alert.alert('Print Error', 'Failed to print stock report via Bluetooth. Please try again.');
    } finally {
      setDownloadingReport(false);
    }
  };



  // Handle closing register with sync validation
  const handleCloseRegister = async () => {
        // Time restriction - allow closing session only after 5:00 PM
        const now = new Date();
        const currentHour = now.getHours();
        if (currentHour < 17) {
          Alert.alert(
            'Session Closing Restricted',
            'You cannot close the session before 5:00 PM.',
            [{ text: 'OK' }]
          );
          setClosing(false);
          return;
        }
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

      // 2. Removed block for customers with outstanding amounts. Session can be closed regardless of outstanding.

      // 3. Check for unsynced data
      console.log('🔍 Checking for unsynced data before closing session...');
      const syncStatus = await OdooSyncService.getSyncStatus();

      if (syncStatus.orders.unsyncedOrders > 0) {
        Alert.alert(
          'Unsynced Data Found',
          `Found ${syncStatus.orders.unsyncedOrders} unsynced orders. Syncing data before closing session...`,
          [{ text: 'OK' }]
        );

        // 4. Sync unsynced orders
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

      // 5. Proceed with normal session closing process
      const { serverAddress, session_id } = await getSessionInfo();

      // 5.1. post_closing_cash_details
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

      // 5.2. update_closing_control_state_session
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

      // 5.3. close_session_from_ui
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

      // 6. Clear ALL app cache and data
      console.log('🗑️ Starting comprehensive data cleanup...');
      
      // 6.1. Clear Redux state
      dispatch(clearOrder());
      
      // 6.2. Clear all session-related AsyncStorage data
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

      // 6.3. Clear all inventory data from WatermelonDB
      const clearResult = await clearInventoryData();
      if (!clearResult.success) {
        console.warn('⚠️ Failed to clear inventory data, but session was closed successfully');
      }
      
      // 6.4. Clear additional WatermelonDB data (customers, orders, payments, pricelists)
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
            // Navigate to dashboard with reset to ensure fresh state
            navigation.reset({
              index: 0,
              routes: [{ name: 'Dashboard' }],
            });
          },
        },
      ]);

    } catch (error) {
      console.error('❌ Error closing session:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      // 🆕 If it's a payment method error, show helpful debug info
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

  // 🚀 OPTIMIZATION: Memoize and optimize handleProductPress
  const handleProductPress = useCallback(async (product: OdooProduct) => {
    // 🚀 OPTIMIZATION: Set modal states immediately for instant UI response
    setSelectedProduct(product);
    setShowLotDropdown(false);
    setQuantityInput('');
    setQuantityError('');
    setShowQuantityModal(true); // Show modal immediately

    // 🚀 OPTIMIZATION: Load lots asynchronously after modal is shown
    try {
      // Use performance service for caching lot data
      const cacheKey = `lots_${product.id}`;
      const cachedLots = PerformanceService.getInstance().getCache(cacheKey);
      
      if (cachedLots) {
        setAvailableLots(cachedLots);
        setSelectedLot(cachedLots[0] || null);
        return;
      }

      // 🚀 OPTIMIZATION: Use indexed query with specific product filter
      const productLots = await database.read(async () => {
        const lotsCollection = database.collections.get('product_lots');
        // Use indexed query for better performance
        const productSpecificLots = await lotsCollection
          .query(
            Q.where('product_id', product.id),
            Q.where('quantity', Q.gt(0))
          )
          .fetch();

        return productSpecificLots;
      });

      if (productLots.length > 0) {
        // 🚀 OPTIMIZATION: More efficient lot formatting
        const formattedLots = productLots.map((lot: any) => ({
          id: lot._raw.odoo_id,
          name: lot._raw.name,
          quantity: lot._raw.quantity || 0,
          product_id: lot._raw.product_id,
          expiration_date: lot._raw.expiration_date || null,
        }));

        // Cache the lots for quick access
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

  // 🚀 Optimized add product handler with instant response
  const handleAdd = useCallback((id: number) => {
    // Find product in filtered list for faster lookup
    const product = filteredProducts.find(p => p.id === id);
    if (!product) {
      return;
    }

    // Get existing items for this product
    const existingItems = currentItems.filter(item => item.id === id);
    
    if (existingItems.length === 0) {
      // No existing items, add new item with quantity 1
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
      
      // Update quantities display
      setQuantities(prev => ({ ...prev, [id]: 1 }));
    } else if (existingItems.length === 1) {
      // One existing item, increase quantity by 1
      const item = existingItems[0];
      const updatedItems = currentItems.map(orderItem =>
        orderItem.id === id && orderItem.lot_id === item.lot_id
          ? { ...orderItem, quantity: orderItem.quantity + 1, total: (orderItem.quantity + 1) * orderItem.lst_price }
          : orderItem
      );
      dispatch(setCurrentItems(updatedItems));
      
      // Update quantities display
      const newTotalQuantity = updatedItems
        .filter(orderItem => orderItem.id === id)
        .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
      setQuantities(prev => ({ ...prev, [id]: newTotalQuantity }));
    } else {
      // Multiple items (different lots), open modal to let user choose
      handleProductPress(product);
    }
  }, [filteredProducts, currentItems, dispatch, handleProductPress]);

  // 🚀 Optimized remove product handler with batched updates
  const handleRemove = useCallback((id: number) => {
    // Get all items for this product
    const productItems = currentItems.filter(item => item.id === id);

    if (productItems.length === 0) { return; }

    if (productItems.length === 1) {
      const item = productItems[0];
      
      if (item.quantity > 1) {
        // Decrease quantity - optimized update
        const updatedItems = currentItems.map(orderItem =>
          orderItem.id === id && orderItem.lot_id === item.lot_id
            ? { ...orderItem, quantity: orderItem.quantity - 1, total: (orderItem.quantity - 1) * orderItem.lst_price }
            : orderItem
        );
        dispatch(setCurrentItems(updatedItems));
        
        // 🚀 Immediate UI update
        const newTotalQuantity = updatedItems
          .filter(orderItem => orderItem.id === id)
          .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
        setQuantities(prev => ({ ...prev, [id]: newTotalQuantity }));
      } else {
        // Remove item completely
        const updatedItems = currentItems.filter(orderItem =>
          !(orderItem.id === id && orderItem.lot_id === item.lot_id)
        );
        dispatch(setCurrentItems(updatedItems));
        
        // 🚀 Immediate UI update
        const newTotalQuantity = updatedItems
          .filter(orderItem => orderItem.id === id)
          .reduce((sum, orderItem) => sum + orderItem.quantity, 0);
        setQuantities(prev => ({ ...prev, [id]: newTotalQuantity }));
      }
    } else {
      // Multiple items for this product (different lots), show selection modal
      Alert.alert(
        'Multiple Lots',
        'This product has multiple lots in the cart. Please use the Review modal to modify specific lot quantities.',
        [{ text: 'OK' }]
      );
    }
  }, [currentItems, dispatch]);

  // 🚀 Memoized product card component for optimal FlatList performance
  const ProductCard = React.memo(({ item, quantity }: { item: OdooProduct; quantity: number }) => {
    const isAvailable = (item.qty_available || 0) > 0;
    const isSelected = quantity > 0;
    
    // Debug: Log quantity display for products with tracking
    if (item.tracking && item.tracking !== 'none' && item.qty_available !== (item as any).original_qty_available) {
      console.log(`📦 Product "${item.name}": Lot Total=${item.qty_available}, Original=${(item as any).original_qty_available || 0}`);
    }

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

          <View style={[
            styles.qtyBadge,
            { backgroundColor: isAvailable ? '#28a745' : '#dc3545' },
          ]}>
            <Text style={styles.qtyBadgeText}>
              {item.qty_available || 0}
            </Text>
            {/* Debug indicator for lot-tracked products */}
            {item.tracking && item.tracking !== 'none' && (
              <View style={styles.lotIndicator}>
                <Text style={styles.lotIndicatorText}>L</Text>
              </View>
            )}
          </View>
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
    // Custom comparison to ensure re-render when quantity changes
    return (
      prevProps.item.id === nextProps.item.id &&
      prevProps.quantity === nextProps.quantity &&
      prevProps.item.qty_available === nextProps.item.qty_available
    );
  });

  // 🚀 Optimized renderItem function with direct quantity dependency
  const renderProduct = useCallback(({ item }: { item: OdooProduct }) => {
    const itemQuantity = quantities[item.id] || 0;
    return <ProductCard item={item} quantity={itemQuantity} />;
  }, [quantities]);

  // 🚀 Optimized keyExtractor
  const keyExtractor = useCallback((item: OdooProduct) => item.id.toString(), []);

  const handleBackPress = () => {
    Alert.alert(
      'Session Active',
      'You cannot go back while a session is active. Please close the session first.',
      [{ text: 'OK' }]
    );
  };

  useEffect(() => {
    if (showTargetsModal) {
      const fetchComprehensiveTargetData = async () => {
        setLoadingTargets(true);
        setTargetsError(null);
        
        try {
          const salesTargetService = SalesTargetService.getInstance();
          
          // Try to get cached comprehensive data first for instant loading
          const cachedComprehensiveAchievement = await salesTargetService.getCachedComprehensiveAchievement();
          if (cachedComprehensiveAchievement) {
            setComprehensiveAchievement(cachedComprehensiveAchievement);
            // Also set individual sales achievement for backward compatibility
            setSalesAchievement({
              daily_achievement: cachedComprehensiveAchievement.sales_daily_achievement,
              monthly_achievement: cachedComprehensiveAchievement.sales_monthly_achievement,
              daily_target: cachedComprehensiveAchievement.sales_daily_target,
              monthly_target: cachedComprehensiveAchievement.sales_monthly_target,
              achievement_percentage_daily: cachedComprehensiveAchievement.sales_achievement_percentage_daily,
              achievement_percentage_monthly: cachedComprehensiveAchievement.sales_achievement_percentage_monthly,
            });
          }
          
          // Always try to sync fresh data for debugging
          console.log('🔄 Force syncing all target data for debugging...');
          await salesTargetService.syncTargetData();
          
          // Fetch fresh comprehensive achievement data
          const comprehensiveData = await salesTargetService.fetchComprehensiveAchievement();
          setComprehensiveAchievement(comprehensiveData);
          
          // Set individual sales achievement for backward compatibility
          setSalesAchievement({
            daily_achievement: comprehensiveData.sales_daily_achievement,
            monthly_achievement: comprehensiveData.sales_monthly_achievement,
            daily_target: comprehensiveData.sales_daily_target,
            monthly_target: comprehensiveData.sales_monthly_target,
            achievement_percentage_daily: comprehensiveData.sales_achievement_percentage_daily,
            achievement_percentage_monthly: comprehensiveData.sales_achievement_percentage_monthly,
          });
          
          // Cache the fresh comprehensive data
          await salesTargetService.cacheComprehensiveAchievement(comprehensiveData);
          
        } catch (error) {
          console.error('❌ Error fetching comprehensive target data:', error);
          
          const errorMessage = error instanceof Error ? error.message : String(error);
          
          if (errorMessage.includes('404')) {
            setTargetsError('Target addons not found. Please install the required target addons.');
          } else {
            setTargetsError('Failed to load targets. Using cached data if available.');
            
            // Try to use cached data as fallback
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

  // Add state for validation
  const [quantityError, setQuantityError] = useState('');

  // Add validation function
  const validateQuantity = (inputQty: string, selectedLotData: any) => {
    const qty = parseFloat(inputQty) || 0;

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

  // 🚀 Optimized quantity input handler with debounced validation
  const [validationTimeout, setValidationTimeout] = useState<NodeJS.Timeout | null>(null);
  
  const handleQuantityInputChange = useCallback((value: string) => {
    // Sanitize input to allow only valid decimal numbers
    const sanitizedValue = value.replace(/[^0-9.]/g, ''); // Remove all non-numeric and non-decimal characters
    
    // Prevent multiple decimal points
    const parts = sanitizedValue.split('.');
    let finalValue = parts[0];
    if (parts.length > 1) {
      finalValue += '.' + parts.slice(1).join(''); // Keep only the first decimal point
    }
    
    // Immediately update input for responsive UI
    setQuantityInput(finalValue);
    
    // Clear previous validation timeout
    if (validationTimeout) {
      clearTimeout(validationTimeout);
    }
    
    // Debounce validation to avoid excessive processing
    const newTimeout = setTimeout(() => {
      if (availableLots.length > 0 && selectedLot) {
        validateQuantity(finalValue, selectedLot);
      } else if (availableLots.length === 0) {
        // For products without lots, validate against total available quantity
        const qty = parseFloat(finalValue) || 0;
        if (qty > (selectedProduct?.qty_available || 0)) {
          setQuantityError(`Maximum available quantity is ${selectedProduct?.qty_available || 0}`);
        } else if (qty <= 0 && finalValue.length > 0) {
          setQuantityError('Quantity must be greater than 0');
        } else {
          setQuantityError('');
        }
      }
    }, 150); // Reduced from 300ms to 150ms for faster response
    
    setValidationTimeout(newTimeout);
  }, [availableLots.length, selectedLot, selectedProduct?.qty_available, validationTimeout]);
  
  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (validationTimeout) {
        clearTimeout(validationTimeout);
      }
    };
  }, [validationTimeout]);

  // 🚀 Optimized lot selection handler with instant UI response
  const handleLotSelection = useCallback((lot: any) => {
    // Immediate UI updates for responsiveness
    setSelectedLot(lot);
    setShowLotDropdown(false);
    
    // Async validation to avoid blocking UI
    setTimeout(() => {
      if (quantityInput) {
        validateQuantity(quantityInput, lot);
      }
    }, 0);
  }, [quantityInput]);

  // ⚡ ULTRA-FAST confirm button state calculation
  const isConfirmDisabled = useMemo(() => {
    const qty = parseFloat(quantityInput) || 0;
    return !quantityInput || qty <= 0 || (availableLots.length > 0 && !selectedLot) || !!quantityError;
  }, [quantityInput, availableLots.length, selectedLot, quantityError]);

  // ⚡ ULTRA-FAST quantity confirmation with instant modal close
  const handleQuantityConfirm = useCallback(() => {
    if (!selectedProduct || !quantityInput || isConfirmDisabled) {
      return;
    }

    // Capture values before clearing state
    const productToProcess = selectedProduct;
    const quantityToProcess = parseFloat(quantityInput);
    const lotToProcess = selectedLot;
    
    // ⚡ INSTANT modal close - single state update
    setShowQuantityModal(false);
    
    // ⚡ IMMEDIATE cleanup and quantity update
    setShowLotDropdown(false);
    setQuantityInput('');
    setSelectedLot(null);
    setAvailableLots([]);
    setQuantityError('');
    
    // ⚡ INSTANT quantity update
    setQuantities(prev => ({
      ...prev,
      [productToProcess.id]: (prev[productToProcess.id] || 0) + quantityToProcess
    }));

    // ⚡ Process order data immediately without any delay
    const hasLotTracking = productToProcess.tracking === 'lot' || productToProcess.tracking === 'serial';
    const newTotal = productToProcess.lst_price * quantityToProcess;
    
    // Find existing item
    const existingItemIndex = currentItems.findIndex(item => 
      lotToProcess 
        ? (item.id === productToProcess.id && item.lot_id === lotToProcess.id)
        : (item.id === productToProcess.id && !item.lot_id)
    );

    if (existingItemIndex !== -1) {
      // Update existing item immediately
      const updatedItems = [...currentItems];
      updatedItems[existingItemIndex] = {
        ...updatedItems[existingItemIndex],
        quantity: quantityToProcess,
        total: newTotal,
        has_lot: hasLotTracking,
      } as OrderItem;

      dispatch(setCurrentItems(updatedItems));
    } else {
      // Add new item immediately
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

  // ⚡ ULTRA-FAST modal close handler
  const handleModalClose = useCallback(() => {
    // Clear timeout to prevent memory leaks
    if (validationTimeout) {
      clearTimeout(validationTimeout);
    }
    
    // ⚡ INSTANT modal close
    setShowQuantityModal(false);
    
    // ⚡ IMMEDIATE state cleanup
    setShowLotDropdown(false);
    setQuantityError('');
    setQuantityInput('');
    setSelectedLot(null);
    setAvailableLots([]);
  }, [validationTimeout]);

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

  // 🖨️ Bluetooth Printer Handlers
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

  // 🖨️ Refresh printer status when modal opens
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
        {/* Modern Header Section with Enhanced Design */}
        <View style={styles.header}>
          {/* Left Section: Session & User Info */}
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
                
                {/* Status indicators - show conditionally based on screen size */}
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
              
              {/* Last sync time - show on all screens */}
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
          
          {/* Right Section: Status & Actions */}
          <View style={styles.headerRight}>
            
            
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
            <TouchableOpacity 
              style={[styles.menuIcon, isSmallScreen && styles.menuIconSmall]} 
              onPress={() => setShowActionModal(true)}
              activeOpacity={0.8}
            >
              <MenuIcon width={isSmallScreen ? 20 : 24} height={isSmallScreen ? 20 : 24} color="#875A7B" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Products Title with Elegant Design */}
        <View style={styles.titleContainer}>
          <Text style={[styles.title, isSmallScreen && styles.titleSmall]}>🛍️ Products</Text>
          <View style={styles.headerRightSection}>
            {/* Search Icon */}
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
                color="#875A7B" 
              />
            </TouchableOpacity>
            {/* 🖨️ Printer Settings Icon */}
            <TouchableOpacity
              style={[styles.printerIconButton, isSmallScreen && styles.printerIconButtonSmall]}
              onPress={() => setShowPrinterModal(true)}
              activeOpacity={0.7}
            >
              <PrintIcon 
                width={isSmallScreen ? 18 : 20} 
                height={isSmallScreen ? 18 : 20} 
                color={printerStatus.isConnected ? '#28a745' : '#875A7B'} 
              />
              {printerStatus.isConnected && (
                <View style={styles.printerConnectedDot} />
              )}
            </TouchableOpacity>
            {/* Online/Offline Status Indicator */}
            <View style={[styles.connectionIndicator, isSmallScreen && styles.connectionIndicatorSmall]}>
              <View style={[
                styles.connectionDot, 
                { backgroundColor: isOnline ? '#28a745' : '#dc3545' }
              ]} />
              {!isSmallScreen && (
                <Text style={[styles.connectionText, { color: isOnline ? '#28a745' : '#dc3545' }]}>
                  {isOnline ? 'Online' : 'Offline'}
                </Text>
              )}
            </View>
          </View>
        </View>
        
        {/* Search Bar */}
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
          keyExtractor={keyExtractor}
          numColumns={numColumns}
          key={`${numColumns}-${screenWidth}`} // Force re-render when columns change
          contentContainerStyle={{ 
            paddingBottom: 100, // Increased padding for better visibility
            paddingHorizontal: 8,
            paddingTop: 8
          }}
          // 🚀 OPTIMIZATION: Add performance optimization props
          initialNumToRender={numColumns * 4} // Show 4 rows initially
          maxToRenderPerBatch={numColumns * 2} // Render 2 rows per batch
          windowSize={10} // Keep 10 screens worth of items in memory
          removeClippedSubviews={true} // Remove off-screen items from memory
          getItemLayout={(data, index) => ({
            length: 190, // Updated to match new card height + margin
            offset: 190 * Math.floor(index / numColumns),
            index,
          })}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#875A7B']}
            />
          }
          renderItem={renderProduct}
        />
      )}

      {/* ⚡ Ultra-Fast Quantity Input Modal */}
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
                keyboardType="decimal-pad"
                value={quantityInput}
                onChangeText={handleQuantityInputChange}
                placeholder="Enter quantity (e.g., 1.5)"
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

      {/* Bottom Navigation */}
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
                  {/* Product Information - 4/5 width for better readability */}
                  <View style={styles.productInfoContainer}>
                    <Text style={styles.orderItemName} numberOfLines={2}>{item.name}</Text>
                    {item.lot_name && (
                      <Text style={styles.lotInfoText}>
                        Lot: {item.lot_name}
                      </Text>
                    )}
                    {/* Show quantity inline with product info for mobile */}
                    <Text style={styles.inlineQuantityText}>
                      Quantity: {item.quantity}
                    </Text>
                  </View>
                  
                  {/* Remove Button - 1/5 width */}
                  <View style={styles.removeButtonContainer}>
                    <TouchableOpacity
                      onPress={() => handleRemoveItem(index, item.id)}
                      style={styles.removeItemButton}
                      activeOpacity={0.7}
                    >
                      <TrashIcon width={16} height={16} color="#fff" strokeWidth={2} />
                    </TouchableOpacity>
                  </View>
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
            
            {/* Download Report Button */}
            <TouchableOpacity
              style={[styles.reportButton, { marginBottom: 12 }]}
              onPress={handleDownloadReport}
              disabled={downloadingReport || closing}
            >
              <Text style={styles.reportButtonText}>
                {downloadingReport ? 'Generating PDF...' : 'Download Stock Report (PDF)'}
              </Text>
            </TouchableOpacity>
            
            {/* Bluetooth Stock Report Button */}
            <TouchableOpacity
              style={[styles.reportButton, { backgroundColor: '#2196f3', marginBottom: 12 }]}
              onPress={handleBluetoothStockReport}
              disabled={downloadingReport || closing}
            >
              <Text style={styles.reportButtonText}>
                {downloadingReport ? 'Printing...' : 'Print Stock Report (Bluetooth)'}
              </Text>
            </TouchableOpacity>
            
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
            {/* Sync Status Header */}
            {pendingNotVisitCount > 0 && (
              <View style={{
                backgroundColor: isOnline ? '#FFF3CD' : '#F8D7DA',
                padding: 12,
                borderBottomWidth: 1,
                borderBottomColor: '#eee',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <Text style={{
                  fontSize: 14,
                  color: isOnline ? '#856404' : '#721C24',
                  textAlign: 'center',
                  fontWeight: '500',
                }}>
                  📋 {pendingNotVisitCount} pending not visit reason{pendingNotVisitCount !== 1 ? 's' : ''}
                  {isOnline ? ' (will sync automatically)' : ' (waiting for connection)'}
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={{ padding: 20, borderBottomWidth: 1, borderBottomColor: '#eee' }}
              onPress={() => {
                setShowActionModal(false);
                navigation.navigate('PaymentsPreview', { sessionId });
              }}
            >
              <Text style={{ fontSize: 18, color: '#875A7B', textAlign: 'center' }}>Payments Preview</Text>
            </TouchableOpacity>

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

            {/* <TouchableOpacity
              style={{ padding: 20, borderBottomWidth: 1, borderBottomColor: '#eee' }}
              onPress={() => {
                setShowActionModal(false);
                navigation.navigate('TodaysOrders');
              }}
            >
            <Text style={{ fontSize: 18, color: '#875A7B', textAlign: 'center' }}>Today Orders</Text>
            </TouchableOpacity> */}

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
              style={{ padding: 20, borderBottomWidth: 1, borderBottomColor: '#eee' }}
              onPress={async () => {
                setShowActionModal(false);
                await loadCustomersForModal();
                setShowCustomerNotVisitModal(true);
              }}
            >
              <Text style={{ fontSize: 18, color: '#875A7B', textAlign: 'center' }}>Customer Not Visit</Text>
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
                syncWithServer(); // Manual sync
              }}
              disabled={!isOnline}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{
                  fontSize: 18,
                  color: isOnline ? '#875A7B' : '#ccc',
                  textAlign: 'center',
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

      {/* Comprehensive Targets Modal */}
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
              <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                <ActivityIndicator size="large" color="#C77BAD" />
                <Text style={{ marginTop: 12, color: '#666' }}>Loading targets...</Text>
              </View>
            ) : targetsError ? (
              <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                <Text style={{ color: '#dc3545', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                  {targetsError}
                </Text>
                {targetsError && (
                  <View style={{ backgroundColor: '#e7f3ff', padding: 12, borderRadius: 8, marginBottom: 16 }}>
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
                        borderRadius: 4, 
                        marginTop: 8,
                        alignSelf: 'center'
                      }}
                      onPress={() => {
                        // You could add a method to fetch installation status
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
                  <Text style={{ color: '#666', fontSize: 12 }}>
                    {targetsError.includes('addon not found') ? 'Showing demo data' : 'Showing cached data'}
                  </Text>
                )}
              </View>
            ) : null}

            {/* Target Type Tabs */}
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

                {/* Sales Value Target Content */}
                {selectedTargetTab === 'sales' && (
                  <ScrollView style={styles.targetContent}>
                    {comprehensiveAchievement.sales_daily_target === 0 && comprehensiveAchievement.sales_monthly_target === 0 ? (
                      <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                        <Text style={{ color: '#dc3545', fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 }}>
                          No Sales Value Targets Set
                        </Text>
                        <Text style={{ color: '#6c757d', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                          No sales value targets have been assigned to your user account.
                        </Text>
                        <View style={{ backgroundColor: '#fff3cd', padding: 12, borderRadius: 8, marginBottom: 16 }}>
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
                        {/* Daily Sales Target */}
                        {comprehensiveAchievement.sales_daily_target > 0 && (
                          <View style={{ marginBottom: 24 }}>
                            <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily Sales Value Target</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                                <View 
                                  style={{ 
                                    width: `${Math.min(comprehensiveAchievement.sales_achievement_percentage_daily, 100)}%`, 
                                    height: 10, 
                                    backgroundColor: comprehensiveAchievement.sales_achievement_percentage_daily >= 100 ? '#28a745' : '#4a90e2', 
                                    borderRadius: 5 
                                  }} 
                                />
                              </View>
                              <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                {comprehensiveAchievement.sales_achievement_percentage_daily.toFixed(1)}%
                              </Text>
                            </View>
                            <Text style={{ fontSize: 14, color: '#666', marginBottom: 4 }}>
                              Achieved: LKR {comprehensiveAchievement.sales_daily_achievement.toFixed(2)} / LKR {comprehensiveAchievement.sales_daily_target.toFixed(2)}
                            </Text>
                            <Text style={{ fontSize: 12, color: comprehensiveAchievement.sales_achievement_percentage_daily >= 100 ? '#28a745' : '#6c757d' }}>
                              {comprehensiveAchievement.sales_achievement_percentage_daily >= 100 
                                ? 'Daily target achieved!' 
                                : `LKR ${(comprehensiveAchievement.sales_daily_target - comprehensiveAchievement.sales_daily_achievement).toFixed(2)} remaining`}
                            </Text>
                          </View>
                        )}

                        {/* Monthly Sales Target */}
                        {comprehensiveAchievement.sales_monthly_target > 0 && (
                          <View style={{ marginBottom: 24 }}>
                            <Text style={styles.monthlyTargetTitle}>Monthly Sales Value Target</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                                <View 
                                  style={{ 
                                    width: `${Math.min(comprehensiveAchievement.sales_achievement_percentage_monthly, 100)}%`, 
                                    height: 10, 
                                    backgroundColor: comprehensiveAchievement.sales_achievement_percentage_monthly >= 100 ? '#28a745' : '#C77BAD', 
                                    borderRadius: 5 
                                  }} 
                                />
                              </View>
                              <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                {comprehensiveAchievement.sales_achievement_percentage_monthly.toFixed(1)}%
                              </Text>
                            </View>
                            <Text style={{ fontSize: 14, color: '#666', marginBottom: 4 }}>
                              Achieved: LKR {comprehensiveAchievement.sales_monthly_achievement.toFixed(2)} / LKR {comprehensiveAchievement.sales_monthly_target.toFixed(2)}
                            </Text>
                            <Text style={{ fontSize: 12, color: comprehensiveAchievement.sales_achievement_percentage_monthly >= 100 ? '#28a745' : '#6c757d' }}>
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

                {/* Bill Count Target Content */}
                {selectedTargetTab === 'bills' && (
                  <ScrollView style={styles.targetContent}>
                    {comprehensiveAchievement.bill_daily_target === 0 && comprehensiveAchievement.bill_monthly_target === 0 ? (
                      <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                        <Text style={{ color: '#dc3545', fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 }}>
                          No Bill Count Targets Set
                        </Text>
                        <Text style={{ color: '#6c757d', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                          No bill count targets have been assigned to your user account.
                        </Text>
                        <View style={{ backgroundColor: '#fff3cd', padding: 12, borderRadius: 8, marginBottom: 16 }}>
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
                        {/* Daily Bill Target */}
                        {comprehensiveAchievement.bill_daily_target > 0 && (
                          <View style={{ marginBottom: 24 }}>
                            <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily Bill Count Target</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                                <View 
                                  style={{ 
                                    width: `${Math.min(comprehensiveAchievement.bill_achievement_percentage_daily, 100)}%`, 
                                    height: 10, 
                                    backgroundColor: comprehensiveAchievement.bill_achievement_percentage_daily >= 100 ? '#28a745' : '#ff6b35', 
                                    borderRadius: 5 
                                  }} 
                                />
                              </View>
                              <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                {comprehensiveAchievement.bill_achievement_percentage_daily.toFixed(1)}%
                              </Text>
                            </View>
                            <Text style={{ fontSize: 14, color: '#666', marginBottom: 4 }}>
                              Achieved: {comprehensiveAchievement.bill_daily_achievement} / {comprehensiveAchievement.bill_daily_target} bills
                            </Text>
                            <Text style={{ fontSize: 12, color: comprehensiveAchievement.bill_achievement_percentage_daily >= 100 ? '#28a745' : '#6c757d' }}>
                              {comprehensiveAchievement.bill_achievement_percentage_daily >= 100 
                                ? 'Daily target achieved!' 
                                : `${(comprehensiveAchievement.bill_daily_target - comprehensiveAchievement.bill_daily_achievement)} bills remaining`}
                            </Text>
                          </View>
                        )}

                        {/* Monthly Bill Target */}
                        {comprehensiveAchievement.bill_monthly_target > 0 && (
                          <View style={{ marginBottom: 24 }}>
                            <Text style={styles.monthlyTargetTitle}>Monthly Bill Count Target</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                                <View 
                                  style={{ 
                                    width: `${Math.min(comprehensiveAchievement.bill_achievement_percentage_monthly, 100)}%`, 
                                    height: 10, 
                                    backgroundColor: comprehensiveAchievement.bill_achievement_percentage_monthly >= 100 ? '#28a745' : '#ff6b35', 
                                    borderRadius: 5 
                                  }} 
                                />
                              </View>
                              <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                {comprehensiveAchievement.bill_achievement_percentage_monthly.toFixed(1)}%
                              </Text>
                            </View>
                            <Text style={{ fontSize: 14, color: '#666', marginBottom: 4 }}>
                              Achieved: {comprehensiveAchievement.bill_monthly_achievement} / {comprehensiveAchievement.bill_monthly_target} bills
                            </Text>
                            <Text style={{ fontSize: 12, color: comprehensiveAchievement.bill_achievement_percentage_monthly >= 100 ? '#28a745' : '#6c757d' }}>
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

                {/* SKU Value Target Content */}
                {selectedTargetTab === 'sku' && (
                  <ScrollView style={styles.targetContent}>
                    {comprehensiveAchievement.sku_daily_target === 0 && comprehensiveAchievement.sku_monthly_target === 0 ? (
                      <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                        <Text style={{ color: '#dc3545', fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 }}>
                          No SKU Value Targets Set
                        </Text>
                        <Text style={{ color: '#6c757d', fontSize: 14, textAlign: 'center', marginBottom: 16 }}>
                          No SKU value targets have been assigned to your user account.
                        </Text>
                        <View style={{ backgroundColor: '#fff3cd', padding: 12, borderRadius: 8, marginBottom: 16 }}>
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
                        {/* Daily SKU Target */}
                        {comprehensiveAchievement.sku_daily_target > 0 && (
                          <View style={{ marginBottom: 24 }}>
                            <Text style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 8 }}>Daily SKU Target</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                                <View 
                                  style={{ 
                                    width: `${Math.min(comprehensiveAchievement.sku_achievement_percentage_daily, 100)}%`, 
                                    height: 10, 
                                    backgroundColor: comprehensiveAchievement.sku_achievement_percentage_daily >= 100 ? '#28a745' : '#8b5cf6', 
                                    borderRadius: 5 
                                  }} 
                                />
                              </View>
                              <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                {comprehensiveAchievement.sku_achievement_percentage_daily.toFixed(1)}%
                              </Text>
                            </View>
                            <Text style={{ fontSize: 14, color: '#666', marginBottom: 4 }}>
                              Average SKU per Order: {comprehensiveAchievement.sku_daily_achievement.toFixed(1)} / {comprehensiveAchievement.sku_daily_target.toFixed(1)}
                            </Text>
                            <Text style={{ fontSize: 12, color: comprehensiveAchievement.sku_achievement_percentage_daily >= 100 ? '#28a745' : '#6c757d' }}>
                              {comprehensiveAchievement.sku_achievement_percentage_daily >= 100 
                                ? 'Daily target achieved!' 
                                : `${(comprehensiveAchievement.sku_daily_target - comprehensiveAchievement.sku_daily_achievement).toFixed(1)} more SKU per order needed`}
                            </Text>
                          </View>
                        )}

                        {/* Monthly SKU Target */}
                        {comprehensiveAchievement.sku_monthly_target > 0 && (
                          <View style={{ marginBottom: 24 }}>
                            <Text style={styles.monthlyTargetTitle}>Monthly SKU Target</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <View style={{ flex: 1, height: 10, backgroundColor: '#eee', borderRadius: 5, marginRight: 8 }}>
                                <View 
                                  style={{ 
                                    width: `${Math.min(comprehensiveAchievement.sku_achievement_percentage_monthly, 100)}%`, 
                                    height: 10, 
                                    backgroundColor: comprehensiveAchievement.sku_achievement_percentage_monthly >= 100 ? '#28a745' : '#8b5cf6', 
                                    borderRadius: 5 
                                  }} 
                                />
                              </View>
                              <Text style={{ fontSize: 16, fontWeight: 'bold' }}>
                                {comprehensiveAchievement.sku_achievement_percentage_monthly.toFixed(1)}%
                              </Text>
                            </View>
                            <Text style={{ fontSize: 14, color: '#666', marginBottom: 4 }}>
                              Average SKU per Order: {comprehensiveAchievement.sku_monthly_achievement.toFixed(1)} / {comprehensiveAchievement.sku_monthly_target.toFixed(1)}
                            </Text>
                            <Text style={{ fontSize: 12, color: comprehensiveAchievement.sku_achievement_percentage_monthly >= 100 ? '#28a745' : '#6c757d' }}>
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

                {/* Last Updated */}
                <View style={{ backgroundColor: '#f8f9fa', padding: 12, borderRadius: 8, marginBottom: 16 }}>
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

      {/* Customer Not Visit Modal */}
      <CustomerNotVisitModal
        visible={showCustomerNotVisitModal}
        onClose={() => {
          setShowCustomerNotVisitModal(false);
          updatePendingCount(); // Refresh pending count after closing
        }}
        customers={customers}
      />

      {/* Auto-sync Toast Notification */}
      {autoSyncToast && (
        <View style={styles.toastContainer}>
          <View style={styles.toastContent}>
            <ActivityIndicator size="small" color="#fff" style={styles.toastIcon} />
            <Text style={styles.toastText}>{autoSyncToast}</Text>
          </View>
        </View>
      )}

      {/* 🖨️ Bluetooth Printer Settings Modal */}
      {showPrinterModal && (
        <View style={styles.printerModalOverlay}>
          <View style={styles.printerModal}>
            <View style={styles.printerModalHeader}>
              <Text style={styles.printerModalTitle}>Bluetooth Printer Settings</Text>
              <TouchableOpacity onPress={() => setShowPrinterModal(false)}>
                <Text style={styles.closeModalButton}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Current Printer Status */}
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

            {/* Available Printers */}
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
                        <ActivityIndicator size="small" color="#875A7B" />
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
  safeArea: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    // Dynamic padding will be applied via useSafeAreaInsets
  },
  monthlyTargetTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  targetTabs: {
    flexDirection: 'row',
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    marginBottom: 16,
    overflow: 'hidden',
  },
  targetTab: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  activeTargetTab: {
    backgroundColor: '#C77BAD',
  },
  targetTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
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
    backgroundColor: '#f8f9fa',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    zIndex: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0, // Allow flex to shrink content
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0, // Prevent shrinking of right side
  },
  closeSessionButton: {
    backgroundColor: '#dc3545',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 1,
    shadowColor: '#dc3545',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  closeSessionButtonText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  syncButton: {
    backgroundColor: '#f8f9fa',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
    borderWidth: 1,
    borderColor: '#007AFF',
  },
  syncButtonSmall: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  syncButtonDisabled: {
    backgroundColor: '#e9ecef',
    borderColor: '#dee2e6',
  },
  syncButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  syncButtonText: {
    fontSize: 14,
    color: '#007AFF',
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
    color: '#875A7B',
  },
  menuIcon: {
    padding: 10,
    backgroundColor: '#f8f9fa',
    borderWidth: 1.5,
    borderColor: '#875A7B',
    borderRadius: 10,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  // Responsive styles for small screens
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
    borderColor: '#e9ecef',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  connectionIndicatorSmall: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  connectionDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 1,
    elevation: 2,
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
    borderRadius: 8,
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
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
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
    backgroundColor: '#f8f9fa',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#e9ecef',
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
    backgroundColor: '#f8f9fa',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#e9ecef',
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
    borderRadius: 4,
    backgroundColor: '#28a745',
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
    borderBottomColor: '#e9ecef',
    gap: 8,
  },
  searchBarContainerSmall: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    height: 40,
    backgroundColor: '#f8f9fa',
    borderRadius: 20,
    paddingHorizontal: 16,
    fontSize: 14,
    color: '#212529',
    borderWidth: 1,
    borderColor: '#e9ecef',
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
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#875A7B',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    elevation: 2,
    shadowColor: '#875A7B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
  },
  orderSummaryText: {
    fontSize: 20,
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
  reportButton: {
    backgroundColor: '#4CAF50',
    padding: 12,
    borderRadius: 5,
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
    margin: 6,
    backgroundColor: '#fff',
    borderRadius: 10,
    alignItems: 'center',
    padding: 10,
    elevation: 2,
    maxWidth: 200,
    minHeight: 180, // Increased height to show all content
  },
  productImageContainer: {
    position: 'relative',
    width: '60%',
    aspectRatio: 1,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 8,
    alignSelf: 'center',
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
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  qtyBadgeText: {
    color: '#fff',
    fontSize: 12, // Increased font size for better visibility
    fontWeight: 'bold',
  },
  lotIndicator: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#007bff',
    borderRadius: 6,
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
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 4,
    fontSize: 14, // Increased font size for better visibility
    lineHeight: 18,
    color: '#333', // Ensure good contrast
  },
  productPrice: {
    color: '#C77BAD',
    marginBottom: 8,
    fontSize: 14, // Increased font size
    fontWeight: '600',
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
  selectedBadge: {
    backgroundColor: '#C77BAD',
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
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    borderTopWidth: 1,
    borderTopColor: '#e9ecef',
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
  paymentButtonProcessing: {
    backgroundColor: '#34495e',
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
    borderRadius: 10,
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
    borderBottomColor: '#eee',
    minHeight: 60,
  },
  orderItemName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#2c3e50',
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
    backgroundColor: '#dc3545',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 6,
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
    color: '#2c3e50',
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
  preloadingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#6c757d',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  preloadingText: {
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
  
  // 🖨️ Bluetooth Printer Modal Styles
  printerModalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  printerModal: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 20,
    width: '90%',
    maxHeight: '80%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  printerModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    paddingBottom: 12,
  },
  printerModalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  closeModalButton: {
    fontSize: 28,
    color: '#666',
    fontWeight: 'bold',
    paddingHorizontal: 8,
  },
  printerStatusSection: {
    marginBottom: 20,
    padding: 12,
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
  },
  printerSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  connectedPrinterInfo: {
    padding: 12,
    backgroundColor: '#d4edda',
    borderRadius: 6,
    borderLeftWidth: 4,
    borderLeftColor: '#28a745',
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
    borderRadius: 6,
    borderLeftWidth: 4,
    borderLeftColor: '#dc3545',
  },
  printerActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  testPrintButton: {
    flex: 1,
    backgroundColor: '#875A7B',
    padding: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  testPrintButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  disconnectButton: {
    flex: 1,
    backgroundColor: '#dc3545',
    padding: 10,
    borderRadius: 6,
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
    backgroundColor: '#875A7B',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  scanButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  printerList: {
    maxHeight: 200,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 6,
    padding: 8,
  },
  noPrintersText: {
    fontSize: 14,
    color: '#666',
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
    backgroundColor: '#f8f9fa',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  printerItemName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  printerItemAddress: {
    fontSize: 13,
    color: '#666',
  },
  connectText: {
    fontSize: 14,
    color: '#875A7B',
    fontWeight: '600',
  },
  instructionsSection: {
    padding: 12,
    backgroundColor: '#e7f3ff',
    borderRadius: 6,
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

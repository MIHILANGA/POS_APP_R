import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  FlatList,
  Alert,
  StatusBar,
  Platform,
  TextInput,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomerListModal from '../components/CustomerListModal';
import FreeIssueModal from '../components/FreeIssueModal';
import RefundProductModal from '../components/RefundProductModal';
import FreeItemSelectionModal from '../components/FreeItemSelectionModal';
import LotNumberModal from '../components/LotNumberModal';
import RefundReasonModal from '../components/RefundReasonModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSelector, useDispatch } from 'react-redux';
import {
  setCurrentItems,
  selectSessionInfo,
  selectCurrentItems,
  selectCustomerDiscount,
  selectOrderTotals,
  setCustomerDiscount,
  clearCustomerDiscount,
} from '../store/orderSlice';
import PricelistService from '../services/PricelistService';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import FreeIssueService from '../services/FreeIssueService';
import CustomerDiscountService, { CustomerDiscountRule } from '../services/CustomerDiscountService';
import { findBestDiscountRule, hasDiscountApplied, updateOrderItemsWithDiscount, restoreOriginalPrices } from '../utils/discountUtils';
import { debugDiscountService, testDiscountCalculation } from '../utils/discountDebug';
import { updateProductQuantityByOdooId } from '../database/repo/ProductRepo';
import {
  ArrowLeftIcon,
  UserIcon,
  GiftIcon,
  TrashIcon,
  DollarSignIcon,
  PercentIcon,
  TagIcon,
  MenuIcon,
} from '../components/common/SvgIcons';

interface FreeIssueItem {
  id: number;
  name: string;
  image_128?: string;
  quantity: number;
  categ_id: [number, string];
  tracking?: string;
  // Add lot information
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  pack_lot_ids?: Array<{
    lot_id: number;
    lot_name: string;
    quantity: number;
  }>;
  // Add rule tracking to identify which promotion rule this item came from
  ruleId?: number;
  ruleDescription?: string;
}

interface OrderItem {
  id: number;
  name: string;
  quantity: number;
  lst_price: number;
  total: number;
  image_128?: string;
  isFreeItem?: boolean; // Add flag to track free items
  // Add lot information for Odoo POS compatibility
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  has_lot?: boolean; // 🆕 Add has_lot field for lot tracking
  tracking?: string; // 🆕 Add tracking field
  pack_lot_ids?: Array<{
    lot_id: number;
    lot_name: string;
    quantity: number;
  }>;
  // Add rule tracking for free items
  ruleId?: number;
  ruleDescription?: string;
  // Add refund reason for refund items
  refundReason?: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage';
}

interface Customer {
  id: number;
  name: string;
  address?: string;
  total_due?: number;
  property_product_pricelist?: number;
  pricelist_name?: string;
}

interface OrderLineScreenProps {
  route: any;
  navigation: any;
}

const OrderLineScreen: React.FC<OrderLineScreenProps> = ({ route, navigation }) => {
  const dispatch = useDispatch();

  // Use the correct selector to get complete order items with lot info
  const orderItems = useSelector(selectCurrentItems);
  const { register, sessionId } = useSelector(selectSessionInfo);
  const customerDiscount = useSelector(selectCustomerDiscount);
  const orderTotals = useSelector(selectOrderTotals);

  // 🚀 Stable memoization to prevent constant re-renders
  const memoizedOrderItems = useMemo(() => {
    return orderItems.map((item, index) => ({
      ...item,
      itemKey: item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`,
      displayPrice: item.lst_price || 0,
      displayTotal: item.total || (item.quantity * (item.lst_price || 0)),
    }));
  }, [orderItems]); // Depend on full orderItems to catch quantity/price changes

  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [inputMode, setInputMode] = useState<'qty' | 'disc' | 'price'>('qty');
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showFreeIssueModal, setShowFreeIssueModal] = useState(false);
  const [hasFreeItems, setHasFreeItems] = useState(false);
  const [showMoreDropdown, setShowMoreDropdown] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showLotModal, setShowLotModal] = useState(false);
  const [showFreeItemSelectionModal, setShowFreeItemSelectionModal] = useState(false);
  const [refundType, setRefundType] = useState<'item' | 'cash'>('item');
  const [selectedRefundProduct, setSelectedRefundProduct] = useState<any>(null);
  const [pendingRefundData, setPendingRefundData] = useState<{product: any, lotNumber: string, quantity: number} | null>(null);
  const [isKeypadMinimized, setIsKeypadMinimized] = useState(false);
  
  // 🔄 Refund reason state - now handled per product
  const [showRefundReasonModal, setShowRefundReasonModal] = useState(false);
  const [currentRefundReason, setCurrentRefundReason] = useState<'expired' | 'factory_damage' | 'finished_good' | 'transport_damage' | null>(null);
  
  // 💰 Manual discount state
  const [showManualDiscountModal, setShowManualDiscountModal] = useState(false);
  const [manualDiscountType, setManualDiscountType] = useState<'percentage' | 'amount'>('percentage');
  const [manualDiscountValue, setManualDiscountValue] = useState<number>(0);
  const [manualDiscountPercentage, setManualDiscountPercentage] = useState<number>(0);
  const [manualDiscountAmount, setManualDiscountAmount] = useState<number>(0);

  // � Discount-related state
  const [customerDiscountRules, setCustomerDiscountRules] = useState<CustomerDiscountRule[]>([]);
  const [discountCalculating, setDiscountCalculating] = useState(false);

  // �🚀 Performance optimizations for input handling with refs
  const pendingUpdatesRef = useRef<{[key: string]: any}>({});
  const discountCalculatingRef = useRef(false);
  const lastDiscountCalculationRef = useRef<{customerId: number, total: number} | null>(null);
  
  // 🚀 Pricing cache to avoid repeated calculations
  const [pricingCache, setPricingCache] = useState<Map<string, number>>(new Map());
  
  // 🚀 Optimized refs for avoiding unnecessary re-renders
  const customerPricingAppliedRef = useRef(false);
  const lastCustomerIdRef = useRef<number | null>(null);
  
  // 🔒 Add refs to track manual edits and prevent overrides
  const manuallyEditedItemsRef = useRef<Set<string>>(new Set());
  const isManualEditInProgressRef = useRef(false);

  // 🚀 Optimized calculateCustomerPrice with caching
  const calculateCustomerPrice = useCallback(async (productId: number, basePrice: number, quantity: number = 1): Promise<number> => {
    try {
      if (!selectedCustomer?.property_product_pricelist) {
        return basePrice; // Return base price if customer has no pricelist
      }

      // 🚀 Check cache first
      const cacheKey = `${productId}_${selectedCustomer.property_product_pricelist}_${quantity}_${basePrice}`;
      if (pricingCache.has(cacheKey)) {
        return pricingCache.get(cacheKey)!;
      }

      const pricelistService = PricelistService.getInstance();
      const customerPrice = await pricelistService.calculateProductPrice(
        productId,
        selectedCustomer.property_product_pricelist,
        quantity,
        basePrice
      );

      // 🚀 Cache the result efficiently
      setPricingCache(prev => {
        const newCache = new Map(prev);
        newCache.set(cacheKey, customerPrice);
        return newCache;
      });

      // Price rule applied successfully (no logging for performance)

      return customerPrice;
    } catch (error) {
      console.error('Error calculating customer price:', error);
      return basePrice; // Return base price on error
    }
  }, [selectedCustomer, pricingCache]);

  // Ultra-optimized customer pricing application with bulk processing
  const applyCustomerPricing = useCallback(async () => {
    const startTime = performance.now();
    
    if (!selectedCustomer?.property_product_pricelist || orderItems.length === 0) {
      return;
    }

    // 🔒 Skip if manual edit is in progress
    if (isManualEditInProgressRef.current) {
      return;
    }

    try {
      // Pre-filter items that need pricing (exclude free items, already processed items, and manually edited items)
      const itemsNeedingPricing = orderItems.filter((item, index) => {
        const itemKey = item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`;
        return !item.isFreeItem && 
               !(item as any).hasCustomerPricing && 
               !manuallyEditedItemsRef.current.has(itemKey);
      });

      if (itemsNeedingPricing.length === 0) {
        return; // Early exit if no items need pricing
      }

      // Bulk fetch all products in a single database query
      const productIds = itemsNeedingPricing.map(item => item.id);
      const productsCollection = database.collections.get('products');
      
      // Single query to get all products
      const products = await productsCollection
        .query(Q.where('odoo_id', Q.oneOf(productIds)))
        .fetch();

      // Create product lookup map for O(1) access
      const productMap = new Map<number, any>();
      for (const product of products) {
        productMap.set((product as any)._raw.odoo_id, product);
      }

      // Process items with optimized pricing calculation
      const updatedItems = await Promise.all(
        orderItems.map(async (item, index) => {
          // Skip free items - they should always remain at 0 price
          if (item.isFreeItem) {
            return item;
          }

          // 🔄 Skip refund items - they should maintain their specific refund pricing
          if (item.name.startsWith('[CASH-REFUND]') || item.name.startsWith('[ITEM-REFUND]') || item.quantity < 0) {
            return item;
          }

          // Skip items that already have customer pricing applied
          if ((item as any).hasCustomerPricing) {
            return item;
          }

          // 🔒 Skip manually edited items
          const itemKey = item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`;
          if (manuallyEditedItemsRef.current.has(itemKey)) {
            return { ...item, hasCustomerPricing: true }; // Mark as processed but don't change price
          }

          // Get product from pre-fetched map
          const product = productMap.get(item.id);
          if (!product) {
            // Mark as processed even if product not found
            return { ...item, hasCustomerPricing: true };
          }

          const basePrice = (product as any)._raw.lst_price || item.lst_price;

          // Calculate customer-specific price
          const customerPrice = await calculateCustomerPrice(item.id, basePrice, item.quantity);

          // Update item with new price and mark as processed
          if (customerPrice !== item.lst_price) {
            return {
              ...item,
              lst_price: customerPrice,
              total: item.quantity * customerPrice,
              hasCustomerPricing: true,
            };
          }

          // Mark as processed even if price didn't change
          return {
            ...item,
            hasCustomerPricing: true,
          };
        })
      );

      // Update Redux store with new prices
      React.startTransition(() => {
        dispatch(setCurrentItems(updatedItems));
      });

    } catch (error) {
      console.error('Error applying customer pricing:', error);
    } finally {
      // Performance monitoring removed for better performance
    }
  }, [selectedCustomer, orderItems, dispatch, calculateCustomerPrice]);

  // Load saved customer and free items state
  useEffect(() => {
    loadSavedData();
  }, []);

  // Removed automatic discount application - discount is now manual only



  const loadSavedData = async () => {
    try {
      // DON'T load order items from AsyncStorage - use Redux instead
      // The data is already in Redux from ProductScreen

      // Only load customer and free items state
      const savedData = await AsyncStorage.getItem('orderLineData');
      if (savedData) {
        const { customer, freeItems } = JSON.parse(savedData);
        setSelectedCustomer(customer);
        setHasFreeItems(freeItems);
      }
    } catch (error) {
      console.error('Error loading saved data:', error);
    }
  };

  const saveData = useCallback(async () => {
    try {
      const dataToSave = {
        customer: selectedCustomer,
        freeItems: hasFreeItems,
      };
      await AsyncStorage.setItem('orderLineData', JSON.stringify(dataToSave));
    } catch (error) {
      console.error('Error saving data:', error);
    }
  }, [selectedCustomer, hasFreeItems]);

  useEffect(() => {
    // Debounce save operation to prevent excessive saves
    const timeoutId = setTimeout(() => {
      React.startTransition(() => {
        saveData();
      });
    }, 1000);

    return () => clearTimeout(timeoutId);
  }, [selectedCustomer?.id, hasFreeItems]); // Use selectedCustomer?.id instead of full object

  // Single customer pricing effect - consolidated and optimized
  useEffect(() => {
    const currentCustomerId = selectedCustomer?.id || null;

    if (currentCustomerId !== lastCustomerIdRef.current) {
      // Customer changed - reset all pricing state
      customerPricingAppliedRef.current = false;
      lastCustomerIdRef.current = currentCustomerId;
      // 🚀 Clear pricing cache when customer changes
      setPricingCache(new Map());
      // 🔒 Clear manual edits when customer changes (user expects new pricing)
      manuallyEditedItemsRef.current.clear();

      // Apply new customer pricing if applicable
      if (selectedCustomer?.property_product_pricelist && orderItems.length > 0) {
        // Debounce pricing application to prevent excessive calls
        const timeoutId = setTimeout(() => {
          React.startTransition(() => {
            applyCustomerPricing();
          });
          customerPricingAppliedRef.current = true;
        }, 300);
        
        return () => clearTimeout(timeoutId);
      }
    }
  }, [selectedCustomer?.id, selectedCustomer?.property_product_pricelist]);

  // Create a function to generate unique keys for items - memoized for stability
  const getItemKey = useCallback((item: OrderItem, index: number) => {
    if (item.lot_id) {
      return `${item.id}-lot-${item.lot_id}-${index}`;
    }
    return `${item.id}-nolot-${index}`;
  }, []);

  // 🚀 Use refs to avoid dependency issues and improve performance
  const orderItemsRef = useRef(orderItems);
  const selectedItemKeyRef = useRef(selectedItemKey);
  
  // Keep refs updated
  useEffect(() => {
    orderItemsRef.current = orderItems;
  }, [orderItems]);
  
  useEffect(() => {
    selectedItemKeyRef.current = selectedItemKey;
  }, [selectedItemKey]);

  // 🚀 Ultra-fast updateItemQuantity - synchronous only, no async operations
  const updateItemQuantity = useCallback((itemKey: string, newQuantity: number) => {
    // 🔒 Mark as manual edit and prevent customer pricing interference
    isManualEditInProgressRef.current = true;
    manuallyEditedItemsRef.current.add(itemKey);
    
    // Use ref to get current items without causing re-renders
    const currentItems = orderItemsRef.current;
    
    // Instant synchronous UI update
    const updatedItems = currentItems.map((prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      if (prevItemKey === itemKey) {
        return {
          ...prevItem,
          quantity: newQuantity,
          total: newQuantity * prevItem.lst_price,
          hasCustomerPricing: true, // 🔒 Mark to prevent customer pricing override
        };
      }
      return prevItem;
    });
    
    // Dispatch wrapped in startTransition for performance
    React.startTransition(() => {
      dispatch(setCurrentItems(updatedItems));
    });
    
    // 🔒 Clear manual edit flag after a brief delay
    setTimeout(() => {
      isManualEditInProgressRef.current = false;
    }, 100);
  }, [dispatch, getItemKey]); // Removed orderItems dependency

  // 🚀 Ultra-fast updateItemPrice - synchronous only
  const updateItemPrice = useCallback((itemKey: string, newPrice: number) => {
    // 🔒 Mark as manual edit and prevent customer pricing interference
    isManualEditInProgressRef.current = true;
    manuallyEditedItemsRef.current.add(itemKey);
    
    // Use ref to get current items without causing re-renders
    const currentItems = orderItemsRef.current;
    
    // Instant synchronous UI update
    const updatedItems = currentItems.map((prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      if (prevItemKey === itemKey) {
        return {
          ...prevItem,
          lst_price: newPrice,
          total: prevItem.quantity * newPrice,
          hasCustomerPricing: true, // 🔒 Mark to prevent customer pricing override
        };
      }
      return prevItem;
    });
    
    // Dispatch wrapped in startTransition for performance
    React.startTransition(() => {
      dispatch(setCurrentItems(updatedItems));
    });
    
    // 🔒 Clear manual edit flag after a brief delay
    setTimeout(() => {
      isManualEditInProgressRef.current = false;
    }, 100);
  }, [dispatch, getItemKey]); // Removed orderItems dependency

  // 🚀 Optimized update function with error handling
  const applyValueChange = useCallback((value: string) => {
    try {
      if (selectedItemKeyRef.current && value) {
        let numValue = parseFloat(value);
        if (!isNaN(numValue) && numValue >= 0) { // Add validation
          // Find the selected item to check if it's a refund
          const currentItems = orderItemsRef.current;
          if (!currentItems || currentItems.length === 0) return;
          
          const memoizedItems = currentItems.map((item, index) => ({
            ...item,
            itemKey: getItemKey(item, index),
          }));
          const selectedItemIndex = memoizedItems.findIndex((item) =>
            item.itemKey === selectedItemKeyRef.current
          );
          const selectedItem = selectedItemIndex >= 0 ? memoizedItems[selectedItemIndex] : null;
          
          // If refund, always set negative quantity
          if (inputMode === 'qty' && selectedItem && (selectedItem.quantity < 0 || (selectedItem.name && (selectedItem.name.startsWith('[CASH-REFUND]') || selectedItem.name.startsWith('[ITEM-REFUND]'))))) {
            numValue = -Math.abs(numValue);
          }
          switch (inputMode) {
            case 'qty':
              updateItemQuantity(selectedItemKeyRef.current, numValue);
              break;
            case 'disc':
              // Find the selected item to get its original price
              if (selectedItemIndex >= 0) {
                const selectedItem = memoizedItems[selectedItemIndex];
                const discountedPrice = selectedItem.lst_price * (1 - numValue / 100);
                updateItemPrice(selectedItemKeyRef.current, discountedPrice);
              }
              break;
            case 'price':
              updateItemPrice(selectedItemKeyRef.current, numValue);
              break;
          }
        }
      }
    } catch (error) {
      console.error('Error in applyValueChange:', error);
    }
  }, [inputMode, updateItemQuantity, updateItemPrice, getItemKey]);

  // 🚀 Optimized key press handler with instant UI updates
  const handleKeyPress = useCallback((key: string) => {
    
    if (key === 'clear') {
      setInputValue('');
      if (selectedItemKeyRef.current) {
        // Find the selected item using current ref data
        const currentItems = orderItemsRef.current;
        const memoizedItems = currentItems.map((item, index) => ({
          ...item,
          itemKey: getItemKey(item, index),
        }));
        const selectedItemIndex = memoizedItems.findIndex((item) =>
          item.itemKey === selectedItemKeyRef.current
        );

        if (selectedItemIndex >= 0) {
          const selectedItem = memoizedItems[selectedItemIndex];
          switch (inputMode) {
            case 'qty':
              applyValueChange('0');
              break;
            case 'disc':
              setInputValue('0');
              applyValueChange('0');
              break;
            case 'price':
              applyValueChange('0');
              break;
          }
        }
      }
    } else if (key === 'backspace') {
      const newValue = inputValue.slice(0, -1);
      setInputValue(newValue);
      if (newValue) {
        applyValueChange(newValue);
      }
    } else {
      const newValue = inputValue + key;
      setInputValue(newValue);
      applyValueChange(newValue);
    }
  }, [inputValue, inputMode, applyValueChange, getItemKey]); // Removed selectedItemKey and memoizedOrderItems dependencies

  // 🚀 Separate customer pricing application - only when customer changes
  const applyCustomerPricingWhenNeeded = useCallback(async () => {
    if (!selectedCustomer?.property_product_pricelist) return;
    
    // 🔒 Don't apply customer pricing if manual edit is in progress
    if (isManualEditInProgressRef.current) {
      // Retry after manual edit is complete
      setTimeout(() => {
        if (!isManualEditInProgressRef.current) {
          applyCustomerPricingWhenNeeded();
        }
      }, 200);
      return;
    }
    
    // Only apply customer pricing in background, not blocking UI
    React.startTransition(() => {
      setTimeout(() => {
        applyCustomerPricing();
      }, 100); // Small delay to not block UI
    });
  }, [selectedCustomer?.property_product_pricelist, applyCustomerPricing]);

  // Removed redundant customer pricing useEffect - now handled in consolidated effect above

  // 🚀 Memoized mode button handling
  const handleModeChange = useCallback((mode: 'qty' | 'disc' | 'price') => {
    setInputMode(mode);
    setInputValue(''); // Reset input when changing modes
  }, []);

  const handleItemPress = useCallback((item: OrderItem, index: number) => {
    const itemKey = getItemKey(item, index);
    setSelectedItemKey(itemKey);
    setInputValue(''); // Start with empty input when selecting item
  }, []);

  // 💰 Load customer discount rules with retry logic
  const loadCustomerDiscountRules = useCallback(async (customerId: number, retryCount = 0) => {
    try {
      // Prevent multiple simultaneous loads for the same customer
      if (discountCalculating && retryCount === 0) {
        console.log('💰 Already loading discount rules, skipping...');
        return customerDiscountRules;
      }

      setDiscountCalculating(true);
      console.log('💰 Loading discount rules for customer:', customerId, retryCount > 0 ? `(retry ${retryCount})` : '');
      
      // 📱 For offline-first app, always try cache first
      const allCachedRules = CustomerDiscountService.getCachedDiscountRules();
      const cachedRules = allCachedRules[customerId] || [];
      
      // 🔍 DEBUG: Show all customers with discount rules
      const customersWithRules = Object.keys(allCachedRules);
      console.log('🔍 DEBUG: All customers with cached discount rules:', customersWithRules);
      console.log('🔍 DEBUG: Looking for customer:', customerId, 'Found rules:', cachedRules.length);
      
      if (cachedRules.length > 0) {
        console.log('📋 Using cached discount rules for customer:', customerId, '-', cachedRules.length, 'rules found');
        console.log('📋 Rule details:', cachedRules.map(rule => `${rule.required_amount} ${rule.formula} ${rule.discount_percentage}%`));
        setCustomerDiscountRules(cachedRules);
        return cachedRules;
      }

      // If no cached rules, check if we can fetch from server
      const sessionAvailable = await CustomerDiscountService.isSessionAvailable();
      if (!sessionAvailable) {
        console.log('� Offline mode: No cached discount rules for customer:', customerId);
        setCustomerDiscountRules([]);
        return [];
      }
      
      // Only fetch from server if online and no cache
      console.log('🌐 No cached rules, fetching from server for customer:', customerId);
      const rules = await CustomerDiscountService.getCustomerDiscountRules(customerId);
      setCustomerDiscountRules(rules);
      
      console.log('✅ Loaded discount rules from server:', rules.length, 'rules');
      return rules;
    } catch (error) {
      console.error('❌ Error loading customer discount rules:', error);
      
      // Retry once if it's a session error and retry count is 0
      const errorMessage = error instanceof Error ? error.message : '';
      if (retryCount === 0 && errorMessage.includes('session')) {
        console.log('🔄 Retrying discount rules fetch after session error...');
        
        // Wait a bit and retry
        setTimeout(() => {
          loadCustomerDiscountRules(customerId, 1);
        }, 1000);
        
        return [];
      }
      
      // Fall back to cached data
      const cachedRules = CustomerDiscountService.getCachedDiscountRules()[customerId] || [];
      setCustomerDiscountRules(cachedRules);
      console.log('📋 Fallback to cached discount rules:', cachedRules.length, 'rules');
      return cachedRules;
    } finally {
      setDiscountCalculating(false);
    }
  }, []);

  // 💰 Calculate and apply customer discount
  const calculateAndApplyDiscount = useCallback(async (customerId: number, currentOrderItems: any[]) => {
    try {
      // Prevent duplicate calculations
      if (discountCalculatingRef.current) {
        console.log('💰 Discount calculation already in progress, skipping...');
        return;
      }

      // Calculate subtotal
      const subtotal = currentOrderItems.reduce((sum, item) => sum + (item.total || 0), 0);

      // Check if we already calculated for this customer and total
      const lastCalc = lastDiscountCalculationRef.current;
      if (lastCalc && lastCalc.customerId === customerId && lastCalc.total === subtotal) {
        console.log('💰 Discount already calculated for this customer and total, skipping...');
        return;
      }

      discountCalculatingRef.current = true;
      console.log('💰 Calculating discount for customer:', customerId, 'total:', subtotal);

      if (currentOrderItems.length === 0) {
        dispatch(clearCustomerDiscount());
        lastDiscountCalculationRef.current = null;
        return;
      }



      console.log('💰 Order subtotal:', subtotal);

      // Get or load discount rules
      let rules = customerDiscountRules;
      if (rules.length === 0) {
        rules = await loadCustomerDiscountRules(customerId);
      }

      if (rules.length === 0) {
        console.log('💰 No discount rules found for customer');
        dispatch(clearCustomerDiscount());
        return;
      }

      // Find applicable discount rule
      const applicableRule = findBestDiscountRule(rules, subtotal);
      
      if (!applicableRule) {
        console.log('💰 No applicable discount rule found for amount:', subtotal);
        dispatch(clearCustomerDiscount());
        return;
      }

      const discountAmount = (subtotal * applicableRule.discount_percentage) / 100;

      // Set discount in Redux store
      dispatch(setCustomerDiscount({
        customerId,
        discountPercentage: applicableRule.discount_percentage,
        discountAmount,
        appliedRuleId: applicableRule.id,
      }));

      console.log('✅ Applied discount:', {
        ruleId: applicableRule.id,
        percentage: applicableRule.discount_percentage,
        amount: discountAmount,
        subtotal,
        finalTotal: subtotal - discountAmount,
      });

      // Update last calculation ref
      lastDiscountCalculationRef.current = { customerId, total: subtotal };

    } catch (error) {
      console.error('❌ Error calculating discount:', error);
      dispatch(clearCustomerDiscount());
      lastDiscountCalculationRef.current = null;
    } finally {
      discountCalculatingRef.current = false;
    }
  }, [customerDiscountRules, loadCustomerDiscountRules, dispatch]);

  // 💰 Calculate discount when customer or order total changes
  const orderTotal = useMemo(() => {
    const total = orderItems.reduce((sum, item) => sum + (item.total || 0), 0);
    return Number(total.toFixed(2)); // Stable number
  }, [orderItems.length]);

  useEffect(() => {
    if (selectedCustomer?.id && orderItems.length > 0) {
      // 🚀 AGGRESSIVE debouncing to prevent performance issues
      const timeoutId = setTimeout(() => {
        React.startTransition(() => {
          calculateAndApplyDiscount(selectedCustomer.id, orderItems);
        });
      }, 2000); // Increased to 2 seconds to prevent excessive calls

      return () => clearTimeout(timeoutId);
    } else {
      // Clear discount if no customer or no items
      dispatch(clearCustomerDiscount());
    }
  }, [selectedCustomer?.id, orderItems.length]); // Use length instead of orderTotal

  // 💰 Clear discount when customer is removed
  useEffect(() => {
    if (!selectedCustomer) {
      React.startTransition(() => {
        dispatch(clearCustomerDiscount());
        setCustomerDiscountRules([]);
      });
    }
  }, [selectedCustomer?.id]); // Only check ID instead of full object

  const handleCustomerSelect = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowCustomerModal(false);
    
    // Load discount rules for the selected customer
    if (customer?.id) {
      loadCustomerDiscountRules(customer.id);
    }
  };

  const handleFreeItemsApply = useCallback((freeItems: FreeIssueItem[], replaceExisting = false) => {
    console.log('🎁 Processing free items:', freeItems.length, 'items, replace:', replaceExisting);

    // Use React.startTransition for non-urgent updates to prevent crashes
    React.startTransition(() => {
      const currentItems = [...orderItems];

      if (replaceExisting) {
        // Optimized replacement logic with less logging
        const newRuleIds = new Set(freeItems.map(item => item.ruleId).filter(id => id !== undefined));
        const filteredItems = currentItems.filter(item => 
          !item.isFreeItem || !newRuleIds.has(item.ruleId || -1)
        );

        const newOrderItems = freeItems.map(newFreeItem => ({
          ...newFreeItem,
          lst_price: 0,
          total: 0,
          isFreeItem: true,
          ruleId: newFreeItem.ruleId,
          ruleDescription: newFreeItem.ruleDescription,
        } as OrderItem));

        const finalItems = [...filteredItems, ...newOrderItems];
        React.startTransition(() => {
          dispatch(setCurrentItems(finalItems));
        });
      } else {
        // Simplified logic for better performance
        const itemsMap = new Map();
        currentItems.forEach((item, index) => {
          const key = `${item.id}_${item.ruleId}_${item.lot_id}`;
          itemsMap.set(key, { item, index });
        });

        const updatedItems = [...currentItems];
        
        freeItems.forEach(newFreeItem => {
          const itemKey = `${newFreeItem.id}_${newFreeItem.ruleId}_${newFreeItem.lot_id || 'null'}`;
          const existing = itemsMap.get(itemKey);

          if (existing && existing.item.isFreeItem) {
            // Update existing item quantity
            updatedItems[existing.index] = {
              ...existing.item,
              quantity: existing.item.quantity + newFreeItem.quantity,
              pack_lot_ids: newFreeItem.pack_lot_ids || existing.item.pack_lot_ids,
            };
          } else {
            // Add new free item
            const newOrderItem: OrderItem = {
              ...newFreeItem,
              lst_price: 0,
              total: 0,
              isFreeItem: true,
              ruleId: newFreeItem.ruleId,
              ruleDescription: newFreeItem.ruleDescription,
            };
            updatedItems.push(newOrderItem);
          }
        });

        dispatch(setCurrentItems(updatedItems));
      }

      setHasFreeItems(true);
    });
  }, [orderItems, dispatch]);

  const handlePayment = async () => {
    // First, validate quantities before proceeding
    console.log('🔍 Validating order quantities before payment (excluding returns only)...');
    const validation = await validateOrderQuantities();

    if (!validation.isValid) {
      const errorMessage = validation.errors.join('\n\n');
      Alert.alert(
        'Insufficient Stock',
        `Cannot proceed with payment due to stock availability issues:\n\n${errorMessage}\n\nPlease adjust quantities or remove items with insufficient stock.`,
        [
          {
            text: 'OK',
            style: 'default',
          },
        ]
      );
      return;
    }

    console.log('✅ All quantities validated successfully (returns excluded, free items included)');

    // Clear saved data when proceeding to payment
    await clearSavedData();

    if (!register || !sessionId) {
      Alert.alert('Error', 'Missing register or session information');
      return;
    }

    // Ensure customer outstanding is included in customer data
    const customerData = selectedCustomer ? {
      id: selectedCustomer.id,
      name: selectedCustomer.name,
      address: selectedCustomer.address,
      total_due: selectedCustomer.total_due || 0, // Ensure total_due is included
    } : null;

    // 🔍 Add detailed logging to debug the customer data
    console.log('🧾 OrderLineScreen - Selected customer raw data:', selectedCustomer);
    console.log('🧾 OrderLineScreen - Customer data being passed to ValidationScreen:', customerData);
    console.log('💰 OrderLineScreen - Customer total_due balance:', customerData?.total_due);
    console.log('💰 OrderLineScreen - Original customer total_due:', selectedCustomer?.total_due);

    // Use the order items for payment
    const itemsForPayment = orderItems.map(item => ({
      ...item,
      price: item.lst_price,
      unit_price: item.lst_price,
      priceUnit: item.lst_price,
      // Lot information is already included from Redux
    }));

    console.log('🔍 Items with lot info for payment:', itemsForPayment.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      lot_name: item.lot_name,
      pack_lot_ids: item.pack_lot_ids,
      has_lot: !!item.lot_id || !!item.pack_lot_ids,
    })));

    // Navigate to validation screen with customer and lot info
    navigation.navigate('Validation', {
      totalAmount,
      items: itemsForPayment,
      cashierName: route.params.cashierName,
      register,
      sessionId,
      customer: customerData, // This should include total_due balance
      hasFreeItems, // 🆕 Pass free items status as optional info
      // 💰 Pass customer discount information
      discountInfo: customerDiscount,
      orderTotals: {
        subtotal: orderTotals.subtotal,
        discountAmount: orderTotals.discountAmount,
        discountPercentage: orderTotals.discountPercentage,
        total: orderTotals.total,
      },
      // 💰 Pass manual discount information (for total bill discount)
      manualDiscount: manualDiscountAmount > 0 ? {
        type: manualDiscountType,
        percentage: manualDiscountPercentage,
        amount: manualDiscountAmount,
      } : null,
      // 💰 Pass subtotal before any discounts for backend sync
      subtotalBeforeDiscounts: subtotalBeforeDiscounts,
    });
  };

  const handleRemoveItem = useCallback(() => {
    if (selectedItemKey) {
      const selectedItemIndex = memoizedOrderItems.findIndex((item) =>
        item.itemKey === selectedItemKey
      );

      if (selectedItemIndex >= 0) {
        // 🚀 Use React.startTransition for non-urgent state updates
        React.startTransition(() => {
          const updatedItems = orderItems.filter((item, index) => index !== selectedItemIndex);
          dispatch(setCurrentItems(updatedItems));
          setSelectedItemKey(null);
          setInputValue('');
        });
      }
    }
  }, [selectedItemKey, memoizedOrderItems, orderItems, dispatch]);

  // Toggle keypad minimize state
  const toggleKeypadMinimize = useCallback(() => {
    setIsKeypadMinimized(prev => !prev);
  }, []);

  // 🚀 Memoized keypad button component for better performance
  const KeypadButton = React.memo(({ text, onPress }: { text: string; onPress: () => void }) => (
    <TouchableOpacity style={styles.keypadButton} onPress={onPress}>
      <Text style={styles.keypadButtonText}>{text}</Text>
    </TouchableOpacity>
  ));

  // 🚀 Optimized keypad button renderer
  const renderKeypadButton = useCallback((text: string, onPress: () => void) => (
    <KeypadButton text={text} onPress={onPress} />
  ), []);

  // 🚀 Simple keypad numbers - handlers created inline for better performance
  const keypadNumbers = useMemo(() => [1, 2, 3, 4, 5, 6, 7, 8, 9, 0], []);

  // Add useEffect to handle when order is cleared - optimized
  useEffect(() => {
    if (orderItems.length === 0) {
      // Debounce order clear to prevent excessive state updates
      const timeoutId = setTimeout(() => {
        React.startTransition(() => {
          // Order has been cleared, reset local state
          setSelectedItemKey(null);
          setInputValue('');
          setSelectedCustomer(null);
          setHasFreeItems(false);
          setShowMoreDropdown(false);
          setShowRefundModal(false);
          setShowLotModal(false);
          setSelectedRefundProduct(null);
          customerPricingAppliedRef.current = false; // Reset pricing flag
          lastCustomerIdRef.current = null; // Reset customer tracker
          // 🔒 Clear manual edits when order is cleared
          manuallyEditedItemsRef.current.clear();
          isManualEditInProgressRef.current = false;
        });
      }, 100);

      return () => clearTimeout(timeoutId);
    }
  }, [orderItems.length]);

  // 🚀 Cleanup effect to prevent memory leaks and crashes
  useEffect(() => {
    return () => {
      // Cleanup all refs and pending operations on unmount
      isManualEditInProgressRef.current = false;
      discountCalculatingRef.current = false;
      customerPricingAppliedRef.current = false;
      manuallyEditedItemsRef.current.clear();
      lastDiscountCalculationRef.current = null;
    };
  }, []);

  // Update the clearSavedData function to be more comprehensive
  const clearSavedData = async () => {
    try {
      await AsyncStorage.removeItem('orderLineData');
      await AsyncStorage.removeItem('currentOrderItems');

    } catch (error) {
      console.error('Error clearing saved data:', error);
    }
  };

  // 🚀 Optimized validation function - ultra-fast for payment processing
  const validateOrderQuantities = useCallback(async (): Promise<{ isValid: boolean; errors: string[] }> => {
    const errors: string[] = [];

    try {
      // 🎯 OPTIMIZATION 1: Skip validation for free items (from refunds/assortments)
      // Free items don't need stock validation as they're promotional
      const paidItems = orderItems.filter(item => 
        item.quantity > 0 && !item.isFreeItem  // Only validate positive paid items
      );

      // 🎯 OPTIMIZATION 2: Early exit if no paid items to validate
      if (paidItems.length === 0) {
        return { isValid: true, errors: [] };
      }

      // 🎯 OPTIMIZATION 3: Get only required product IDs, not all products
      const requiredProductIds = [...new Set(paidItems.map(item => item.id))];
      
      if (!database) {
        return {
          isValid: false,
          errors: ['Database connection error. Please restart the app.'],
        };
      }

      // 🎯 OPTIMIZATION 4: Targeted database queries only for required products
      const productsCollection = database.collections.get('products');
      const lotsCollection = database.collections.get('product_lots');

      if (!productsCollection || !lotsCollection) {
        return {
          isValid: false,
          errors: ['Database collections not found. Please restart the app.'],
        };
      }

      // Fetch only required products and their lots in parallel
      const [requiredProducts, requiredLots] = await Promise.all([
        productsCollection.query(Q.where('odoo_id', Q.oneOf(requiredProductIds))).fetch(),
        lotsCollection.query(Q.where('product_id', Q.oneOf(requiredProductIds))).fetch(),
      ]);

      // 🎯 OPTIMIZATION 5: Fast Map creation without excessive logging
      const productMap = new Map();
      requiredProducts.forEach((product: any) => {
        const productId = product._raw.odoo_id || product._raw.id;
        productMap.set(productId, {
          id: productId,
          qty_available: product._raw.qty_available || 0,
        });
      });

      const lotMap = new Map();
      requiredLots.forEach((lot: any) => {
        const productId = lot._raw.product_id;
        const quantity = lot._raw.quantity || 0;

        if (!lotMap.has(productId)) {
          lotMap.set(productId, 0);
        }
        lotMap.set(productId, lotMap.get(productId) + quantity);
      });

      // 🎯 OPTIMIZATION 6: Simple validation with minimal string operations
      const productSummary = new Map();
      paidItems.forEach((item) => {
        if (productSummary.has(item.id)) {
          productSummary.set(item.id, {
            ...productSummary.get(item.id),
            totalQuantity: productSummary.get(item.id).totalQuantity + item.quantity,
          });
        } else {
          productSummary.set(item.id, {
            productId: item.id,
            productName: item.name,
            totalQuantity: item.quantity,
          });
        }
      });

      // 🎯 OPTIMIZATION 7: Fast validation with minimal error details
      for (const [productId, summary] of productSummary) {
        const product = productMap.get(productId);
        if (!product) {
          errors.push(`Product "${summary.productName}" not found`);
          continue;
        }

        // Use total lot quantities or product base quantity
        const availableQty = lotMap.get(productId) || product.qty_available;

        if (summary.totalQuantity > availableQty) {
          errors.push(
            `"${summary.productName}": Need ${summary.totalQuantity}, Available ${availableQty}`
          );
        }
      }

      return {
        isValid: errors.length === 0,
        errors: errors,
      };

    } catch (error) {
      return {
        isValid: false,
        errors: [`Validation error: ${error instanceof Error ? error.message : 'Unknown error'}`],
      };
    }
  }, [orderItems]);

  const handleFreeIssueButton = async () => {
    const rules = await FreeIssueService.getLocalFreeIssueRules();
    // Log free issue rules for debug
    console.log('Free Issue Rules:', rules.map((r: any) => ({
      description: r.description,
      product_ids: r.product_ids,
      min_quantity: r.min_quantity,
      free_quantity: r.free_quantity,
    })));

    setShowFreeIssueModal(true); // 🔥 SIMPLIFIED: Just open the modal
  };

  // Refund Functions - Updated to select product first, then reason
  const handleItemRefundOnly = () => {
    setRefundType('item');
    setCurrentRefundReason(null); // Reset reason for new refund
    // Show product selection first
    setShowRefundModal(true);
    setShowMoreDropdown(false);
  };

  const handleCashRefund = () => {
    setRefundType('cash');
    setCurrentRefundReason(null); // Reset reason for new refund
    // Show product selection first
    setShowRefundModal(true);
    setShowMoreDropdown(false);
  };

  const handleRefundReasonConfirm = (reason: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage') => {
    console.log('✅ Refund reason confirmed for product:', {
      reason,
      productId: selectedRefundProduct?.odoo_id,
      productName: selectedRefundProduct?.name,
      reasonType: typeof reason,
      timestamp: new Date().toISOString(),
    });
    setCurrentRefundReason(reason);
    setShowRefundReasonModal(false);
    // Now show lot modal to enter quantity
    setShowLotModal(true);
  };

  const handleRefundProductSelect = (product: any) => {
    setSelectedRefundProduct(product);
    setShowRefundModal(false);
    // Show refund reason modal first, then lot modal
    setShowRefundReasonModal(true);
  };

  const handleLotNumberConfirm = (lotNumber: string, quantity: number) => {
    if (selectedRefundProduct && currentRefundReason) {
      // For item refunds, save data and show free item selection modal
      // For cash refunds, directly add to order
      if (refundType === 'item') {
        setPendingRefundData({ product: selectedRefundProduct, lotNumber, quantity });
        setShowFreeItemSelectionModal(true);
      } else {
        addRefundItemToOrder(selectedRefundProduct, lotNumber, quantity, [], currentRefundReason);
      }
    }
  };

  const handleFreeItemsConfirm = async (selectedFreeItems: Array<{product: any, quantity: number}>) => {
    if (pendingRefundData && currentRefundReason) {
      // 🔍 Automatically fetch lot numbers for items that need them
      const itemsWithLots = await Promise.all(
        selectedFreeItems.map(async (item) => {
          // Check if product needs lot tracking
          if (item.product.tracking && item.product.tracking !== 'none') {
            try {
              // Fetch available lots from database
              const lotsCollection = database.collections.get('product_lots');
              const lots = await lotsCollection
                .query(Q.where('product_id', item.product.odoo_id))
                .fetch();

              if (lots.length > 0) {
                // Sort lots by quantity (descending) to get the lot with most stock
                const sortedLots = lots
                  .map((lot: any) => ({
                    id: lot._raw.odoo_id,
                    name: lot._raw.name,
                    quantity: lot._raw.quantity || 0,
                  }))
                  .sort((a, b) => b.quantity - a.quantity);

                // Use the first available lot (highest stock)
                const selectedLot = sortedLots[0];
                console.log(`🔍 Auto-selected lot for ${item.product.name}:`, selectedLot);

                return {
                  ...item,
                  lot_id: selectedLot.id,
                  lot_name: selectedLot.name,
                  lot_qty_available: selectedLot.quantity,
                };
              }
            } catch (error) {
              console.error(`❌ Error fetching lots for ${item.product.name}:`, error);
            }
          }
          return item;
        })
      );

      // Add refund item with free items (now with lot numbers)
      addRefundItemToOrder(
        pendingRefundData.product,
        pendingRefundData.lotNumber,
        pendingRefundData.quantity,
        itemsWithLots,
        currentRefundReason
      );
      setPendingRefundData(null);
      setShowFreeItemSelectionModal(false);
    }
  };

  const addRefundItemToOrder = useCallback(async (
    product: any,
    lotNumber: string,
    quantity: number,
    selectedFreeItems: Array<{product: any, quantity: number}>,
    refundReason: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage'
  ) => {
    try {
      console.log('🔄 Processing refund for:', {
        productId: product.odoo_id,
        productName: product.name,
        refundType,
        quantity,
        lotNumber,
        refundReason: refundReason,
        refundReasonType: typeof refundReason,
        hasRefundReason: !!refundReason,
      });

      // 💰 Calculate refund value and free items value
      const refundPrice = product.lst_price;
      const refundValue = quantity * refundPrice;

      // Create the refund item with full price (showing real price)
      const refundItem: OrderItem = {
        id: product.odoo_id,
        name: refundType === 'cash' ? `[CASH-REFUND] ${product.name}` : `[ITEM-REFUND] ${product.name}`,
        quantity: -quantity, // Negative quantity for refund
        lst_price: refundPrice, // Show real price for both cash and item refunds
        total: -(quantity * refundPrice), // Negative total
        image_128: product.image_128,
        lot_id: lotNumber ? Date.now() : null, // Generate a temporary lot ID
        lot_name: lotNumber || null,
        lot_qty_available: null,
        pack_lot_ids: lotNumber ? [{
          lot_id: Date.now(),
          lot_name: lotNumber,
          quantity: quantity,
        }] : undefined,
        refundReason: refundReason, // 🔄 Add refund reason (now from parameter)
      };
      
      // 🔄 Log the created refund item to verify refundReason is set
      console.log('🔄 Created refund item:', {
        name: refundItem.name,
        refundReason: refundItem.refundReason,
        refundReasonType: typeof refundItem.refundReason,
        hasRefundReason: !!refundItem.refundReason,
        price: refundItem.lst_price,
        total: refundItem.total,
      });

      let updatedItems = [...orderItems, refundItem];
      let alertMessage = '';

      // 🆕 For ITEM REFUNDS: Add selected free items from modal with lot numbers
      if (refundType === 'item' && selectedFreeItems.length > 0) {
        alertMessage = `Item refund for ${product.name} has been added to the order.`;
        console.log('🎁 Adding selected free items from modal:', selectedFreeItems);
        
        let totalFreeItemsValue = 0;
        
        for (const freeItemSelection of selectedFreeItems) {
          const freeProduct = freeItemSelection.product;
          const freeQty = freeItemSelection.quantity;
          // Get lot information from the fetched data
          const freeLotId = (freeItemSelection as any).lot_id;
          const freeLotName = (freeItemSelection as any).lot_name;
          const freeLotQty = (freeItemSelection as any).lot_qty_available;
          
          // Calculate free item value
          const freeItemValue = freeQty * freeProduct.lst_price;
          totalFreeItemsValue += freeItemValue;
          
          const freeItem: OrderItem = {
            id: freeProduct.odoo_id,
            name: `[FREE-REFUND] ${freeProduct.name}`,
            quantity: freeQty,
            lst_price: freeProduct.lst_price, // Show real price instead of 0
            total: freeItemValue, // Show real total value
            image_128: freeProduct.image_128,
            isFreeItem: true,
            ruleDescription: `Item Refund Exchange for ${product.name}`,
            // 🔍 Add lot information if available
            lot_id: freeLotId || null,
            lot_name: freeLotName || null,
            lot_qty_available: freeLotQty || null,
            pack_lot_ids: freeLotId ? [{
              lot_id: freeLotId,
              lot_name: freeLotName,
              quantity: freeQty,
            }] : undefined,
            has_lot: !!freeLotId,
            tracking: freeProduct.tracking || 'none',
          };
          
          updatedItems.push(freeItem);
          console.log(`✅ Added free item: ${freeProduct.name} x${freeQty} = Rs.${freeItemValue.toFixed(2)}${freeLotName ? ` (Lot: ${freeLotName})` : ''}`);
        }
        
        // Calculate price difference (refund value - free items value)
        const priceDifference = refundValue - totalFreeItemsValue;
        
        const totalFreeQty = selectedFreeItems.reduce((sum, item) => sum + item.quantity, 0);
        alertMessage += `\n\n🎁 ${selectedFreeItems.length} FREE ITEM(S) ADDED (${totalFreeQty} total qty)`;
        alertMessage += `\n\n💰 Refund Value: Rs.${refundValue.toFixed(2)}`;
        alertMessage += `\n💰 Free Items Value: Rs.${totalFreeItemsValue.toFixed(2)}`;
        
        if (priceDifference > 0) {
          alertMessage += `\n✅ Bill Deduction: Rs.${priceDifference.toFixed(2)}`;
        } else if (priceDifference < 0) {
          alertMessage += `\n⚠️ Free Items Exceed Refund by: Rs.${Math.abs(priceDifference).toFixed(2)}`;
        } else {
          alertMessage += `\n✅ Equal Exchange - No Additional Charge`;
        }
        
        console.log('💰 Item Refund Calculation:', {
          refundValue,
          totalFreeItemsValue,
          priceDifference,
          deduction: priceDifference > 0 ? priceDifference : 0,
        });
      } else if (refundType === 'cash') {
        // For cash refunds, show simple message
        alertMessage = `Cash refund for ${product.name} has been added to the order.\n\nRefund amount: Rs.${refundValue.toFixed(2)}`;
      } else {
        // For item refunds without free items
        alertMessage = `Item refund for ${product.name} has been added to the order.`;
      }

      // Update the order with all items (refund + free if applicable)
      React.startTransition(() => {
        dispatch(setCurrentItems(updatedItems));
      });

      // 🔄 UPDATE LOCAL INVENTORY: If refund reason is 'finished_good', add the quantity back to local product inventory
      if (refundReason === 'finished_good') {
        try {
          console.log('🔄 Refund reason is "finished_good" - updating local inventory:', {
            productId: product.odoo_id,
            productName: product.name,
            quantityToAdd: quantity,
            lotNumber: lotNumber || 'N/A',
          });
          
          // Pass lot number to update both product and lot quantities
          const updatedProduct = await updateProductQuantityByOdooId(
            product.odoo_id, 
            quantity,
            lotNumber // Pass lot number for lot-tracked products
          );
          
          if (updatedProduct) {
            console.log('✅ Local inventory updated successfully:', {
              productId: updatedProduct.odoo_id,
              productName: updatedProduct.name,
              newQuantity: updatedProduct.qty_available,
              lotNumber: lotNumber || 'N/A',
            });
            if (lotNumber) {
              alertMessage += `\n\n📦 Local inventory updated: +${quantity} ${product.name} (Lot: ${lotNumber})`;
            } else {
              alertMessage += `\n\n📦 Local inventory updated: +${quantity} ${product.name}`;
            }
          } else {
            console.warn('⚠️ Product not found in local inventory - quantity not updated');
          }
        } catch (error) {
          console.error('❌ Error updating local inventory:', error);
          // Don't block the refund process if inventory update fails
          alertMessage += `\n\n⚠️ Note: Local inventory update failed. Will sync with server.`;
        }
      }

      // Reset states
      setSelectedRefundProduct(null);
      setShowRefundModal(false);
      setShowLotModal(false);
      setCurrentRefundReason(null); // 🔄 Reset refund reason
      setShowRefundReasonModal(false);

      // Show comprehensive alert
      Alert.alert(
        'Refund Processed',
        alertMessage,
        [{ text: 'OK', style: 'default' }]
      );

    } catch (error) {
      console.error('❌ Error processing refund:', error);
      Alert.alert('Error', 'Failed to process refund. Please try again.');
    }
  }, [orderItems, refundType, dispatch]); // 🔄 Removed refundReason from dependencies as it's now a parameter

  const handleMoreButtonPress = () => {
    setShowMoreDropdown(!showMoreDropdown);
  };

  // 💰 Manual discount handlers
  const handleManualDiscountPress = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'Please add items to the order before applying discount.');
      return;
    }
    // Keep current discount value or start with 0
    setShowManualDiscountModal(true);
  };

  const handleApplyManualDiscount = () => {
    // Calculate based on subtotal before any discounts
    const subtotal = orderTotals.subtotal;
    
    let discountAmount = 0;
    let discountPercentage = 0;
    
    if (manualDiscountType === 'percentage') {
      // No limits - allow any percentage
      discountPercentage = manualDiscountValue;
      discountAmount = (subtotal * manualDiscountValue) / 100;
    } else {
      // No limits - allow any amount
      discountAmount = manualDiscountValue;
      discountPercentage = (manualDiscountValue / subtotal) * 100;
    }
    
    setManualDiscountPercentage(discountPercentage);
    setManualDiscountAmount(discountAmount);
    setShowManualDiscountModal(false);
    
    Alert.alert(
      'Discount Applied',
      `${discountPercentage.toFixed(2)}% discount (${discountAmount.toFixed(2)}) applied successfully.`
    );
  };

  const handleClearManualDiscount = () => {
    setManualDiscountValue(0);
    setManualDiscountPercentage(0);
    setManualDiscountAmount(0);
    setShowManualDiscountModal(false);
  };

  // 🚀 Highly optimized OrderItem component for maximum FlatList performance
  const OrderItemComponent = React.memo(({ item, index }: { item: any; index: number }) => {
    const itemKey = getItemKey(item, index);
    const isSelected = selectedItemKey === itemKey;
    const isRefund = item.quantity < 0;
    const isFreeItem = item.isFreeItem;

    const handlePress = useCallback(() => {
      handleItemPress(item, index);
    }, [item.id, item.lot_id, index]); // More specific dependencies

    // Calculate total from current item values
    const itemTotal = item.total || (item.quantity * (item.lst_price || 0));

    return (
      <TouchableOpacity
        style={[
          styles.orderItem,
          isSelected && styles.selectedOrderItem,
          isFreeItem && styles.freeOrderItem,
        ]}
        onPress={handlePress}
      >
        {item.image_128 && (
          <Image
            source={{ uri: `data:image/png;base64,${item.image_128}` }}
            style={styles.productImage}
          />
        )}
        <View style={styles.itemDetails}>
          <View style={styles.itemNameContainer}>
            <Text style={styles.itemName}>
              {item.name}
            </Text>
            {isFreeItem && (
              <View style={styles.freeItemBadge}>
                <GiftIcon width={12} height={12} color="#fff" />
                <Text style={styles.freeItemBadgeText}>FREE</Text>
              </View>
            )}
          </View>
          {item.lot_name && (
            <Text style={styles.lotInfoText}>
              Lot: {item.lot_name}
            </Text>
          )}
          {isRefund && (
            <Text style={styles.refundBadge}>
              {item.total < 0 ? 'CASH REFUND' : 'ITEM REFUND'}
            </Text>
          )}
          {isFreeItem && (
            <Text style={styles.freeItemNote}>
              Cannot be modified - Use Free Issues to change
            </Text>
          )}
        </View>
        <Text style={[
          styles.itemQuantity,
          isFreeItem && styles.freeItemText,
        ]}>
          {item.quantity % 1 === 0 ? item.quantity.toString() : item.quantity.toFixed(2)} x {item.lst_price || 0}
        </Text>
        <Text style={[
          styles.itemTotal,
          isFreeItem && styles.freeItemText,
        ]}>
          {itemTotal.toFixed(2)}
        </Text>
      </TouchableOpacity>
    );
  }, (prevProps, nextProps) => {
    // Custom comparison function to properly detect changes
    return (
      prevProps.item.id === nextProps.item.id &&
      prevProps.item.quantity === nextProps.item.quantity &&
      prevProps.item.lst_price === nextProps.item.lst_price &&
      prevProps.item.total === nextProps.item.total &&
      prevProps.item.lot_id === nextProps.item.lot_id &&
      prevProps.index === nextProps.index
    );
  });

  // 🚀 Optimized render function with memoization
  const renderOrderItem = useCallback(({ item, index }: { item: any; index: number }) => (
    <OrderItemComponent item={item} index={index} />
  ), []);

  // 🚀 Optimized keyExtractor
  const keyExtractor = useCallback((item: any, index: number) => getItemKey(item, index), []);

  // 🚀 Memoized calculations for better performance with discount
  const subtotalBeforeDiscounts = useMemo(() => {
    // This is the raw subtotal before any discounts (customer or manual)
    return orderTotals.subtotal;
  }, [orderTotals.subtotal]);

  const totalAmount = useMemo(() => {
    // Start with subtotal, apply customer discount, then manual discount
    let total = orderTotals.subtotal;
    
    // Apply customer discount
    if (customerDiscount && customerDiscount.discountAmount > 0) {
      total -= customerDiscount.discountAmount;
    }
    
    // Apply manual discount
    if (manualDiscountAmount > 0) {
      total -= manualDiscountAmount;
    }
    
    // Allow negative totals for refunds
    return total;
  }, [orderTotals.subtotal, customerDiscount, manualDiscountAmount]);

  const isPaymentEnabled = useMemo(() => {
    return selectedCustomer && orderItems.length > 0;
  }, [selectedCustomer, orderItems.length]);

  const renderOrderItem_old = ({ item, index }: { item: any; index: number }) => {
    const itemKey = getItemKey(item, index);
    const isSelected = selectedItemKey === itemKey;
    const isRefund = item.quantity < 0;
    const isFreeItem = item.isFreeItem;

    return (
      <TouchableOpacity
        style={[
          styles.orderItem,
          isSelected && styles.selectedOrderItem,
          isFreeItem && styles.freeOrderItem,
        ]}
        onPress={() => handleItemPress(item, index)}
      >
        <View style={styles.itemDetails}>
          <View style={styles.itemNameContainer}>
            <Text style={styles.itemName}>
              {item.name}
            </Text>
            {isFreeItem && (
              <View style={styles.freeItemBadge}>
                <GiftIcon width={12} height={12} color="#fff" />
                <Text style={styles.freeItemBadgeText}>FREE</Text>
              </View>
            )}
          </View>
          {item.lot_name && (
            <Text style={styles.lotInfoText}>
              Lot: {item.lot_name}
            </Text>
          )}
          {isRefund && (
            <Text style={styles.refundBadge}>
              {item.total < 0 ? 'CASH REFUND' : 'ITEM REFUND'}
            </Text>
          )}
          {isFreeItem && (
            <Text style={styles.freeItemNote}>
              Cannot be modified - Use Free Issues to change
            </Text>
          )}
        </View>
        <Text style={[
          styles.itemQuantity,
          isFreeItem && styles.freeItemText,
        ]}>
          {item.quantity % 1 === 0 ? item.quantity.toString() : item.quantity.toFixed(2)} x {item.lst_price || item.price || 0}
        </Text>
        <Text style={[
          styles.itemTotal,
          isFreeItem && styles.freeItemText,
        ]}>
          {(item.total || (item.quantity * (item.lst_price || item.price || 0))).toFixed(2)}
        </Text>
      </TouchableOpacity>
    );
  };

  // Get safe area insets for proper padding
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={[styles.container, {
      paddingTop: Platform.OS === 'android' ? insets.top : 0,
      paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom, 20) : 0,
    }]}>
      <StatusBar hidden={true} />
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <ArrowLeftIcon width={28} height={28} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>hi, {route.params?.cashierName || 'Cashier'}</Text>
        <TouchableOpacity>
          <UserIcon width={24} height={24} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Order Items */}
      <View style={styles.orderSection}>
        <FlatList
          data={memoizedOrderItems}
          keyExtractor={keyExtractor}
          renderItem={renderOrderItem}
          extraData={selectedItemKey}
          showsVerticalScrollIndicator={false}
          // 🚀 Enhanced performance optimizations for refund stability
          removeClippedSubviews={true}
          maxToRenderPerBatch={4}
          windowSize={6}
          initialNumToRender={4}
          updateCellsBatchingPeriod={100}
          legacyImplementation={false}
          disableVirtualization={false}
          maintainVisibleContentPosition={{
            minIndexForVisible: 0,
            autoscrollToTopThreshold: 5,
          }}
          getItemLayout={(data, index) => ({
            length: 80,
            offset: 80 * index,
            index,
          })}
          onScrollToIndexFailed={() => {
            // Prevent crashes from scroll failures
            console.warn('Scroll to index failed - preventing crash');
          }}
        />
        {/* Subtotal (before all discounts) */}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Subtotal</Text>
          <Text style={styles.totalAmount}>{subtotalBeforeDiscounts.toFixed(2)}</Text>
        </View>
        
        {/* 💰 Customer Discount Row */}
        {customerDiscount && customerDiscount.discountAmount > 0 && (
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>
              Customer Discount ({customerDiscount.discountPercentage.toFixed(1)}%)
            </Text>
            <Text style={styles.discountAmount}>-{customerDiscount.discountAmount.toFixed(2)}</Text>
          </View>
        )}
        
        {/* 💰 Manual Discount Row (Total Bill Discount) */}
        {manualDiscountAmount > 0 && (
          <View style={[styles.discountRow, styles.manualDiscountRow]}>
            <Text style={styles.discountLabel}>Bill Discount ({manualDiscountPercentage.toFixed(1)}%)</Text>
            <Text style={styles.discountAmount}>-{manualDiscountAmount.toFixed(2)}</Text>
          </View>
        )}
        
        {/* Final Total */}
        <View style={[styles.totalRow, styles.finalTotalRow]}>
          <Text style={[styles.totalLabel, styles.finalTotalLabel]}>Total</Text>
          <Text style={[styles.totalAmount, styles.finalTotalAmount]}>{totalAmount.toFixed(2)}</Text>
        </View>
      </View>

      {/* Bottom Section */}
      <View style={styles.bottomSection}>
        {/* Customer and Mode Buttons */}
        <View style={styles.actionButtons}>
          <TouchableOpacity
            style={[
              styles.actionButtonContainer,
              styles.customerButton,
              selectedCustomer && styles.selectedActionButton,
            ]}
            onPress={() => setShowCustomerModal(true)}
          >
            <UserIcon width={20} height={20} color={selectedCustomer ? '#fff' : '#495057'} />
            <Text
              style={[
                styles.actionButtonText,
                selectedCustomer && styles.selectedActionButtonText,
              ]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {selectedCustomer ? selectedCustomer.name : 'Customer'}
            </Text>
          </TouchableOpacity>

          {/* 🆕 Make Free Issue button optional with visual indicator */}
          <TouchableOpacity
            style={[
              styles.actionButtonContainer,
              styles.smallButton,
              hasFreeItems && styles.selectedActionButton,
              !selectedCustomer && styles.disabledActionButton,
            ]}
            onPress={selectedCustomer ? handleFreeIssueButton : undefined}
            disabled={!selectedCustomer}
          >
            <GiftIcon width={20} height={20} color={
              !selectedCustomer ? '#ccc' :
                hasFreeItems ? '#fff' : '#875A7B'
            } />
            <Text style={[
              styles.actionButtonTextSmall,
              hasFreeItems && styles.selectedActionButtonText,
              !selectedCustomer && styles.disabledActionButtonText,
            ]}>
              {hasFreeItems ? '✓' : ''}
            </Text>
          </TouchableOpacity>
          
          {/* 💰 Manual Discount button - for total bill discount */}
          <TouchableOpacity
            style={[
              styles.actionButtonContainer,
              styles.smallButton,
              manualDiscountAmount > 0 && styles.selectedActionButton,
            ]}
            onPress={handleManualDiscountPress}
          >
            <PercentIcon width={20} height={20} color={
              manualDiscountAmount > 0 ? '#fff' : '#875A7B'
            } />
            <Text style={[
              styles.actionButtonTextSmall,
              manualDiscountAmount > 0 && styles.selectedActionButtonText,
            ]}>
              {manualDiscountAmount > 0 ? `${manualDiscountPercentage.toFixed(0)}%` : ''}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.actionButtonContainer,
              styles.smallButton,
              showMoreDropdown && styles.selectedActionButton,
            ]}
            onPress={handleMoreButtonPress}
          >
            <MenuIcon width={20} height={20} color={showMoreDropdown ? '#fff' : '#875A7B'} />
          </TouchableOpacity>

          {/* Minimize Toggle Button */}
          <TouchableOpacity
            style={[
              styles.actionButtonContainer,
              styles.minimizeButtonContainer,
            ]}
            onPress={toggleKeypadMinimize}
          >
            <Text style={styles.minimizeButtonText}>
              {isKeypadMinimized ? '▲' : '▼'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Dropdown Menu for More Options */}
        {showMoreDropdown && (
          <View style={styles.dropdownContainer}>
            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={handleItemRefundOnly}
            >
              <Text style={styles.dropdownItemText}>
                Item Refund
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={handleCashRefund}
            >
              <Text style={styles.dropdownItemText}>
                Cash Refund
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Keypad */}
        <View style={styles.keypadContainer}>
          {!isKeypadMinimized && (
          <View style={styles.keypadGrid}>
            {/* Numbers */}
            <View style={styles.numbersSection}>
              {keypadNumbers.map((num) => (
                <View key={num} style={styles.keypadCell}>
                  {renderKeypadButton(num.toString(), () => handleKeyPress(num.toString()))}
                </View>
              ))}
              <View style={styles.keypadCell}>
                {renderKeypadButton('+/-', () => handleKeyPress('+/-'))}
              </View>
              <View style={styles.keypadCell}>
                {renderKeypadButton('.', () => handleKeyPress('.'))}
              </View>
            </View>

            {/* Right Column: Mode & Action Buttons */}
            <View style={styles.rightColumnButtons}>
              {(() => {
                // 🚀 Optimized check using memoized data
                const selectedItem = selectedItemKey ? memoizedOrderItems.find(item => item.itemKey === selectedItemKey) : null;
                const isSelectedItemFree = selectedItem?.isFreeItem || false;

                return (
                  <>
                    <TouchableOpacity
                      style={[
                        styles.modeButton,
                        inputMode === 'qty' && styles.activeModeButton,
                        // isSelectedItemFree && styles.disabledModeButton,
                      ]}
                      onPress={() => handleModeChange('qty')}
                      // disabled={isSelectedItemFree}
                    >
                      <TagIcon width={20} height={20} color={
                        isSelectedItemFree ? '#ccc' : (inputMode === 'qty' ? '#fff' : '#875A7B')
                      } />
                      <Text style={[
                        styles.modeButtonText,
                        inputMode === 'qty' && styles.activeModeButtonText,
                        // isSelectedItemFree && styles.disabledModeButtonText,
                      ]}>
                        Qty
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.modeButton,
                        inputMode === 'disc' && styles.activeModeButton,
                        isSelectedItemFree && styles.disabledModeButton,
                      ]}
                      onPress={() => handleModeChange('disc')}
                      disabled={true || isSelectedItemFree} // Already disabled + free item check
                    >
                      <PercentIcon width={20} height={20} color={
                        isSelectedItemFree ? '#ccc' : (inputMode === 'disc' ? '#fff' : '#875A7B')
                      } />
                      <Text style={[
                        styles.modeButtonText,
                        inputMode === 'disc' && styles.activeModeButtonText,
                        isSelectedItemFree && styles.disabledModeButtonText,
                      ]}>
                        Disc
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.modeButton,
                        inputMode === 'price' && styles.activeModeButton,
                        isSelectedItemFree && styles.disabledModeButton,
                      ]}
                      onPress={() => handleModeChange('price')}
                    // Already disabled + free item check
                    >
                      <DollarSignIcon width={20} height={20} color={
                        isSelectedItemFree ? '#ccc' : (inputMode === 'price' ? '#fff' : '#875A7B')
                      } />
                      <Text style={[
                        styles.modeButtonText,
                        inputMode === 'price' && styles.activeModeButtonText,
                        isSelectedItemFree && styles.disabledModeButtonText,
                      ]}>
                        Price
                      </Text>
                    </TouchableOpacity>
                  </>
                );
              })()}
              <TouchableOpacity
                style={styles.clearButton}
                onPress={() => handleKeyPress('clear')}
              >
                <Text style={styles.clearButtonText}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.removeButton, !selectedItemKey && styles.removeButtonDisabled]}
                onPress={handleRemoveItem}
                disabled={!selectedItemKey}
              >
                <TrashIcon width={20} height={20} color={selectedItemKey ? '#fff' : '#ccc'} />
                <Text style={styles.removeButtonText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
          )}

          {/* Pay Button */}
          <TouchableOpacity
            style={[
              styles.payButton,
              !isPaymentEnabled && styles.payButtonDisabled,
            ]}
            onPress={handlePayment}
            disabled={!isPaymentEnabled}
          >
            <Text style={styles.payButtonText}>
              {/* 🆕 Dynamic button text based on requirements */}
              {!selectedCustomer
                ? 'Select Customer to Pay'
                : orderItems.length === 0
                  ? 'Add Items to Pay'
                  : 'Payment'
              }
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Customer Modal */}
      <CustomerListModal
        visible={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelectCustomer={handleCustomerSelect}
      />

      {/* Free Issue Modal */}
      <FreeIssueModal
        visible={showFreeIssueModal}
        onClose={() => setShowFreeIssueModal(false)}
        onApplyFreeItems={handleFreeItemsApply}
        orderLines={orderItems.map(item => ({
          productId: item.id,
          quantity: item.quantity,
          isFreeItem: item.isFreeItem || false,
          ruleId: item.ruleId, // Include rule ID for tracking
        }))}
        selectedCustomer={selectedCustomer}
      />

      {/* 🔄 Refund Reason Modal */}
      <RefundReasonModal
        visible={showRefundReasonModal}
        onClose={() => {
          setShowRefundReasonModal(false);
          setCurrentRefundReason(null);
          setSelectedRefundProduct(null);
        }}
        onConfirm={handleRefundReasonConfirm}
        refundType={refundType}
        productName={selectedRefundProduct?.name}
        productImage={selectedRefundProduct?.image_128}
      />

      {/* Refund Product Modal */}
      <RefundProductModal
        visible={showRefundModal}
        onClose={() => setShowRefundModal(false)}
        onSelectProduct={handleRefundProductSelect}
        refundType={refundType}
      />

      {/* Lot Number Modal */}
      <LotNumberModal
        visible={showLotModal}
        onClose={() => setShowLotModal(false)}
        onConfirm={handleLotNumberConfirm}
        productName={selectedRefundProduct?.name || ''}
        hasLotTracking={selectedRefundProduct?.tracking && selectedRefundProduct.tracking !== 'none'}
      />

      {/* Free Item Selection Modal (for item refunds) */}
      <FreeItemSelectionModal
        visible={showFreeItemSelectionModal}
        onClose={() => {
          setShowFreeItemSelectionModal(false);
          setPendingRefundData(null);
        }}
        onConfirm={handleFreeItemsConfirm}
        refundedProduct={pendingRefundData?.product || null}
        refundQuantity={pendingRefundData?.quantity || 0}
      />

      {/* 💰 Manual Discount Modal */}
      {showManualDiscountModal && (
        <View style={styles.modalOverlay}>
          <View style={styles.discountModalContainer}>
            <Text style={styles.discountModalTitle}>Apply Discount</Text>
            
            <View style={styles.discountTypeSelector}>
              <TouchableOpacity
                style={[
                  styles.discountTypeButton,
                  manualDiscountType === 'percentage' && styles.discountTypeButtonActive,
                ]}
                onPress={() => setManualDiscountType('percentage')}
              >
                <Text style={[
                  styles.discountTypeButtonText,
                  manualDiscountType === 'percentage' && styles.discountTypeButtonTextActive,
                ]}>Percentage (%)</Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[
                  styles.discountTypeButton,
                  manualDiscountType === 'amount' && styles.discountTypeButtonActive,
                ]}
                onPress={() => setManualDiscountType('amount')}
              >
                <Text style={[
                  styles.discountTypeButtonText,
                  manualDiscountType === 'amount' && styles.discountTypeButtonTextActive,
                ]}>Amount (Rs.)</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.discountInputContainer}>
              <Text style={styles.discountInputLabel}>
                {manualDiscountType === 'percentage' ? 'Discount Percentage' : 'Discount Amount'}
              </Text>
              <TextInput
                style={styles.discountInput}
                keyboardType="numeric"
                placeholder={manualDiscountType === 'percentage' ? 'Enter percentage (20-25)' : 'Enter amount'}
                value={manualDiscountValue > 0 ? manualDiscountValue.toString() : ''}
                onChangeText={(text) => {
                  const value = parseFloat(text) || 0;
                  setManualDiscountValue(value);
                }}
                autoFocus
              />
            </View>

            <View style={styles.discountModalInfo}>
              <Text style={styles.discountModalInfoText}>
                Current Total: {subtotalBeforeDiscounts.toFixed(2)}
              </Text>
              {manualDiscountValue > 0 && (
                <Text style={styles.discountModalInfoText}>
                  Discount: {manualDiscountType === 'percentage'
                    ? ((subtotalBeforeDiscounts * manualDiscountValue) / 100).toFixed(2)
                    : manualDiscountValue.toFixed(2)}
                </Text>
              )}
            </View>

            <View style={styles.discountModalButtons}>
              <TouchableOpacity
                style={[styles.discountModalButton, styles.discountModalButtonCancel]}
                onPress={() => setShowManualDiscountModal(false)}
              >
                <Text style={styles.discountModalButtonText}>Cancel</Text>
              </TouchableOpacity>
              
              {manualDiscountAmount > 0 && (
                <TouchableOpacity
                  style={[styles.discountModalButton, styles.discountModalButtonClear]}
                  onPress={handleClearManualDiscount}
                >
                  <Text style={styles.discountModalButtonText}>Clear</Text>
                </TouchableOpacity>
              )}
              
              <TouchableOpacity
                style={[styles.discountModalButton, styles.discountModalButtonApply]}
                onPress={handleApplyManualDiscount}
              >
                <Text style={styles.discountModalButtonText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#875A7B',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '500',
  },
  orderSection: {
    flex: 1,
    backgroundColor: '#fff',
  },
  orderItem: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    alignItems: 'center',
  },
  selectedOrderItem: {
    backgroundColor: '#f0f0f0',
  },
  productImage: {
    width: 40,
    height: 40,
    borderRadius: 6,
    marginRight: 10,
    backgroundColor: '#f0f0f0',
  },
  itemDetails: {
    flex: 2,
  },
  itemName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  lotInfoText: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 2,
  },
  itemQuantity: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    minWidth: 80,
  },
  itemTotal: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#C77BAD',
    textAlign: 'right',
    minWidth: 80,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 5,
    borderTopWidth: 2,
    borderTopColor: '#dee2e6',
    backgroundColor: '#fff',
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#875A7B',
  },
  discountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#fff3cd',
    borderLeftWidth: 4,
    borderLeftColor: '#ffc107',
  },
  discountLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#856404',
  },
  discountAmount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#856404',
  },
  finalTotalRow: {
    borderTopWidth: 3,
    borderTopColor: '#875A7B',
    backgroundColor: '#f8f9fa',
  },
  finalTotalLabel: {
    fontSize: 20,
    color: '#875A7B',
  },
  finalTotalAmount: {
    fontSize: 20,
    color: '#875A7B',
  },
  bottomSection: {
    backgroundColor: '#fff',
    paddingBottom: 5,
  },
  actionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#dee2e6',
    gap: 8,
  },
  actionButtonContainer: {
    backgroundColor: '#f8f9fa',
    paddingVertical: 2,
    paddingHorizontal: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  customerButton: {
    flex: 2,
    marginRight: 4,
  },
  fixedWidthButton: {
    minWidth: 70,
    flex: 0,
    marginLeft: 4,
  },
  smallButton: {
    minWidth: 45,
    flex: 0,
    marginLeft: 4,
    paddingHorizontal: 8,
  },
  selectedActionButton: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  disabledActionButton: {
    backgroundColor: '#f8f9fa',
    borderColor: '#dee2e6',
    opacity: 0.5,
  },
  actionButtonIcon: {
    marginRight: 8,
  },
  actionButtonText: {
    color: '#495057',
    fontSize: 16,
    fontWeight: '500',
  },
  actionButtonTextSmall: {
    color: '#495057',
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 2,
  },
  selectedActionButtonText: {
    color: '#ffffff',
  },
  disabledActionButtonText: {
    color: '#ccc',
  },
  keypadContainer: {
    padding: 8,
    paddingTop: 4,
  },
  keypadGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  numbersSection: {
    flex: 3,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  keypadCell: {
    width: '33.33%',
    padding: 7,
  },
  keypadButton: {
    backgroundColor: '#f8f9fa',
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    minHeight: 44,
  },
  keypadButtonText: {
    fontSize: 18,
    color: '#212529',
    fontWeight: '600',
  },
  minimizeButtonText: {
    fontSize: 20,
    color: '#875A7B',
    fontWeight: 'bold',
  },
  minimizeButtonContainer: {
    minWidth: 50,
    paddingHorizontal: 8,
  },
  rightColumnButtons: {
    flex: 1,
    marginLeft: 6,
    justifyContent: 'space-between',
    alignItems: 'stretch',
  },
  modeButton: {
    backgroundColor: '#f8f9fa',
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 3,
    borderWidth: 1,
    borderColor: '#dee2e6',
    minHeight: 44,
    flexDirection: 'row',
    gap: 4,
  },
  activeModeButton: {
    backgroundColor: '#875A7B',
  },
  disabledModeButton: {
    backgroundColor: '#e9ecef',
    borderColor: '#dee2e6',
  },
  modeButtonText: {
    fontSize: 14,
    color: '#212529',
    fontWeight: '600',
  },
  disabledModeButtonText: {
    color: '#6c757d',
  },
  activeModeButtonText: {
    color: '#ffffff',
  },
  payButton: {
    backgroundColor: '#00205B',
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginTop: 8,
    minHeight: 52,
  },
  payButtonDisabled: {
    backgroundColor: '#cccccc',
  },
  payButtonText: {
    fontSize: 20,
    color: '#fff',
    fontWeight: 'bold',
  },
  payButtonTextDisabled: {
    color: '#666666',
  },
  removeButton: {
    backgroundColor: '#dc3545',
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 3,
    flexDirection: 'row',
    minHeight: 44,
    gap: 6,
  },
  removeButtonDisabled: {
    backgroundColor: '#cccccc',
  },
  removeButtonText: {
    fontSize: 13,
    color: '#ffffff',
    fontWeight: 'bold',
    marginRight: 8,
  },
  clearButton: {
    backgroundColor: '#ffc107',
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 3,
    borderWidth: 1,
    borderColor: '#dee2e6',
    minHeight: 44,
  },
  clearButtonText: {
    fontSize: 14,
    color: '#212529',
    fontWeight: 'bold',
  },
  dropdownContainer: {
    backgroundColor: '#fff',
    marginHorizontal: 8,
    marginTop: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  dropdownItem: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  dropdownItemDisabled: {
    backgroundColor: '#f8f9fa',
    opacity: 0.6,
  },
  dropdownItemText: {
    fontSize: 16,
    color: '#333',
    fontWeight: '500',
  },
  dropdownItemTextDisabled: {
    color: '#999',
  },
  refundBadge: {
    fontSize: 10,
    color: '#fff',
    backgroundColor: '#875A7B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
    marginTop: 4,
    fontWeight: 'bold',
  },
  // Free issue item styles
  freeOrderItem: {
    backgroundColor: '#f8f9fa',
    borderLeftWidth: 4,
    borderLeftColor: '#28a745',
  },
  itemNameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  freeItemBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#28a745',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 8,
  },
  freeItemBadgeText: {
    fontSize: 8,
    color: '#fff',
    fontWeight: 'bold',
    marginLeft: 2,
  },
  freeItemNote: {
    fontSize: 10,
    color: '#6c757d',
    fontStyle: 'italic',
    marginTop: 2,
  },
  freeItemText: {
    color: '#28a745',
    fontWeight: '500',
  },
  // 💰 Manual discount styles
  manualDiscountRow: {
    backgroundColor: '#e3f2fd',
    borderLeftWidth: 4,
    borderLeftColor: '#2196f3',
  },
  modalOverlay: {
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
  discountModalContainer: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 24,
    width: '85%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  discountModalTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
    color: '#333',
  },
  discountTypeSelector: {
    flexDirection: 'row',
    marginBottom: 20,
    gap: 10,
  },
  discountTypeButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#dee2e6',
    backgroundColor: '#f8f9fa',
    alignItems: 'center',
  },
  discountTypeButtonActive: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  discountTypeButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#495057',
  },
  discountTypeButtonTextActive: {
    color: '#fff',
  },
  discountInputContainer: {
    marginBottom: 20,
  },
  discountInputLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    color: '#495057',
  },
  discountInput: {
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  discountModalInfo: {
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 20,
  },
  discountModalInfoText: {
    fontSize: 14,
    color: '#495057',
    marginBottom: 4,
  },
  discountModalButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  discountModalButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discountModalButtonCancel: {
    backgroundColor: '#6c757d',
  },
  discountModalButtonClear: {
    backgroundColor: '#ffc107',
  },
  discountModalButtonApply: {
    backgroundColor: '#28a745',
  },
  discountModalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
});

export default OrderLineScreen;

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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomerListModal from '../components/CustomerListModal';
import FreeIssueModal from '../components/FreeIssueModal';
import RefundProductModal from '../components/RefundProductModal';
import LotNumberModal from '../components/LotNumberModal';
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

  // 🚀 Performance monitoring refs
  const renderCountRef = useRef(0);
  const lastRenderTimeRef = useRef(performance.now());
  
  // 🚀 Performance: Memoize expensive calculations with reduced recalculation
  const memoizedOrderItems = useMemo(() => {
    const startTime = performance.now();
    const result = orderItems.map((item, index) => ({
      ...item,
      itemKey: item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`,
      displayPrice: item.lst_price || 0,
      displayTotal: item.total || (item.quantity * (item.lst_price || 0)),
    }));
    const endTime = performance.now();
    
    if (endTime - startTime > 8) { // Reduced threshold for better monitoring
      console.warn(`⚠️ OrderLineScreen - Expensive order items calculation: ${(endTime - startTime).toFixed(2)}ms`);
    }
    
    return result;
  }, [orderItems.length, orderItems.map(item => `${item.id}-${item.quantity}-${item.lst_price}-${item.total}-${item.lot_id}`).join('|')]); // More stable dependency

  // 🚀 Performance: Track component render frequency
  useEffect(() => {
    renderCountRef.current += 1;
    const now = performance.now();
    const timeSinceLastRender = now - lastRenderTimeRef.current;
    
    console.log(`🔄 OrderLineScreen render #${renderCountRef.current} (${timeSinceLastRender.toFixed(2)}ms since last)`);
    
    if (timeSinceLastRender < 16 && renderCountRef.current > 1) {
      console.warn(`⚠️ OrderLineScreen - Potential excessive re-renders detected`);
    }
    
    lastRenderTimeRef.current = now;
  });

  // Debug the received data
  useEffect(() => {
    console.log('🔍 OrderLineScreen - Complete order items:', orderItems);
    console.log('🔍 OrderLineScreen - Items with lot info:', orderItems.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      total: item.total,
      lot_id: item.lot_id,
      lot_name: item.lot_name,
      pack_lot_ids: item.pack_lot_ids,
    })));
  }, [orderItems]);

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
  const [refundType, setRefundType] = useState<'item' | 'cash'>('item');
  const [selectedRefundProduct, setSelectedRefundProduct] = useState<any>(null);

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

      // Only log when price actually changes (reduced logging for performance)
      if (customerPrice !== basePrice) {
        console.log('💰 Price rule applied:', {
          productId,
          pricelistId: selectedCustomer.property_product_pricelist,
          basePrice,
          customerPrice,
          quantity,
        });
      }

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
      console.log('🔒 Skipping customer pricing - manual edit in progress');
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
          if (item.name.startsWith('[REFUND]') || item.quantity < 0) {
            return item;
          }

          // Skip items that already have customer pricing applied
          if ((item as any).hasCustomerPricing) {
            return item;
          }

          // 🔒 Skip manually edited items
          const itemKey = item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`;
          if (manuallyEditedItemsRef.current.has(itemKey)) {
            console.log('🔒 Skipping customer pricing for manually edited item:', item.name);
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
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      if (duration > 50) { // Reduced threshold for better monitoring
        console.warn(`⚠️ applyCustomerPricing took longer than expected: ${duration.toFixed(2)}ms`);
      } else {
        console.log(`⚡ applyCustomerPricing completed in ${duration.toFixed(2)}ms`);
      }
    }
  }, [selectedCustomer, orderItems, dispatch, calculateCustomerPrice]);

  // Load saved customer and free items state
  useEffect(() => {
    loadSavedData();
  }, []);

  useEffect(() => {
    // Log orderline products and quantities on screen load
    console.log('OrderLineScreen - OrderLines:', orderItems.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
    })));
  }, [orderItems]);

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
    saveData();
  }, [selectedCustomer, hasFreeItems, saveData]);

  // Track if customer pricing has been applied to prevent loops
  const [_customerPricingApplied, setCustomerPricingApplied] = useState(false);
  const [lastCustomerId, setLastCustomerId] = useState<number | null>(null);

  // Apply customer pricing when customer changes (only once per customer change)
  useEffect(() => {
    const currentCustomerId = selectedCustomer?.id || null;

    if (selectedCustomer?.property_product_pricelist &&
      orderItems.length > 0 &&
      currentCustomerId !== lastCustomerIdRef.current) {
      console.log('🏷️ Customer changed, applying customer pricing...');
      applyCustomerPricing();
      lastCustomerIdRef.current = currentCustomerId;
      customerPricingAppliedRef.current = true;
    } else if (!selectedCustomer?.property_product_pricelist) {
      // Reset flags when customer is cleared
      customerPricingAppliedRef.current = false;
      lastCustomerIdRef.current = null;
    }
  }, [selectedCustomer?.id, selectedCustomer?.property_product_pricelist, orderItems.length, applyCustomerPricing]);

  // Reset pricing flags when customer changes to allow re-pricing
  useEffect(() => {
    if (selectedCustomer?.id !== lastCustomerIdRef.current) {
      customerPricingAppliedRef.current = false;
      // 🚀 Clear pricing cache when customer changes
      setPricingCache(new Map());
      // 🔒 Clear manual edits when customer changes (user expects new pricing)
      manuallyEditedItemsRef.current.clear();
      console.log('🔄 Customer changed - cleared manual edits to allow new pricing');
    }
  }, [selectedCustomer?.id]);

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
    console.log('🔢 updateItemQuantity called:', { itemKey, newQuantity, orderItemsLength: orderItemsRef.current.length });
    
    // 🔒 Mark as manual edit and prevent customer pricing interference
    isManualEditInProgressRef.current = true;
    manuallyEditedItemsRef.current.add(itemKey);
    
    // Use ref to get current items without causing re-renders
    const currentItems = orderItemsRef.current;
    
    // Instant synchronous UI update
    const updatedItems = currentItems.map((prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      if (prevItemKey === itemKey) {
        console.log('✅ Found matching item to update:', { prevItem: prevItem.name, newQuantity });
        return {
          ...prevItem,
          quantity: newQuantity,
          total: newQuantity * prevItem.lst_price,
          hasCustomerPricing: true, // 🔒 Mark to prevent customer pricing override
        };
      }
      return prevItem;
    });
    
    console.log('📦 Dispatching updated items:', updatedItems.map(item => ({ name: item.name, quantity: item.quantity })));
    
    // Single synchronous dispatch - no async operations
    dispatch(setCurrentItems(updatedItems));
    
    // 🔒 Clear manual edit flag after a brief delay
    setTimeout(() => {
      isManualEditInProgressRef.current = false;
    }, 100);
  }, [dispatch, getItemKey]); // Removed orderItems dependency

  // 🚀 Ultra-fast updateItemPrice - synchronous only
  const updateItemPrice = useCallback((itemKey: string, newPrice: number) => {
    console.log('💰 updateItemPrice called:', { itemKey, newPrice, orderItemsLength: orderItemsRef.current.length });
    
    // 🔒 Mark as manual edit and prevent customer pricing interference
    isManualEditInProgressRef.current = true;
    manuallyEditedItemsRef.current.add(itemKey);
    
    // Use ref to get current items without causing re-renders
    const currentItems = orderItemsRef.current;
    
    // Instant synchronous UI update
    const updatedItems = currentItems.map((prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      if (prevItemKey === itemKey) {
        console.log('✅ Found matching item to update price:', { prevItem: prevItem.name, newPrice });
        return {
          ...prevItem,
          lst_price: newPrice,
          total: prevItem.quantity * newPrice,
          hasCustomerPricing: true, // 🔒 Mark to prevent customer pricing override
        };
      }
      return prevItem;
    });
    
    console.log('📦 Dispatching price updated items:', updatedItems.map(item => ({ name: item.name, lst_price: item.lst_price })));
    
    // Single synchronous dispatch - no async operations
    dispatch(setCurrentItems(updatedItems));
    
    // 🔒 Clear manual edit flag after a brief delay
    setTimeout(() => {
      isManualEditInProgressRef.current = false;
    }, 100);
  }, [dispatch, getItemKey]); // Removed orderItems dependency

  // 🚀 Instant update function - no debounce for better responsiveness
  const applyValueChange = useCallback((value: string) => {
    console.log('⚡ applyValueChange called:', { selectedItemKey: selectedItemKeyRef.current, value, inputMode });

    if (selectedItemKeyRef.current && value) {
      let numValue = parseFloat(value);
      if (!isNaN(numValue) && numValue >= 0) { // Add validation
        console.log('📊 Parsed value:', { numValue, inputMode });
        // Find the selected item to check if it's a refund
        const currentItems = orderItemsRef.current;
        const memoizedItems = currentItems.map((item, index) => ({
          ...item,
          itemKey: getItemKey(item, index),
        }));
        const selectedItemIndex = memoizedItems.findIndex((item) =>
          item.itemKey === selectedItemKeyRef.current
        );
        const selectedItem = selectedItemIndex >= 0 ? memoizedItems[selectedItemIndex] : null;
        // If refund, always set negative quantity
        if (inputMode === 'qty' && selectedItem && (selectedItem.quantity < 0 || (selectedItem.name && selectedItem.name.startsWith('[REFUND]')))) {
          numValue = -Math.abs(numValue);
        }
        switch (inputMode) {
          case 'qty':
            console.log('🔢 Calling updateItemQuantity');
            updateItemQuantity(selectedItemKeyRef.current, numValue);
            break;
          case 'disc':
            // Find the selected item to get its original price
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
              const discountedPrice = selectedItem.lst_price * (1 - numValue / 100);
              console.log('💰 Calling updateItemPrice for discount:', { discountedPrice });
              updateItemPrice(selectedItemKeyRef.current, discountedPrice);
            }
            break;
          case 'price':
            console.log('💰 Calling updateItemPrice');
            updateItemPrice(selectedItemKeyRef.current, numValue);
            break;
        }
      }
    }
  }, [inputMode, updateItemQuantity, updateItemPrice, getItemKey]); // Removed selectedItemKey and memoizedOrderItems dependencies

  // 🚀 Optimized key press handler with instant UI updates
  const handleKeyPress = useCallback((key: string) => {
    console.log('⌨️ handleKeyPress called:', { key, selectedItemKey: selectedItemKeyRef.current, inputValue, inputMode });
    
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
      console.log('📝 Setting new input value:', newValue);
      setInputValue(newValue);
      applyValueChange(newValue);
    }
  }, [inputValue, inputMode, applyValueChange, getItemKey]); // Removed selectedItemKey and memoizedOrderItems dependencies

  // 🚀 Separate customer pricing application - only when customer changes
  const applyCustomerPricingWhenNeeded = useCallback(async () => {
    if (!selectedCustomer?.property_product_pricelist) return;
    
    // 🔒 Don't apply customer pricing if manual edit is in progress
    if (isManualEditInProgressRef.current) {
      console.log('🔒 Delaying customer pricing - manual edit in progress');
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

  // Apply customer pricing only when customer changes, not on every input
  useEffect(() => {
    if (selectedCustomer?.property_product_pricelist && orderItems.length > 0) {
      applyCustomerPricingWhenNeeded();
    }
  }, [selectedCustomer?.id, applyCustomerPricingWhenNeeded]); // Only when customer ID changes

  // 🚀 Memoized mode button handling
  const handleModeChange = useCallback((mode: 'qty' | 'disc' | 'price') => {
    setInputMode(mode);
    setInputValue(''); // Reset input when changing modes
  }, []);

  const handleItemPress = useCallback((item: OrderItem, index: number) => {
    const itemKey = getItemKey(item, index);
    console.log('🎯 handleItemPress called:', { 
      itemId: item.id, 
      itemName: item.name, 
      itemKey, 
      currentQuantity: item.quantity,
      currentPrice: item.lst_price
    });
    
    setSelectedItemKey(itemKey);
    setInputValue(''); // Start with empty input when selecting item

    // Debug: log product ID and name when selected
    console.log('Product selected:', {
      id: item.id,
      name: item.name,
      lot_id: item.lot_id,
      lot_name: item.lot_name,
      itemKey: itemKey,
    });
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
  const orderTotal = useMemo(() => 
    orderItems.reduce((sum, item) => sum + (item.total || 0), 0), 
    [orderItems]
  );

  useEffect(() => {
    if (selectedCustomer?.id && orderItems.length > 0) {
      console.log('💰 Discount calculation triggered for customer:', selectedCustomer.id, 'total:', orderTotal);
      
      // Debounce discount calculation to avoid excessive calls
      const timeoutId = setTimeout(() => {
        calculateAndApplyDiscount(selectedCustomer.id, orderItems);
      }, 500); // Increased debounce time

      return () => clearTimeout(timeoutId);
    } else {
      // Clear discount if no customer or no items
      console.log('💰 Clearing discount - no customer or no items');
      dispatch(clearCustomerDiscount());
    }
  }, [selectedCustomer?.id, orderTotal, calculateAndApplyDiscount, dispatch]);

  // 💰 Clear discount when customer is removed
  useEffect(() => {
    if (!selectedCustomer) {
      dispatch(clearCustomerDiscount());
      setCustomerDiscountRules([]);
    }
  }, [selectedCustomer, dispatch]);

  const handleCustomerSelect = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowCustomerModal(false);
    
    // Load discount rules for the selected customer
    if (customer?.id) {
      loadCustomerDiscountRules(customer.id);
    }
  };

  const handleFreeItemsApply = useCallback((freeItems: FreeIssueItem[], replaceExisting = false) => {
    const startTime = performance.now();
    console.log('🎁🎁🎁 PARENT RECEIVED handleFreeItemsApply call!');
    console.log('🎁 Starting handleFreeItemsApply with', freeItems.length, 'items, replaceExisting:', replaceExisting);
    console.log('🎁 Free items details:', freeItems.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      ruleId: item.ruleId,
    })));

    // Use React.startTransition for non-urgent updates
    React.startTransition(() => {
      const updatedItems = [...orderItems];

      if (replaceExisting) {
        // Optimized replacement logic
        const newRuleIds = new Set(freeItems.map(item => item.ruleId).filter(id => id !== undefined));

        // Single pass filter to remove existing free items from same rule groups
        const filteredItems = updatedItems.filter(item => 
          !item.isFreeItem || !newRuleIds.has(item.ruleId || -1)
        );

        console.log('🔄 Replacement mode: Removed existing free items from rule groups:', Array.from(newRuleIds));

        // Batch add all new free items (optimized)
        const newOrderItems = freeItems.map(newFreeItem => {
          console.log('➕ Adding replacement free item:', {
            productId: newFreeItem.id,
            productName: newFreeItem.name,
            ruleId: newFreeItem.ruleId,
            quantity: newFreeItem.quantity,
            lotName: newFreeItem.lot_name || 'No lot',
          });

          return {
            ...newFreeItem,
            lst_price: 0,
            total: 0,
            isFreeItem: true,
            ruleId: newFreeItem.ruleId,
            ruleDescription: newFreeItem.ruleDescription,
          } as OrderItem;
        });

        // Single dispatch with all changes
        const finalItems = [...filteredItems, ...newOrderItems];
        console.log('🎁 DISPATCHING setCurrentItems with', finalItems.length, 'total items');
        console.log('🎁 New order items being added:', newOrderItems.map(item => ({
          id: item.id,
          name: item.name,
          quantity: item.quantity,
          isFreeItem: item.isFreeItem,
          ruleId: item.ruleId,
        })));
        dispatch(setCurrentItems(finalItems));
      } else {
        // Optimized original logic
        const itemsMap = new Map(updatedItems.map((item, index) => [`${item.id}_${item.ruleId}_${item.lot_id}`, { item, index }]));

        freeItems.forEach(newFreeItem => {
          const itemKey = `${newFreeItem.id}_${newFreeItem.ruleId}_${newFreeItem.lot_id || 'null'}`;
          const existing = itemsMap.get(itemKey);

          if (existing && existing.item.isFreeItem) {
            // Update existing item quantity
            console.log('🔄 Updating existing free item quantity:', {
              productId: newFreeItem.id,
              productName: newFreeItem.name,
              ruleId: newFreeItem.ruleId,
              addingQty: newFreeItem.quantity,
            });

            updatedItems[existing.index] = {
              ...existing.item,
              quantity: existing.item.quantity + newFreeItem.quantity,
              pack_lot_ids: newFreeItem.pack_lot_ids || existing.item.pack_lot_ids,
            };
          } else {
            // Add new free item
            console.log('➕ Adding new free item:', {
              productId: newFreeItem.id,
              productName: newFreeItem.name,
              ruleId: newFreeItem.ruleId,
              quantity: newFreeItem.quantity,
            });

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

        console.log('🎁 DISPATCHING setCurrentItems with', updatedItems.length, 'total items (append mode)');
        dispatch(setCurrentItems(updatedItems));
      }

      setHasFreeItems(true);

      const endTime = performance.now();
      console.log(`⚡ handleFreeItemsApply completed in ${(endTime - startTime).toFixed(2)}ms`);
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
      // 💰 Pass discount information
      discountInfo: customerDiscount,
      orderTotals: {
        subtotal: orderTotals.subtotal,
        discountAmount: orderTotals.discountAmount,
        discountPercentage: orderTotals.discountPercentage,
        total: orderTotals.total,
      },
    });
  };

  const handleRemoveItem = () => {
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
  };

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

  // 🚀 Stable keypad numbers with pre-generated handlers 
  const keypadNumberHandlers = useMemo(() => {
    const handlers: { [key: string]: () => void } = {};
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, '+/-', '.'].forEach(key => {
      handlers[key.toString()] = () => handleKeyPress(key.toString());
    });
    return handlers;
  }, [handleKeyPress]); // Include handleKeyPress dependency

  const keypadNumbers = useMemo(() => {
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(num => ({
      num,
      handler: keypadNumberHandlers[num.toString()]
    }));
  }, [keypadNumberHandlers]);

  // Add useEffect to handle when order is cleared
  useEffect(() => {
    if (orderItems.length === 0) {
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
      console.log('🧹 OrderLineScreen - Order cleared, reset local state and manual edits');
    }
  }, [orderItems.length]);

  // Update the clearSavedData function to be more comprehensive
  const clearSavedData = async () => {
    try {
      await AsyncStorage.removeItem('orderLineData');
      await AsyncStorage.removeItem('currentOrderItems');
      console.log('🧹 OrderLineScreen - Cleared all saved data');
    } catch (error) {
      console.error('Error clearing saved data:', error);
    }
  };

  // 🚀 Memoized validation function to avoid repeated calculations
  const validateOrderQuantities = useCallback(async (): Promise<{ isValid: boolean; errors: string[] }> => {
    const startTime = performance.now();
    const errors: string[] = [];

    try {
      // Log order composition for transparency
      const orderComposition = {
        totalItems: orderItems.length,
        saleItems: orderItems.filter(item => item.quantity > 0 && !item.isFreeItem).length,
        freeItems: orderItems.filter(item => item.quantity > 0 && item.isFreeItem).length,
        returnItems: orderItems.filter(item => item.quantity < 0).length,
      };

      console.log('🧾 Order composition:', orderComposition);

      // Check if database is available
      if (!database) {
        console.error('❌ Database is not available');
        return {
          isValid: false,
          errors: ['Database connection error. Please restart the app.'],
        };
      }

      console.log('✅ Database is available:', !!database);
      console.log('✅ Database collections:', Object.keys(database.collections || {}));

      // Get all products and lots from WatermelonDB with error checking
      let productsCollection, lotsCollection, allProducts, allLots;

      try {
        productsCollection = database.collections.get('products');
        lotsCollection = database.collections.get('product_lots');

        if (!productsCollection || !lotsCollection) {
          console.error('❌ Collections not found');
          return {
            isValid: false,
            errors: ['Database collections not found. Please restart the app.'],
          };
        }

        console.log('✅ Collections retrieved successfully');

        [allProducts, allLots] = await Promise.all([
          productsCollection.query().fetch(),
          lotsCollection.query().fetch(),
        ]);

      } catch (collectionError) {
        console.error('❌ Error getting collections or data:', collectionError);
        return {
          isValid: false,
          errors: [`Error accessing database: ${collectionError instanceof Error ? collectionError.message : 'Unknown error'}`],
        };
      }

      // Verify we got valid data
      if (!Array.isArray(allProducts) || !Array.isArray(allLots)) {
        console.error('❌ Invalid data from database queries');
        return {
          isValid: false,
          errors: ['Invalid data from database. Please restart the app.'],
        };
      }

      console.log(`📊 Database data loaded: ${allProducts.length} products, ${allLots.length} lots`);

      // Create maps for quick lookup
      const productMap = new Map();
      allProducts.forEach((product: any) => {
        const productId = product._raw.odoo_id || product._raw.id;
        productMap.set(productId, {
          id: productId,
          name: product._raw.name || '',
          tracking: product._raw.tracking || '',
          qty_available: product._raw.qty_available || 0,
        });
      });

      const lotMap = new Map();
      allLots.forEach((lot: any) => {
        const productId = lot._raw.product_id;
        const lotId = lot._raw.odoo_id;
        const lotName = lot._raw.name;
        const quantity = lot._raw.quantity || 0;

        if (!lotMap.has(productId)) {
          lotMap.set(productId, []);
        }
        lotMap.get(productId).push({
          lot_id: lotId,
          lot_name: lotName,
          quantity: quantity,
        });
      });

      // Group order items by product and lot
      const productLotSummary = new Map();
      let skippedItems = 0;

      orderItems.forEach((item) => {
        // Skip only negative quantities (returns/refunds) for validation
        // Returns actually add back to stock, so they shouldn't be validated against availability
        // Free items still need to be validated against stock availability
        if (item.quantity <= 0) {
          skippedItems++;
          console.log(`⏭️ Skipping validation for ${item.name}: Return/refund (qty: ${item.quantity})`);
          return;
        }

        const key = item.lot_id ? `${item.id}_${item.lot_id}` : `${item.id}_no_lot`;

        if (productLotSummary.has(key)) {
          productLotSummary.set(key, {
            ...productLotSummary.get(key),
            totalQuantity: productLotSummary.get(key).totalQuantity + item.quantity,
          });
        } else {
          productLotSummary.set(key, {
            productId: item.id,
            productName: item.name,
            lotId: item.lot_id,
            lotName: item.lot_name,
            totalQuantity: item.quantity,
            hasLotTracking: !!item.lot_id,
          });
        }
      });

      console.log('📋 Stock validation summary:');
      console.log(`   - Total order items: ${orderItems.length}`);
      console.log(`   - Items requiring validation: ${productLotSummary.size}`);
      console.log(`   - Skipped items (returns only): ${skippedItems}`);
      console.log('📋 Order summary for validation:', Array.from(productLotSummary.values()));

      // Validate each product-lot combination
      for (const [_key, summary] of productLotSummary) {
        const product = productMap.get(summary.productId);

        if (!product) {
          errors.push(`Product "${summary.productName}" not found in database`);
          continue;
        }

        if (summary.lotId) {
          // Lot-tracked product - check specific lot quantity
          const productLots = lotMap.get(summary.productId) || [];
          const specificLot = productLots.find((lot: any) => lot.lot_id === summary.lotId);

          if (!specificLot) {
            // Show all available lots for this product
            const availableLots = productLots.map((lot: any) =>
              `   • Lot: ${lot.lot_name} - ${lot.quantity} units`
            ).join('\n');

            errors.push(
              `Lot "${summary.lotName}" for product "${summary.productName}" not found in inventory\n\n` +
              `Available lots for this product:\n${availableLots || '   • No lots available'}`
            );
            continue;
          }

          if (summary.totalQuantity > specificLot.quantity) {
            // Show all available lots for this product
            const availableLots = productLots.map((lot: any) =>
              `   • Lot: ${lot.lot_name} - ${lot.quantity} units ${lot.lot_id === summary.lotId ? '(selected)' : ''}`
            ).join('\n');

            errors.push(
              `"${summary.productName}" - Lot: ${summary.lotName}\n` +
              `   Requested: ${summary.totalQuantity} units\n` +
              `   Available: ${specificLot.quantity} units\n` +
              `   Shortage: ${summary.totalQuantity - specificLot.quantity} units\n\n` +
              `All available lots for this product:\n${availableLots}`
            );
          } else {
            console.log(`✅ Lot validation passed: ${summary.productName} - ${summary.lotName} (${summary.totalQuantity}/${specificLot.quantity})`);
          }
        } else {
          // Non-lot-tracked product - check total available quantity from all lots
          const productLots = lotMap.get(summary.productId) || [];
          const totalAvailable = productLots.reduce((sum: number, lot: any) => sum + lot.quantity, 0);

          // Use total from lots if available, otherwise use product's qty_available
          const availableQty = totalAvailable > 0 ? totalAvailable : product.qty_available;

          if (summary.totalQuantity > availableQty) {
            // Show breakdown of available quantities
            let availabilityDetails = '';
            if (productLots.length > 0) {
              const lotDetails = productLots.map((lot: any) =>
                `   • Lot: ${lot.lot_name} - ${lot.quantity} units`
              ).join('\n');
              availabilityDetails = `\nAvailable by lots:\n${lotDetails}\n   Total from lots: ${totalAvailable} units`;
            } else {
              availabilityDetails = `\n   Product base quantity: ${product.qty_available} units`;
            }

            errors.push(
              `"${summary.productName}"\n` +
              `   Requested: ${summary.totalQuantity} units\n` +
              `   Available: ${availableQty} units\n` +
              `   Shortage: ${summary.totalQuantity - availableQty} units${availabilityDetails}`
            );
          } else {
            console.log(`✅ Product validation passed: ${summary.productName} (${summary.totalQuantity}/${availableQty})`);
          }
        }
      }

      return {
        isValid: errors.length === 0,
        errors: errors,
      };

    } catch (error) {
      console.error('Error validating order quantities:', error);
      return {
        isValid: false,
        errors: [`Validation error: ${error instanceof Error ? error.message : 'Unknown error'}`],
      };
    } finally {
      const endTime = performance.now();
      if (endTime - startTime > 100) {
        console.warn(`⚠️ validateOrderQuantities took ${(endTime - startTime).toFixed(2)}ms`);
      }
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

  // Refund Functions
  const handleItemRefundOnly = () => {
    setRefundType('item');
    setShowRefundModal(true);
    setShowMoreDropdown(false);
  };

  const handleCashRefund = () => {
    setRefundType('cash');
    setShowRefundModal(true);
    setShowMoreDropdown(false);
  };

  const handleRefundProductSelect = (product: any) => {
    setSelectedRefundProduct(product);

    // Check if product requires lot tracking
    if (product.tracking && product.tracking !== 'none') {
      setShowLotModal(true);
    } else {
      // Add refund item directly with default quantity of 1
      addRefundItemToOrder(product, '', 1);
    }
  };

  const handleLotNumberConfirm = (lotNumber: string, quantity: number) => {
    if (selectedRefundProduct) {
      addRefundItemToOrder(selectedRefundProduct, lotNumber, quantity);
    }
  };

  const addRefundItemToOrder = async (product: any, lotNumber: string, quantity: number) => {
    try {
      console.log('🔄 Processing refund for:', {
        productId: product.odoo_id,
        productName: product.name,
        refundType,
        quantity,
        lotNumber
      });

      // Create the refund item
      const refundItem: OrderItem = {
        id: product.odoo_id,
        name: `[REFUND] ${product.name}`,
        quantity: -quantity, // Negative quantity for refund
        lst_price: refundType === 'cash' ? product.lst_price : 0, // Price only for cash refunds
        total: refundType === 'cash' ? -(quantity * product.lst_price) : 0, // Negative total for cash refunds
        image_128: product.image_128,
        lot_id: lotNumber ? Date.now() : null, // Generate a temporary lot ID
        lot_name: lotNumber || null,
        lot_qty_available: null,
        pack_lot_ids: lotNumber ? [{
          lot_id: Date.now(),
          lot_name: lotNumber,
          quantity: quantity,
        }] : undefined,
      };

      let updatedItems = [...orderItems, refundItem];
      let alertMessage = `${refundType === 'cash' ? 'Cash refund' : 'Item refund'} for ${product.name} has been added to the order.`;

      // 🆕 For ITEM REFUNDS ONLY: Add free line if stock is available
      if (refundType === 'item') {
        console.log('🎁 Item refund detected - checking stock for free line...');
        
        try {
          // Check product availability from WatermelonDB (same logic as stock report)
          const productsCollection = database.collections.get('products');
          const lotsCollection = database.collections.get('product_lots');

          const [dbProducts, allLots] = await Promise.all([
            productsCollection.query().fetch(),
            lotsCollection.query().fetch(),
          ]);

          // Find the product in WatermelonDB
          const dbProduct = dbProducts.find((p: any) => 
            (p._raw.odoo_id || p._raw.id) === product.odoo_id
          );

          if (!dbProduct) {
            console.warn('⚠️ Product not found in mobile app database:', product.odoo_id);
            alertMessage += '\n\nNote: Product not found in mobile database - only refund line added.';
          } else {
            // Calculate available quantity (same logic as ProductScreen)
            const productId = (dbProduct as any)._raw.odoo_id || (dbProduct as any)._raw.id;
            
            // Get lot quantities for this product
            const productLots = allLots.filter((lot: any) => lot._raw.product_id === productId);
            const totalQuantityFromLots = productLots.reduce((sum: number, lot: any) => 
              sum + (lot._raw.quantity || 0), 0
            );
            
            // Use lot quantities if available, otherwise use product's qty_available
            const availableQty = totalQuantityFromLots > 0 ? totalQuantityFromLots : ((dbProduct as any)._raw.qty_available || 0);
            
            console.log('📊 Stock check for free line:', {
              productId,
              productName: product.name,
              requestedQty: quantity,
              availableQty,
              lotQuantities: totalQuantityFromLots,
              baseQuantity: (dbProduct as any)._raw.qty_available || 0
            });

            if (availableQty >= quantity) {
              // ✅ Stock available - add free line with available lot numbers
              
              // Prepare lot information for free line (use available lots, not user-entered lot)
              let freeLotId = null;
              let freeLotName = null;
              let freePackLotIds = undefined;
              
              // If product has lot tracking and available lots exist
              if (product.tracking && product.tracking !== 'none' && productLots.length > 0) {
                // Sort lots by quantity (descending) to use lots with most stock first
                const sortedLots = [...productLots].sort((a, b) => 
                  ((b as any)._raw.quantity || 0) - ((a as any)._raw.quantity || 0)
                );
                
                let remainingQty = quantity;
                const selectedLots: any[] = [];
                
                // Distribute quantity across available lots
                for (const lot of sortedLots) {
                  if (remainingQty <= 0) break;
                  
                  const lotQty = (lot as any)._raw.quantity || 0;
                  if (lotQty > 0) {
                    const qtyToTake = Math.min(remainingQty, lotQty);
                    selectedLots.push({
                      lot_id: (lot as any)._raw.odoo_id || (lot as any)._raw.id,
                      lot_name: (lot as any)._raw.name || 'Unknown Lot',
                      quantity: qtyToTake,
                    });
                    remainingQty -= qtyToTake;
                  }
                }
                
                if (selectedLots.length > 0) {
                  // Use first available lot as primary lot info
                  freeLotId = selectedLots[0].lot_id;
                  freeLotName = selectedLots[0].lot_name;
                  freePackLotIds = selectedLots;
                  
                  console.log('📦 Using available lots for free line:', selectedLots.map(lot => 
                    `${lot.lot_name}: ${lot.quantity}`
                  ).join(', '));
                }
              }

              const freeItem: OrderItem = {
                id: product.odoo_id,
                name: `[FREE-REFUND] ${product.name}`, // Mark as free from refund
                quantity: quantity, // Positive quantity for free item
                lst_price: 0, // Free items have 0 price
                total: 0, // Free items have 0 total
                image_128: product.image_128,
                isFreeItem: true, // Mark this as a free item
                ruleDescription: 'Item Refund Exchange', // Add description for tracking
                lot_id: freeLotId, // Use available lot ID
                lot_name: freeLotName, // Use available lot name
                lot_qty_available: null,
                pack_lot_ids: freePackLotIds, // Use available lot distribution
              };

              updatedItems.push(freeItem);
              console.log('✅ Added free line for item refund:', {
                productName: product.name,
                quantity,
                availableStock: availableQty,
                refundLotNumber: lotNumber, // User-entered lot for refund
                freeLotNumbers: freePackLotIds?.map(lot => lot.lot_name).join(', ') || 'No lots'
              });

              const lotInfo = freeLotName ? ` (Lot: ${freeLotName}${freePackLotIds && freePackLotIds.length > 1 ? ` +${freePackLotIds.length - 1} more` : ''})` : '';
              alertMessage += `\n\n🎁 FREE LINE ADDED: +${quantity} ${product.name}${lotInfo} (Stock: ${availableQty} available)`;
            } else {
              // ❌ Insufficient stock - only refund line
              console.warn('⚠️ Insufficient stock for free line:', {
                productName: product.name,
                requestedQty: quantity,
                availableQty
              });

              alertMessage += `\n\n⚠️ INSUFFICIENT STOCK: Cannot add free line for ${product.name}. Available: ${availableQty}, Needed: ${quantity}. Only refund line added.`;
            }
          }
        } catch (stockCheckError) {
          console.error('❌ Error checking stock for free line:', stockCheckError);
          alertMessage += '\n\nNote: Could not check stock availability - only refund line added.';
        }
      }

      // Update the order with all items (refund + free if applicable)
      dispatch(setCurrentItems(updatedItems));

      // Reset states
      setSelectedRefundProduct(null);
      setShowRefundModal(false);
      setShowLotModal(false);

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
  };

  const handleMoreButtonPress = () => {
    setShowMoreDropdown(!showMoreDropdown);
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

    return (
      <TouchableOpacity
        style={[
          styles.orderItem,
          isSelected && styles.selectedOrderItem,
          isFreeItem && styles.freeOrderItem,
        ]}
        onPress={handlePress}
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
          {item.quantity % 1 === 0 ? item.quantity.toString() : item.quantity.toFixed(2)} x {item.lst_price || 0}
        </Text>
        <Text style={[
          styles.itemTotal,
          isFreeItem && styles.freeItemText,
        ]}>
          {(item.total || (item.quantity * (item.lst_price || 0))).toFixed(2)}
        </Text>
      </TouchableOpacity>
    );
  });

  // 🚀 Optimized render function with memoization
  const renderOrderItem = useCallback(({ item, index }: { item: any; index: number }) => (
    <OrderItemComponent item={item} index={index} />
  ), [selectedItemKey]);

  // 🚀 Optimized keyExtractor
  const keyExtractor = useCallback((item: any, index: number) => getItemKey(item, index), []);

  // 🚀 Memoized calculations for better performance with discount
  const totalAmount = useMemo(() => {
    // Use Redux orderTotals which includes discount calculation
    return orderTotals.total;
  }, [orderTotals.total]);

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
          showsVerticalScrollIndicator={false}
          // 🚀 Maximum performance optimizations
          removeClippedSubviews={true}
          maxToRenderPerBatch={6}
          windowSize={8}
          initialNumToRender={6}
          updateCellsBatchingPeriod={50}
          maintainVisibleContentPosition={{
            minIndexForVisible: 0,
            autoscrollToTopThreshold: 10,
          }}
          getItemLayout={(data, index) => ({
            length: 80, // Approximate item height
            offset: 80 * index,
            index,
          })}
        />
        {/* Subtotal */}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Subtotal</Text>
          <Text style={styles.totalAmount}>{orderTotals.subtotal.toFixed(2)}</Text>
        </View>
        
        {/* Discount Row (only show if discount is applied) */}
        {customerDiscount && customerDiscount.discountAmount > 0 && (
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>
              Discount ({customerDiscount.discountPercentage.toFixed(1)}%)
            </Text>
            <Text style={styles.discountAmount}>-{customerDiscount.discountAmount.toFixed(2)}</Text>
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
            <UserIcon width={24} height={24} color={selectedCustomer ? '#fff' : '#495057'} />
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
              styles.fixedWidthButton,
              hasFreeItems && styles.selectedActionButton,
              !selectedCustomer && styles.disabledActionButton,
            ]}
            onPress={selectedCustomer ? handleFreeIssueButton : undefined}
            disabled={!selectedCustomer}
          >
            <GiftIcon width={24} height={24} color={
              !selectedCustomer ? '#ccc' :
                hasFreeItems ? '#fff' : '#875A7B'
            } />
            <Text style={[
              styles.actionButtonText,
              hasFreeItems && styles.selectedActionButtonText,
              !selectedCustomer && styles.disabledActionButtonText,
            ]}>
              {hasFreeItems ? '✓ Free' : 'Free'} {/* 🆕 Show status */}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.actionButtonContainer,
              styles.fixedWidthButton,
              showMoreDropdown && styles.selectedActionButton,
            ]}
            onPress={handleMoreButtonPress}
          >
            <MenuIcon width={24} height={24} color={showMoreDropdown ? '#fff' : '#875A7B'} />
            <Text style={[
              styles.actionButtonText,
              showMoreDropdown && styles.selectedActionButtonText,
            ]}> More..</Text>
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
          <View style={styles.keypadGrid}>
            {/* Numbers */}
            <View style={styles.numbersSection}>
              {keypadNumbers.map(({ num, handler }) => (
                <View key={num} style={styles.keypadCell}>
                  {renderKeypadButton(num.toString(), handler)}
                </View>
              ))}
              <View style={styles.keypadCell}>
                {renderKeypadButton('+/-', keypadNumberHandlers['+/-'])}
              </View>
              <View style={styles.keypadCell}>
                {renderKeypadButton('.', keypadNumberHandlers['.'])}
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
    padding: 16,
    borderTopWidth: 2,
    borderTopColor: '#dee2e6',
    backgroundColor: '#fff',
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 18,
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
    paddingBottom: 16,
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
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  customerButton: {
    flex: 1,
    marginRight: 4,
    maxWidth: '50%',
  },
  fixedWidthButton: {
    minWidth: 80,
    flex: 0,
    marginLeft: 4,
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
  selectedActionButtonText: {
    color: '#ffffff',
  },
  disabledActionButtonText: {
    color: '#ccc',
  },
  keypadContainer: {
    padding: 8,
  },
  keypadGrid: {
    flexDirection: 'row',
  },
  numbersSection: {
    flex: 3,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  keypadCell: {
    width: '33.33%',
    padding: 4,
  },
  keypadButton: {
    backgroundColor: '#f8f9fa',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  keypadButtonText: {
    fontSize: 20,
    color: '#212529',
  },
  rightColumnButtons: {
    flex: 1,
    marginLeft: 8,
    justifyContent: 'flex-start',
    alignItems: 'stretch',
  },
  modeButton: {
    backgroundColor: '#f8f9fa',
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  activeModeButton: {
    backgroundColor: '#875A7B',
  },
  disabledModeButton: {
    backgroundColor: '#e9ecef',
    borderColor: '#dee2e6',
  },
  modeButtonText: {
    fontSize: 16,
    color: '#212529',
  },
  disabledModeButtonText: {
    color: '#6c757d',
  },
  activeModeButtonText: {
    color: '#ffffff',
  },
  payButton: {
    backgroundColor: '#00205B',
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginTop: 8,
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
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 8,
    flexDirection: 'row',
  },
  removeButtonDisabled: {
    backgroundColor: '#cccccc',
  },
  removeButtonText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: 'bold',
    marginLeft: 8,
  },
  clearButton: {
    backgroundColor: '#ffc107',
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
  },
  clearButtonText: {
    fontSize: 16,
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
});

export default OrderLineScreen;

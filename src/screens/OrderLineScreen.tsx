import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  FlatList,
  Alert,
} from 'react-native';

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
  selectCurrentItemsForSync,
} from '../store/orderSlice';
import PricelistService from '../services/PricelistService';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import FreeIssueService from '../services/FreeIssueService';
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
  // Add lot information for Odoo POS sync
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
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
  const itemsForSync = useSelector(selectCurrentItemsForSync); // Add this line
  const { register, sessionId } = useSelector(selectSessionInfo);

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
  const [isOnline, setIsOnline] = useState(true);
  const [showMoreDropdown, setShowMoreDropdown] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showLotModal, setShowLotModal] = useState(false);
  const [refundType, setRefundType] = useState<'item' | 'cash'>('item');
  const [selectedRefundProduct, setSelectedRefundProduct] = useState<any>(null);
  const [pendingChanges, setPendingChanges] = useState<{
    adds: OrderItem[],
    updates: OrderItem[],
    deletes: number[]
  }>({
    adds: [],
    updates: [],
    deletes: [],
  });

  // Helper to get login/session info from AsyncStorage
  const getSessionInfo = async () => {
    const serverAddress = await AsyncStorage.getItem('lastServerAddress');
    const session_id = await AsyncStorage.getItem('session_id');
    if (!serverAddress || !session_id) { throw new Error('Missing server or session info'); }
    return { serverAddress, session_id };
  };

  // Calculate customer-specific price for a product
  // This function uses the customer's assigned pricelist to calculate the correct price
  // based on quantity, product, and pricelist rules from Odoo
  const calculateCustomerPrice = useCallback(async (productId: number, basePrice: number, quantity: number = 1): Promise<number> => {
    try {
      if (!selectedCustomer?.property_product_pricelist) {
        return basePrice; // Return base price if customer has no pricelist
      }

      const pricelistService = PricelistService.getInstance();
      const customerPrice = await pricelistService.calculateProductPrice(
        productId,
        selectedCustomer.property_product_pricelist,
        quantity,
        basePrice
      );

      console.log('🏷️ Customer price calculation:', {
        productId,
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name,
        pricelistId: selectedCustomer.property_product_pricelist,
        pricelistName: selectedCustomer.pricelist_name,
        basePrice,
        customerPrice,
        quantity,
        priceChanged: customerPrice !== basePrice,
        pricelistRuleApplied: customerPrice !== basePrice,
      });

      return customerPrice;
    } catch (error) {
      console.error('Error calculating customer price:', error);
      return basePrice; // Return base price on error
    }
  }, [selectedCustomer]);

  // Apply customer pricing to all order items (excluding free items)
  // This function iterates through all items in the order and applies
  // customer-specific pricing based on the selected customer's pricelist
  // Free items are excluded as they should always remain at 0 price
  const applyCustomerPricing = useCallback(async () => {
    if (!selectedCustomer?.property_product_pricelist || orderItems.length === 0) {
      return;
    }

    console.log('🔄 Applying customer pricing to order items...');
    
    try {
      const updatedItems = await Promise.all(
        orderItems.map(async (item) => {
          // Skip free items - they should always remain at 0 price
          if (item.isFreeItem) {
            console.log(`⏭️ Skipping free item: ${item.name}`);
            return item;
          }

          // Skip items that might already have customer pricing applied
          // Check if the item has a flag or if we can detect customer pricing
          if ((item as any).hasCustomerPricing) {
            console.log(`⏭️ Skipping already priced item: ${item.name}`);
            return item;
          }

          // Get product info to calculate customer price
          const productsCollection = database.collections.get('products');
          const products = await productsCollection
            .query(Q.where('odoo_id', item.id))
            .fetch();

          if (products.length === 0) {
            console.log(`⚠️ Product not found in database for ID: ${item.id}`);
            return item;
          }

          const product = products[0] as any;
          const basePrice = product._raw.lst_price || item.lst_price;
          
          // Calculate customer-specific price
          const customerPrice = await calculateCustomerPrice(item.id, basePrice, item.quantity);
          
          // Only update if price changed
          if (customerPrice !== item.lst_price) {
            console.log(`💰 Updating price for ${item.name}: ${item.lst_price} → ${customerPrice}`);
            return {
              ...item,
              lst_price: customerPrice,
              total: item.quantity * customerPrice,
              hasCustomerPricing: true, // Flag to prevent re-processing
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
      dispatch(setCurrentItems(updatedItems));
      
    } catch (error) {
      console.error('Error applying customer pricing:', error);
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
        currentCustomerId !== lastCustomerId) {
      console.log('🏷️ Customer changed, applying customer pricing...');
      applyCustomerPricing();
      setLastCustomerId(currentCustomerId);
      setCustomerPricingApplied(true);
    } else if (!selectedCustomer?.property_product_pricelist) {
      // Reset flags when customer is cleared
      setCustomerPricingApplied(false);
      setLastCustomerId(null);
    }
  }, [selectedCustomer?.id, selectedCustomer?.property_product_pricelist, orderItems.length, lastCustomerId, applyCustomerPricing]);

  // Reset pricing flags when customer changes to allow re-pricing
  useEffect(() => {
    if (selectedCustomer?.id !== lastCustomerId) {
      setCustomerPricingApplied(false);
    }
  }, [selectedCustomer?.id, lastCustomerId]);

  // Create a function to generate unique keys for items
  const getItemKey = (item: OrderItem, index: number) => {
    if (item.lot_id) {
      return `${item.id}-lot-${item.lot_id}-${index}`;
    }
    return `${item.id}-nolot-${index}`;
  };

  const handleKeyPress = (key: string) => {
    if (key === 'clear') {
      setInputValue('');
      if (selectedItemKey) {
        // Find the selected item
        const selectedItemIndex = orderItems.findIndex((item, index) =>
          getItemKey(item, index) === selectedItemKey
        );

        if (selectedItemIndex >= 0) {
          const selectedItem = orderItems[selectedItemIndex];
          switch (inputMode) {
            case 'qty':
              updateItemQuantity(selectedItemKey, 0);
              break;
            case 'disc':
              updateItemPrice(selectedItemKey, selectedItem.lst_price); // Reset discount
              break;
            case 'price':
              updateItemPrice(selectedItemKey, 0);
              break;
          }
        }
      }
    } else if (key === 'backspace') {
      const newValue = inputValue.slice(0, -1);
      setInputValue(newValue);
      applyValueChange(newValue);
    } else {
      const newValue = inputValue + key;
      setInputValue(newValue);
      applyValueChange(newValue);
    }
  };

  const applyValueChange = (value: string) => {
    if (selectedItemKey && value) {
      const numValue = parseFloat(value);
      if (!isNaN(numValue)) {
        switch (inputMode) {
          case 'qty':
            updateItemQuantity(selectedItemKey, numValue);
            break;
          case 'disc':
            // Find the selected item to get its original price
            const selectedItemIndex = orderItems.findIndex((item, index) =>
              getItemKey(item, index) === selectedItemKey
            );
            if (selectedItemIndex >= 0) {
              const selectedItem = orderItems[selectedItemIndex];
              const discountedPrice = selectedItem.lst_price * (1 - numValue / 100);
              updateItemPrice(selectedItemKey, discountedPrice);
            }
            break;
          case 'price':
            updateItemPrice(selectedItemKey, numValue);
            break;
        }
      }
    }
  };

  const updateItemQuantity = async (itemKey: string, newQuantity: number) => {
    // Find the item to check if it's a free item
    const selectedItemIndex = orderItems.findIndex((item, index) =>
      getItemKey(item, index) === itemKey
    );

    if (selectedItemIndex >= 0) {
      const selectedItem = orderItems[selectedItemIndex];

      // Prevent quantity changes for free issue items
      if (selectedItem.isFreeItem) {
        Alert.alert(
          'Cannot Modify Free Item',
          'Free issue items cannot be modified. Please remove the item and re-add it from Free Issues if needed.',
          [{ text: 'OK' }]
        );
        return;
      }
    }

    const updatedItems = await Promise.all(orderItems.map(async (prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      if (prevItemKey === itemKey) {
        let unitPrice = prevItem.lst_price;
        
        // Apply customer pricing if applicable and not a free item
        if (selectedCustomer?.property_product_pricelist && !prevItem.isFreeItem) {
          const customerPrice = await calculateCustomerPrice(prevItem.id, newQuantity);
          if (customerPrice !== null) {
            console.log(`💰 Updated customer price for ${prevItem.name}: ${customerPrice} (qty: ${newQuantity})`);
            unitPrice = customerPrice;
          }
        }
        
        return {
          ...prevItem, // This preserves all fields including lot info
          quantity: newQuantity,
          lst_price: unitPrice,
          total: newQuantity * unitPrice,
        };
      }
      return prevItem;
    }));
    
    dispatch(setCurrentItems(updatedItems));
  };

  const updateItemPrice = (itemKey: string, newPrice: number) => {
    // Find the item to check if it's a free item
    const selectedItemIndex = orderItems.findIndex((item, index) =>
      getItemKey(item, index) === itemKey
    );

    if (selectedItemIndex >= 0) {
      const selectedItem = orderItems[selectedItemIndex];

      // Prevent price changes for free issue items
      if (selectedItem.isFreeItem) {
        Alert.alert(
          'Cannot Modify Free Item',
          'Free issue items cannot be modified. Please remove the item and re-add it from Free Issues if needed.',
          [{ text: 'OK' }]
        );
        return;
      }
    }

    const updatedItems = orderItems.map((prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      return prevItemKey === itemKey
        ? {
          ...prevItem, // This preserves all fields including lot info
          lst_price: newPrice,
          total: prevItem.quantity * newPrice,
        }
        : prevItem;
    });
    dispatch(setCurrentItems(updatedItems));
  };

  const handleItemPress = (item: OrderItem, index: number) => {
    const itemKey = getItemKey(item, index);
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
  };

  const handleModeChange = (mode: 'qty' | 'disc' | 'price') => {
    setInputMode(mode);
    setInputValue(''); // Reset input when changing modes
  };

  const handleCustomerSelect = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowCustomerModal(false);
  };

  const handleFreeItemsApply = (freeItems: FreeIssueItem[], replaceExisting = false) => {
    const updatedItems = [...orderItems];

    if (replaceExisting) {
      // Get all rule IDs from the new free items
      const newRuleIds = freeItems.map(item => item.ruleId).filter(id => id !== undefined);

      // Remove all existing free items that belong to any of these rule groups
      const filteredItems = updatedItems.filter(item => {
        if (!item.isFreeItem) {
          return true; // Keep non-free items
        }

        // Remove if this free item belongs to any of the rule groups being replaced
        return !newRuleIds.includes(item.ruleId || -1);
      });

      console.log('🔄 Replacement mode: Removed existing free items from rule groups:', newRuleIds);
      console.log('🔄 Items before replacement:', updatedItems.length);
      console.log('🔄 Items after removal:', filteredItems.length);

      // Add all new free items
      freeItems.forEach(newFreeItem => {
        console.log('➕ Adding replacement free item:', {
          productId: newFreeItem.id,
          productName: newFreeItem.name,
          ruleId: newFreeItem.ruleId,
          ruleDescription: newFreeItem.ruleDescription,
          lotName: newFreeItem.lot_name || 'No lot',
          quantity: newFreeItem.quantity,
          hasLotTracking: !!newFreeItem.pack_lot_ids,
          lots: newFreeItem.pack_lot_ids?.map(lot => `${lot.lot_name}(${lot.quantity})`).join(', ') || 'None',
        });

        const newOrderItem: OrderItem = {
          ...newFreeItem,
          lst_price: 0,
          total: 0,
          isFreeItem: true,
          ruleId: newFreeItem.ruleId, // Store rule ID for tracking
          ruleDescription: newFreeItem.ruleDescription, // Store rule description for reference
        };
        filteredItems.push(newOrderItem);
      });

      dispatch(setCurrentItems(filteredItems));
    } else {
      // Original logic for adding/updating free items
      freeItems.forEach(newFreeItem => {
        // Check if an existing free item with the same product ID, lot information, and rule ID exists
        const existingItemIndex = updatedItems.findIndex(item =>
          item.isFreeItem === true &&
          item.id === newFreeItem.id &&
          item.ruleId === newFreeItem.ruleId && // Check rule ID match
          // Compare lot information - both must have same lot_id and lot_name, or both must be null/undefined
          ((item.lot_id === newFreeItem.lot_id && item.lot_name === newFreeItem.lot_name) ||
            (!item.lot_id && !newFreeItem.lot_id && !item.lot_name && !newFreeItem.lot_name))
        );

        if (existingItemIndex >= 0) {
          // Update quantity of existing item
          console.log('🔄 Updating existing free item quantity:', {
            productId: newFreeItem.id,
            productName: newFreeItem.name,
            ruleId: newFreeItem.ruleId,
            ruleDescription: newFreeItem.ruleDescription,
            lotName: newFreeItem.lot_name || 'No lot',
            currentQty: updatedItems[existingItemIndex].quantity,
            addingQty: newFreeItem.quantity,
            newTotal: updatedItems[existingItemIndex].quantity + newFreeItem.quantity,
            hasLotTracking: !!newFreeItem.pack_lot_ids,
            existingLots: updatedItems[existingItemIndex].pack_lot_ids?.map(lot => `${lot.lot_name}(${lot.quantity})`).join(', ') || 'None',
            newLots: newFreeItem.pack_lot_ids?.map(lot => `${lot.lot_name}(${lot.quantity})`).join(', ') || 'None',
          });

          updatedItems[existingItemIndex] = {
            ...updatedItems[existingItemIndex],
            quantity: updatedItems[existingItemIndex].quantity + newFreeItem.quantity,
            // Update pack_lot_ids if lot tracking is used
            pack_lot_ids: newFreeItem.pack_lot_ids && updatedItems[existingItemIndex].pack_lot_ids
              ? (() => {
                // Merge lot quantities for the same lot_id
                const existingLots = updatedItems[existingItemIndex].pack_lot_ids!;
                const newLots = newFreeItem.pack_lot_ids;
                const mergedLots = [...existingLots];

                newLots.forEach((newLot: { lot_id: number; lot_name: string; quantity: number }) => {
                  const existingLotIndex = mergedLots.findIndex(lot => lot.lot_id === newLot.lot_id);
                  if (existingLotIndex >= 0) {
                    // Add to existing lot quantity
                    mergedLots[existingLotIndex] = {
                      ...mergedLots[existingLotIndex],
                      quantity: mergedLots[existingLotIndex].quantity + newLot.quantity,
                    };
                  } else {
                    // Add as new lot entry
                    mergedLots.push(newLot);
                  }
                });

                return mergedLots;
              })()
              : newFreeItem.pack_lot_ids || updatedItems[existingItemIndex].pack_lot_ids,
          };
        } else {
          // Add as new free item
          console.log('➕ Adding new free item:', {
            productId: newFreeItem.id,
            productName: newFreeItem.name,
            ruleId: newFreeItem.ruleId,
            ruleDescription: newFreeItem.ruleDescription,
            lotName: newFreeItem.lot_name || 'No lot',
            quantity: newFreeItem.quantity,
            hasLotTracking: !!newFreeItem.pack_lot_ids,
            lots: newFreeItem.pack_lot_ids?.map(lot => `${lot.lot_name}(${lot.quantity})`).join(', ') || 'None',
          });

          const newOrderItem: OrderItem = {
            ...newFreeItem,
            lst_price: 0,
            total: 0,
            isFreeItem: true,
            ruleId: newFreeItem.ruleId, // Store rule ID for tracking
            ruleDescription: newFreeItem.ruleDescription, // Store rule description for reference
          };
          updatedItems.push(newOrderItem);
        }
      });

      dispatch(setCurrentItems(updatedItems));
    }

    setHasFreeItems(true);
  };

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

    // Use the items formatted for Odoo sync
    const itemsForPayment = itemsForSync.map(item => ({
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
      has_lot: item.has_lot,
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
    });
  };

  const isPaymentEnabled = selectedCustomer && orderItems.length > 0; // 🔥 REMOVED: && hasFreeItems

  const handleRemoveItem = () => {
    if (selectedItemKey) {
      const selectedItemIndex = orderItems.findIndex((item, index) =>
        getItemKey(item, index) === selectedItemKey
      );

      if (selectedItemIndex >= 0) {
        const updatedItems = orderItems.filter((item, index) => index !== selectedItemIndex);
        dispatch(setCurrentItems(updatedItems));
        setSelectedItemKey(null);
        setInputValue('');
      }
    }
  };

  const renderKeypadButton = (text: string, onPress: () => void) => (
    <TouchableOpacity style={styles.keypadButton} onPress={onPress}>
      <Text style={styles.keypadButtonText}>{text}</Text>
    </TouchableOpacity>
  );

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
      setCustomerPricingApplied(false); // Reset pricing flag
      setLastCustomerId(null); // Reset customer tracker
      console.log('🧹 OrderLineScreen - Order cleared, reset local state');
    }
  }, [orderItems.length]);

  // Update the clearSavedData function to be more comprehensive
  const clearSavedData = async () => {
    try {
      await AsyncStorage.removeItem('orderLineData');
      await AsyncStorage.removeItem('currentOrderItems');
      await AsyncStorage.removeItem('pendingChanges');
      console.log('🧹 OrderLineScreen - Cleared all saved data');
    } catch (error) {
      console.error('Error clearing saved data:', error);
    }
  };

  // Validation function to check if selected quantities are available
  const validateOrderQuantities = async (): Promise<{ isValid: boolean; errors: string[] }> => {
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
    }
  };

  const totalAmount = orderItems.reduce((sum, item) => sum + item.total, 0);

  // Sync functions for server communication
  const syncAddItem = async (item: OrderItem): Promise<void> => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const response = await fetch(`${serverAddress}/api/pos/order/line`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-ID': session_id || '',
        },
        body: JSON.stringify(item),
      });
      if (!response.ok) { throw new Error('Failed to add item to server'); }
    } catch (error) {
      console.error('Error syncing add item:', error);
      throw error;
    }
  };

  const syncUpdateItem = async (item: OrderItem): Promise<void> => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const response = await fetch(`${serverAddress}/api/pos/order/line/${item.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-ID': session_id || '',
        },
        body: JSON.stringify(item),
      });
      if (!response.ok) { throw new Error('Failed to update item on server'); }
    } catch (error) {
      console.error('Error syncing update item:', error);
      throw error;
    }
  };

  const syncDeleteItem = async (itemId: number): Promise<void> => {
    try {
      const { serverAddress, session_id } = await getSessionInfo();
      const response = await fetch(`${serverAddress}/api/pos/order/line/${itemId}`, {
        method: 'DELETE',
        headers: {
          'X-Session-ID': session_id || '',
        },
      });
      if (!response.ok) { throw new Error('Failed to delete item from server'); }
    } catch (error) {
      console.error('Error syncing delete item:', error);
      throw error;
    }
  };

  // Network status monitoring
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected ?? false;
      setIsOnline(online);
      if (online && (pendingChanges.adds.length > 0 ||
        pendingChanges.updates.length > 0 ||
        pendingChanges.deletes.length > 0)) {
        syncPendingChanges();
      }
    });

    return () => unsubscribe();
  }, [pendingChanges]);

  const syncPendingChanges = async () => {
    try {
      // Sync adds
      for (const item of pendingChanges.adds) {
        await syncAddItem(item);
      }
      // Sync updates
      for (const item of pendingChanges.updates) {
        await syncUpdateItem(item);
      }
      // Sync deletes
      for (const id of pendingChanges.deletes) {
        await syncDeleteItem(id);
      }

      setPendingChanges({ adds: [], updates: [], deletes: [] });
    } catch (error) {
      console.error('Error syncing pending changes:', error);
    }
  };

  const handleItemOperation = async (operation: 'add' | 'update' | 'delete', item: OrderItem) => {
    try {
      if (isOnline) {
        // If online, perform operation immediately
        switch (operation) {
          case 'add':
            await syncAddItem(item);
            break;
          case 'update':
            await syncUpdateItem(item);
            break;
          case 'delete':
            await syncDeleteItem(item.id);
            break;
        }
      } else {
        // If offline, store in pending changes
        const newPendingChanges = { ...pendingChanges };
        switch (operation) {
          case 'add':
            newPendingChanges.adds.push(item);
            break;
          case 'update':
            newPendingChanges.updates.push(item);
            break;
          case 'delete':
            newPendingChanges.deletes.push(item.id);
            break;
        }
        setPendingChanges(newPendingChanges);

        // Update local state optimistically
        let newItems = [...orderItems];
        switch (operation) {
          case 'add':
            newItems.push(item);
            break;
          case 'update':
            newItems = newItems.map(i => i.id === item.id ? item : i);
            break;
          case 'delete':
            newItems = newItems.filter(i => i.id !== item.id);
            break;
        }
        dispatch(setCurrentItems(newItems));

        // Save to local storage
        await AsyncStorage.setItem('orderItems', JSON.stringify(newItems));
        await AsyncStorage.setItem('pendingChanges', JSON.stringify(newPendingChanges));
      }
    } catch (error) {
      console.error('Error handling item operation:', error);
    }
  };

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

  const addRefundItemToOrder = (product: any, lotNumber: string, quantity: number) => {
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

    const updatedItems = [...orderItems, refundItem];
    dispatch(setCurrentItems(updatedItems));

    // Reset states
    setSelectedRefundProduct(null);
    setShowRefundModal(false);
    setShowLotModal(false);

    Alert.alert(
      'Refund Item Added',
      `${refundType === 'cash' ? 'Cash refund' : 'Item refund'} for ${product.name} has been added to the order.`,
    );
  };

  const handleMoreButtonPress = () => {
    setShowMoreDropdown(!showMoreDropdown);
  };

  const renderOrderItem = ({ item, index }: { item: any; index: number }) => {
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
          {item.quantity} x {item.lst_price || item.price || 0}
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

  return (
    <SafeAreaView style={styles.container}>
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
          data={orderItems}
          keyExtractor={(item, index) => getItemKey(item, index)}
          renderItem={renderOrderItem}
          showsVerticalScrollIndicator={false}
        />
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalAmount}>{totalAmount.toFixed(2)}</Text>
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
                🔄 Item Refund Only
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={handleCashRefund}
            >
              <Text style={styles.dropdownItemText}>
                💰 Cash Refund
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Keypad */}
        <View style={styles.keypadContainer}>
          <View style={styles.keypadGrid}>
            {/* Numbers */}
            <View style={styles.numbersSection}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, '+/-', 0, '.'].map((num) => (
                <View key={num} style={styles.keypadCell}>
                  {renderKeypadButton(num.toString(), () => handleKeyPress(num.toString()))}
                </View>
              ))}
            </View>

            {/* Right Column: Mode & Action Buttons */}
            <View style={styles.rightColumnButtons}>
              {(() => {
                // Check if selected item is a free issue item
                const selectedItemIndex = selectedItemKey ? orderItems.findIndex((item, index) =>
                  getItemKey(item, index) === selectedItemKey
                ) : -1;
                const selectedItem = selectedItemIndex >= 0 ? orderItems[selectedItemIndex] : null;
                const isSelectedItemFree = selectedItem?.isFreeItem || false;

                return (
                  <>
                    <TouchableOpacity
                      style={[
                        styles.modeButton,
                        inputMode === 'qty' && styles.activeModeButton,
                        isSelectedItemFree && styles.disabledModeButton,
                      ]}
                      onPress={() => handleModeChange('qty')}
                      disabled={isSelectedItemFree}
                    >
                      <TagIcon width={20} height={20} color={
                        isSelectedItemFree ? '#ccc' : (inputMode === 'qty' ? '#fff' : '#875A7B')
                      } />
                      <Text style={[
                        styles.modeButtonText,
                        inputMode === 'qty' && styles.activeModeButtonText,
                        isSelectedItemFree && styles.disabledModeButtonText,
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

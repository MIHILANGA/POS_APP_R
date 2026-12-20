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
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CustomerListModal from '../components/CustomerListModal';
import CustomerService from '../services/CustomerService';
import FreeIssueModal from '../components/FreeIssueModal';
import RefundProductModal from '../components/RefundProductModal';
import FreeItemSelectionModal from '../components/FreeItemSelectionModal';
import LotNumberModal from '../components/LotNumberModal';
import RefundReasonModal from '../components/RefundReasonModal';
import DueOrdersModal from '../components/DueOrdersModal';
import { POSDueOrder } from '../services/DirectPaymentService';
import MobileFeatureConfigService, { MobileFeatureConfig, DEFAULT_FEATURE_CONFIG } from '../services/MobileFeatureConfigService';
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
import { validateCustomerLocation, showLocationValidationAlert } from '../utils/LocationValidator';
import FreeIssueService from '../services/FreeIssueService';
import CustomerDiscountService, { CustomerDiscountRule } from '../services/CustomerDiscountService';
import { findBestDiscountRule, hasDiscountApplied, updateOrderItemsWithDiscount, restoreOriginalPrices } from '../utils/discountUtils';
import { debugDiscountService, testDiscountCalculation } from '../utils/discountDebug';
import { updateProductQuantityByOdooId } from '../database/repo/ProductRepo';
import { getProductLotsByProductId } from '../database/repo/ProductLotRepo';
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
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  pack_lot_ids?: Array<{
    lot_id: number;
    lot_name: string;
    quantity: number;
  }>;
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
  isFreeItem?: boolean;
  lot_id?: number | null;
  lot_name?: string | null;
  lot_qty_available?: number | null;
  has_lot?: boolean;
  tracking?: string;
  pack_lot_ids?: Array<{
    lot_id: number;
    lot_name: string;
    quantity: number;
  }>;
  ruleId?: number;
  ruleDescription?: string;
  refundReason?: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage';
  refundType?: 'cash' | 'item' | null;
  refundGroupId?: string;
  isPromoFreeIssue?: boolean;
  isRefundFreeItem?: boolean;
}

interface Customer {
  id: number;
  name: string;
  address?: string;
  total_due?: number;
  property_product_pricelist?: number;
  pricelist_name?: string;
  unpaid_invoices_count?: number;
  category_id?: any;
  allowed_assortment_id?: number | [number, string];
  allowed_assortment_name?: string;
}

interface OrderLineScreenProps {
  route: any;
  navigation: any;
}

const OrderLineScreen: React.FC<OrderLineScreenProps> = ({ route, navigation }) => {
  const dispatch = useDispatch();
  const orderItems = useSelector(selectCurrentItems);
  const { register, sessionId } = useSelector(selectSessionInfo);
  const customerDiscount = useSelector(selectCustomerDiscount);
  const orderTotals = useSelector(selectOrderTotals);
  const memoizedOrderItems = useMemo(() => {
    return orderItems.map((item, index) => ({
      ...item,
      itemKey: item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`,
      displayPrice: item.lst_price || 0,
      displayTotal: item.total || (item.quantity * (item.lst_price || 0)),
    }));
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
  const [showFreeItemSelectionModal, setShowFreeItemSelectionModal] = useState(false);
  const [refundType, setRefundType] = useState<'item' | 'cash'>('item');
  const [selectedRefundProduct, setSelectedRefundProduct] = useState<any>(null);
  const [pendingRefundData, setPendingRefundData] = useState<{ product: any, lotNumber: string, quantity: number } | null>(null);
  const [remainingBatchRefunds, setRemainingBatchRefunds] = useState<Array<{ product: any, quantity: number, reason: any }>>([]);
  const [selectedRefundOrder, setSelectedRefundOrder] = useState<any>(null);
  const selectedRefundOrderRef = useRef<any>(null);
  const [isKeypadMinimized, setIsKeypadMinimized] = useState(false);
  const [showRefundReasonModal, setShowRefundReasonModal] = useState(false);
  const [currentRefundReason, setCurrentRefundReason] = useState<'expired' | 'factory_damage' | 'finished_good' | 'transport_damage' | null>(null);
  const [showRefundDueOrdersModal, setShowRefundDueOrdersModal] = useState(false);
  const [featureConfig, setFeatureConfig] = useState<MobileFeatureConfig>(DEFAULT_FEATURE_CONFIG);

  useEffect(() => {
    const loadFeatureConfig = async () => {
      const config = await MobileFeatureConfigService.getConfig();
      setFeatureConfig(config);
    };
    loadFeatureConfig();
  }, []);
  const [selectedRefundDueOrders, setSelectedRefundDueOrders] = useState<POSDueOrder[]>([]);
  const [isValidatingLocation, setIsValidatingLocation] = useState(false);
  const [gpsLoadingMessage, setGpsLoadingMessage] = useState('');
  const [showManualDiscountModal, setShowManualDiscountModal] = useState(false);
  const [manualDiscountType, setManualDiscountType] = useState<'percentage' | 'amount'>('percentage');
  const [manualDiscountValue, setManualDiscountValue] = useState<number>(0);
  const [manualDiscountPercentage, setManualDiscountPercentage] = useState<number>(0);
  const [manualDiscountAmount, setManualDiscountAmount] = useState<number>(0);
  const [customerDiscountRules, setCustomerDiscountRules] = useState<CustomerDiscountRule[]>([]);
  const [discountCalculating, setDiscountCalculating] = useState(false);
  const [freeIssueRules, setFreeIssueRules] = useState<any[]>([]);
  const pendingUpdatesRef = useRef<{ [key: string]: any }>({});
  const discountCalculatingRef = useRef(false);
  const lastDiscountCalculationRef = useRef<{ customerId: number, total: number } | null>(null);
  const [pricingCache, setPricingCache] = useState<Map<string, number>>(new Map());
  const customerPricingAppliedRef = useRef(false);
  const lastCustomerIdRef = useRef<number | null>(null);
  const manuallyEditedItemsRef = useRef<Set<string>>(new Set());
  const isManualEditInProgressRef = useRef(false);
  const isUpdatingFreeItemsRef = useRef(false);
  const calculateCustomerPrice = useCallback(async (productId: number, basePrice: number, quantity: number = 1, productTmplId?: number): Promise<number> => {
    try {
      const pricelistId = selectedCustomer?.property_product_pricelist || (selectedCustomer as any)?.property_product_pricelist;
      if (!pricelistId) {
        return basePrice;
      }
      const cacheKey = `${productId}_${productTmplId || 'no'}_${pricelistId}_${quantity}_${basePrice}`;
      if (pricingCache.has(cacheKey)) {
        return pricingCache.get(cacheKey)!;
      }

      const pricelistService = PricelistService.getInstance();
      const customerPrice = await pricelistService.calculateProductPrice(
        productId,
        pricelistId,
        quantity,
        basePrice,
        productTmplId
      );
      setPricingCache(prev => {
        const newCache = new Map(prev);
        newCache.set(cacheKey, customerPrice);
        return newCache;
      });

      return customerPrice;
    } catch (error) {
      console.error('Error calculating customer price:', error);
      return basePrice;
    }
  }, [selectedCustomer, pricingCache]);

  const applyCustomerPricing = useCallback(async () => {
    const startTime = performance.now();
    const pricelistId = selectedCustomer?.property_product_pricelist || (selectedCustomer as any)?.property_product_pricelist;

    if (!pricelistId || orderItems.length === 0) {
      console.log('👀 Pricelist Debug - [applyCustomerPricing] Skipping. ', {
        pricelistId,
        orderItemsCount: orderItems.length,
        customerName: selectedCustomer?.name
      });
      return;
    }

    if (isManualEditInProgressRef.current) {
      console.log(`👀 Pricelist Debug - Skipping applyCustomerPricing. Manual edit is in progress.`);
      return;
    }

    try {
      const itemsNeedingPricing = orderItems.filter((item, index) => {
        const itemKey = item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`;
        const isRefundItem =
          item.quantity < 0 ||
          item.name?.startsWith('[CASH-REFUND]') ||
          item.name?.startsWith('[ITEM-REFUND]');
        return !item.isFreeItem &&
          !isRefundItem &&
          !(item as any).hasCustomerPricing &&
          !manuallyEditedItemsRef.current.has(itemKey);
      });



      if (itemsNeedingPricing.length === 0) {
        console.log(`👀 Pricelist Debug - No items need customer pricing.`);
        return;
      }
      const productIds = itemsNeedingPricing.map(item => item.id);
      console.log(`👀 Pricelist Debug - Querying products for IDs:`, productIds);
      const productsCollection = database.collections.get('products');
      const products = await productsCollection
        .query(Q.where('odoo_id', Q.oneOf(productIds)))
        .fetch();

      console.log(`👀 Pricelist Debug - Found ${products.length} products in local DB for these items.`);



      const productMap = new Map<number, any>();
      for (const product of products) {
        let tmplId = null;
        try {
          const rawTmplId = (product as any)._raw.product_tmpl_id;
          if (rawTmplId) {
            const parsed = JSON.parse(rawTmplId);
            tmplId = Array.isArray(parsed) ? parsed[0] : parsed;
          }
        } catch (e) { }

        productMap.set((product as any)._raw.odoo_id, {
          product,
          tmplId
        });
      }

      const updatedItems = await Promise.all(
        orderItems.map(async (item, index) => {
          if (item.isFreeItem) {
            return item;
          }
          if (item.name.startsWith('[CASH-REFUND]') || item.name.startsWith('[ITEM-REFUND]') || item.quantity < 0) {
            return (item as any).hasCustomerPricing ? item : { ...item, hasCustomerPricing: true };
          }
          if ((item as any).hasCustomerPricing) {
            return item;
          }
          const itemKey = item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`;
          if (manuallyEditedItemsRef.current.has(itemKey)) {
            console.log(`👀 Pricelist Debug - Skipping manual edit item: ${item.name}`);
            return { ...item, hasCustomerPricing: true };
          }
          const productInfo = productMap.get(item.id);
          if (!productInfo) {
            return { ...item, hasCustomerPricing: true };
          }

          const { product, tmplId } = productInfo;
          const basePrice = (product as any)._raw.lst_price || item.lst_price;
          const customerPrice = await calculateCustomerPrice(item.id, basePrice, item.quantity, tmplId);

          if (customerPrice !== item.lst_price) {
            console.log(`👀 Pricelist Debug - Price changed for ${item.name}! Original: ${item.lst_price}, New: ${customerPrice}`);
            return {
              ...item,
              lst_price: customerPrice,
              total: item.quantity * customerPrice,
              hasCustomerPricing: true,
            };
          }
          return {
            ...item,
            hasCustomerPricing: true,
          };
        })
      );

      React.startTransition(() => {
        dispatch(setCurrentItems(updatedItems));
      });

    } catch (error) {
      console.error('Error applying customer pricing:', error);
    } finally {
    }
  }, [selectedCustomer, orderItems, dispatch, calculateCustomerPrice]);

  useEffect(() => {
    loadSavedData();
  }, []);

  useEffect(() => {
    const loadRules = async () => {
      try {
        const localRules = await FreeIssueService.getLocalFreeIssueRules();
        setFreeIssueRules(localRules || []);
      } catch (error) {
        console.error('Error loading free issue rules:', error);
      }
    };
    loadRules();
  }, []);

  const getItemKey = useCallback((item: OrderItem, index: number) => {
    if (item.lot_id) {
      return `${item.id}-lot-${item.lot_id}-${index}`;
    }
    return `${item.id}-nolot-${index}`;
  }, []);

  useEffect(() => {
    if (isUpdatingFreeItemsRef.current || freeIssueRules.length === 0 || orderItems.length === 0) {
      return;
    }

    // Filter ONLY promotional company free issue items (ignore refund free items completely!)
    const freeItemsInCart = orderItems.filter(item => (item.isPromoFreeIssue || item.ruleId) && !item.isRefundFreeItem && !item.name?.includes('[FREE-REFUND]'));
    if (freeItemsInCart.length === 0) {
      return;
    }

    // Group free items in cart by ruleId
    const freeItemsByRule = new Map<number, typeof freeItemsInCart>();
    freeItemsInCart.forEach(item => {
      const rId = item.ruleId!;
      if (!freeItemsByRule.has(rId)) {
        freeItemsByRule.set(rId, []);
      }
      freeItemsByRule.get(rId)!.push(item);
    });

    let itemsToRemove: string[] = [];

    for (const [rId, cartFreeLines] of freeItemsByRule.entries()) {
      const rule = freeIssueRules.find(r => r.id === rId);
      if (!rule) {
        cartFreeLines.forEach(item => {
          itemsToRemove.push(getItemKey(item, orderItems.indexOf(item)));
        });
        continue;
      }

      // Calculate total purchased quantity of qualifying products for this rule
      const qualifyingProductIds = new Set(rule.product_ids || []);
      const purchasedQty = orderItems
        .filter(item => {
          const isRefundLine =
            (item.quantity && item.quantity < 0) ||
            !!item.refundReason ||
            item.isRefundFreeItem ||
            (item.name && (item.name.includes('[REFUND]') || item.name.startsWith('REFUND')));
          const isFree = item.isFreeItem || item.isPromoFreeIssue;
          return !isFree && !isRefundLine && qualifyingProductIds.has(item.id);
        })
        .reduce((sum, item) => sum + (item.quantity || 0), 0);

      const timesSatisfied = Math.floor(purchasedQty / (rule.quantity || 1));
      const maxFreeQty = timesSatisfied * (rule.free_quantity || 0);

      const actualFreeQty = cartFreeLines.reduce((sum, item) => sum + (item.quantity || 0), 0);

      if (timesSatisfied <= 0 || actualFreeQty > maxFreeQty) {
        console.log(`⚠️ Free issue validation failed for rule ${rId}: purchasedQty=${purchasedQty}, ruleQty=${rule.quantity}, timesSatisfied=${timesSatisfied}, actualFreeQty=${actualFreeQty}, maxFreeQty=${maxFreeQty}. Removing free items.`);
        cartFreeLines.forEach(item => {
          const idx = orderItems.findIndex(oi => oi === item);
          if (idx >= 0) {
            itemsToRemove.push(getItemKey(item, idx));
          }
        });
      }
    }

    if (itemsToRemove.length > 0) {
      isUpdatingFreeItemsRef.current = true;
      const updatedItems = orderItems.filter((item, index) => !itemsToRemove.includes(getItemKey(item, index)));

      Alert.alert(
        'නොමිලේ ලැබුණු භාණ්ඩ ඉවත් කරන ලදී / Free Items Removed',
        'ප්‍රමාණවත් තරම් qualifying භාණ්ඩ නොමැති බැවින් නොමිලේ ලැබුණු භාණ්ඩ ඉවත් කරන ලදී.\n\nFree issue items were removed because qualifying quantities are no longer sufficient.'
      );

      dispatch(setCurrentItems(updatedItems));

      setTimeout(() => {
        isUpdatingFreeItemsRef.current = false;
      }, 300);
    }
  }, [orderItems, freeIssueRules, dispatch, getItemKey]);

  // Detect refund order from route params
  useEffect(() => {
    const refundOrderFromRoute = route.params?.refundOrder;
    const refundTypeFromRoute = route.params?.refundType;

    if (refundOrderFromRoute) {
      console.log('🔄 Refund order detected from route:', {
        hasOrder: !!refundOrderFromRoute,
        orderId: refundOrderFromRoute.id,
        odooId: refundOrderFromRoute.odooId,
        posReference: refundOrderFromRoute.posReference,
        orderLinesCount: refundOrderFromRoute.orderLines?.length,
        refundType: refundTypeFromRoute,
      });

      setSelectedRefundOrder(refundOrderFromRoute);
      selectedRefundOrderRef.current = refundOrderFromRoute;

      if (refundTypeFromRoute) {
        setRefundType(refundTypeFromRoute);
        console.log('✅ Refund type set to:', refundTypeFromRoute);
      }

      // Load customer if present
      const rawPartner = refundOrderFromRoute.partner_id || refundOrderFromRoute.partnerId;
      if (rawPartner) {
        let customerId: number | null = null;
        let customerName: string = '';

        if (Array.isArray(rawPartner)) {
          customerId = typeof rawPartner[0] === 'number' ? rawPartner[0] : parseInt(rawPartner[0], 10);
          customerName = rawPartner[1] || '';
        } else if (typeof rawPartner === 'number') {
          customerId = rawPartner;
        } else if (typeof rawPartner === 'string' && !isNaN(parseInt(rawPartner, 10))) {
          customerId = parseInt(rawPartner, 10);
        }

        if (customerId && !isNaN(customerId)) {
          database.get<any>('customers').find(customerId.toString()).then((c: any) => {
            if (c) {
              setSelectedCustomer({
                id: c.odooId || customerId,
                name: c.name,
                address: c.street || '',
                total_due: c.totalDue || 0,
              } as Customer);
              console.log('✅ Customer loaded from DB for refund:', c.name, 'ID:', customerId);
            } else {
              setSelectedCustomer({
                id: customerId,
                name: customerName || `Customer ${customerId}`,
              } as Customer);
              console.log('✅ Customer set for refund (fallback):', customerName || customerId, 'ID:', customerId);
            }
          }).catch(() => {
            setSelectedCustomer({
              id: customerId,
              name: customerName || `Customer ${customerId}`,
            } as Customer);
          });
        }
      }

      // Open refund modal after delay
      console.log('🔓 Opening refund modal after 200ms delay...');
      const timer = setTimeout(() => {
        console.log('🔓 NOW opening refund modal');
        setShowRefundModal(true);
      }, 200);

      return () => clearTimeout(timer);
    }
  }, [route.params?.refundOrder, route.params?.refundType]);

  const loadSavedData = async () => {
    try {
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
    const timeoutId = setTimeout(() => {
      React.startTransition(() => {
        saveData();
      });
    }, 1000);

    return () => clearTimeout(timeoutId);
  }, [selectedCustomer?.id, hasFreeItems]);
  // Trigger pricing application when order items or selected customer changes
  useEffect(() => {
    const currentCustomerId = selectedCustomer?.id || null;
    const pricelistId = selectedCustomer?.property_product_pricelist || (selectedCustomer as any)?.property_product_pricelist;
    const pricelist_name = selectedCustomer?.pricelist_name || (selectedCustomer as any)?.pricelist_name;

    console.log('👀 Pricelist Debug - Selected Customer:', {
      id: selectedCustomer?.id,
      name: selectedCustomer?.name,
      property_product_pricelist: selectedCustomer?.property_product_pricelist || (selectedCustomer as any)?.property_product_pricelist,
      pricelistId,
      pricelist_name
    });

    // If customer changed, reset pricing flags so all items are recalculated
    if (currentCustomerId !== lastCustomerIdRef.current) {
      console.log(`👀 Pricelist Debug - Customer changed from ${lastCustomerIdRef.current} to ${currentCustomerId}.`);
      lastCustomerIdRef.current = currentCustomerId;
      setPricingCache(new Map());
      manuallyEditedItemsRef.current.clear();

      const clearedItems = orderItems.map(item => ({
        ...item,
        hasCustomerPricing: false,
      }));

      // Use a single dispatch to reset and trigger recalculation
      const timeoutId = setTimeout(() => {
        applyCustomerPricing();
      }, 50);

      dispatch(setCurrentItems(clearedItems));
      return () => clearTimeout(timeoutId);
    }

    if (pricelistId && orderItems.length > 0) {
      const hasUnpricedItems = orderItems.some((item, index) => {
        const itemKey = item.lot_id ? `${item.id}-lot-${item.lot_id}-${index}` : `${item.id}-nolot-${index}`;
        const isRefundItem =
          item.quantity < 0 ||
          item.name?.startsWith('[CASH-REFUND]') ||
          item.name?.startsWith('[ITEM-REFUND]');
        return !item.isFreeItem &&
          !isRefundItem &&
          !(item as any).hasCustomerPricing &&
          !manuallyEditedItemsRef.current.has(itemKey);
      });

      if (hasUnpricedItems) {
        const timeoutId = setTimeout(() => {
          applyCustomerPricing();
        }, 150);
        return () => clearTimeout(timeoutId);
      }
    } else {
      console.log('👀 Pricelist Debug - Skipping pricing application:', {
        hasPricelist: !!pricelistId,
        hasOrderItems: orderItems.length > 0
      });
    }
  }, [selectedCustomer?.id, selectedCustomer?.property_product_pricelist, (selectedCustomer as any)?.property_product_pricelist, orderItems, dispatch, applyCustomerPricing]);



  const orderItemsRef = useRef(orderItems);
  const selectedItemKeyRef = useRef(selectedItemKey);

  useEffect(() => {
    orderItemsRef.current = orderItems;
  }, [orderItems]);

  useEffect(() => {
    selectedItemKeyRef.current = selectedItemKey;
  }, [selectedItemKey]);

  const updateItemQuantity = useCallback(async (itemKey: string, newQuantity: number) => {
    isManualEditInProgressRef.current = true;
    manuallyEditedItemsRef.current.add(itemKey);
    const currentItems = orderItemsRef.current;

    // Find the target item
    let targetItem: OrderItem | null = null;
    let targetIndex = -1;
    for (let i = 0; i < currentItems.length; i++) {
      if (getItemKey(currentItems[i], i) === itemKey) {
        targetItem = currentItems[i];
        targetIndex = i;
        break;
      }
    }

    // If not lot-tracked, or is a refund/free item, just update normally
    const isLotTracked = targetItem && targetItem.lot_id && (targetItem.tracking === 'lot' || targetItem.tracking === 'serial' || targetItem.has_lot);
    const isFreeItem = targetItem?.isFreeItem;
    const isRefundItem = targetItem && (targetItem.quantity < 0 || (targetItem.name && (targetItem.name.startsWith('[CASH-REFUND]') || targetItem.name.startsWith('[ITEM-REFUND]'))));
    const isRefundFreeItem = targetItem && (targetItem.isRefundFreeItem || (targetItem.isFreeItem && targetItem.name?.startsWith('[FREE-REFUND]')));

    // --- Handling Refund Items (Main Refund or Refund Free Exchange) ---
    if (isRefundItem || isRefundFreeItem) {
      const groupId = targetItem!.refundGroupId;

      if (!groupId) {
        const updatedItems = newQuantity === 0
          ? currentItems.filter((_, index) => index !== targetIndex)
          : currentItems.map((prevItem, index) => {
            if (index === targetIndex) {
              return {
                ...prevItem,
                quantity: newQuantity,
                total: newQuantity * prevItem.lst_price,
                hasCustomerPricing: true,
              };
            }
            return prevItem;
          });

        dispatch(setCurrentItems(updatedItems));
        if (newQuantity === 0) setSelectedItemKey(null);
        setTimeout(() => { isManualEditInProgressRef.current = false; }, 100);
        return;
      }

      if (newQuantity === 0) {
        // If quantity is 0, remove target item and all linked refund items with exact same refundGroupId
        const updatedItems = currentItems.filter(item => item.refundGroupId !== groupId);
        dispatch(setCurrentItems(updatedItems));
        setSelectedItemKey(null);
        setInputValue('');
        setTimeout(() => { isManualEditInProgressRef.current = false; }, 100);
        return;
      }

      // Scaling quantity for refund item and its linked items sharing exact refundGroupId
      const oldQtyAbs = Math.abs(targetItem!.quantity);
      const newQtyAbs = Math.abs(newQuantity);
      const ratio = oldQtyAbs > 0 ? newQtyAbs / oldQtyAbs : 1;

      const updatedItems = currentItems.map((prevItem) => {
        if (prevItem.refundGroupId === groupId) {
          const isPrevRefundMain = prevItem.quantity < 0 || prevItem.name?.startsWith('[ITEM-REFUND]') || prevItem.name?.startsWith('[CASH-REFUND]');
          const linkedOldQtyAbs = Math.abs(prevItem.quantity);
          const linkedNewQtyAbs = Math.max(1, Math.round(linkedOldQtyAbs * ratio));
          const unitPrice = prevItem.lst_price || 0;
          const discountMultiplier = linkedOldQtyAbs > 0 && prevItem.total !== 0
            ? Math.abs(prevItem.total) / (linkedOldQtyAbs * unitPrice)
            : 1;

          const signedQty = isPrevRefundMain ? -linkedNewQtyAbs : linkedNewQtyAbs;
          const newTotal = isPrevRefundMain
            ? -(linkedNewQtyAbs * unitPrice * discountMultiplier)
            : (linkedNewQtyAbs * unitPrice * discountMultiplier);

          return {
            ...prevItem,
            quantity: signedQty,
            total: newTotal,
            hasCustomerPricing: true,
          };
        }
        return prevItem;
      });

      dispatch(setCurrentItems(updatedItems));
      setTimeout(() => { isManualEditInProgressRef.current = false; }, 100);
      return;
    }

    if (!targetItem || !isLotTracked || isFreeItem) {
      // Original behavior for non-lot items
      const updatedItems = currentItems.map((prevItem, index) => {
        const prevItemKey = getItemKey(prevItem, index);
        if (prevItemKey === itemKey) {
          return {
            ...prevItem,
            quantity: newQuantity,
            total: newQuantity * prevItem.lst_price,
            hasCustomerPricing: true,
          };
        }
        return prevItem;
      });
      dispatch(setCurrentItems(updatedItems));
      setTimeout(() => { isManualEditInProgressRef.current = false; }, 100);
      return;
    }

    // --- Lot-tracked item: validate against lot availability ---
    const lotAvailable = targetItem.lot_qty_available || 0;

    if (newQuantity <= lotAvailable) {
      // Requested qty fits in the current lot - update normally
      const updatedItems = currentItems.map((prevItem, index) => {
        const prevItemKey = getItemKey(prevItem, index);
        if (prevItemKey === itemKey) {
          return {
            ...prevItem,
            quantity: newQuantity,
            total: newQuantity * prevItem.lst_price,
            pack_lot_ids: [{
              lot_id: prevItem.lot_id!,
              lot_name: prevItem.lot_name!,
              quantity: newQuantity,
            }],
            hasCustomerPricing: true,
          };
        }
        return prevItem;
      });
      dispatch(setCurrentItems(updatedItems));
      setTimeout(() => { isManualEditInProgressRef.current = false; }, 100);
      return;
    }

    // --- Qty exceeds current lot availability: need to split across lots ---
    try {
      const allLots = await getProductLotsByProductId(targetItem.id);

      // Get lot IDs already used in the cart for this product (excluding the current item being edited)
      const usedLotIds = new Set<number>();
      currentItems.forEach((item, index) => {
        if (item.id === targetItem!.id && item.lot_id && getItemKey(item, index) !== itemKey) {
          usedLotIds.add(item.lot_id);
        }
      });

      // Available lots: exclude current lot AND lots already in the cart, sort by qty desc (highest first)
      const availableOtherLots = allLots
        .filter(lot => lot.odoo_id !== targetItem!.lot_id && !usedLotIds.has(lot.odoo_id) && lot.quantity > 0)
        .sort((a, b) => b.quantity - a.quantity);

      let overflow = newQuantity - lotAvailable;
      const cappedQty = lotAvailable;

      // Cap the current item at its lot's max
      let updatedItems: OrderItem[] = currentItems.map((prevItem, index) => {
        const prevItemKey = getItemKey(prevItem, index);
        if (prevItemKey === itemKey) {
          return {
            ...prevItem,
            quantity: cappedQty,
            total: cappedQty * prevItem.lst_price,
            pack_lot_ids: [{
              lot_id: prevItem.lot_id!,
              lot_name: prevItem.lot_name!,
              quantity: cappedQty,
            }],
            hasCustomerPricing: true,
          };
        }
        return prevItem;
      });

      // Distribute overflow across other available lots
      const newItems: OrderItem[] = [];
      for (const lot of availableOtherLots) {
        if (overflow <= 0) break;

        const qtyFromThisLot = Math.min(overflow, lot.quantity);
        overflow -= qtyFromThisLot;

        newItems.push({
          ...targetItem,
          quantity: qtyFromThisLot,
          total: qtyFromThisLot * targetItem.lst_price,
          lot_id: lot.odoo_id,
          lot_name: lot.name,
          lot_qty_available: lot.quantity,
          has_lot: true,
          pack_lot_ids: [{
            lot_id: lot.odoo_id,
            lot_name: lot.name,
            quantity: qtyFromThisLot,
          }],
          hasCustomerPricing: true,
        } as OrderItem);
      }

      if (overflow > 0) {
        // Not enough stock across all lots
        Alert.alert(
          'Insufficient Stock',
          `Only ${newQuantity - overflow} units are available across all lots for this product. The quantity has been adjusted.`
        );
      } else if (newItems.length > 0) {
        Alert.alert(
          'Quantity Split Across Lots',
          `Lot "${targetItem.lot_name}" only has ${lotAvailable} units. The remaining ${newQuantity - cappedQty} units have been auto-assigned from other available lots.`
        );
      }

      updatedItems = [...updatedItems, ...newItems];
      dispatch(setCurrentItems(updatedItems));
    } catch (error) {
      console.error('❌ Error in lot-aware quantity update:', error);
      // Fallback: just update the quantity as-is (original behavior)
      const updatedItems = currentItems.map((prevItem, index) => {
        const prevItemKey = getItemKey(prevItem, index);
        if (prevItemKey === itemKey) {
          return {
            ...prevItem,
            quantity: newQuantity,
            total: newQuantity * prevItem.lst_price,
            hasCustomerPricing: true,
          };
        }
        return prevItem;
      });
      dispatch(setCurrentItems(updatedItems));
    }

    setTimeout(() => {
      isManualEditInProgressRef.current = false;
    }, 100);
  }, [dispatch, getItemKey]);

  const updateItemPrice = useCallback((itemKey: string, newPrice: number) => {
    isManualEditInProgressRef.current = true;
    manuallyEditedItemsRef.current.add(itemKey);
    const currentItems = orderItemsRef.current;

    const updatedItems = currentItems.map((prevItem, index) => {
      const prevItemKey = getItemKey(prevItem, index);
      if (prevItemKey === itemKey) {
        return {
          ...prevItem,
          lst_price: newPrice,
          total: prevItem.quantity * newPrice,
          hasCustomerPricing: true,
        };
      }
      return prevItem;
    });
    dispatch(setCurrentItems(updatedItems));

    setTimeout(() => {
      isManualEditInProgressRef.current = false;
    }, 100);
  }, [dispatch, getItemKey]);

  const applyValueChange = useCallback((value: string) => {
    try {
      if (selectedItemKeyRef.current && value) {
        let numValue = parseFloat(value);
        if (!isNaN(numValue) && numValue >= 0) {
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
          if (inputMode === 'qty' && selectedItem && (selectedItem.quantity < 0 || (selectedItem.name && (selectedItem.name.startsWith('[CASH-REFUND]') || selectedItem.name.startsWith('[ITEM-REFUND]'))))) {
            numValue = -Math.abs(numValue);
          }
          switch (inputMode) {
            case 'qty':
              updateItemQuantity(selectedItemKeyRef.current, numValue);
              break;
            case 'disc':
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

  const handleKeyPress = useCallback((key: string) => {
    // Block editing if selected item is a free item
    if (selectedItemKeyRef.current) {
      const currentItems = orderItemsRef.current;
      const memoizedItems = currentItems.map((item, index) => ({
        ...item,
        itemKey: getItemKey(item, index),
      }));
      const selectedItemIndex = memoizedItems.findIndex((item) =>
        item.itemKey === selectedItemKeyRef.current
      );
      if (selectedItemIndex >= 0 && memoizedItems[selectedItemIndex].isFreeItem) {
        Alert.alert(
          'අවවාදයයි / Warning',
          'නොමිලේ ලැබෙන අයිතම සංස්කරණය කළ නොහැක.\n\nFree issue items cannot be edited.'
        );
        return;
      }
    }

    // Disable decimal point in quantity mode
    if (key === '.' && inputMode === 'qty') {
      return;
    }

    if (key === 'clear') {
      setInputValue('');
      if (selectedItemKeyRef.current) {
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
  }, [inputValue, inputMode, applyValueChange, getItemKey]);

  const applyCustomerPricingWhenNeeded = useCallback(async () => {
    const pricelistId = selectedCustomer?.property_product_pricelist || (selectedCustomer as any)?.property_product_pricelist;
    if (!pricelistId) return;
    if (isManualEditInProgressRef.current) {
      setTimeout(() => {
        if (!isManualEditInProgressRef.current) {
          applyCustomerPricingWhenNeeded();
        }
      }, 200);
      return;
    }
    React.startTransition(() => {
      setTimeout(() => {
        applyCustomerPricing();
      }, 100);
    });
  }, [selectedCustomer?.property_product_pricelist, (selectedCustomer as any)?.property_product_pricelist, applyCustomerPricing]);

  const handleModeChange = useCallback((mode: 'qty' | 'disc' | 'price') => {
    setInputMode(mode);
    setInputValue('');
  }, []);

  const handleItemPress = useCallback((item: OrderItem, index: number) => {
    const itemKey = getItemKey(item, index);
    setSelectedItemKey(itemKey);
    setInputValue('');
  }, []);

  const loadCustomerDiscountRules = useCallback(async (customerId: number, retryCount = 0) => {
    try {
      if (discountCalculating && retryCount === 0) {
        console.log('💰 Already loading discount rules, skipping...');
        return customerDiscountRules;
      }

      setDiscountCalculating(true);
      console.log('💰 Loading discount rules for customer:', customerId, retryCount > 0 ? `(retry ${retryCount})` : '');

      const allCachedRules = CustomerDiscountService.getCachedDiscountRules();
      const cachedRules = allCachedRules[customerId] || [];
      const customersWithRules = Object.keys(allCachedRules);
      console.log('🔍 DEBUG: All customers with cached discount rules:', customersWithRules);
      console.log('🔍 DEBUG: Looking for customer:', customerId, 'Found rules:', cachedRules.length);

      if (cachedRules.length > 0) {
        console.log('📋 Using cached discount rules for customer:', customerId, '-', cachedRules.length, 'rules found');
        console.log('📋 Rule details:', cachedRules.map(rule => `${rule.required_amount} ${rule.formula} ${rule.discount_percentage}%`));
        setCustomerDiscountRules(cachedRules);
        return cachedRules;
      }

      const sessionAvailable = await CustomerDiscountService.isSessionAvailable();
      if (!sessionAvailable) {
        console.log('� Offline mode: No cached discount rules for customer:', customerId);
        setCustomerDiscountRules([]);
        return [];
      }

      console.log('🌐 No cached rules, fetching from server for customer:', customerId);
      const rules = await CustomerDiscountService.getCustomerDiscountRules(customerId);
      setCustomerDiscountRules(rules);

      console.log('✅ Loaded discount rules from server:', rules.length, 'rules');
      return rules;
    } catch (error) {
      console.error('❌ Error loading customer discount rules:', error);
      const errorMessage = error instanceof Error ? error.message : '';
      if (retryCount === 0 && errorMessage.includes('session')) {
        console.log('🔄 Retrying discount rules fetch after session error...');
        setTimeout(() => {
          loadCustomerDiscountRules(customerId, 1);
        }, 1000);

        return [];
      }

      const cachedRules = CustomerDiscountService.getCachedDiscountRules()[customerId] || [];
      setCustomerDiscountRules(cachedRules);
      console.log('📋 Fallback to cached discount rules:', cachedRules.length, 'rules');
      return cachedRules;
    } finally {
      setDiscountCalculating(false);
    }
  }, []);

  const calculateAndApplyDiscount = useCallback(async (customerId: number, currentOrderItems: any[]) => {
    try {
      if (discountCalculatingRef.current) {
        console.log('💰 Discount calculation already in progress, skipping...');
        return;
      }
      const subtotal = currentOrderItems.reduce((sum, item) => sum + (item.total || 0), 0);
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
      let rules = customerDiscountRules;
      if (rules.length === 0) {
        rules = await loadCustomerDiscountRules(customerId);
      }

      if (rules.length === 0) {
        console.log('💰 No discount rules found for customer');
        dispatch(clearCustomerDiscount());
        return;
      }

      const applicableRule = findBestDiscountRule(rules, subtotal);

      if (!applicableRule) {
        console.log('💰 No applicable discount rule found for amount:', subtotal);
        dispatch(clearCustomerDiscount());
        return;
      }
      const discountAmount = (subtotal * applicableRule.discount_percentage) / 100;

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
      lastDiscountCalculationRef.current = { customerId, total: subtotal };

    } catch (error) {
      console.error('❌ Error calculating discount:', error);
      dispatch(clearCustomerDiscount());
      lastDiscountCalculationRef.current = null;
    } finally {
      discountCalculatingRef.current = false;
    }
  }, [customerDiscountRules, loadCustomerDiscountRules, dispatch]);

  const orderTotal = useMemo(() => {
    const total = orderItems.reduce((sum, item) => sum + (item.total || 0), 0);
    return Number(total.toFixed(2));
  }, [orderItems]);

  useEffect(() => {
    if (selectedCustomer?.id && orderItems.length > 0) {
      const timeoutId = setTimeout(() => {
        React.startTransition(() => {
          calculateAndApplyDiscount(selectedCustomer.id, orderItems);
        });
      }, 2000);

      return () => clearTimeout(timeoutId);
    } else {
      dispatch(clearCustomerDiscount());
    }
  }, [selectedCustomer?.id, orderItems, calculateAndApplyDiscount, dispatch]);

  useEffect(() => {
    if (!selectedCustomer) {
      React.startTransition(() => {
        dispatch(clearCustomerDiscount());
        setCustomerDiscountRules([]);
      });
    }
  }, [selectedCustomer?.id]);

  const handleCustomerSelect = (customer: Customer) => {
    console.log('👤 Customer selected:', {
      id: customer.id,
      name: customer.name,
      pricelistId: customer.property_product_pricelist || (customer as any).property_product_pricelist,
      raw: JSON.stringify(customer).substring(0, 500)
    });
    setSelectedCustomer(customer);
    setShowCustomerModal(false);
    if (customer?.id) {
      loadCustomerDiscountRules(customer.id);
    }
  };

  const handleFreeItemsApply = useCallback((freeItems: FreeIssueItem[], replaceExisting = false) => {
    console.log('🎁 Processing free items:', freeItems.length, 'items, replace:', replaceExisting);
    const currentItems = [...orderItems];

    if (replaceExisting) {
      const newRuleIds = new Set(freeItems.map(item => item.ruleId).filter(id => id !== undefined));
      const filteredItems = currentItems.filter(item =>
        item.isRefundFreeItem || item.name?.includes('[FREE-REFUND]') || !item.isPromoFreeIssue || !newRuleIds.has(item.ruleId || -1)
      );

      const newOrderItems = freeItems.map(newFreeItem => ({
        ...newFreeItem,
        lst_price: 0,
        total: 0,
        isFreeItem: true,
        isPromoFreeIssue: true,
        isRefundFreeItem: false,
        ruleId: newFreeItem.ruleId,
        ruleDescription: newFreeItem.ruleDescription,
      } as OrderItem));

      const finalItems = [...filteredItems, ...newOrderItems];
      dispatch(setCurrentItems(finalItems));
    } else {
      const itemsMap = new Map();
      currentItems.forEach((item, index) => {
        if ((item.isPromoFreeIssue || item.ruleId) && !item.isRefundFreeItem && !item.name?.includes('[FREE-REFUND]')) {
          const key = `${item.id}_${item.ruleId}_${item.lot_id}`;
          itemsMap.set(key, { item, index });
        }
      });

      const updatedItems = [...currentItems];

      freeItems.forEach(newFreeItem => {
        const itemKey = `${newFreeItem.id}_${newFreeItem.ruleId}_${newFreeItem.lot_id || 'null'}`;
        const existing = itemsMap.get(itemKey);

        if (existing && (existing.item.isPromoFreeIssue || existing.item.ruleId)) {
          updatedItems[existing.index] = {
            ...existing.item,
            quantity: existing.item.quantity + newFreeItem.quantity,
            pack_lot_ids: newFreeItem.pack_lot_ids || existing.item.pack_lot_ids,
          };
        } else {
          const newOrderItem: OrderItem = {
            ...newFreeItem,
            lst_price: 0,
            total: 0,
            isFreeItem: true,
            isPromoFreeIssue: true,
            isRefundFreeItem: false,
            ruleId: newFreeItem.ruleId,
            ruleDescription: newFreeItem.ruleDescription,
          };
          updatedItems.push(newOrderItem);
        }
      });

      dispatch(setCurrentItems(updatedItems));
    }

    setHasFreeItems(true);
  }, [orderItems, dispatch]);

  const handlePayment = async () => {
    if (!Number.isFinite(totalAmount)) {
      Alert.alert(
        'Invalid Order Total',
        'Order total calculation produced an invalid number. Please check item quantities or discounts.'
      );
      return;
    }

    const missingLotItems = orderItems.filter(item => {
      const isRefund =
        item.quantity < 0 ||
        item.name?.startsWith('[CASH-REFUND]') ||
        item.name?.startsWith('[ITEM-REFUND]');
      const requiresLot = item.tracking === 'lot' || item.tracking === 'serial';
      return !isRefund && requiresLot && !item.lot_id;
    });

    if (missingLotItems.length > 0) {
      const names = missingLotItems.map(i => `• ${i.name}`).join('\n');
      Alert.alert(
        'Lot / Batch Required',
        `Please select a lot/batch number for the following tracked items before payment:\n\n${names}`
      );
      return;
    }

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
    await clearSavedData();

    if (!register || !sessionId) {
      Alert.alert('Error', 'Missing register or session information');
      return;
    }

    // 📍 Customer Location Validation before payment
    let customerLoc: string | undefined = undefined;
    if (selectedCustomer) {
      customerLoc = (selectedCustomer as any)?.google_location || (selectedCustomer as any)?.googleLocation;
      if (!customerLoc && selectedCustomer.id) {
        try {
          const dbCustomer = await database.get<any>('customers').find(selectedCustomer.id.toString());
          customerLoc = dbCustomer?.googleLocation || dbCustomer?.google_location;
        } catch (e) {
          console.warn('⚠️ Could not fetch customer from DB for location check:', e);
        }
      }

      setIsValidatingLocation(true);
      setGpsLoadingMessage('🛰️ Acquiring live GPS satellites...');
      const msgTimer1 = setTimeout(() => { setGpsLoadingMessage('📡 Connecting GPS + Cell Towers...'); }, 1500);
      const msgTimer2 = setTimeout(() => { setGpsLoadingMessage('📍 Calculating current distance...'); }, 3500);

      try {
        console.log('📍 Validating live customer location before payment for:', selectedCustomer.name, 'Loc:', customerLoc);
        const maxDist = featureConfig.app_max_customer_distance_meters || 50;
        const locValidation = await validateCustomerLocation(customerLoc, maxDist);
        clearTimeout(msgTimer1);
        clearTimeout(msgTimer2);

        if (!locValidation.isValid) {
          console.warn('❌ Payment blocked - Location validation failed:', locValidation.error);
          showLocationValidationAlert(locValidation, selectedCustomer.name, () => handlePayment());
          return;
        }
        console.log('✅ Payment allowed - Location verified within distance:', locValidation.distance, 'm');
      } catch (locErr) {
        clearTimeout(msgTimer1);
        clearTimeout(msgTimer2);
        console.error('❌ Error validating customer location on payment:', locErr);
        Alert.alert('Location Error', 'Unable to verify location. Please check your GPS and try again.');
        return;
      } finally {
        clearTimeout(msgTimer1);
        clearTimeout(msgTimer2);
        setIsValidatingLocation(false);
      }
    }

    const customerData = selectedCustomer ? {
      id: selectedCustomer.id,
      name: selectedCustomer.name,
      address: selectedCustomer.address,
      total_due: selectedCustomer.total_due || 0,
      google_location: customerLoc,
    } : null;
    console.log('🧾 OrderLineScreen - Selected customer raw data:', selectedCustomer);
    console.log('🧾 OrderLineScreen - Customer data being passed to ValidationScreen:', customerData);
    console.log('💰 OrderLineScreen - Customer total_due balance:', customerData?.total_due);
    console.log('💰 OrderLineScreen - Original customer total_due:', selectedCustomer?.total_due);
    const itemsForPayment = orderItems.map(item => ({
      ...item,
      price: item.lst_price,
      unit_price: item.lst_price,
      priceUnit: item.lst_price,
      isFreeItem: item.isFreeItem || false,
      refundReason: item.refundReason || null,
      refundType: item.refundType || null,
    }));

    console.log('🔍 Items with lot info for payment:', itemsForPayment.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      lot_name: item.lot_name,
      pack_lot_ids: item.pack_lot_ids,
      has_lot: !!item.lot_id || !!item.pack_lot_ids,
    })));

    // 🔄 Get refunded order ID if this is a refund order
    const refundedOrderId = selectedRefundOrder?.odooId || null;
    console.log('🔄 Refunded order ID for this order:', refundedOrderId);

    navigation.navigate('Validation', {
      totalAmount,
      items: itemsForPayment,
      cashierName: route.params.cashierName,
      register,
      sessionId,
      customer: customerData,
      hasFreeItems,
      discountInfo: customerDiscount,
      orderTotals: {
        subtotal: orderTotals.subtotal,
        discountAmount: orderTotals.discountAmount,
        discountPercentage: orderTotals.discountPercentage,
        total: orderTotals.total,
      },
      manualDiscount: manualDiscountAmount > 0 ? {
        type: manualDiscountType,
        percentage: manualDiscountPercentage,
        amount: manualDiscountAmount,
      } : null,
      subtotalBeforeDiscounts: subtotalBeforeDiscounts,
      // 🔄 Pass refunded order ID for proper refund linking
      refundedOrderId: refundedOrderId,
      // 💸 Pass selected due orders for cash refund credit to customer account
      selectedRefundDueOrders: selectedRefundDueOrders.length > 0 ? selectedRefundDueOrders : undefined,
    });
  };

  const handleRemoveItem = useCallback(() => {
    if (selectedItemKey) {
      const selectedItemIndex = memoizedOrderItems.findIndex((item) =>
        item.itemKey === selectedItemKey
      );

      if (selectedItemIndex >= 0) {
        const itemToRemove = orderItems[selectedItemIndex];
        if (!itemToRemove) return;

        const groupId = itemToRemove.refundGroupId;
        const isRefundMain = itemToRemove.quantity < 0 ||
          (itemToRemove.name && (itemToRemove.name.startsWith('[ITEM-REFUND]') || itemToRemove.name.startsWith('[CASH-REFUND]')));
        const isRefundFree = itemToRemove.isRefundFreeItem || (itemToRemove.isFreeItem && itemToRemove.name?.startsWith('[FREE-REFUND]'));

        let updatedItems: OrderItem[] = [];

        if ((isRefundMain || isRefundFree) && groupId) {
          updatedItems = orderItems.filter(item => item.refundGroupId !== groupId);
        } else {
          updatedItems = orderItems.filter((_, index) => index !== selectedItemIndex);
        }

        dispatch(setCurrentItems(updatedItems));
        setSelectedItemKey(null);
        setInputValue('');
      }
    }
  }, [selectedItemKey, memoizedOrderItems, orderItems, dispatch]);

  const toggleKeypadMinimize = useCallback(() => {
    setIsKeypadMinimized(prev => !prev);
  }, []);

  const KeypadButton = React.memo(({ text, onPress, disabled }: { text: string; onPress: () => void; disabled?: boolean }) => (
    <TouchableOpacity
      style={[
        styles.keypadButton,
        disabled && styles.disabledKeypadButton
      ]}
      onPress={onPress}
      disabled={disabled}
    >
      <Text style={[
        styles.keypadButtonText,
        disabled && styles.disabledKeypadButtonText
      ]}>{text}</Text>
    </TouchableOpacity>
  ));
  const renderKeypadButton = useCallback((text: string, onPress: () => void, disabled?: boolean) => (
    <KeypadButton text={text} onPress={onPress} disabled={disabled} />
  ), []);

  const keypadNumbers = useMemo(() => [1, 2, 3, 4, 5, 6, 7, 8, 9, 0], []);

  useEffect(() => {
    if (orderItems.length === 0) {
      const timeoutId = setTimeout(() => {
        React.startTransition(() => {
          setSelectedItemKey(null);
          setInputValue('');
          setSelectedCustomer(null);
          setHasFreeItems(false);
          setShowMoreDropdown(false);
          setShowRefundModal(false);
          setShowLotModal(false);
          setSelectedRefundProduct(null);
          setSelectedRefundDueOrders([]);
          customerPricingAppliedRef.current = false;
          lastCustomerIdRef.current = null;
          manuallyEditedItemsRef.current.clear();
          isManualEditInProgressRef.current = false;
        });
      }, 100);

      return () => clearTimeout(timeoutId);
    }
  }, [orderItems.length]);

  useEffect(() => {
    return () => {
      isManualEditInProgressRef.current = false;
      discountCalculatingRef.current = false;
      customerPricingAppliedRef.current = false;
      manuallyEditedItemsRef.current.clear();
      lastDiscountCalculationRef.current = null;
    };
  }, []);
  const clearSavedData = async () => {
    try {
      await AsyncStorage.removeItem('orderLineData');
      await AsyncStorage.removeItem('currentOrderItems');

    } catch (error) {
      console.error('Error clearing saved data:', error);
    }
  };
  const validateOrderQuantities = useCallback(async (): Promise<{ isValid: boolean; errors: string[] }> => {
    const errors: string[] = [];

    try {
      const itemsToValidate = orderItems.filter(item =>
        item.quantity > 0
      );
      if (itemsToValidate.length === 0) {
        return { isValid: true, errors: [] };
      }

      const requiredProductIds = [...new Set(itemsToValidate.map(item => item.id))];

      if (!database) {
        return {
          isValid: false,
          errors: ['Database connection error. Please restart the app.'],
        };
      }
      const productsCollection = database.collections.get('products');
      const lotsCollection = database.collections.get('product_lots');

      if (!productsCollection || !lotsCollection) {
        return {
          isValid: false,
          errors: ['Database collections not found. Please restart the app.'],
        };
      }

      const [requiredProducts, requiredLots] = await Promise.all([
        productsCollection.query(Q.where('odoo_id', Q.oneOf(requiredProductIds))).fetch(),
        lotsCollection.query(Q.where('product_id', Q.oneOf(requiredProductIds))).fetch(),
      ]);
      const productMap = new Map();
      requiredProducts.forEach((product: any) => {
        const productId = product._raw.odoo_id || product._raw.id;
        productMap.set(productId, {
          id: productId,
          qty_available: product._raw.qty_available || 0,
          tracking: product._raw.tracking || 'none',
        });
      });

      // --- New: Lot Assignment and Lot-Specific Stock Validation ---
      const lotUsageMap = new Map<number, number>(); // lot_id -> total_quantity_in_cart

      for (const item of itemsToValidate) {
        const product = productMap.get(item.id);
        const isLotTracked = product && (product.tracking === 'lot' || product.tracking === 'serial');

        if (isLotTracked) {
          if (!item.lot_id || !item.lot_name) {
            errors.push(`"${item.name}" relies on lot/serial tracking but has no lot assigned. Please re-add this item.`);
          } else {
            // Track how much of this specific lot is being used across all order lines
            const currentUsage = lotUsageMap.get(item.lot_id) || 0;
            lotUsageMap.set(item.lot_id, currentUsage + item.quantity);
          }
        }
      }

      // Check each specific lot's availability
      for (const [lotId, totalUsed] of lotUsageMap) {
        const matchingLot = requiredLots.find(l => (l._raw as any).odoo_id === lotId);
        if (!matchingLot) {
          errors.push(`Lot details for ID ${lotId} not found in database.`);
          continue;
        }

        const lotName = (matchingLot._raw as any).name;
        const lotStock = (matchingLot._raw as any).quantity || 0;

        if (totalUsed > lotStock) {
          errors.push(
            `Lot "${lotName}": Need ${totalUsed.toFixed(2)}, Available ${lotStock.toFixed(2)} in stock.`
          );
        }
      }

      // --- Original Aggregate Stock Check (as fallback/additional safety) ---
      const productSummary = new Map();
      itemsToValidate.forEach((item) => {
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

      for (const [productId, summary] of productSummary) {
        const product = productMap.get(productId);
        if (!product) {
          errors.push(`Product "${summary.productName}" not found`);
          continue;
        }

        // Only run aggregate check if not already covered by lot-specific check for this product
        if (product.tracking === 'none') {
          const availableQty = product.qty_available;
          if (summary.totalQuantity > availableQty) {
            errors.push(
              `"${summary.productName}": Need ${summary.totalQuantity}, Available ${availableQty}`
            );
          }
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
    console.log('Free Issue Rules:', rules.map((r: any) => ({
      description: r.description,
      product_ids: r.product_ids,
      min_quantity: r.min_quantity,
      free_quantity: r.free_quantity,
    })));

    setShowFreeIssueModal(true);
  };

  const handleItemRefundOnly = () => {
    const hasDiscount =
      (customerDiscount && customerDiscount.discountAmount > 0) ||
      manualDiscountAmount > 0;

    const doRefund = () => {
      setRefundType('item');
      setCurrentRefundReason(null);
      setShowRefundModal(true);
      setShowMoreDropdown(false);
    };

    if (hasDiscount) {
      Alert.alert(
        'අවවාදයයි / Warning',
        'වට්ටමක් යොදවා ඇත. වට්ටමක් සක්‍රියව තිබියදී අයිතමය ආපසු ගෙවීමක් සැකසීම නිර්දේශ නොකරයි.\n\nA discount has been applied. Processing an item refund while a discount is active is not recommended.',
        [
          { text: 'Cancel / අවලංගු කරන්න', style: 'cancel' },
          { text: 'Continue Anyway / එසේ වුවත් ඉදිරියට යන්න', onPress: doRefund },
        ]
      );
    } else {
      doRefund();
    }
  };

  const handleCashRefund = () => {
    const hasDiscount =
      (customerDiscount && customerDiscount.discountAmount > 0) ||
      manualDiscountAmount > 0;

    const doRefund = () => {
      setRefundType('cash');
      setCurrentRefundReason(null);
      setShowRefundModal(true);
      setShowMoreDropdown(false);
    };

    if (hasDiscount) {
      Alert.alert(
        'අවවාදයයි / Warning',
        'වට්ටමක් යොදවා ඇත. වට්ටමක් සක්‍රියව තිබියදී කැස්හ් ආපසු ගෙවීමක් සැකසීම නිර්දේශ නොකරයි.\n\nA discount has been applied. Processing a cash refund while a discount is active is not recommended.',
        [
          { text: 'Cancel / අවලංගු කරන්න', style: 'cancel' },
          { text: 'Continue Anyway / එසේ වුවත් ඉදිරියට යන්න', onPress: doRefund },
        ]
      );
    } else {
      doRefund();
    }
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
    setShowLotModal(true);
  };

  const handleRefundProductSelect = (product: any) => {
    setSelectedRefundProduct(product);
    setShowRefundModal(false);
    setShowRefundReasonModal(true);
  };

  // Process next item in the batch refund queue (for item refunds)
  const processNextBatchItem = (items: Array<{ product: any, quantity: number, reason: any }>) => {
    if (items.length === 0) {
      setRemainingBatchRefunds([]);
      return;
    }

    // Take first item
    const nextItem = items[0];
    const remaining = items.slice(1);

    // Update queue
    setRemainingBatchRefunds(remaining);

    // Prepare data
    const { product, quantity, reason } = nextItem;

    // Prepare refund product data
    const refundProduct = {
      ...product,
      original_qty: product.originalQty,
      original_price: product.originalPrice,
      original_discount: product.originalDiscount,
    };

    setSelectedRefundProduct(refundProduct);
    setCurrentRefundReason(reason);

    const lotNumber = `BATCH-${Date.now()}-${product.odoo_id}`;
    setPendingRefundData({ product: refundProduct, lotNumber, quantity });

    // Show free item modal
    setTimeout(() => {
      setShowFreeItemSelectionModal(true);
    }, 300);
  };

  // Handle batch refund selection (multiple products at once)
  const handleBatchRefundSelection = async (selections: Array<{ product: any, quantity: number, reason: any }>) => {
    console.log('🔄 Processing batch refund:', {
      itemCount: selections.length,
      refundType
    });

    setShowRefundModal(false);

    if (refundType === 'item') {
      // 🆕 Use sequential processing logic for Item Refunds to allow Free Item selection
      processNextBatchItem(selections);
    } else {
      // 🆕 Optimized Cash Batch Processing (Single Dispatch)
      try {
        let currentList = [...orderItems];

        for (const selection of selections) {
          const { product, quantity, reason } = selection;

          // Prepare product with refund information
          const refundProduct = {
            ...product,
            original_qty: product.originalQty,
            original_price: product.originalPrice,
            original_discount: product.originalDiscount,
          };

          console.log('🔥 Batch refund product prepared:', {
            productName: refundProduct.name,
            originalDiscount: product.originalDiscount,
            originalDiscountMapped: refundProduct.original_discount,
          });

          const lotNumber = `BATCH-${Date.now()}-${product.odoo_id}`;

          // Chain the updates: pass currentList and capture the returned list
          const updatedList = await addRefundItemToOrder(refundProduct, lotNumber, quantity, [], reason, currentList);
          if (updatedList) {
            currentList = updatedList;
          }
        }

        Alert.alert(
          'Refund Items Added',
          `Successfully added ${selections.length} item(s) to refund order`,
          [{ text: 'OK' }]
        );
      } catch (error) {
        console.error('❌ Error processing batch refund:', error);
        Alert.alert('Error', 'Failed to process some refund items');
      }
    }
  };

  const handleLotNumberConfirm = (lotNumber: string, quantity: number) => {
    if (selectedRefundProduct && currentRefundReason) {
      if (refundType === 'item') {
        setPendingRefundData({ product: selectedRefundProduct, lotNumber, quantity });
        setShowFreeItemSelectionModal(true);
      } else {
        addRefundItemToOrder(selectedRefundProduct, lotNumber, quantity, [], currentRefundReason);
      }
    }
  };

  const handleFreeItemsConfirm = async (selectedFreeItems: Array<{ product: any, quantity: number }>, applyDiscount: boolean = true) => {
    if (pendingRefundData && currentRefundReason) {
      const itemsWithLots = await Promise.all(
        selectedFreeItems.map(async (item: any) => {
          if (item.product.tracking && item.product.tracking !== 'none') {
            // Priority 1: Use user-selected lot from modal
            if (item.lot_id) {
              return item;
            }

            // Priority 2: Fallback to auto-selecting first available lot (legacy support)
            try {
              const lotsCollection = database.collections.get('product_lots');
              const lots = await lotsCollection
                .query(Q.where('product_id', item.product.odoo_id))
                .fetch();

              if (lots.length > 0) {
                const sortedLots = lots
                  .map((lot: any) => ({
                    id: lot._raw.odoo_id,
                    name: lot._raw.name,
                    quantity: lot._raw.quantity || 0,
                  }))
                  .sort((a, b) => b.quantity - a.quantity);
                const selectedLot = sortedLots[0];
                console.log(`🔍 Auto-selected lot for ${item.product.name}:`, selectedLot);

                return {
                  ...item,
                  lot_id: selectedLot.id,
                  lot_name: selectedLot.name,
                  lot_qty_available: selectedLot.quantity,
                  pack_lot_ids: [{
                    lot_id: selectedLot.id,
                    lot_name: selectedLot.name,
                    quantity: item.quantity,
                  }]
                };
              }
            } catch (error) {
              console.error(`❌ Error fetching lots for ${item.product.name}:`, error);
            }
          }
          return item;
        })
      );

      addRefundItemToOrder(
        pendingRefundData.product,
        pendingRefundData.lotNumber,
        pendingRefundData.quantity,
        itemsWithLots,
        currentRefundReason,
        undefined,
        applyDiscount
      );
      setPendingRefundData(null);
      setShowFreeItemSelectionModal(false);

      // 🔄 Check if there are more items in the batch refund queue
      if (remainingBatchRefunds.length > 0) {
        processNextBatchItem(remainingBatchRefunds);
      }
    }
  };

  const addRefundItemToOrder = useCallback(async (
    product: any,
    lotNumber: string,
    quantity: number,
    selectedFreeItems: Array<{ product: any, quantity: number }>,
    refundReason: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage',
    existingItems?: any[],
    applyDiscountToFreeItems: boolean = true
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

      const refundPrice = product.lst_price;
      const refundValue = quantity * refundPrice;

      // Apply discount if available
      let appliedCustomerDiscount = 0;

      console.log('🔥 DEBUG discount check:', {
        hasOriginalDiscount: product.original_discount !== undefined && product.original_discount !== null,
        originalDiscountValue: product.original_discount,
        hasOrderDiscount: selectedRefundOrderRef.current?.discountPercentage > 0,
        orderDiscountValue: selectedRefundOrderRef.current?.discountPercentage,
      });

      if (product.original_discount !== undefined && product.original_discount !== null) {
        appliedCustomerDiscount = product.original_discount;
        console.log(`💰 Applying original line discount: ${appliedCustomerDiscount}%`);
      } else if (selectedRefundOrderRef.current?.discountPercentage > 0) {
        appliedCustomerDiscount = selectedRefundOrderRef.current.discountPercentage;
        console.log(`💰 Applying customer discount from original order: ${appliedCustomerDiscount}%`);
      }

      const discountMultiplier = appliedCustomerDiscount > 0 ? (100 - appliedCustomerDiscount) / 100 : 1;
      const totalAfterDiscount = quantity * refundPrice * discountMultiplier;

      const refundGroupId = `REFUND-${Date.now()}-${product.odoo_id}`;

      const refundItem: OrderItem = {
        id: product.odoo_id,
        name: refundType === 'cash' ? `[CASH-REFUND] ${product.name}` : `[ITEM-REFUND] ${product.name}`,
        quantity: -quantity,
        lst_price: refundPrice,
        total: -totalAfterDiscount,
        image_128: product.image_128,
        lot_id: lotNumber ? Date.now() : null,
        lot_name: lotNumber || null,
        lot_qty_available: null,
        pack_lot_ids: lotNumber ? [{
          lot_id: Date.now(),
          lot_name: lotNumber,
          quantity: quantity,
        }] : undefined,
        refundReason: refundReason,
        refundType: refundType,
        refundGroupId: refundGroupId,
      };

      console.log('🔄 Created refund item:', {
        name: refundItem.name,
        refundReason: refundItem.refundReason,
        price: refundItem.lst_price,
        discountPercentage: appliedCustomerDiscount,
        totalAfterDiscount: refundItem.total,
      });

      const baseItems = existingItems || orderItems;
      let updatedItems = [...baseItems, refundItem];
      let alertMessage = '';

      if (refundType === 'item' && selectedFreeItems.length > 0) {
        alertMessage = `Item refund for ${product.name} has been added to the order.`;
        console.log('🎁 Adding selected free items from modal:', selectedFreeItems);
        console.log('💰 Apply discount to free items:', applyDiscountToFreeItems);

        let totalFreeItemsValue = 0;

        for (const freeItemSelection of selectedFreeItems) {
          const freeProduct = freeItemSelection.product;
          const freeQty = freeItemSelection.quantity;
          const freeLotId = (freeItemSelection as any).lot_id;
          const freeLotName = (freeItemSelection as any).lot_name;
          const freeLotQty = (freeItemSelection as any).lot_qty_available;

          // 💰 Apply the same discount to free items as the refund item (if checkbox is checked)
          const freeItemPrice = freeProduct.lst_price;
          const freeItemValueBeforeDiscount = freeQty * freeItemPrice;
          const freeItemValue = applyDiscountToFreeItems
            ? freeItemValueBeforeDiscount * discountMultiplier
            : freeItemValueBeforeDiscount;
          totalFreeItemsValue += freeItemValue;

          const freeItem: OrderItem = {
            id: freeProduct.odoo_id,
            name: `[FREE-REFUND] ${freeProduct.name}`,
            quantity: freeQty,
            lst_price: freeProduct.lst_price,
            total: freeItemValue,
            image_128: freeProduct.image_128,
            isFreeItem: true,
            isPromoFreeIssue: false,
            isRefundFreeItem: true,
            ruleDescription: `Item Refund Exchange for ${product.name}`,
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
            refundGroupId: refundGroupId,
          };

          updatedItems.push(freeItem);
          console.log(`✅ Added free item: ${freeProduct.name} x${freeQty} = Rs.${freeItemValue.toFixed(2)}${(applyDiscountToFreeItems && appliedCustomerDiscount > 0) ? ` (${appliedCustomerDiscount}% discount applied)` : ''}${freeLotName ? ` (Lot: ${freeLotName})` : ''}`);
        }

        // 💰 Calculate price difference using DISCOUNTED values
        const discountedRefundValue = Math.abs(totalAfterDiscount);
        const priceDifference = discountedRefundValue - totalFreeItemsValue;

        const totalFreeQty = selectedFreeItems.reduce((sum, item) => sum + item.quantity, 0);
        alertMessage += `\n\n🎁 ${selectedFreeItems.length} FREE ITEM(S) ADDED (${totalFreeQty} total qty)`;
        alertMessage += `\n\n💰 Refund Value: Rs.${discountedRefundValue.toFixed(2)}${appliedCustomerDiscount > 0 ? ` (after ${appliedCustomerDiscount}% discount)` : ''}`;
        alertMessage += `\n💰 Free Items Value: Rs.${totalFreeItemsValue.toFixed(2)}${(applyDiscountToFreeItems && appliedCustomerDiscount > 0) ? ` (after ${appliedCustomerDiscount}% discount)` : ''}`;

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
        alertMessage = `Cash refund for ${product.name} has been added to the order.\n\nRefund amount: Rs.${refundValue.toFixed(2)}`;
      } else {
        alertMessage = `Item refund for ${product.name} has been added to the order.`;
      }

      React.startTransition(() => {
        dispatch(setCurrentItems(updatedItems));
      });

      if (refundReason === 'finished_good') {
        if (lotNumber) {
          alertMessage += `\n\n📦 Finished good return: +${quantity} ${product.name} (Lot: ${lotNumber}) will be added to stock on order completion`;
        } else {
          alertMessage += `\n\n📦 Finished good return: +${quantity} ${product.name} will be added to stock on order completion`;
        }
      }

      setSelectedRefundProduct(null);
      setShowRefundModal(false);
      setShowLotModal(false);
      setCurrentRefundReason(null);
      setShowRefundReasonModal(false);

      // Only show alert if not batch processing
      if (!existingItems) {
        Alert.alert(
          'Refund Processed',
          alertMessage,
          [{ text: 'OK', style: 'default' }]
        );
      }

      // Return updated items for batch processing
      return updatedItems;

    } catch (error) {
      console.error('❌ Error processing refund:', error);
      Alert.alert('Error', 'Failed to process refund. Please try again.');
      return null;
    }
  }, [orderItems, refundType, dispatch, selectedRefundOrderRef]);

  const handleMoreButtonPress = () => {
    setShowMoreDropdown(!showMoreDropdown);
  };

  const handleManualDiscountPress = () => {
    if (orderItems.length === 0) {
      Alert.alert('No Items', 'Please add items to the order before applying discount.');
      return;
    }

    const hasRefundItems = orderItems.some(
      item => item.quantity < 0 ||
        (item.name && (item.name.startsWith('[ITEM-REFUND]') || item.name.startsWith('[CASH-REFUND]')))
    );

    if (hasRefundItems) {
      Alert.alert(
        'අවවාදයයි / Warning',
        'Refund අයිතම දැනටමත් ඇණවුමේ ඇත.Refund අයිතම පවතින අතරතුර වට්ටමක් එකතු කිරීම නිර්දේශ නොකරයි.\n\nRefund items are already in the order. Adding a discount while refund items are present is not recommended.',
        [
          { text: 'Cancel / අවලංගු කරන්න', style: 'cancel' },
          { text: 'Continue Anyway / එසේ වුවත් ඉදිරියට යන්න', onPress: () => setShowManualDiscountModal(true) },
        ]
      );
    } else {
      setShowManualDiscountModal(true);
    }
  };

  const handleApplyManualDiscount = () => {
    const subtotal = orderTotals.subtotal;

    let discountAmount = 0;
    let discountPercentage = 0;

    if (manualDiscountType === 'percentage') {
      discountPercentage = manualDiscountValue;
      discountAmount = (subtotal * manualDiscountValue) / 100;
    } else {
      discountAmount = manualDiscountValue;
      discountPercentage = subtotal > 0 ? (manualDiscountValue / subtotal) * 100 : 0;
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

  const renderOrderItem = useCallback(({ item, index }: { item: any; index: number }) => {
    const itemKey = getItemKey(item, index);
    return (
      <OrderItemComponent
        item={item}
        index={index}
        isSelected={selectedItemKey === itemKey}
        onPress={() => handleItemPress(item, index)}
      />
    );
  }, [getItemKey, selectedItemKey, handleItemPress]);

  const keyExtractor = useCallback((item: any, index: number) => getItemKey(item, index), []);

  const subtotalBeforeDiscounts = useMemo(() => {
    return orderTotals.subtotal;
  }, [orderTotals.subtotal]);

  const totalAmount = useMemo(() => {
    let total = orderTotals.subtotal;

    if (customerDiscount && customerDiscount.discountAmount > 0) {
      total -= customerDiscount.discountAmount;
    }

    if (manualDiscountAmount > 0) {
      total -= manualDiscountAmount;
    }
    return total;
  }, [orderTotals.subtotal, customerDiscount, manualDiscountAmount]);

  const isPaymentEnabled = useMemo(() => {
    return selectedCustomer && orderItems.length > 0;
  }, [selectedCustomer, orderItems.length]);

  const hasCashRefundItems = useMemo(() => {
    return orderItems.some(item => item.name && item.name.startsWith('[CASH-REFUND]'));
  }, [orderItems]);

  // True when the order has at least one normal (non-refund, non-free) sale item
  const hasNormalSaleItems = useMemo(() => {
    return orderItems.some(
      item => !item.isFreeItem && !(item.name && item.name.startsWith('[CASH-REFUND]')),
    );
  }, [orderItems]);

  // Auto-unselect a "restricted" customer (2+ unpaid bills) the moment a normal sale item
  // is added to the order (e.g. after going to the product page)
  useEffect(() => {
    const checkCustomerLimit = async () => {
      if (!selectedCustomer || !hasNormalSaleItems) return;

      const unpaidCount = (selectedCustomer as any).unpaid_invoices_count ?? 0;
      const isHotel = await CustomerService.isHotel(selectedCustomer);
      const limit = isHotel ? 7 : 2;

      if (unpaidCount >= limit) {
        const name = selectedCustomer.name;
        setSelectedCustomer(null);
        Alert.alert(
          'Customer Unselected',
          `${name} has ${unpaidCount} unpaid bill${unpaidCount !== 1 ? 's' : ''} and cannot be used for a regular sale order. (Limit: ${limit})`,
          [{ text: 'OK' }],
        );
      }
    };

    checkCustomerLimit();
  }, [hasNormalSaleItems, selectedCustomer]);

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
              {item.name.includes('[CASH-REFUND]') ? 'CASH REFUND' : 'ITEM REFUND'}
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

  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={[styles.safeAreaContainer, {
      paddingTop: Platform.OS === 'android' ? insets.top : 0,
      paddingBottom: Platform.OS === 'android' ? insets.bottom : 0,
    }]}>
      <StatusBar hidden={false} backgroundColor="#7E4A75" barStyle="light-content" />
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={{ padding: 6, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' }}
        >
          <ArrowLeftIcon width={28} height={28} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>hi, {route.params?.cashierName || 'Cashier'}</Text>
        <TouchableOpacity>
          <UserIcon width={24} height={24} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={styles.orderSection}>
        <FlatList
          data={memoizedOrderItems}
          keyExtractor={keyExtractor}
          renderItem={renderOrderItem}
          extraData={selectedItemKey}
          showsVerticalScrollIndicator={false}
          maxToRenderPerBatch={8}
          windowSize={11}
          initialNumToRender={8}
        />
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Subtotal</Text>
          <Text style={styles.totalAmount}>{subtotalBeforeDiscounts.toFixed(2)}</Text>
        </View>

        {customerDiscount && customerDiscount.discountAmount > 0 && (
          <View style={styles.discountRow}>
            <Text style={styles.discountLabel}>
              Customer Discount ({customerDiscount.discountPercentage.toFixed(1)}%)
            </Text>
            <Text style={styles.discountAmount}>-{customerDiscount.discountAmount.toFixed(2)}</Text>
          </View>
        )}

        {manualDiscountAmount > 0 && (
          <View style={[styles.discountRow, styles.manualDiscountRow]}>
            <Text style={styles.discountLabel}>Bill Discount ({manualDiscountPercentage.toFixed(1)}%)</Text>
            <Text style={styles.discountAmount}>-{manualDiscountAmount.toFixed(2)}</Text>
          </View>
        )}

        <View style={[styles.totalRow, styles.finalTotalRow]}>
          <Text style={[styles.totalLabel, styles.finalTotalLabel]}>Total</Text>
          <Text style={[styles.totalAmount, styles.finalTotalAmount]}>{totalAmount.toFixed(2)}</Text>
        </View>
      </View>

      <View style={styles.bottomSection}>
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

          {featureConfig.app_allow_free_issue && (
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
                !selectedCustomer ? '#D0C6CC' :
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
          )}

          {/*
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
          */}
          {(featureConfig.app_allow_item_refund || featureConfig.app_allow_cash_refund) && (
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
          )}

          {/* Hidden/Commented out numpad minimize button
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
          */}
        </View>

        {/* Link refund to customer due orders - visible when cash refund items exist */}
        {hasCashRefundItems && selectedCustomer && (
          <View style={styles.refundLinkContainer}>
            <TouchableOpacity
              style={[
                styles.refundLinkButton,
                selectedRefundDueOrders.length > 0 && styles.refundLinkButtonActive,
              ]}
              onPress={() => setShowRefundDueOrdersModal(true)}
            >
              <Text style={[
                styles.refundLinkButtonText,
                selectedRefundDueOrders.length > 0 && styles.refundLinkButtonTextActive,
              ]}>
                {selectedRefundDueOrders.length > 0
                  ? `\u2713 ${selectedRefundDueOrders.length} Order(s) Linked for Refund`
                  : '\ud83d\udd17 Link Refund to Customer Order'}
              </Text>
            </TouchableOpacity>
            {selectedRefundDueOrders.length > 0 && (
              <TouchableOpacity
                style={styles.refundLinkClear}
                onPress={() => setSelectedRefundDueOrders([])}
              >
                <Text style={styles.refundLinkClearText}>\u2715</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {showMoreDropdown && (
          <View style={styles.dropdownContainer}>
            {featureConfig.app_allow_item_refund && (
              <TouchableOpacity
                style={styles.dropdownItem}
                onPress={handleItemRefundOnly}
              >
                <Text style={styles.dropdownItemText}>
                  Item Refund
                </Text>
              </TouchableOpacity>
            )}

            {featureConfig.app_allow_cash_refund && (
              <TouchableOpacity
                style={styles.dropdownItem}
                onPress={handleCashRefund}
              >
                <Text style={styles.dropdownItemText}>
                  Cash Refund
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={styles.keypadContainer}>
          {/* Numpad number grid hidden/commented out
          {!isKeypadMinimized && (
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
                {renderKeypadButton('.', () => handleKeyPress('.'), inputMode === 'qty')}
              </View>
            </View>
          )}
          */}

          <View style={{ marginBottom: 8 }}>
            {/* Clear button hidden/commented out
            <TouchableOpacity
              style={styles.clearButton}
              onPress={() => handleKeyPress('clear')}
            >
              <Text style={styles.clearButtonText}>Clear</Text>
            </TouchableOpacity>
            */}
            {featureConfig.app_allow_remove_item && (
              <TouchableOpacity
                style={[styles.removeButton, !selectedItemKey && styles.removeButtonDisabled]}
                onPress={handleRemoveItem}
                disabled={!selectedItemKey}
              >
                <TrashIcon width={20} height={20} color={selectedItemKey ? '#c0392b' : '#D0C6CC'} />
                <Text style={[styles.removeButtonText, !selectedItemKey && { color: '#D0C6CC' }]}>Remove</Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[
              styles.payButton,
              (!isPaymentEnabled || isValidatingLocation) && styles.payButtonDisabled,
            ]}
            onPress={handlePayment}
            disabled={!isPaymentEnabled || isValidatingLocation}
          >
            {isValidatingLocation ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="small" color="#fff" style={{ marginRight: 8 }} />
                <Text style={styles.payButtonText}>Checking Location...</Text>
              </View>
            ) : (
              <Text style={styles.payButtonText}>
                {!selectedCustomer
                  ? 'Select Customer to Pay'
                  : orderItems.length === 0
                    ? 'Add Items to Pay'
                    : 'Payment'
                }
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {showCustomerModal && (
        <CustomerListModal
          visible={showCustomerModal}
          onClose={() => setShowCustomerModal(false)}
          onSelectCustomer={handleCustomerSelect}
          skipUnpaidOrderCheck={false}
        />
      )}

      {showFreeIssueModal && (
        <FreeIssueModal
          visible={showFreeIssueModal}
          onClose={() => setShowFreeIssueModal(false)}
          onApplyFreeItems={handleFreeItemsApply}
          orderLines={orderItems.map(item => ({
            productId: item.id,
            quantity: item.quantity,
            isFreeItem: item.isFreeItem || false,
            isPromoFreeIssue: item.isPromoFreeIssue || false,
            isRefundFreeItem: item.isRefundFreeItem || false,
            ruleId: item.ruleId,
            lot_id: item.lot_id,
            name: item.name,
            refundReason: item.refundReason,
          }))}
          selectedCustomer={selectedCustomer}
        />
      )}

      {showRefundReasonModal && (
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
      )}

      {showRefundModal && (
        <RefundProductModal
          visible={showRefundModal}
          onClose={() => setShowRefundModal(false)}
          onSelectProduct={handleRefundProductSelect}
          onConfirmSelection={handleBatchRefundSelection}
          refundType={refundType}
          selectedOrder={selectedRefundOrder}
          orderItems={orderItems}
        />
      )}

      {showLotModal && (
        <LotNumberModal
          visible={showLotModal}
          onClose={() => setShowLotModal(false)}
          onConfirm={handleLotNumberConfirm}
          productName={selectedRefundProduct?.name || ''}
          hasLotTracking={selectedRefundProduct?.tracking && selectedRefundProduct.tracking !== 'none'}
        />
      )}

      {showFreeItemSelectionModal && (
        <FreeItemSelectionModal
          visible={showFreeItemSelectionModal}
          onClose={() => {
            setShowFreeItemSelectionModal(false);
            setPendingRefundData(null);
          }}
          onConfirm={handleFreeItemsConfirm}
          refundedProduct={pendingRefundData?.product || null}
          refundQuantity={pendingRefundData?.quantity || 0}
          orderItems={orderItems}
        />
      )}

      {showRefundDueOrdersModal && (
        <DueOrdersModal
          visible={showRefundDueOrdersModal}
          customerId={selectedCustomer?.id || null}
          customerName={selectedCustomer?.name || ''}
          onClose={() => setShowRefundDueOrdersModal(false)}
          onSelectOrders={(orders) => {
            setSelectedRefundDueOrders(orders);
            setShowRefundDueOrdersModal(false);
          }}
        />
      )}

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

      {/* GPS Loading Overlay for Payment */}
      {isValidatingLocation && (
        <View style={styles.gpsLoadingOverlay}>
          <View style={styles.gpsLoadingModal}>
            <ActivityIndicator size="large" color="#875A7B" style={{ marginBottom: 16 }} />
            <Text style={styles.gpsLoadingTitle}>🎯 Validating Live GPS Location</Text>
            <Text style={styles.gpsLoadingMessage}>{gpsLoadingMessage}</Text>
            <Text style={styles.gpsLoadingSubtitle}>
              Checking live distance to {selectedCustomer?.name || 'customer'} (within 50m)...
            </Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F5F8',
  },
  gpsLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },
  gpsLoadingModal: {
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    width: '85%',
    maxWidth: 340,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  gpsLoadingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 8,
    textAlign: 'center',
  },
  gpsLoadingMessage: {
    fontSize: 14,
    fontWeight: '600',
    color: '#875A7B',
    marginBottom: 6,
    textAlign: 'center',
  },
  gpsLoadingSubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#7E4A75',
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  orderSection: {
    flex: 1,
    backgroundColor: '#F5F4FA',
  },
  orderItem: {
    flexDirection: 'row',
    padding: 14,
    marginHorizontal: 10,
    marginTop: 8,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6E1F0',
    borderLeftWidth: 4,
    borderLeftColor: '#7E4A75',
    alignItems: 'center',
  },
  selectedOrderItem: {
    backgroundColor: '#F3EDF7',
    borderColor: '#7E4A75',
  },
  productImage: {
    width: 50,
    height: 50,
    borderRadius: 8,
    marginRight: 10,
    backgroundColor: '#F3EEF2',
  },
  itemDetails: {
    flex: 2,
  },
  itemName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  lotInfoText: {
    fontSize: 12,
    color: '#6B7280',
    fontStyle: 'italic',
    marginTop: 2,
  },
  itemQuantity: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    minWidth: 80,
  },
  itemTotal: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#875A7B',
    textAlign: 'right',
    minWidth: 80,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#E6E1F0',
    backgroundColor: '#FFFFFF',
  },
  totalLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#5E6472',
  },
  totalAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: '#7E4A75',
    fontVariant: ['tabular-nums'],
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
    borderTopWidth: 2,
    borderTopColor: '#7E4A75',
    backgroundColor: '#F3EDF7',
    paddingVertical: 10,
  },
  finalTotalLabel: {
    fontSize: 19,
    fontWeight: '800',
    color: '#7E4A75',
  },
  finalTotalAmount: {
    fontSize: 20,
    fontWeight: '800',
    color: '#7E4A75',
    fontVariant: ['tabular-nums'],
  },
  bottomSection: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: '#E6E1F0',
    paddingBottom: 6,
    elevation: 4,
  },
  actionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E6E1F0',
    gap: 8,
  },
  actionButtonContainer: {
    backgroundColor: '#F5F4FA',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E6E1F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    elevation: 1,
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
    minWidth: 52,
    flex: 0,
    marginLeft: 4,
    paddingHorizontal: 10,
  },
  selectedActionButton: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  disabledActionButton: {
    backgroundColor: '#FAF9FB',
    borderColor: '#E3DCE1',
    opacity: 0.5,
  },
  actionButtonIcon: {
    marginRight: 8,
  },
  actionButtonText: {
    color: '#495057',
    fontSize: 15,
    fontWeight: '600',
  },
  actionButtonTextSmall: {
    color: '#495057',
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 4,
  },
  selectedActionButtonText: {
    color: '#ffffff',
  },
  disabledActionButtonText: {
    color: '#D0C6CC',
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
    backgroundColor: '#FAF9FB',
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    minHeight: 44,
  },
  keypadButtonText: {
    fontSize: 18,
    color: '#212529',
    fontWeight: '600',
  },
  disabledKeypadButton: {
    backgroundColor: '#F3EEF2',
    borderColor: '#E3DCE1',
    opacity: 0.5,
  },
  disabledKeypadButtonText: {
    color: '#9CA3AF',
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
    marginLeft: 8,
    justifyContent: 'space-between',
    alignItems: 'stretch',
    gap: 8,
    marginTop: 6,
  },
  modeButton: {
    backgroundColor: '#F3EEF2',
    paddingVertical: 11,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    marginBottom: 0,
    borderWidth: 1,
    borderColor: '#D9C9D5',
    minHeight: 48,
    flexDirection: 'row',
    gap: 7,
    shadowColor: '#20121C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  activeModeButton: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
    shadowOpacity: 0.16,
    elevation: 5,
  },
  disabledModeButton: {
    backgroundColor: '#EEE8EC',
    borderColor: '#E3DCE1',
    shadowOpacity: 0,
    elevation: 0,
  },
  modeButtonText: {
    fontSize: 14,
    color: '#4C3448',
    fontWeight: '700',
    letterSpacing: 0.3,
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
    borderRadius: 14,
    marginTop: 8,
    minHeight: 52,
  },
  payButtonDisabled: {
    backgroundColor: '#D0C6CC',
  },
  payButtonText: {
    fontSize: 20,
    color: '#fff',
    fontWeight: 'bold',
  },
  payButtonTextDisabled: {
    color: '#6B7280',
  },
  removeButton: {
    backgroundColor: '#ffecef',
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    marginBottom: 0,
    borderWidth: 1,
    borderColor: '#f3c4cb',
    flexDirection: 'row',
    minHeight: 48,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 6,
  },
  removeButtonDisabled: {
    backgroundColor: '#f1f1f1',
    borderColor: '#d9d9d9',
  },
  removeButtonText: {
    fontSize: 14,
    color: '#c0392b',
    fontWeight: '700',
    letterSpacing: 0.3,
    marginRight: 4,
  },
  clearButton: {
    backgroundColor: '#FFF8DC',
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    marginBottom: 0,
    borderWidth: 1,
    borderColor: '#E6D18A',
    minHeight: 48,
    shadowColor: '#20121C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  clearButtonText: {
    fontSize: 13,
    color: '#8a6400',
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  dropdownContainer: {
    backgroundColor: '#fff',
    marginHorizontal: 8,
    marginTop: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E3DCE1',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 10,
  },
  dropdownItem: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EEF2',
  },
  dropdownItemDisabled: {
    backgroundColor: '#FAF9FB',
    opacity: 0.6,
  },
  dropdownItemText: {
    fontSize: 16,
    color: '#2F2F2F',
    fontWeight: '500',
  },
  dropdownItemTextDisabled: {
    color: '#9CA3AF',
  },
  refundBadge: {
    fontSize: 10,
    color: '#fff',
    backgroundColor: '#875A7B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 16,
    alignSelf: 'flex-start',
    marginTop: 4,
    fontWeight: 'bold',
  },
  freeOrderItem: {
    backgroundColor: '#FAF9FB',
    borderLeftWidth: 4,
    borderLeftColor: '#4F9D69',
  },
  itemNameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  freeItemBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4F9D69',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 16,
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
    color: '#4F9D69',
    fontWeight: '500',
  },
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
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  discountModalContainer: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 24,
    width: '85%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 10,
  },
  discountModalTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
    color: '#2F2F2F',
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
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#E3DCE1',
    backgroundColor: '#FAF9FB',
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
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  discountModalInfo: {
    backgroundColor: '#FAF9FB',
    padding: 12,
    borderRadius: 14,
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
    borderRadius: 14,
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
    backgroundColor: '#4F9D69',
  },
  discountModalButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  refundLinkContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#fffbf0',
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  refundLinkButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#fff3cd',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ffc107',
    alignItems: 'center',
  },
  refundLinkButtonActive: {
    backgroundColor: '#875A7B',
    borderColor: '#875A7B',
  },
  refundLinkButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#856404',
  },
  refundLinkButtonTextActive: {
    color: '#fff',
  },
  refundLinkClear: {
    marginLeft: 8,
    padding: 8,
    borderRadius: 18,
    backgroundColor: '#F3EEF2',
  },
  refundLinkClearText: {
    fontSize: 16,
    color: '#6B7280',
    fontWeight: 'bold',
  },
  safeAreaContainer: {
    flex: 1,
    backgroundColor: '#FAF9FB',
    // Insets are handled via react-native-safe-area-context at the top level usually,
    // but preserving specific logic if needed.
  },
});

const OrderItemComponent = React.memo(({ item, index, isSelected, onPress }: { item: any; index: number; isSelected: boolean; onPress: () => void }) => {
  const isRefund = item.quantity < 0;
  const isFreeItem = item.isFreeItem;
  const itemTotal = item.total || (item.quantity * (item.lst_price || 0));

  return (
    <TouchableOpacity
      style={[
        styles.orderItem,
        isSelected && styles.selectedOrderItem,
        isFreeItem && styles.freeOrderItem,
      ]}
      onPress={onPress}
    >
      {item.image_128 && (
        <Image
          source={{ uri: `data:image/png;base64,${item.image_128}` }}
          style={styles.productImage}
        />
      )}
      <View style={styles.itemDetails}>
        <View style={styles.itemNameContainer}>
          <Text style={styles.itemName} numberOfLines={1}>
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
            {item.name.includes('[CASH-REFUND]') ? 'CASH REFUND' : 'ITEM REFUND'}
          </Text>
        )}
        {isFreeItem && (
          <Text style={styles.freeItemNote}>
            Cannot be modified
          </Text>
        )}
      </View>
      <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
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
      </View>
    </TouchableOpacity>
  );
}, (prevProps, nextProps) => {
  return (
    prevProps.item.id === nextProps.item.id &&
    prevProps.item.quantity === nextProps.item.quantity &&
    prevProps.item.lst_price === nextProps.item.lst_price &&
    prevProps.item.total === nextProps.item.total &&
    prevProps.item.lot_id === nextProps.item.lot_id &&
    prevProps.isSelected === nextProps.isSelected &&
    prevProps.index === nextProps.index
  );
});

export default OrderLineScreen;




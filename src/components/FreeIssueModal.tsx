import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  ActivityIndicator,
  Alert,
  TextInput,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import database from '../database';
import { Q } from '@nozbe/watermelondb';
import FreeIssueService from '../services/FreeIssueService';
import {
  ArrowLeftIcon,
  GiftIcon,
  GridIcon,
  TagIcon,
  PackageIcon,
  CheckCircleIcon,
  CheckIcon,
  CloseIcon,
} from './common/SvgIcons';

interface FreeIssueItem {
  id: number;
  name: string;
  image_128?: string;
  quantity: number;
  categ_id: [number, string];
  tracking?: string;
  has_lot?: boolean;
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
  qty_available?: number;
}

interface FreeIssueRuleGroup {
  ruleId: number;
  ruleDescription: string;
  freeQty: number;
  products: FreeIssueItem[];
}

interface LotInfo {
  id: number;
  name: string;
  quantity: number;
  product_id?: number;
  expiration_date?: string | null;
}

interface FreeIssueModalProps {
  visible: boolean;
  onClose: () => void;
  onApplyFreeItems: (items: FreeIssueItem[], replaceExisting?: boolean) => void;
  orderLines: { productId: number; quantity: number; isFreeItem?: boolean; isPromoFreeIssue?: boolean; isRefundFreeItem?: boolean; ruleId?: number; name?: string; refundReason?: string }[];
  selectedCustomer: any | null;
}

const FreeIssueModal = ({ visible, onClose, onApplyFreeItems, orderLines, selectedCustomer }: FreeIssueModalProps) => {
  const [loading, setLoading] = useState(false);
  const [freeIssueLists, setFreeIssueLists] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<number | null>(null);
  const [ruleGroups, setRuleGroups] = useState<FreeIssueRuleGroup[]>([]);
  const [selectedItems, setSelectedItems] = useState<{ [ruleId: number]: { [productId: number]: number } }>({});
  const [showLotModal, setShowLotModal] = useState(false);
  const [selectedFreeItem, setSelectedFreeItem] = useState<FreeIssueItem | null>(null);
  const [availableLots, setAvailableLots] = useState<LotInfo[]>([]);
  const [selectedLot, setSelectedLot] = useState<LotInfo | null>(null);
  const [lotSelections, setLotSelections] = useState<{
    [itemId: number]: {
      lot_id: number;
      lot_name: string;
      lot_qty_available: number;
    }
  }>({});

  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [selectedProductForQuantity, setSelectedProductForQuantity] = useState<{
    item: FreeIssueItem;
    groupId: number;
    maxQuantity: number;
  } | null>(null);
  const [quantityInput, setQuantityInput] = useState('1');

  const [isApplying, setIsApplying] = useState(false);

  const performanceRef = useRef<{ lastRender: number; frameTimeWarnings: number }>({
    lastRender: 0,
    frameTimeWarnings: 0,
  });

  // Snapshot orderLines at the moment the modal opens.
  // This prevents fetchRules from re-running (and resetting ruleGroups/selections)
  // whenever the parent re-renders with new orderItems while the modal is open.
  const orderLinesSnapshotRef = useRef<typeof orderLines>(orderLines);
  const prevVisibleRef = useRef(false);
  if (visible && !prevVisibleRef.current) {
    // Modal just became visible – capture a fresh snapshot
    orderLinesSnapshotRef.current = Array.isArray(orderLines) ? [...orderLines] : [];
  }
  prevVisibleRef.current = visible;

  const memoizedOrderLines = useMemo(() => {
    return Array.isArray(orderLines) ? orderLines : [];
  }, [orderLines]);

  const hasSelectedItems = useMemo(() => {
    return Object.keys(selectedItems).length > 0;
  }, [selectedItems]);

  const availableRuleGroups = useMemo(() => {
    if (ruleGroups.length === 0) return [];

    const startTime = performance.now();

    const freeItemProductMap = new Map<number, number>();
    for (const ol of memoizedOrderLines) {
      if ((ol.isPromoFreeIssue || ol.ruleId) && !ol.isRefundFreeItem && !(ol as any).name?.includes('[FREE-REFUND]')) {
        const productId = Number(ol.productId);
        freeItemProductMap.set(productId, (freeItemProductMap.get(productId) || 0) + ol.quantity);
      }
    }

    const result: FreeIssueRuleGroup[] = [];

    for (const group of ruleGroups) {
      if (!group.products || group.products.length === 0) continue;

      const groupSelections = selectedItems[group.ruleId] || {};
      const totalSelectedInModal = Object.values(groupSelections).reduce((sum, qty) => sum + qty, 0);
      let totalUsedInOrder = 0;
      for (const product of group.products) {
        totalUsedInOrder += freeItemProductMap.get(product.id) || 0;
      }

      const remainingFreeQty = group.freeQty - totalUsedInOrder - totalSelectedInModal;

      if (remainingFreeQty > 0) {
        result.push(group);
      }
    }

    const endTime = performance.now();
    if (endTime - startTime > 8) {
      performanceRef.current.frameTimeWarnings++;
      console.warn(`🐌 Slow availableRuleGroups computation: ${(endTime - startTime).toFixed(2)}ms`);
    }

    return result;
  }, [ruleGroups, selectedItems, memoizedOrderLines]);

  const fetchListsAndRules = useCallback(async () => {
    if (!visible || !selectedCustomer) {
      console.log('🚫 Skipping free issue data fetch - modal not visible or no customer selected');
      return;
    }

    const startTime = performance.now();
    setLoading(true);

    try {
      React.startTransition(() => {
        console.log('🎁 Starting free issue data fetch...');
      });

      console.log('🎁 Trying to load free issue data from local storage...');
      const localData = await FreeIssueService.getLocalFreeIssueData();

      if (localData && localData.lists && localData.lists.length > 0) {
        // 🎯 Filter by customer's allowed_assortment_id
        const rawAssortmentId = selectedCustomer?.allowed_assortment_id;
        const customerAssortmentId: number | null = rawAssortmentId
          ? (Array.isArray(rawAssortmentId) ? Number(rawAssortmentId[0]) : Number(rawAssortmentId))
          : null;

        let filteredLists = localData.lists;
        if (customerAssortmentId) {
          filteredLists = localData.lists.filter((list: any) => Number(list.id) === customerAssortmentId);
          console.log(`🎯 [LOCAL] Assortment filter: customer assortment ID=${customerAssortmentId}, matched ${filteredLists.length}/${localData.lists.length} lists`);
        } else {
          // No assortment assigned → show only the first list (default/common)
          filteredLists = localData.lists.slice(0, 1);
          console.log('ℹ️ [LOCAL] No allowed_assortment_id on customer - showing first list only:', filteredLists[0]?.name);
        }

        console.log('✅ Found free issue data in local storage:', {
          totalLists: localData.lists.length,
          filteredLists: filteredLists.length,
          rules: localData.rules.length,
          products: localData.products.length,
          firstListName: filteredLists[0]?.name,
        });

        React.startTransition(() => {
          setFreeIssueLists(filteredLists);
          if (filteredLists.length > 0) {
            setSelectedListId(filteredLists[0].id);
          } else {
            setSelectedListId(null);
          }
        });

        setLoading(false);
        return;
      }

      console.log('📡 No local data found, fetching from server...');
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        console.warn('⚠️ No server address or session ID available');
        setLoading(false);
        return;
      }

      const listPayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.free.issue',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'line_ids'],
            domain: [],
          },
        },
        id: new Date().getTime(),
      };

      const listResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.free.issue/search_read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(listPayload),
        credentials: 'include',
      });

      const listData = await listResponse.json();
      let allRules = [];

      if (listData.result && listData.result.length > 0) {
        // 🎯 Filter by customer's allowed_assortment_id
        const rawAssortmentId = selectedCustomer?.allowed_assortment_id;
        const customerAssortmentId: number | null = rawAssortmentId
          ? (Array.isArray(rawAssortmentId) ? Number(rawAssortmentId[0]) : Number(rawAssortmentId))
          : null;

        let filteredLists = listData.result;
        if (customerAssortmentId) {
          filteredLists = listData.result.filter((list: any) => Number(list.id) === customerAssortmentId);
          console.log(`🎯 [SERVER] Assortment filter: customer ID=${customerAssortmentId}, matched ${filteredLists.length}/${listData.result.length} lists`);
        } else {
          // No assortment assigned → show only the first list (default/common)
          filteredLists = listData.result.slice(0, 1);
          console.log('ℹ️ [SERVER] No allowed_assortment_id - showing first list only:', filteredLists[0]?.name);
        }

        React.startTransition(() => {
          setFreeIssueLists(filteredLists);
          if (filteredLists.length > 0) {
            setSelectedListId(filteredLists[0].id);
          } else {
            setSelectedListId(null);
          }
        });

        const allListIds = filteredLists.map((l: any) => l.id);
        const rulePayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'pos.free.issue.line',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'product_ids', 'qualify_product_ids', 'quantity', 'free_quantity', 'pos_free_issue_id'],
              domain: [['pos_free_issue_id', 'in', allListIds]],
            },
          },
          id: new Date().getTime(),
        };

        const ruleResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.free.issue.line/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(rulePayload),
          credentials: 'include',
        });

        const ruleData = await ruleResponse.json();
        allRules = ruleData.result || [];
      }

      console.log('--- Free Issue Promotions and Rules ---');
      for (const promo of listData.result || []) {
        const rulesForPromo = allRules.filter((rule: any) =>
          rule.pos_free_issue_id && (
            (Array.isArray(rule.pos_free_issue_id) ? rule.pos_free_issue_id[0] : rule.pos_free_issue_id) === promo.id
          )
        );
        console.log(`Promotion: ${promo.name}`);
        for (const rule of rulesForPromo) {
          console.log({
            name: rule.name,
            product_ids: rule.product_ids,
            qualify_product_ids: rule.qualify_product_ids,
            quantity: rule.quantity,
            free_quantity: rule.free_quantity,
          });
        }
      }
      console.log('--- End of Free Issue Promotions ---');
    } catch (error) {
      React.startTransition(() => {
        setFreeIssueLists([]);
        setSelectedListId(null);
      });
    } finally {
      setLoading(false);
      const endTime = performance.now();
      if (endTime - startTime > 100) {
        console.warn(`🐌 Slow fetchListsAndRules: ${(endTime - startTime).toFixed(2)}ms`);
      }
    }
  }, [visible, selectedCustomer]);

  const fetchRules = useCallback(async () => {
    if (!selectedListId || !visible) {
      setRuleGroups([]);
      return;
    }

    const startTime = performance.now();
    setLoading(true);

    try {
      const localData = await FreeIssueService.getLocalFreeIssueData();

      if (localData?.rules?.length > 0) {
        const orderLineProductMap = new Map<number, number>();
        const freeItemProductSet = new Set<number>();
        // Use the snapshot captured at modal-open time to avoid re-fetching on parent re-renders
        const orderLinesSnapshot = orderLinesSnapshotRef.current;

        for (const ol of orderLinesSnapshot) {
          const productId = Number(ol.productId);
          if (ol.isFreeItem) {
            if (ol.ruleId && !(ol as any).name?.includes('[FREE-REFUND]')) {
              freeItemProductSet.add(productId);
            }
          } else {
            const isRefundLine =
              (ol.quantity && ol.quantity < 0) ||
              !!(ol as any).refundReason ||
              ((ol as any).name && ((ol as any).name.includes('[REFUND]') || (ol as any).name.startsWith('REFUND')));
            if (!isRefundLine && ol.quantity > 0) {
              orderLineProductMap.set(productId, (orderLineProductMap.get(productId) || 0) + ol.quantity);
            }
          }
        }
        const rulesForList = localData.rules.filter((rule: any) => {
          const ruleIssueId = Array.isArray(rule.pos_free_issue_id)
            ? rule.pos_free_issue_id[0]
            : rule.pos_free_issue_id;
          return ruleIssueId === selectedListId;
        });

        if (rulesForList.length === 0) {
          React.startTransition(() => {
            setRuleGroups([]);
            setSelectedItems({});
          });
          setLoading(false);
          return;
        }

        const qualifyingRules: any[] = [];

        for (const line of rulesForList) {
          if (!Array.isArray(line.product_ids) || line.product_ids.length === 0) continue;

          const purchasingProductIds = line.product_ids.map(Number);
          let totalQty = 0;
          for (const productIdNum of purchasingProductIds) {
            totalQty += orderLineProductMap.get(productIdNum) || 0;
          }

          if (totalQty === 0) continue;

          const timesSatisfied = Math.floor(totalQty / (line.quantity || 1));
          if (timesSatisfied <= 0) continue;

          let hasMatchingProduct = false;
          for (const productIdNum of purchasingProductIds) {
            if (orderLineProductMap.has(productIdNum)) {
              hasMatchingProduct = true;
              break;
            }
          }

          if (!hasMatchingProduct) continue;

          qualifyingRules.push({
            ...line,
            totalQty,
            timesSatisfied,
            totalFreeQty: timesSatisfied * (line.free_quantity || 0),
          });
        }

        if (qualifyingRules.length === 0) {
          React.startTransition(() => {
            setRuleGroups([]);
            setSelectedItems({});
          });
          setLoading(false);
          return;
        }

        const productMap = new Map();
        for (const product of localData.products) {
          productMap.set(Number(product.id), product);
        }

        const updatedRuleGroups: FreeIssueRuleGroup[] = [];

        for (const line of qualifyingRules) {
          if (!Array.isArray(line.qualify_product_ids)) continue;

          const freeProducts = [];

          for (const productId of line.qualify_product_ids) {
            const product = productMap.get(Number(productId));
            if (product) {
              // 🔍 Fetch actual physical stock from products table
              let physicalQty = 0;
              try {
                const productsRepo = database.collections.get('products');
                const localProducts = await productsRepo
                  .query(Q.where('odoo_id', Number(productId)))
                  .fetch();
                if (localProducts.length > 0) {
                  physicalQty = (localProducts[0] as any)._raw.qty_available || 0;

                  // ➖ Subtract items already in cart (normal + free) — use snapshot to be stable
                  const cartQty = (orderLinesSnapshotRef.current || [])
                    .filter(ol => {
                      if (Number(ol.productId) !== Number(productId)) return false;
                      const isRefundLine =
                        (ol.quantity && ol.quantity < 0) ||
                        ol.isRefundFreeItem ||
                        (ol.name && (ol.name.includes('[ITEM-REFUND]') || ol.name.includes('[FREE-REFUND]') || ol.name.includes('[CASH-REFUND]')));
                      return !isRefundLine;
                    })
                    .reduce((sum, ol) => sum + ol.quantity, 0);

                  console.log(`🔍 [LOCAL] Stock Subtraction for ${product.name} (ID: ${productId}): Physical: ${physicalQty}, Cart: ${cartQty}`);
                  physicalQty = Math.max(0, physicalQty - cartQty);
                }
              } catch (stockError) {
                console.warn(`⚠️ Error fetching stock for product ${productId}:`, stockError);
              }

              freeProducts.push({
                id: product.id,
                name: product.name,
                image_128: product.image_128,
                quantity: line.totalFreeQty,
                categ_id: product.categ_id,
                tracking: product.tracking,
                has_lot: product.tracking === 'lot' || product.tracking === 'serial',
                qty_available: physicalQty,
              });
            }
          }

          if (freeProducts.length > 0) {
            updatedRuleGroups.push({
              ruleId: line.id,
              ruleDescription: line.name,
              freeQty: line.totalFreeQty,
              products: freeProducts,
            });
          }
        }

        React.startTransition(() => {
          setRuleGroups(updatedRuleGroups);
        });

        setLoading(false);
        return;
      }

      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        React.startTransition(() => {
          setRuleGroups([]);
          setSelectedItems({});
        });
        setLoading(false);
        return;
      }

      const rulePayload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'pos.free.issue.line',
          method: 'search_read',
          args: [],
          kwargs: {
            fields: ['id', 'name', 'product_ids', 'qualify_product_ids', 'quantity', 'free_quantity'],
            domain: [['pos_free_issue_id', '=', selectedListId]],
          },
        },
        id: Date.now(),
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      try {
        const ruleResponse = await fetch(`${serverAddress}/web/dataset/call_kw/pos.free.issue.line/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(rulePayload),
          credentials: 'include',
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        const ruleData = await ruleResponse.json();

        const orderLineProductMap = new Map<number, number>();
        // Use the snapshot captured at modal-open time
        const orderLinesSnapshot = orderLinesSnapshotRef.current;

        for (const ol of orderLinesSnapshot) {
          if (!ol.isFreeItem) {
            const isRefundLine =
              (ol.quantity && ol.quantity < 0) ||
              !!(ol as any).refundReason ||
              ((ol as any).name && ((ol as any).name.includes('[REFUND]') || (ol as any).name.startsWith('REFUND')));
            if (!isRefundLine && ol.quantity > 0) {
              const productId = Number(ol.productId);
              orderLineProductMap.set(productId, (orderLineProductMap.get(productId) || 0) + ol.quantity);
            }
          }
        }

        const qualifyingRules: any[] = [];
        for (const line of (ruleData.result || [])) {
          if (!Array.isArray(line.product_ids) || line.product_ids.length === 0) continue;

          const purchasingProductIds = line.product_ids.map(Number);
          let totalQty = 0;
          let hasMatchingProduct = false;

          for (const productId of purchasingProductIds) {
            const qty = orderLineProductMap.get(productId) || 0;
            totalQty += qty;
            if (qty > 0) hasMatchingProduct = true;
          }

          if (totalQty === 0 || !hasMatchingProduct) continue;

          const timesSatisfied = Math.floor(totalQty / (line.quantity || 1));
          if (timesSatisfied <= 0) continue;

          qualifyingRules.push({
            ...line,
            totalQty,
            timesSatisfied,
            totalFreeQty: timesSatisfied * (line.free_quantity || 0),
          });
        }

        if (qualifyingRules.length === 0) {
          React.startTransition(() => {
            setRuleGroups([]);
            setSelectedItems({});
          });
          setLoading(false);
          return;
        }

        const allFreeProductIds = new Set<number>();
        for (const line of qualifyingRules) {
          if (Array.isArray(line.qualify_product_ids)) {
            for (const id of line.qualify_product_ids) {
              allFreeProductIds.add(Number(id));
            }
          }
        }

        if (allFreeProductIds.size === 0) {
          React.startTransition(() => {
            setRuleGroups([]);
            setSelectedItems({});
          });
          setLoading(false);
          return;
        }

        const productPayload = {
          jsonrpc: '2.0',
          method: 'call',
          params: {
            model: 'product.product',
            method: 'search_read',
            args: [],
            kwargs: {
              fields: ['id', 'name', 'image_128', 'categ_id', 'tracking'],
              domain: [['id', 'in', Array.from(allFreeProductIds)]],
            },
          },
          id: Date.now(),
        };

        const productController = new AbortController();
        const productTimeoutId = setTimeout(() => productController.abort(), 8000);

        const productResponse = await fetch(`${serverAddress}/web/dataset/call_kw/product.product/search_read`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Cookie': `session_id=${session_id}`,
          },
          body: JSON.stringify(productPayload),
          credentials: 'include',
          signal: productController.signal,
        });

        clearTimeout(productTimeoutId);
        const productData = await productResponse.json();

        if (productData.result) {
          const productMap = new Map();
          for (const product of productData.result) {
            productMap.set(Number(product.id), product);
          }

          const updatedRuleGroups: FreeIssueRuleGroup[] = [];

          for (const line of qualifyingRules) {
            if (!Array.isArray(line.qualify_product_ids)) continue;

            const freeProducts = [];
            for (const productId of line.qualify_product_ids) {
              const product = productMap.get(Number(productId));
              if (product) {
                // 🔍 Fetch actual physical stock from products table
                let physicalQty = 0;
                try {
                  const productsRepo = database.collections.get('products');
                  const localProducts = await productsRepo
                    .query(Q.where('odoo_id', Number(productId)))
                    .fetch();
                  if (localProducts.length > 0) {
                    physicalQty = (localProducts[0] as any)._raw.qty_available || 0;

                    // ➖ Subtract items already in cart (normal + free) — use snapshot to be stable
                    const cartQty = (orderLinesSnapshotRef.current || [])
                      .filter(ol => Number(ol.productId) === Number(productId))
                      .reduce((sum, ol) => sum + ol.quantity, 0);

                    console.log(`🔍 Stock Subtraction for ${product.name} (ID: ${productId}): Physical: ${physicalQty}, Cart: ${cartQty}`);
                    physicalQty = Math.max(0, physicalQty - cartQty);
                  }
                } catch (stockError) {
                  console.warn(`⚠️ Error fetching stock for product ${productId}:`, stockError);
                }

                freeProducts.push({
                  id: product.id,
                  name: product.name,
                  image_128: product.image_128,
                  quantity: line.totalFreeQty,
                  categ_id: product.categ_id,
                  tracking: product.tracking,
                  qty_available: physicalQty,
                });
              }
            }

            if (freeProducts.length > 0) {
              updatedRuleGroups.push({
                ruleId: line.id,
                ruleDescription: line.name,
                freeQty: line.totalFreeQty,
                products: freeProducts,
              });
            }
          }

          React.startTransition(() => {
            setRuleGroups(updatedRuleGroups);
          });
        }
      } catch (fetchError: any) {
        clearTimeout(timeoutId);
        if (fetchError?.name === 'AbortError') {
          console.warn('⏱️ FreeIssue fetch timeout - continuing with empty state');
        } else {
          console.warn('⚠️ FreeIssue fetch error:', fetchError);
        }
        React.startTransition(() => {
          setRuleGroups([]);
          setSelectedItems({});
        });
      }
    } catch (error) {
      React.startTransition(() => {
        setRuleGroups([]);
      });
    } finally {
      setLoading(false);
      const endTime = performance.now();
      if (endTime - startTime > 100) {
        console.warn(`🐌 Slow fetchRules: ${(endTime - startTime).toFixed(2)}ms`);
      }
    }
    // Intentionally omit orderLines – we use orderLinesSnapshotRef to avoid
    // re-running (and resetting selections) on every parent re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedListId, visible]);
  useEffect(() => {
    fetchListsAndRules();
  }, [fetchListsAndRules]);

  useEffect(() => {
    if (visible && selectedListId) {
      fetchRules();
    }
  }, [selectedListId, visible, fetchRules]);
  const handleListChange = useCallback((itemValue: number) => {
    setSelectedListId(itemValue);
  }, []);

  const fetchLotsForProduct = useCallback(async (productId: number) => {
    try {
      const lotsCollection = database.collections.get('product_lots');
      const allLots = await lotsCollection.query().fetch();

      const productLots = allLots.filter((lot: any) => {
        const lotProductId = (lot._raw as any).product_id;
        const hasQuantity = ((lot._raw as any).quantity || 0) > 0;
        return lotProductId === productId && hasQuantity;
      });

      if (productLots.length > 0) {
        const formattedLots = productLots.map((lot: any) => {
          const lotId = (lot._raw as any).odoo_id || (lot._raw as any).id;
          const lotQty = (lot._raw as any).quantity || 0;

          // ➖ Subtract items already in cart with this specific lot — use snapshot to be stable
          const cartLotQty = (orderLinesSnapshotRef.current || [])
            .filter(ol => (ol as any).lot_id === lotId)
            .reduce((sum, ol) => sum + ol.quantity, 0);

          return {
            id: lotId,
            name: (lot._raw as any).name,
            quantity: Math.max(0, lotQty - cartLotQty),
            product_id: (lot._raw as any).product_id,
            expiration_date: (lot._raw as any).expiration_date || null,
          };
        });

        // Filter out lots that became 0 due to cart occupancy
        const remainingLots = formattedLots.filter(l => l.quantity > 0);

        if (remainingLots.length > 0) {
          setAvailableLots(remainingLots);
          setSelectedLot(remainingLots[0]);
          console.log('✅ Found lots for free item:', remainingLots);
        } else {
          Alert.alert('No Lots Available', 'No lots/serial numbers available for this product (all available stock is already in cart).');
          setAvailableLots([]);
          setSelectedLot(null);
        }
      } else {
        Alert.alert('No Lots Available', 'No lots/serial numbers available for this product.');
        setAvailableLots([]);
        setSelectedLot(null);
      }
    } catch (error) {
      console.error('Error fetching lots for free item:', error);
      setAvailableLots([]);
      setSelectedLot(null);
    }
  }, []);

  const handleItemSelect = useCallback(async (item: FreeIssueItem, groupId: number) => {
    const group = ruleGroups.find(g => g.ruleId === groupId);
    if (!group) {
      return;
    }

    const currentSelections = selectedItems[groupId] || {};
    const totalSelectedQty = Object.values(currentSelections).reduce((sum, qty) => sum + qty, 0);
    const availableQty = group.freeQty - totalSelectedQty;

    console.log(`🖱️ handleItemSelect: ${item.name} (ID: ${item.id}) - Rules Qty: ${item.qty_available}, Lot: ${item.tracking}`);

    if (item.tracking === 'lot' || item.tracking === 'serial') {
      if (availableQty > 0) {
        setSelectedFreeItem(item);
        await fetchLotsForProduct(item.id);
        setShowLotModal(true);
      } else {
        Alert.alert('No More Free Items', 'You have already selected the maximum number of free items for this promotion.');
      }
    } else {
      const currentQty = currentSelections[item.id] || 0;

      // 🔍 Fresh physical stock check to ensure cart subtraction is applied
      let physicalQty = item.qty_available ?? 0;

      if (currentQty > 0) {
        setSelectedProductForQuantity({
          item: { ...item, qty_available: physicalQty },
          groupId,
          maxQuantity: Math.min(availableQty + currentQty, physicalQty + currentQty),
        });
        setQuantityInput(currentQty.toString());
        setShowQuantityModal(true);
      } else if (availableQty > 0) {
        if (availableQty === 1 && physicalQty >= 1) {
          const newSelectedItems = { ...selectedItems };
          if (!newSelectedItems[groupId]) {
            newSelectedItems[groupId] = {};
          }
          newSelectedItems[groupId] = { ...newSelectedItems[groupId], [item.id]: 1 };
          setSelectedItems(newSelectedItems);
        } else {
          setSelectedProductForQuantity({
            item: { ...item, qty_available: physicalQty },
            groupId,
            maxQuantity: Math.min(availableQty, physicalQty),
          });
          setQuantityInput('1');
          setShowQuantityModal(true);
        }
      } else {
        Alert.alert('No More Free Items', 'You have already selected the maximum number of free items for this promotion.');
      }
    }
  }, [ruleGroups, selectedItems, fetchLotsForProduct]);

  const handleLotConfirm = useCallback(() => {
    if (!selectedFreeItem || !selectedLot) {
      return;
    }
    const parentGroup = ruleGroups.find(group =>
      group.products.some(p => p.id === selectedFreeItem.id)
    );

    if (parentGroup) {
      const currentSelections = selectedItems[parentGroup.ruleId] || {};
      const totalSelectedQty = Object.values(currentSelections).reduce((sum, qty) => sum + qty, 0);
      const availableQty = parentGroup.freeQty - totalSelectedQty;
      const currentItemQty = currentSelections[selectedFreeItem.id] || 0;
      const maxAvailableForThisItem = availableQty + currentItemQty;

      if (maxAvailableForThisItem > 0) {
        setShowLotModal(false);
        const newLotSelections = { ...lotSelections };
        newLotSelections[selectedFreeItem.id] = {
          lot_id: selectedLot.id,
          lot_name: selectedLot.name,
          lot_qty_available: selectedLot.quantity,
        };
        setLotSelections(newLotSelections);

        if (maxAvailableForThisItem === 1) {
          const newSelectedItems = { ...selectedItems };
          if (!newSelectedItems[parentGroup.ruleId]) {
            newSelectedItems[parentGroup.ruleId] = {};
          }
          newSelectedItems[parentGroup.ruleId] = {
            ...newSelectedItems[parentGroup.ruleId],
            [selectedFreeItem.id]: 1,
          };
          setSelectedItems(newSelectedItems);

          console.log('✅ Selected free item with lot (auto qty 1):', {
            product: selectedFreeItem.name,
            lot: selectedLot.name,
            quantity: 1,
          });
        } else {
          setSelectedProductForQuantity({
            item: selectedFreeItem,
            groupId: parentGroup.ruleId,
            maxQuantity: maxAvailableForThisItem,
          });
          setQuantityInput(currentItemQty > 0 ? currentItemQty.toString() : '1');
          setShowQuantityModal(true);
        }
      } else {
        Alert.alert('No More Free Items', 'You have already selected the maximum number of free items for this promotion.');
      }
    }

    setSelectedFreeItem(null);
    setSelectedLot(null);
    setAvailableLots([]);
  }, [selectedFreeItem, selectedLot, ruleGroups, selectedItems, lotSelections]);

  const selectedItemsList = useMemo(() => {
    const startTime = performance.now();

    const result = ruleGroups.flatMap(group => {
      const groupSelections = selectedItems[group.ruleId] || {};
      return Object.entries(groupSelections).flatMap(([productIdStr, quantity]) => {
        const productId = parseInt(productIdStr, 10);
        const item = group.products.find(p => p.id === productId);
        if (!item || quantity <= 0) {
          return [];
        }

        const lotInfo = lotSelections[item.id];

        return [{
          ...item,
          quantity: quantity,
          lot_id: lotInfo?.lot_id || null,
          lot_name: lotInfo?.lot_name || null,
          lot_qty_available: lotInfo?.lot_qty_available || null,
          pack_lot_ids: lotInfo ? [{
            lot_id: lotInfo.lot_id,
            lot_name: lotInfo.lot_name,
            quantity: quantity,
          }] : [],
          ruleId: group.ruleId,
          ruleDescription: group.ruleDescription,
        }];
      });
    });

    const endTime = performance.now();
    if (endTime - startTime > 16) {
      console.warn(`🐌 Slow selectedItemsList computation: ${(endTime - startTime).toFixed(2)}ms`);
    }

    return result;
  }, [ruleGroups, selectedItems, lotSelections]);
  const applyButtonState = useMemo(() => {
    const isDisabled = selectedItemsList.length === 0 || isApplying;
    const buttonText = isApplying
      ? 'Applying...'
      : selectedItemsList.length > 0
        ? `Apply ${selectedItemsList.length} Selected Items`
        : 'Apply Selected Items';

    return { isDisabled, buttonText };
  }, [selectedItemsList.length, isApplying]);
  const handleApply = useCallback(() => {
    const startTime = performance.now();

    console.log('🎯 APPLY BUTTON PRESSED! Debugging info:', {
      selectedItemsListLength: selectedItemsList.length,
      isApplying: isApplying,
      selectedItems: selectedItems,
      lotSelections: lotSelections,
      ruleGroupsLength: ruleGroups.length,
    });

    if (selectedItemsList.length === 0) {
      console.log('❌ Apply failed: No items selected');
      Alert.alert('Error', 'Please select at least one free item');
      return;
    }

    setIsApplying(true);
    console.log('✅ Setting isApplying to true');

    console.log('🎁 Applying free items with replacement logic:', selectedItemsList.map(item => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      lot_id: item.lot_id,
      lot_name: item.lot_name,
      pack_lot_ids: item.pack_lot_ids,
      ruleId: item.ruleId,
    })));

    try {
      console.log('📞 Calling onApplyFreeItems with', selectedItemsList.length, 'items');
      onApplyFreeItems(selectedItemsList, true);
      console.log('✅ onApplyFreeItems call completed');

      AsyncStorage.removeItem('freeItemSelection');
      console.log('🧹 Cleared AsyncStorage');
      React.startTransition(() => {
        setIsApplying(false);
        console.log('🔄 Setting isApplying to false');
        onClose();
        console.log('🚪 Calling onClose');
      });

      const endTime = performance.now();
      console.log(`⚡ Apply free items completed in ${(endTime - startTime).toFixed(2)}ms`);
    } catch (error) {
      console.error('💥 ERROR in handleApply:', error);
      setIsApplying(false);
      Alert.alert('Error', 'Failed to apply free items. Please try again.');
    }
  }, [selectedItemsList, onApplyFreeItems, onClose, isApplying, selectedItems, lotSelections, ruleGroups]);

  const handleClose = useCallback(() => {
    if (hasSelectedItems) {
    } else {
      AsyncStorage.removeItem('freeItemSelection');
    }
    onClose();
  }, [hasSelectedItems, onClose]);

  const handleQuantityConfirm = useCallback(() => {
    if (!selectedProductForQuantity) {
      return;
    }

    const quantity = parseInt(quantityInput, 10);
    if (isNaN(quantity) || quantity <= 0 || quantity > selectedProductForQuantity.maxQuantity) {
      Alert.alert('Invalid Quantity', `Please enter a quantity between 1 and ${selectedProductForQuantity.maxQuantity}`);
      return;
    }

    const { item, groupId } = selectedProductForQuantity;

    // 🔍 Physical stock validation
    const lotInfo = lotSelections[item.id];
    if (lotInfo) {
      if (quantity > lotInfo.lot_qty_available) {
        Alert.alert(
          'Insufficient Stock',
          `Cannot select ${quantity} units. Only ${lotInfo.lot_qty_available} units are available in lot "${lotInfo.lot_name}".`
        );
        return;
      }
    } else if (item.qty_available !== undefined && quantity > item.qty_available) {
      Alert.alert(
        'Insufficient Stock',
        `Cannot select ${quantity} units. Only ${item.qty_available} units are available in stock.`
      );
      return;
    }

    const newSelectedItems = { ...selectedItems };
    if (!newSelectedItems[groupId]) {
      newSelectedItems[groupId] = {};
    }

    if (quantity === 0) {
      delete newSelectedItems[groupId][item.id];
      if (Object.keys(newSelectedItems[groupId]).length === 0) {
        delete newSelectedItems[groupId];
      }
      const newLotSelections = { ...lotSelections };
      delete newLotSelections[item.id];
      setLotSelections(newLotSelections);
    } else {
      newSelectedItems[groupId] = { ...newSelectedItems[groupId], [item.id]: quantity };
    }

    setSelectedItems(newSelectedItems);
    console.log('✅ Confirmed quantity selection:', {
      product: item.name,
      quantity: quantity,
      lot: lotInfo ? lotInfo.lot_name : 'No lot tracking',
    });

    setShowQuantityModal(false);
    setSelectedProductForQuantity(null);
    setQuantityInput('1');
  }, [selectedProductForQuantity, quantityInput, selectedItems, lotSelections]);

  return (
    <>
      <Modal
        visible={visible}
        transparent={true}
        animationType="slide"
        onRequestClose={handleClose}
        supportedOrientations={['portrait', 'landscape']}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.header}>
              <TouchableOpacity onPress={handleClose} style={styles.backButton}>
                <ArrowLeftIcon width={24} height={24} color="#000" />
              </TouchableOpacity>
              <View style={styles.titleContainer}>
                <GiftIcon width={24} height={24} color="#875A7B" />
                <Text style={styles.title}>Free Items Available</Text>
              </View>
            </View>

            {!selectedCustomer ? (
              <View style={styles.noItemsContainer}>
                <Text style={styles.noItemsText}>
                  Please select a customer first to view available free items.
                </Text>
              </View>
            ) : loading ? (
              <ActivityIndicator size="large" color="#875A7B" style={styles.loader} />
            ) : freeIssueLists.length === 0 ? (
              <View style={styles.noItemsContainer}>
                <GiftIcon width={40} height={40} color="#D0C6CC" />
                <Text style={styles.noItemsText}>
                  No free issues available for this customer.
                </Text>
                {selectedCustomer?.allowed_assortment_id ? (
                  <Text style={[styles.noItemsText, { fontSize: 12, marginTop: 4, color: '#9CA3AF' }]}>
                    Allowed Assortment: {
                      Array.isArray(selectedCustomer.allowed_assortment_id)
                        ? selectedCustomer.allowed_assortment_id[1]
                        : `ID ${selectedCustomer.allowed_assortment_id}`
                    }
                  </Text>
                ) : null}
              </View>
            ) : (
              <>
                {/* Only show picker if customer has multiple lists (no assortment assigned) */}
                {freeIssueLists.length > 1 ? (
                  <View style={styles.pickerContainer}>
                    <View style={styles.labelContainer}>
                      <GridIcon width={20} height={20} color="#6B7280" />
                      <Text style={styles.label}>Select Free Issue List:</Text>
                    </View>
                    <View style={styles.pickerWrapper}>
                      <Picker
                        selectedValue={selectedListId ?? undefined}
                        onValueChange={handleListChange}
                        style={styles.picker}
                      >
                        {freeIssueLists.map(list => (
                          <Picker.Item
                            key={list.id}
                            label={list.name}
                            value={list.id}
                          />
                        ))}
                      </Picker>
                    </View>
                  </View>
                ) : (
                  /* Single assortment assigned - show as label, no picker needed */
                  <View style={styles.pickerContainer}>
                    <View style={styles.labelContainer}>
                      <GiftIcon width={20} height={20} color="#875A7B" />
                      <Text style={[styles.label, { color: '#875A7B', fontWeight: '600' }]}>
                        {freeIssueLists[0]?.name}
                      </Text>
                    </View>
                  </View>
                )}

                <ScrollView style={styles.itemsContainer}>
                  {availableRuleGroups.map(group => (
                    <View key={group.ruleId} style={styles.categorySection}>
                      <View style={styles.categoryTitleContainer}>
                        <TagIcon width={20} height={20} color="#875A7B" />
                        <Text style={styles.categoryTitle}>{group.ruleDescription}</Text>
                      </View>
                      <View style={styles.itemsGrid}>
                        {group.products.map(item => {
                          const groupSelections = selectedItems[group.ruleId] || {};
                          const selectedQty = groupSelections[item.id] || 0;
                          const isSelected = selectedQty > 0;
                          const totalSelectedInModal = Object.values(groupSelections).reduce((sum, qty) => sum + qty, 0);
                          const freeItemsFromThisRule = orderLines.filter(ol => {
                            if (!ol.isFreeItem && !ol.isPromoFreeIssue) {
                              return false;
                            }
                            const isRefundFreeItem =
                              ol.isRefundFreeItem ||
                              (ol.name && ol.name.includes('[FREE-REFUND]')) ||
                              !ol.ruleId;
                            if (isRefundFreeItem) {
                              return false;
                            }
                            const productIds = group.products.map(p => p.id);
                            return productIds.includes(ol.productId);
                          });
                          const totalUsedInOrder = freeItemsFromThisRule.reduce((sum, ol) => sum + ol.quantity, 0);

                          const remainingFreeQty = group.freeQty - totalUsedInOrder - totalSelectedInModal;

                          return (
                            <TouchableOpacity
                              key={item.id}
                              style={[
                                styles.itemCard,
                                isSelected && styles.selectedItemCard,
                              ]}
                              onPress={() => handleItemSelect(item, group.ruleId)}
                            >
                              {item.image_128 ? (
                                <Image
                                  source={{ uri: `data:image/png;base64,${item.image_128}` }}
                                  style={styles.itemImage}
                                />
                              ) : (
                                <View style={styles.placeholderImage}>
                                  <PackageIcon width={40} height={40} color="#D0C6CC" />
                                </View>
                              )}
                              <Text style={styles.itemName} numberOfLines={2}>
                                {item.name}
                              </Text>
                              <Text style={styles.freeQty}>
                                {selectedQty > 0 ? `Selected: ${selectedQty}` : `Available: ${remainingFreeQty + selectedQty}`}
                              </Text>
                              {item.tracking === 'lot' && (
                                <Text style={styles.lotRequiredText}>
                                  {selectedQty > 0 ? 'Lot & Qty Selected' : 'Lot Required'}
                                </Text>
                              )}
                              {isSelected && lotSelections[item.id] && (
                                <Text style={styles.selectedLotInfo}>
                                  Lot: {lotSelections[item.id].lot_name}
                                </Text>
                              )}
                              {isSelected && (
                                <View style={styles.selectedOverlay}>
                                  <CheckCircleIcon width={24} height={24} color="#fff" />
                                </View>
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))}

                  {selectedItemsList.length > 0 && (
                    <View style={styles.selectedItemsSection}>
                      <View style={styles.selectedItemsHeader}>
                        <GiftIcon width={20} height={20} color="#875A7B" />
                        <Text style={styles.selectedItemsTitle}>
                          Selected Free Items ({selectedItemsList.length})
                        </Text>
                      </View>
                      {selectedItemsList.map((item, index) => (
                        <View key={`${item.ruleId}-${item.id}-${index}`} style={styles.selectedItemRow}>
                          <View style={styles.selectedItemInfo}>
                            <Text style={styles.selectedItemName}>{item.name}</Text>
                            <Text style={styles.selectedItemDetails}>
                              Quantity: {item.quantity}
                              {item.lot_name && ` • Lot: ${item.lot_name}`}
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={styles.removeSelectedButton}
                            onPress={() => {
                              const newSelectedItems = { ...selectedItems };
                              delete newSelectedItems[item.ruleId!][item.id];
                              if (Object.keys(newSelectedItems[item.ruleId!]).length === 0) {
                                delete newSelectedItems[item.ruleId!];
                              }
                              setSelectedItems(newSelectedItems);
                              const newLotSelections = { ...lotSelections };
                              delete newLotSelections[item.id];
                              setLotSelections(newLotSelections);
                            }}
                          >
                            <CloseIcon width={16} height={16} color="#C0394A" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </ScrollView>

                <View style={styles.footer}>
                  <TouchableOpacity
                    style={[
                      styles.applyButton,
                      applyButtonState.isDisabled && styles.disabledButton,
                    ]}
                    onPress={() => {
                      console.log('🎯 APPLY BUTTON TOUCHED! Button state:', {
                        isDisabled: applyButtonState.isDisabled,
                        buttonText: applyButtonState.buttonText,
                        selectedItemsCount: selectedItemsList.length,
                      });
                      handleApply();
                    }}
                    disabled={applyButtonState.isDisabled}
                    activeOpacity={0.7}
                  >
                    <CheckIcon width={20} height={20} color="#fff" />
                    <Text style={styles.applyButtonText}>
                      {applyButtonState.buttonText}
                    </Text>
                  </TouchableOpacity>
                </View>

                {!loading && availableRuleGroups.length === 0 && freeIssueLists.length === 0 && (
                  <View style={styles.noItemsContainer}>
                    <Text style={styles.noItemsText}>
                      No free item promotions available at this time.
                    </Text>
                  </View>
                )}
                {!loading && availableRuleGroups.length === 0 && freeIssueLists.length > 0 && (
                  <View style={styles.noItemsContainer}>
                    <Text style={styles.noItemsText}>
                      {ruleGroups.length > 0
                        ? 'No more free items available - all free quantity has been used.'
                        : 'No free items available for your current order.'
                      }
                    </Text>
                  </View>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>

      <LotSelectionModal
        visible={showLotModal}
        onClose={() => {
          setShowLotModal(false);
          setSelectedFreeItem(null);
          setSelectedLot(null);
          setAvailableLots([]);
        }}
        product={selectedFreeItem}
        availableLots={availableLots}
        selectedLot={selectedLot}
        onLotSelect={setSelectedLot}
        onConfirm={handleLotConfirm}
      />

      <QuantitySelectionModal
        visible={showQuantityModal}
        onClose={() => {
          setShowQuantityModal(false);
          setSelectedProductForQuantity(null);
          setQuantityInput('1');
        }}
        product={selectedProductForQuantity?.item ?? null}
        maxQuantity={selectedProductForQuantity?.maxQuantity ?? 0}
        availableStock={
          selectedProductForQuantity?.item
            ? (() => {
              const item = selectedProductForQuantity.item;
              const lotInfo = lotSelections[item.id];
              const rawStock = lotInfo?.lot_qty_available ?? item.qty_available ?? 0;

              // Note: item.qty_available was already subtracted in fetchRules,
              // but if we want to be doubly sure or if we didn't subtract there:
              return rawStock;
            })()
            : undefined
        }
        currentQuantity={quantityInput}
        onQuantityChange={setQuantityInput}
        onConfirm={handleQuantityConfirm}
      />
    </>
  );
};

const QuantitySelectionModal = React.memo(({
  visible,
  onClose,
  product,
  maxQuantity,
  availableStock,
  currentQuantity,
  onQuantityChange,
  onConfirm,
}: {
  visible: boolean;
  onClose: () => void;
  product: FreeIssueItem | null;
  maxQuantity: number;
  availableStock?: number | null;
  currentQuantity: string;
  onQuantityChange: (quantity: string) => void;
  onConfirm: () => void;
}) => {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.lotModalOverlay}>
        <View style={styles.lotModalContent}>
          <View style={styles.lotModalHeader}>
            <Text style={styles.lotModalTitle}>Select Quantity</Text>
            <TouchableOpacity onPress={onClose} style={styles.lotCloseButton}>
              <CloseIcon width={24} height={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <Text style={styles.productNameInLotModal}>
            {product?.name}
          </Text>

          <View style={styles.lotSelectionContainer}>
            <View style={styles.quantityInfoRow}>
              <Text style={styles.lotSerialLabel}>
                Qty (Promo Max: {maxQuantity}):
              </Text>
              {availableStock !== undefined && availableStock !== null && (
                <Text style={styles.stockLabel}>
                  Available: {availableStock}
                </Text>
              )}
            </View>
            <TextInput
              style={styles.quantityInput}
              value={currentQuantity}
              onChangeText={(text) => onQuantityChange(text.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              placeholder={`Enter quantity (1-${maxQuantity})`}
              maxLength={3}
            />
          </View>

          <View style={styles.lotModalButtonRow}>
            <TouchableOpacity
              style={styles.lotCancelButton}
              onPress={onClose}
            >
              <Text style={styles.lotCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.lotConfirmButton,
                (!currentQuantity || parseInt(currentQuantity, 10) <= 0) && { opacity: 0.5 },
              ]}
              onPress={onConfirm}
              disabled={!currentQuantity || parseInt(currentQuantity, 10) <= 0}
            >
              <Text style={styles.lotConfirmButtonText}>Confirm</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
});

QuantitySelectionModal.displayName = 'QuantitySelectionModal';

const LotSelectionModal = React.memo(({
  visible,
  onClose,
  product,
  availableLots,
  selectedLot,
  onLotSelect,
  onConfirm,
}: {
  visible: boolean;
  onClose: () => void;
  product: FreeIssueItem | null;
  availableLots: LotInfo[];
  selectedLot: LotInfo | null;
  onLotSelect: (lot: LotInfo) => void;
  onConfirm: () => void;
}) => {
  const [showLotDropdown, setShowLotDropdown] = useState(false);

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.lotModalOverlay}>
        <View style={styles.lotModalContent}>
          <View style={styles.lotModalHeader}>
            <Text style={styles.lotModalTitle}>Select Lot/Serial</Text>
            <TouchableOpacity onPress={onClose} style={styles.lotCloseButton}>
              <CloseIcon width={24} height={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <Text style={styles.productNameInLotModal}>
            {product?.name}
          </Text>

          {availableLots.length > 0 ? (
            <View style={styles.lotSelectionContainer}>
              <Text style={styles.lotSerialLabel}>Lot/Serial Number:</Text>
              <TouchableOpacity
                style={styles.dropdownButton}
                onPress={() => setShowLotDropdown(!showLotDropdown)}
              >
                <Text style={styles.dropdownButtonText}>
                  {selectedLot ? `${selectedLot.name} (Qty: ${selectedLot.quantity})` : 'Select Lot/Serial'}
                </Text>
                <Icon
                  name={showLotDropdown ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                  size={24}
                  color="#6B7280"
                />
              </TouchableOpacity>

              {showLotDropdown && (
                <View style={styles.dropdownContent}>
                  <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled={true}>
                    {availableLots.map((lot, index) => (
                      <TouchableOpacity
                        key={lot.id}
                        style={[
                          styles.dropdownItem,
                          selectedLot?.id === lot.id && styles.selectedDropdownItem,
                          index === availableLots.length - 1 && { borderBottomWidth: 0 },
                        ]}
                        onPress={() => {
                          onLotSelect(lot);
                          setShowLotDropdown(false);
                        }}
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
                          <CheckIcon width={20} height={20} color="#875A7B" />
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}
            </View>
          ) : (
            <Text style={styles.noLotsText}>No lots available for this product</Text>
          )}

          <View style={styles.lotModalButtonRow}>
            <TouchableOpacity
              style={styles.lotCancelButton}
              onPress={onClose}
            >
              <Text style={styles.lotCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.lotConfirmButton,
                !selectedLot && { opacity: 0.5 },
              ]}
              onPress={onConfirm}
              disabled={!selectedLot}
            >
              <Text style={styles.lotConfirmButtonText}>Confirm</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
});

LotSelectionModal.displayName = 'LotSelectionModal';

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
  },
  modalContent: {
    flex: 1,
    backgroundColor: '#fff',
    marginTop: 50,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  backButton: {
    padding: 8,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    marginLeft: 8,
    color: '#2F2F2F',
  },
  pickerContainer: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    fontSize: 16,
    fontWeight: '500',
    marginLeft: 8,
    color: '#2F2F2F',
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    backgroundColor: '#714B67',
  },
  picker: {
    height: 50,
  },
  itemsContainer: {
    flex: 1,
    padding: 16,
  },
  categorySection: {
    marginBottom: 20,
  },
  categoryTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 12,
  },
  categoryTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#875A7B',
    marginLeft: 8,
  },
  itemsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
  },
  itemCard: {
    width: '30%',
    marginHorizontal: '1.5%',
    marginBottom: 12,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    position: 'relative',
  },
  selectedItemCard: {
    borderColor: '#875A7B',
    backgroundColor: '#f8f4f8',
  },
  itemImage: {
    width: 80,
    height: 80,
    borderRadius: 16,
    marginBottom: 8,
  },
  placeholderImage: {
    width: 80,
    height: 80,
    borderRadius: 16,
    backgroundColor: '#FAF9FB',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  itemName: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 4,
  },
  freeQty: {
    fontSize: 12,
    color: '#875A7B',
    fontWeight: '500',
  },
  selectedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(135, 90, 123, 0.3)',
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  footer: {
    padding: 16,
    backgroundColor: 'rgba(135, 90, 123, 0.8)',
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
  },
  applyButton: {
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#875A7B',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
  },
  applyButtonText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '500',
    marginLeft: 8,
  },
  disabledButton: {
    backgroundColor: '#D0C6CC',
    elevation: 0,
    shadowOpacity: 0,
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
  },
  lotModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(32, 18, 28, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lotModalContent: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    width: '90%',
    maxHeight: '70%',
  },
  lotModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  lotModalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
  },
  lotCloseButton: {
    padding: 4,
  },
  productNameInLotModal: {
    fontSize: 16,
    color: '#6B7280',
    marginBottom: 16,
    textAlign: 'center',
  },
  lotSelectionContainer: {
    marginBottom: 16,
  },
  lotSerialLabel: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 8,
    color: '#2F2F2F',
  },
  dropdownButton: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dropdownButtonText: {
    fontSize: 16,
    color: '#2F2F2F',
    flex: 1,
  },
  dropdownContent: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 16,
    maxHeight: 200,
  },
  dropdownItem: {
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E3DCE1',
  },
  selectedDropdownItem: {
    backgroundColor: '#f8f4ff',
    borderColor: '#875A7B',
  },
  lotItemContent: {
    flex: 1,
  },
  lotName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 2,
  },
  lotQuantity: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 1,
  },
  lotExpiry: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  selectedLotText: {
    color: '#875A7B',
  },
  noLotsText: {
    textAlign: 'center',
    color: '#6B7280',
    fontStyle: 'italic',
    marginVertical: 20,
  },
  lotModalButtonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  lotCancelButton: {
    flex: 1,
    backgroundColor: '#6c757d',
    padding: 12,
    borderRadius: 14,
    marginRight: 8,
  },
  lotCancelButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: 'bold',
  },
  lotConfirmButton: {
    flex: 1,
    backgroundColor: '#875A7B',
    padding: 12,
    borderRadius: 14,
    marginLeft: 8,
  },
  lotConfirmButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: 'bold',
  },
  lotRequiredText: {
    fontSize: 11,
    color: '#875A7B',
    fontStyle: 'italic',
    marginTop: 2,
  },
  selectedLotInfo: {
    fontSize: 11,
    color: '#875A7B',
    fontWeight: '500',
    marginTop: 2,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#E3DCE1',
    borderRadius: 14,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
    textAlign: 'center',
  },
  noItemsContainer: {
    alignItems: 'center',
    marginTop: 32,
  },
  noItemsText: {
    color: '#6B7280',
    fontSize: 16,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  selectedItemsSection: {
    padding: 10,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
    maxHeight: 250,
  },
  quantityInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  stockLabel: {
    fontSize: 12,
    color: '#10B981',
    fontWeight: 'bold',
  },
  selectedItemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  selectedItemsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#875A7B',
    marginLeft: 8,
  },
  selectedItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    padding: 10,
    borderRadius: 18,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E3DCE1',
  },
  selectedItemInfo: {
    flex: 1,
  },
  selectedItemName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#2F2F2F',
    marginBottom: 2,
  },
  selectedItemDetails: {
    fontSize: 12,
    color: '#6B7280',
  },
  removeSelectedButton: {
    padding: 4,
    borderRadius: 16,
    backgroundColor: '#FAF9FB',
  },

});

export default React.memo(FreeIssueModal);

React.memo(FreeIssueModal).displayName = 'FreeIssueModal';




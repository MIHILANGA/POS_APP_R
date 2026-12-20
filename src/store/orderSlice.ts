import { createSlice, PayloadAction, createSelector } from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RootState } from './store';

export interface OrderItem {
  id: number;
  name: string;
  quantity: number;
  lst_price: number;
  total: number;
  display_name?: string;
  standard_price?: number;
  categ_id?: [number, string];
  pos_categ_ids?: number[];
  taxes_id?: number[];
  barcode?: string;
  default_code?: string;
  to_weight?: boolean;
  uom_id?: [number, string];
  description_sale?: string;
  description?: string;
  product_tmpl_id?: [number, string];
  tracking?: string;
  write_date?: string;
  available_in_pos?: boolean;
  image_128?: string;
  isFreeItem?: boolean;
  isPromoFreeIssue?: boolean;
  isRefundFreeItem?: boolean;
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

  refundReason?: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage';
  refundType?: 'cash' | 'item' | null;
  refundGroupId?: string;
  has_lot?: boolean;
  hasCustomerPricing?: boolean;
}

interface CustomerDiscount {
  customerId: number;
  discountPercentage: number;
  discountAmount: number;
  appliedRuleId: number | null;
}

interface OrderState {
  currentItems: OrderItem[];
  sessionId: string | null;
  register: any | null;
  customerDiscount: CustomerDiscount | null;
  totalBeforeDiscount: number;
  totalAfterDiscount: number;
  appOrderId: string | null;
  posReference: string | null;
}

const initialState: OrderState = {
  currentItems: [],
  sessionId: null,
  register: null,
  customerDiscount: null,
  totalBeforeDiscount: 0,
  totalAfterDiscount: 0,
  appOrderId: null,
  posReference: null,
};

export const selectCurrentItems = (state: RootState) =>
  state.order.currentItems || [];

export const selectSessionInfo = createSelector(
  [
    (state: RootState) => state.order.sessionId,
    (state: RootState) => state.order.register,
  ],
  (sessionId, register) => ({
    sessionId,
    register,
  }),
);

export const selectCurrentItemsForSync = createSelector(
  [selectCurrentItems],
  items =>
    items.map(item => ({
      ...item,
      pack_lot_ids: item.pack_lot_ids || [],
      has_lot: !!(item.lot_id || item.lot_name),
    })),
);

export const selectCustomerDiscount = (state: RootState) =>
  state.order.customerDiscount;

export const selectOrderTotals = createSelector(
  [
    selectCurrentItems,
    (state: RootState) => state.order.customerDiscount,
  ],
  (items, customerDiscount) => {
    const subtotal = items.reduce((sum, item) => sum + item.total, 0);
    const discountAmount = customerDiscount?.discountAmount || 0;
    const total = subtotal - discountAmount;

    return {
      subtotal,
      discountAmount,
      total,
      discountPercentage: customerDiscount?.discountPercentage || 0,
    };
  }
);

export const selectOrderMetadata = createSelector(
  [
    (state: RootState) => state.order.appOrderId,
    (state: RootState) => state.order.posReference,
  ],
  (appOrderId, posReference) => ({
    appOrderId,
    posReference,
  })
);

let saveCurrentOrderItemsTimer: ReturnType<typeof setTimeout> | null = null;

export const orderSlice = createSlice({
  name: 'order',
  initialState,
  reducers: {
    setCurrentItems: (state, action: PayloadAction<OrderItem[]>) => {

      state.currentItems = action.payload;
      const itemsToSave = action.payload.map(item => {
        const { image_128, ...itemWithoutImage } = item;
        return {
          ...itemWithoutImage,
          lot_id: item.lot_id || null,
          lot_name: item.lot_name || null,
          lot_qty_available: item.lot_qty_available || null,
          pack_lot_ids: item.pack_lot_ids || [],
        };
      });

      if (saveCurrentOrderItemsTimer) {
        clearTimeout(saveCurrentOrderItemsTimer);
      }
      saveCurrentOrderItemsTimer = setTimeout(() => {
        saveCurrentOrderItemsTimer = null;
        AsyncStorage.setItem('currentOrderItems', JSON.stringify(itemsToSave))
          .then(() => {
          })
          .catch(error => {
            console.error('❌ Failed to save to AsyncStorage:', error);
          });
      }, 0);
    },
    updateItemLotInfo: (
      state,
      action: PayloadAction<{
        itemId: number;
        lot_id: number | null;
        lot_name: string | null;
        lot_qty_available: number | null;
      }>,
    ) => {
      const { itemId, lot_id, lot_name, lot_qty_available } = action.payload;
      const itemIndex = state.currentItems.findIndex(
        item => item.id === itemId,
      );

      if (itemIndex !== -1) {
        state.currentItems[itemIndex] = {
          ...state.currentItems[itemIndex],
          lot_id,
          lot_name,
          lot_qty_available,
          pack_lot_ids: lot_id
            ? [
              {
                lot_id,
                lot_name: lot_name || '',
                quantity: state.currentItems[itemIndex].quantity,
              },
            ]
            : [],
        };

        const itemsToSave = state.currentItems.map(item => {
          const { image_128, ...rest } = item as any;
          return rest;
        });
        AsyncStorage.setItem(
          'currentOrderItems',
          JSON.stringify(itemsToSave),
        );
      }
    },
    setSessionInfo: (
      state,
      action: PayloadAction<{ sessionId: string; register: any }>,
    ) => {
      state.sessionId = action.payload.sessionId;
      state.register = action.payload.register;
      AsyncStorage.setItem(
        'currentSessionInfo',
        JSON.stringify(action.payload),
      );
    },
    setCustomerDiscount: (
      state,
      action: PayloadAction<CustomerDiscount | null>
    ) => {
      state.customerDiscount = action.payload;
      const subtotal = state.currentItems.reduce((sum, item) => sum + item.total, 0);
      state.totalBeforeDiscount = subtotal;
      state.totalAfterDiscount = subtotal - (action.payload?.discountAmount || 0);

      console.log('💰 Redux - Customer discount updated:', {
        discount: action.payload,
        totalBeforeDiscount: state.totalBeforeDiscount,
        totalAfterDiscount: state.totalAfterDiscount,
      });
    },
    clearCustomerDiscount: state => {
      state.customerDiscount = null;
      const subtotal = state.currentItems.reduce((sum, item) => sum + item.total, 0);
      state.totalBeforeDiscount = subtotal;
      state.totalAfterDiscount = subtotal;

      console.log('🧹 Redux - Customer discount cleared');
    },
    setOrderMetadata: (
      state,
      action: PayloadAction<{ appOrderId: string; posReference: string }>
    ) => {
      state.appOrderId = action.payload.appOrderId;
      state.posReference = action.payload.posReference;
    },
    clearOrder: state => {
      console.log('🧹 Redux - Clearing order state');
      if (saveCurrentOrderItemsTimer) {
        clearTimeout(saveCurrentOrderItemsTimer);
        saveCurrentOrderItemsTimer = null;
      }
      state.currentItems = [];
      state.sessionId = null;
      state.register = null;
      state.customerDiscount = null;
      state.totalBeforeDiscount = 0;
      state.totalAfterDiscount = 0;
      state.appOrderId = null;
      state.posReference = null;
      AsyncStorage.removeItem('currentOrderItems');
      AsyncStorage.removeItem('currentSessionInfo');
    },
  },
});

export const {
  setCurrentItems,
  updateItemLotInfo,
  setSessionInfo,
  setCustomerDiscount,
  clearCustomerDiscount,
  setOrderMetadata,
  clearOrder
} = orderSlice.actions;

export default orderSlice.reducer;

import {createSlice, PayloadAction, createSelector} from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {RootState} from './store';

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
  isFreeItem?: boolean; // Flag to track free items

  // Add lot/serial information for Odoo POS sync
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
  
  // � Refund tracking fields (Odoo POS compatible)
  refundReason?: 'expired' | 'factory_damage' | 'finished_good' | 'transport_damage' | null;
  refunded_orderline_id?: number | null;
  refunded_order_id?: number | null;
  
  // �💰 Line discount fields
  lineDiscountPercentage?: number;
  originalPrice?: number;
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
}

const initialState: OrderState = {
  currentItems: [],
  sessionId: null,
  register: null,
  customerDiscount: null,
  totalBeforeDiscount: 0,
  totalAfterDiscount: 0,
};

// Memoized Selectors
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

// New selector to get items with lot information for Odoo sync
export const selectCurrentItemsForSync = createSelector(
  [selectCurrentItems],
  items =>
    items.map(item => ({
      ...item,
      // Ensure lot information is properly formatted for Odoo
      pack_lot_ids: item.pack_lot_ids || [],
      has_lot: !!(item.lot_id || item.lot_name),
    })),
);

// Discount-related selectors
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

export const orderSlice = createSlice({
  name: 'order',
  initialState,
  reducers: {
    setCurrentItems: (state, action: PayloadAction<OrderItem[]>) => {
      console.log('🚀 Redux setCurrentItems called with:', action.payload.map(item => ({ 
        id: item.id, 
        name: item.name, 
        quantity: item.quantity, 
        lst_price: item.lst_price,
        total: item.total 
      })));
      
      state.currentItems = action.payload;

      // Non-blocking AsyncStorage save for better performance
      const itemsToSave = action.payload.map(item => ({
        ...item,
        // Explicitly preserve lot fields
        lot_id: item.lot_id || null,
        lot_name: item.lot_name || null,
        lot_qty_available: item.lot_qty_available || null,
        pack_lot_ids: item.pack_lot_ids || [],
      }));

      // Use setTimeout to make AsyncStorage non-blocking
      setTimeout(() => {
        AsyncStorage.setItem('currentOrderItems', JSON.stringify(itemsToSave))
          .then(() => {
            console.log(
              '💾 Saved to AsyncStorage with lot info:',
              itemsToSave.map(item => ({
                id: item.id,
                name: item.name,
                quantity: item.quantity,
                lot_id: item.lot_id,
                lot_name: item.lot_name,
                pack_lot_ids: item.pack_lot_ids?.length || 0,
              }))
            );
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
      const {itemId, lot_id, lot_name, lot_qty_available} = action.payload;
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

        // Save updated items to AsyncStorage
        AsyncStorage.setItem(
          'currentOrderItems',
          JSON.stringify(state.currentItems),
        );
      }
    },
    setSessionInfo: (
      state,
      action: PayloadAction<{sessionId: string; register: any}>,
    ) => {
      state.sessionId = action.payload.sessionId;
      state.register = action.payload.register;
      // Save to AsyncStorage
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
      
      // Recalculate totals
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
    clearOrder: state => {
      console.log('🧹 Redux - Clearing order state');
      state.currentItems = [];
      state.sessionId = null;
      state.register = null;
      state.customerDiscount = null;
      state.totalBeforeDiscount = 0;
      state.totalAfterDiscount = 0;
      // Clear from AsyncStorage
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
  clearOrder
} = orderSlice.actions;

export default orderSlice.reducer;

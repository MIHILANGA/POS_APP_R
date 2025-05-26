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
}

interface OrderState {
  currentItems: OrderItem[];
  sessionId: string | null;
  register: any | null;
}

const initialState: OrderState = {
  currentItems: [],
  sessionId: null,
  register: null,
};

// Memoized Selectors
export const selectCurrentItems = (state: RootState) => state.order.currentItems || [];

export const selectSessionInfo = createSelector(
  [(state: RootState) => state.order.sessionId, (state: RootState) => state.order.register],
  (sessionId, register) => ({
    sessionId,
    register
  })
);

export const orderSlice = createSlice({
  name: 'order',
  initialState,
  reducers: {
    setCurrentItems: (state, action: PayloadAction<OrderItem[]>) => {
      state.currentItems = action.payload;
      // Save to AsyncStorage
      AsyncStorage.setItem('currentOrderItems', JSON.stringify(action.payload));
    },
    setSessionInfo: (state, action: PayloadAction<{ sessionId: string; register: any }>) => {
      state.sessionId = action.payload.sessionId;
      state.register = action.payload.register;
      // Save to AsyncStorage
      AsyncStorage.setItem('currentSessionInfo', JSON.stringify(action.payload));
    },
    clearOrder: (state) => {
      state.currentItems = [];
      state.sessionId = null;
      state.register = null;
      // Clear from AsyncStorage
      AsyncStorage.removeItem('currentOrderItems');
      AsyncStorage.removeItem('currentSessionInfo');
    },
  },
});

export const { setCurrentItems, setSessionInfo, clearOrder } = orderSlice.actions;

export default orderSlice.reducer; 
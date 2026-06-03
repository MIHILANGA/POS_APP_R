import { createSlice, PayloadAction } from '@reduxjs/toolkit';

interface AuthState {
  username: string | null;
  isVerified: boolean;
  selectedConfigId: number | null;
}

const initialState: AuthState = {
  username: null,
  isVerified: false,
  selectedConfigId: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    login: (state: AuthState, action: PayloadAction<string>) => {
      state.username = action.payload;
    },
    logout: (state: AuthState) => {
      state.username = null;
      state.isVerified = false;
      state.selectedConfigId = null;
    },
    setVerified: (state: AuthState, action: PayloadAction<{ configId: number }>) => {
      state.isVerified = true;
      state.selectedConfigId = action.payload.configId;
    },
    clearVerified: (state: AuthState) => {
      state.isVerified = false;
      state.selectedConfigId = null;
    },
  },
});

export const { login, logout, setVerified, clearVerified } = authSlice.actions;
export default authSlice.reducer;

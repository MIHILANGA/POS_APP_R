import { OrderState } from '../utils/constants';

export interface POSOrder {
  id: number;
  name: string;
  date_order: string;
  amount_total: number;
  state: OrderState;
  partner_id?: [number, string] | false;
  user_id: [number, string];
  create_uid?: [number, string];
  session_id: [number, string];
  config_id: [number, string];
  amount_tax?: number;
  amount_paid?: number;
  amount_return?: number;
  pos_reference?: string;
  lines?: any[];
  day_outstanding?: number;
  account_move?: [number, string] | number | false;
  invoice_payment_state?: string | false;
  invoice_amount_residual?: number;
}

export interface POSStats {
  orderCount: number;
  totalSales: number;
}

export interface SessionInfo {
  serverAddress: string;
  session_id: string;
  config_id: number;
}

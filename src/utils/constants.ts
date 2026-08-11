export const STORAGE_KEYS = {
  ORDERS: '@pos_orders',
  LAST_SYNC: 'lastOrderSync',
  SERVER_ADDRESS: 'lastServerAddress',
  SESSION_ID: 'session_id',
  CONFIG_ID: 'config_id',
} as const;

export const ORDER_STATES = {
  DRAFT: 'draft',
  PAID: 'paid',
  DONE: 'done',
  INVOICED: 'invoiced',
} as const;

export type OrderState = typeof ORDER_STATES[keyof typeof ORDER_STATES];

export const API_ENDPOINTS = {
  SEARCH_ORDERS: '/web/dataset/call_kw/pos.order/search_read',
  SYNC_ORDERS: '/web/dataset/call_kw/pos.order/sync_from_ui',
} as const;

export const ORDER_FIELDS = [
  'id',
  'name',
  'date_order',
  'amount_total',
  'state',
  'partner_id',
  'user_id',
  'create_uid',
  'session_id',
  'config_id',
  'amount_tax',
  'amount_paid',
  'amount_return',
  'pos_reference',
  'app_order_id',
  'lines',
  'account_move',
  'invoice_payment_state',
  'invoice_amount_residual',
] as const;


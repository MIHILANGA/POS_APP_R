import { ORDER_FIELDS } from './constants';
import { POSOrder } from '../@types/pos';
import { retryRequest } from './requestRetry';

export const createSearchPayload = (config_id: number, startDate: string, endDate: string) => ({
  jsonrpc: '2.0',
  method: 'call',
  params: {
    model: 'pos.order',
    method: 'search_read',
    args: [],
    kwargs: {
      fields: ORDER_FIELDS,
      domain: [
        ['config_id', '=', config_id],
        ['state', 'in', ['paid', 'done', 'invoiced']],
        ['date_order', '>=', startDate],
        ['date_order', '<=', endDate],
      ],
      order: 'date_order desc',
    },
  },
  id: new Date().getTime(),
});

export const createSyncPayload = (orders: POSOrder[], session_id: number) => ({
  jsonrpc: '2.0',
  method: 'call',
  params: {
    model: 'pos.order',
    method: 'sync_from_ui',
    args: [orders],
    kwargs: {
      context: {
        session_id,
      },
    },
  },
  id: new Date().getTime(),
});

export const makeApiRequest = async (
  serverAddress: string,
  endpoint: string,
  payload: any,
  session_id: string,
) => {
  return await retryRequest(async () => {
    const response = await fetch(`${serverAddress}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `session_id=${session_id}`,
      },
      body: JSON.stringify(payload),
      credentials: 'include',
    });

    const responseText = await response.text();
    const data = responseText ? JSON.parse(responseText) : null;

    if (!response.ok) {
      const errorMessage =
        data?.error?.data?.message ||
        data?.error?.message ||
        `Request failed with status ${response.status}`;
      const error = new Error(errorMessage) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }

    if (data?.error) {
      console.error('API Error:', data.error);
      throw new Error(data.error.data?.message || 'API request failed');
    }

    return data?.result;
  }, {
    maxAttempts: 3,
    baseDelayMs: 750,
    maxDelayMs: 5000,
    timeoutMs: 30000,
    offlineWaitMs: 2500,
  });
};

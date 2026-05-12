import ConnectivityService, { RetryOptions } from '../services/ConnectivityService';

export type RequestRetryOptions = RetryOptions & {
  offlineWaitMs?: number;
};

export async function retryRequest<T>(operation: () => Promise<T>, options: RequestRetryOptions = {}): Promise<T> {
  const offlineWaitMs = options.offlineWaitMs ?? 2500;

  await ConnectivityService.ensureInitialized();

  if (!ConnectivityService.isOnline()) {
    await ConnectivityService.waitForConnection(offlineWaitMs);
  }

  return await ConnectivityService.retry(operation, options);
}

export function isNetworkRetryable(error: unknown): boolean {
  return ConnectivityService.isRetryableError(error);
}

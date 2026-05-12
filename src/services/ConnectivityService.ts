import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

export type ConnectivitySnapshot = {
  isConnected: boolean;
  isInternetReachable: boolean;
  isAvailable: boolean;
  lastUpdatedAt: number;
};

type ConnectivityListener = (snapshot: ConnectivitySnapshot) => void;

export type RetryOptions = {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  timeoutMs?: number;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
};

export class ConnectivityService {
  private static instance: ConnectivityService;
  private initializationPromise: Promise<void> | null = null;
  private snapshot: ConnectivitySnapshot = {
    isConnected: false,
    isInternetReachable: false,
    isAvailable: false,
    lastUpdatedAt: Date.now(),
  };
  private listeners = new Set<ConnectivityListener>();
  private unsubscribeNetInfo: (() => void) | null = null;

  private constructor() {}

  public static getInstance(): ConnectivityService {
    if (!ConnectivityService.instance) {
      ConnectivityService.instance = new ConnectivityService();
    }

    return ConnectivityService.instance;
  }

  async ensureInitialized(): Promise<void> {
    if (!this.initializationPromise) {
      this.initializationPromise = this.initialize();
    }

    await this.initializationPromise;
  }

  getSnapshot(): ConnectivitySnapshot {
    return this.snapshot;
  }

  isOnline(): boolean {
    return this.snapshot.isAvailable;
  }

  subscribe(listener: ConnectivityListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);

    return () => {
      this.listeners.delete(listener);
    };
  }

  async waitForConnection(timeoutMs = 5000): Promise<boolean> {
    await this.ensureInitialized();

    if (this.snapshot.isAvailable) {
      return true;
    }

    return await new Promise(resolve => {
      const timeoutId = setTimeout(() => {
        unsubscribe();
        resolve(this.snapshot.isAvailable);
      }, timeoutMs);

      const unsubscribe = this.subscribe(snapshot => {
        if (snapshot.isAvailable) {
          clearTimeout(timeoutId);
          unsubscribe();
          resolve(true);
        }
      });
    });
  }

  async retry<T>(operation: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
    const maxAttempts = options.maxAttempts ?? 3;
    const baseDelayMs = options.baseDelayMs ?? 750;
    const maxDelayMs = options.maxDelayMs ?? 5000;
    const jitterRatio = options.jitterRatio ?? 0.25;
    const timeoutMs = options.timeoutMs ?? 30000;
    const shouldRetry = options.shouldRetry ?? this.shouldRetryError.bind(this);

    let lastError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await this.ensureInitialized();

        if (!this.snapshot.isAvailable) {
          await this.waitForConnection(Math.min(timeoutMs, 2500));
        }

        return await this.withTimeout(operation, timeoutMs);
      } catch (error) {
        lastError = error;

        if (attempt >= maxAttempts || !shouldRetry(error, attempt)) {
          throw error;
        }

        const exponentialDelay = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
        const jitter = exponentialDelay * jitterRatio * Math.random();
        const delayMs = Math.round(exponentialDelay + jitter);

        options.onRetry?.(error, attempt, delayMs);
        await this.delay(delayMs);
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Request failed');
  }

  isRetryableError(error: unknown): boolean {
    return this.shouldRetryError(error);
  }

  private async initialize(): Promise<void> {
    try {
      const initialState = await NetInfo.fetch();
      this.updateSnapshot(initialState);

      this.unsubscribeNetInfo = NetInfo.addEventListener(state => {
        this.updateSnapshot(state);
      });
    } catch (error) {
      console.error('❌ Failed to initialize connectivity service:', error);
      this.snapshot = {
        isConnected: false,
        isInternetReachable: false,
        isAvailable: false,
        lastUpdatedAt: Date.now(),
      };
      this.notifyListeners();
    }
  }

  private updateSnapshot(state: NetInfoState): void {
    const isConnected = state.isConnected ?? false;
    const isInternetReachable = state.isInternetReachable ?? isConnected;
    const nextSnapshot: ConnectivitySnapshot = {
      isConnected,
      isInternetReachable,
      isAvailable: Boolean(isConnected && isInternetReachable),
      lastUpdatedAt: Date.now(),
    };

    const hasChanged =
      nextSnapshot.isConnected !== this.snapshot.isConnected ||
      nextSnapshot.isInternetReachable !== this.snapshot.isInternetReachable ||
      nextSnapshot.isAvailable !== this.snapshot.isAvailable;

    this.snapshot = nextSnapshot;

    if (hasChanged) {
      this.notifyListeners();
    }
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private shouldRetryError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }

    const errorObject = error as Error & { name?: string; status?: number };

    if (errorObject.name === 'AbortError') {
      return true;
    }

    if (typeof errorObject.status === 'number') {
      return errorObject.status >= 500 || errorObject.status === 408 || errorObject.status === 429;
    }

    const message = errorObject.message?.toLowerCase() ?? '';
    return (
      message.includes('network request failed') ||
      message.includes('failed to fetch') ||
      message.includes('timed out') ||
      message.includes('connection') ||
      message.includes('offline')
    );
  }

  private async withTimeout<T>(operation: () => Promise<T>, timeoutMs: number): Promise<T> {
    if (timeoutMs <= 0) {
      return await operation();
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutId = setTimeout(() => {
        const error = new Error(`Request timed out after ${timeoutMs}ms`) as Error & { name?: string };
        error.name = 'AbortError';
        reject(error);
      }, timeoutMs);
    });

    try {
      return await Promise.race([operation(), timeoutPromise]);
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }

  private async delay(ms: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, ms));
  }
}

export default ConnectivityService.getInstance();

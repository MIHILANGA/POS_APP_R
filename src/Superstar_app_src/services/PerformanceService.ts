// 🚀 Performance Optimization Service
// Provides caching, debouncing, and performance monitoring utilities

class PerformanceService {
  private static instance: PerformanceService;
  private cache: Map<string, { data: any; timestamp: number; ttl: number }> = new Map();
  private debounceTimers: Map<string, NodeJS.Timeout> = new Map();
  private performanceMetrics: Map<string, number[]> = new Map();

  private constructor() {}

  static getInstance(): PerformanceService {
    if (!PerformanceService.instance) {
      PerformanceService.instance = new PerformanceService();
    }
    return PerformanceService.instance;
  }

  // 🚀 CACHING: Simple cache with TTL
  setCache(key: string, data: any, ttlMs: number = 300000): void { // 5 minutes default
    this.cache.set(key, {
      data,
      timestamp: Date.now(),
      ttl: ttlMs,
    });
  }

  getCache(key: string): any | null {
    const item = this.cache.get(key);
    if (!item) return null;

    const now = Date.now();
    if (now - item.timestamp > item.ttl) {
      this.cache.delete(key);
      return null;
    }

    return item.data;
  }

  clearCache(pattern?: string): void {
    if (pattern) {
      for (const key of this.cache.keys()) {
        if (key.includes(pattern)) {
          this.cache.delete(key);
        }
      }
    } else {
      this.cache.clear();
    }
  }

  // 🚀 DEBOUNCING: Prevent excessive function calls
  debounce<T extends (...args: any[]) => any>(
    key: string,
    func: T,
    delayMs: number = 300
  ): (...args: Parameters<T>) => void {
    return (...args: Parameters<T>) => {
      // Clear existing timer
      const existingTimer = this.debounceTimers.get(key);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      // Set new timer
      const timer = setTimeout(() => {
        func(...args);
        this.debounceTimers.delete(key);
      }, delayMs);

      this.debounceTimers.set(key, timer);
    };
  }

  // 🚀 PERFORMANCE MONITORING: Track operation times
  async measurePerformance<T>(
    operationName: string,
    operation: () => Promise<T>
  ): Promise<T> {
    const startTime = Date.now();
    
    try {
      const result = await operation();
      const duration = Date.now() - startTime;
      
      // Store performance metric
      const metrics = this.performanceMetrics.get(operationName) || [];
      metrics.push(duration);
      
      // Keep only last 10 measurements
      if (metrics.length > 10) {
        metrics.shift();
      }
      
      this.performanceMetrics.set(operationName, metrics);
      
      console.log(`⚡ ${operationName} completed in ${duration}ms`);
      
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error(`❌ ${operationName} failed after ${duration}ms:`, error);
      throw error;
    }
  }

  // 🚀 PERFORMANCE ANALYTICS: Get performance statistics
  getPerformanceStats(operationName: string): {
    count: number;
    averageTime: number;
    lastTime: number;
    minTime: number;
    maxTime: number;
  } | null {
    const metrics = this.performanceMetrics.get(operationName);
    if (!metrics || metrics.length === 0) return null;

    const count = metrics.length;
    const averageTime = metrics.reduce((sum, time) => sum + time, 0) / count;
    const lastTime = metrics[metrics.length - 1];
    const minTime = Math.min(...metrics);
    const maxTime = Math.max(...metrics);

    return {
      count,
      averageTime: Math.round(averageTime),
      lastTime,
      minTime,
      maxTime,
    };
  }

  // 🚀 BATCH OPERATIONS: Batch multiple operations for better performance
  async batchOperations<T>(
    operations: (() => Promise<T>)[],
    batchSize: number = 3,
    delayBetweenBatches: number = 100
  ): Promise<T[]> {
    const results: T[] = [];
    
    for (let i = 0; i < operations.length; i += batchSize) {
      const batch = operations.slice(i, i + batchSize);
      
      console.log(`🔄 Processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(operations.length / batchSize)}`);
      
      const batchResults = await Promise.allSettled(
        batch.map(operation => operation())
      );
      
      // Process batch results
      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          console.error('❌ Batch operation failed:', result.reason);
          throw result.reason;
        }
      }
      
      // Add delay between batches if not the last batch
      if (i + batchSize < operations.length) {
        await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
      }
    }
    
    return results;
  }

  // 🚀 MEMORY OPTIMIZATION: Clear caches and timers
  cleanup(): void {
    // Clear all caches
    this.cache.clear();
    
    // Clear all debounce timers
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    
    // Clear old performance metrics
    this.performanceMetrics.clear();
    
    console.log('🧹 PerformanceService cleanup completed');
  }

  // 🚀 UTILITY: Check if operation should be cached
  async cachedOperation<T>(
    cacheKey: string,
    operation: () => Promise<T>,
    ttlMs: number = 300000
  ): Promise<T> {
    // Try to get from cache first
    const cached = this.getCache(cacheKey);
    if (cached !== null) {
      console.log(`💾 Cache hit for ${cacheKey}`);
      return cached;
    }

    // Execute operation and cache result
    console.log(`🔄 Cache miss for ${cacheKey}, executing operation...`);
    const result = await this.measurePerformance(cacheKey, operation);
    this.setCache(cacheKey, result, ttlMs);
    
    return result;
  }

  // 🚀 NETWORK OPTIMIZATION: Simple request queue
  private requestQueue: Map<string, Promise<any>> = new Map();

  async queuedRequest<T>(
    requestKey: string,
    requestOperation: () => Promise<T>
  ): Promise<T> {
    // If same request is already in progress, return that promise
    const existingRequest = this.requestQueue.get(requestKey);
    if (existingRequest) {
      console.log(`📡 Request already in progress for ${requestKey}`);
      return existingRequest;
    }

    // Create new request
    const requestPromise = requestOperation()
      .finally(() => {
        // Remove from queue when completed
        this.requestQueue.delete(requestKey);
      });

    this.requestQueue.set(requestKey, requestPromise);
    return requestPromise;
  }
}

export default PerformanceService;

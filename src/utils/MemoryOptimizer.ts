// 🚀 Memory Optimization Utilities
// Provides memory management and optimization tools

import AsyncStorage from '@react-native-async-storage/async-storage';
import { PerformanceConfig } from './PerformanceConfig';

class MemoryOptimizer {
  private static instance: MemoryOptimizer;
  private memoryPressureCallbacks: Set<() => void> = new Set();
  private imageCache: Map<string, { data: any; timestamp: number }> = new Map();
  private cleanupInterval: NodeJS.Timeout | null = null;

  private constructor() {
    this.startCleanupInterval();
    this.setupMemoryPressureHandling();
  }

  static getInstance(): MemoryOptimizer {
    if (!MemoryOptimizer.instance) {
      MemoryOptimizer.instance = new MemoryOptimizer();
    }
    return MemoryOptimizer.instance;
  }

  // 🚀 MEMORY PRESSURE: Handle low memory situations
  private setupMemoryPressureHandling(): void {
    // React Native doesn't have direct memory pressure events
    // But we can simulate based on performance metrics
    if (PerformanceConfig.memory.memoryWarningCleanup) {
      setInterval(() => {
        this.checkMemoryPressure();
      }, 30000); // Check every 30 seconds
    }
  }

  private checkMemoryPressure(): void {
    const cacheSize = this.imageCache.size;
    const maxCacheSize = PerformanceConfig.memory.maxImageCacheSize;

    if (cacheSize > maxCacheSize * 1.5) {
      console.log('⚠️ Memory pressure detected, cleaning caches...');
      this.handleMemoryPressure();
    }
  }

  private handleMemoryPressure(): void {
    // Clean image cache
    this.cleanImageCache();
    
    // Call registered callbacks
    this.memoryPressureCallbacks.forEach(callback => {
      try {
        callback();
      } catch (error) {
        console.error('❌ Error in memory pressure callback:', error);
      }
    });

    console.log('🧹 Memory pressure handling completed');
  }

  // 🚀 CACHE MANAGEMENT: Optimize image caching
  cacheImage(key: string, imageData: any): void {
    if (this.imageCache.size >= PerformanceConfig.memory.maxImageCacheSize) {
      // Remove oldest entries
      const entries = Array.from(this.imageCache.entries());
      entries.sort((a, b) => a[1].timestamp - b[1].timestamp);
      
      const toRemove = entries.slice(0, Math.floor(entries.length * 0.3));
      toRemove.forEach(([key]) => this.imageCache.delete(key));
    }

    this.imageCache.set(key, {
      data: imageData,
      timestamp: Date.now(),
    });
  }

  getCachedImage(key: string): any | null {
    const cached = this.imageCache.get(key);
    if (cached) {
      // Update timestamp for LRU
      cached.timestamp = Date.now();
      return cached.data;
    }
    return null;
  }

  private cleanImageCache(): void {
    const now = Date.now();
    const maxAge = 600000; // 10 minutes

    for (const [key, value] of this.imageCache.entries()) {
      if (now - value.timestamp > maxAge) {
        this.imageCache.delete(key);
      }
    }

    console.log(`🧹 Image cache cleaned, ${this.imageCache.size} images remaining`);
  }

  // 🚀 CLEANUP INTERVAL: Regular memory cleanup
  private startCleanupInterval(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    this.cleanupInterval = setInterval(() => {
      this.performRegularCleanup();
    }, PerformanceConfig.memory.cacheCleanupInterval);
  }

  private performRegularCleanup(): void {
    console.log('🧹 Performing regular memory cleanup...');
    
    // Clean image cache
    this.cleanImageCache();
    
    // Clean old AsyncStorage entries (implement if needed)
    this.cleanOldStorageEntries();
    
    // Force garbage collection if available
    this.suggestGarbageCollection();
  }

  private async cleanOldStorageEntries(): Promise<void> {
    try {
      // Get all keys
      const keys = await AsyncStorage.getAllKeys();
      
      // Look for temporary or cache keys
      const cacheKeys = keys.filter(key => 
        key.startsWith('temp_') || 
        key.startsWith('cache_') ||
        key.includes('_timestamp')
      );
      
      // Remove old cache entries
      const now = Date.now();
      const maxAge = 24 * 60 * 60 * 1000; // 24 hours
      
      for (const key of cacheKeys) {
        try {
          const value = await AsyncStorage.getItem(key);
          if (value) {
            const data = JSON.parse(value);
            if (data.timestamp && now - data.timestamp > maxAge) {
              await AsyncStorage.removeItem(key);
            }
          }
        } catch (error) {
          // If parsing fails, it might be corrupted, remove it
          await AsyncStorage.removeItem(key);
        }
      }
      
      console.log(`🧹 Cleaned ${cacheKeys.length} storage cache entries`);
    } catch (error) {
      console.error('❌ Error cleaning storage entries:', error);
    }
  }

  private suggestGarbageCollection(): void {
    // In React Native, we can't force GC, but we can help by clearing references
    if (global.gc && typeof global.gc === 'function') {
      global.gc();
      console.log('🗑️ Garbage collection suggested');
    }
  }

  // 🚀 MEMORY MONITORING: Track memory usage
  getMemoryStats(): {
    imageCacheSize: number;
    maxImageCacheSize: number;
    cacheUtilization: number;
  } {
    const imageCacheSize = this.imageCache.size;
    const maxImageCacheSize = PerformanceConfig.memory.maxImageCacheSize;
    const cacheUtilization = (imageCacheSize / maxImageCacheSize) * 100;

    return {
      imageCacheSize,
      maxImageCacheSize,
      cacheUtilization: Math.round(cacheUtilization),
    };
  }

  // 🚀 CALLBACKS: Register memory pressure callbacks
  onMemoryPressure(callback: () => void): () => void {
    this.memoryPressureCallbacks.add(callback);
    
    // Return unsubscribe function
    return () => {
      this.memoryPressureCallbacks.delete(callback);
    };
  }

  // 🚀 OBJECT POOLING: Reuse objects to reduce GC pressure
  private objectPools: Map<string, any[]> = new Map();

  getPooledObject<T>(poolName: string, factory: () => T): T {
    let pool = this.objectPools.get(poolName);
    if (!pool) {
      pool = [];
      this.objectPools.set(poolName, pool);
    }

    return pool.pop() || factory();
  }

  returnToPool(poolName: string, object: any): void {
    const pool = this.objectPools.get(poolName);
    if (pool && pool.length < 10) { // Limit pool size
      // Reset object properties if needed
      pool.push(object);
    }
  }

  // 🚀 UTILITY: Manual cleanup
  cleanup(): void {
    console.log('🧹 Manual memory cleanup initiated...');
    
    // Clear all caches
    this.imageCache.clear();
    this.objectPools.clear();
    
    // Clear callbacks
    this.memoryPressureCallbacks.clear();
    
    // Clear intervals
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    
    console.log('✅ Manual memory cleanup completed');
  }

  // 🚀 BATCH OPERATIONS: Optimize batch processing
  async processBatch<T, R>(
    items: T[],
    processor: (item: T) => Promise<R>,
    batchSize: number = PerformanceConfig.database.batchSize,
    delayBetweenBatches: number = 100
  ): Promise<R[]> {
    const results: R[] = [];
    
    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      
      // Process batch with memory-efficient Promise.allSettled
      const batchResults = await Promise.allSettled(
        batch.map(item => processor(item))
      );
      
      // Extract successful results
      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          console.warn('⚠️ Batch item failed:', result.reason);
        }
      }
      
      // Add delay between batches to prevent memory pressure
      if (i + batchSize < items.length && delayBetweenBatches > 0) {
        await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
      }
      
      // Suggest GC between large batches
      if (batch.length >= 50) {
        this.suggestGarbageCollection();
      }
    }
    
    return results;
  }
}

export default MemoryOptimizer;

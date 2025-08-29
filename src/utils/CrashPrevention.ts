// 🛡️ Crash Prevention Utilities
// Provides comprehensive crash prevention and error recovery mechanisms

export interface ErrorContext {
  operation: string;
  timestamp: string;
  userAgent?: string;
  memoryUsage?: any;
  stackTrace?: string;
}

export interface CrashRecoveryOptions {
  maxRetries?: number;
  retryDelay?: number;
  fallbackValue?: any;
  onError?: (error: Error, context: ErrorContext) => void;
  skipCache?: boolean;
}

class CrashPrevention {
  private static instance: CrashPrevention;
  private errorLog: ErrorContext[] = [];
  private readonly MAX_ERROR_LOG_SIZE = 50;

  private constructor() {}

  static getInstance(): CrashPrevention {
    if (!CrashPrevention.instance) {
      CrashPrevention.instance = new CrashPrevention();
    }
    return CrashPrevention.instance;
  }

  // 🛡️ SAFE EXECUTION: Execute operations with comprehensive error handling
  async safeExecute<T>(
    operation: () => Promise<T>,
    context: string,
    options: CrashRecoveryOptions = {}
  ): Promise<T> {
    const {
      maxRetries = 3,
      retryDelay = 1000,
      fallbackValue,
      onError,
      skipCache = false,
    } = options;

    let lastError: Error | null = null;
    let attempt = 0;

    while (attempt < maxRetries) {
      try {
        // 🚀 MEMORY CHECK: Verify memory before execution
        if (!skipCache) {
          await this.checkMemoryPressure();
        }

        const result = await operation();
        
        // Log successful execution if it was retried
        if (attempt > 0) {
          console.log(`✅ Operation "${context}" succeeded on attempt ${attempt + 1}`);
        }
        
        return result;

      } catch (error) {
        attempt++;
        lastError = error instanceof Error ? error : new Error(String(error));
        
        const errorContext: ErrorContext = {
          operation: context,
          timestamp: new Date().toISOString(),
          stackTrace: lastError.stack,
          memoryUsage: this.getMemoryInfo(),
        };

        // Log error context
        this.logError(errorContext);

        console.warn(`⚠️ Attempt ${attempt}/${maxRetries} failed for "${context}":`, lastError.message);

        // Call error handler if provided
        if (onError) {
          try {
            onError(lastError, errorContext);
          } catch (handlerError) {
            console.error('❌ Error in error handler:', handlerError);
          }
        }

        // If this was the last attempt, break and handle fallback
        if (attempt >= maxRetries) {
          break;
        }

        // Wait before retry with exponential backoff
        const delay = retryDelay * Math.pow(2, attempt - 1);
        await new Promise(resolve => setTimeout(resolve, Math.min(delay, 10000)));
      }
    }

    // 🚀 FALLBACK HANDLING: Return fallback value or throw error
    if (fallbackValue !== undefined) {
      console.log(`🔄 Using fallback value for "${context}" after ${maxRetries} failed attempts`);
      return fallbackValue;
    }

    // Throw the last error if no fallback provided
    console.error(`❌ Operation "${context}" failed after ${maxRetries} attempts`);
    throw lastError || new Error(`Operation failed after ${maxRetries} attempts`);
  }

  // 🛡️ SAFE ARRAY OPERATIONS: Handle large arrays without crashes
  async safeArrayProcess<T, R>(
    array: T[],
    processor: (item: T, index: number) => Promise<R>,
    batchSize: number = 10,
    delayBetweenBatches: number = 50
  ): Promise<R[]> {
    if (!Array.isArray(array)) {
      throw new Error('Input must be an array');
    }

    const results: R[] = [];
    const totalBatches = Math.ceil(array.length / batchSize);

    console.log(`🔄 Processing ${array.length} items in ${totalBatches} batches (size: ${batchSize})`);

    for (let i = 0; i < array.length; i += batchSize) {
      const batch = array.slice(i, i + batchSize);
      const batchNumber = Math.floor(i / batchSize) + 1;

      try {
        // Process batch with error handling for each item
        const batchResults = await Promise.allSettled(
          batch.map((item, index) => processor(item, i + index))
        );

        // Extract successful results and log failures
        let successCount = 0;
        let failureCount = 0;

        for (const result of batchResults) {
          if (result.status === 'fulfilled') {
            results.push(result.value);
            successCount++;
          } else {
            console.warn('⚠️ Item processing failed:', result.reason);
            failureCount++;
          }
        }

        console.log(`📊 Batch ${batchNumber}/${totalBatches}: ${successCount} success, ${failureCount} failed`);

        // Add delay between batches to prevent memory pressure
        if (i + batchSize < array.length && delayBetweenBatches > 0) {
          await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
        }

        // Check memory pressure every 5 batches
        if (batchNumber % 5 === 0) {
          await this.checkMemoryPressure();
        }

      } catch (batchError) {
        console.error(`❌ Batch ${batchNumber} failed completely:`, batchError);
        // Continue with next batch instead of failing completely
      }
    }

    console.log(`✅ Array processing completed: ${results.length}/${array.length} items processed successfully`);
    return results;
  }

  // 🛡️ MEMORY MANAGEMENT: Check and handle memory pressure
  private async checkMemoryPressure(): Promise<void> {
    try {
      // Import memory optimizer if available
      const { default: MemoryOptimizer } = await import('./MemoryOptimizer');
      const memoryOptimizer = MemoryOptimizer.getInstance();
      const stats = memoryOptimizer.getMemoryStats();

      if (stats.cacheUtilization > 85) {
        console.log('⚠️ High memory usage detected, cleaning caches...');
        memoryOptimizer.cleanup();
        
        // Force garbage collection if available
        if (global.gc) {
          global.gc();
        }
      }
    } catch (error) {
      // Memory optimizer not available, continue without it
      console.debug('Memory optimizer not available:', error);
    }
  }

  // 🛡️ ERROR LOGGING: Track errors for debugging
  private logError(errorContext: ErrorContext): void {
    this.errorLog.push(errorContext);

    // Keep error log size manageable
    if (this.errorLog.length > this.MAX_ERROR_LOG_SIZE) {
      this.errorLog = this.errorLog.slice(-this.MAX_ERROR_LOG_SIZE);
    }
  }

  // 🛡️ MEMORY INFO: Get memory information if available
  private getMemoryInfo(): any {
    try {
      // Check for Node.js process memory
      if (typeof process !== 'undefined' && process.memoryUsage) {
        return process.memoryUsage();
      }
      
      // Check for browser memory API (non-standard)
      const performance = global.performance as any;
      if (performance && performance.memory) {
        return {
          used: performance.memory.usedJSHeapSize,
          total: performance.memory.totalJSHeapSize,
          limit: performance.memory.jsHeapSizeLimit,
        };
      }
    } catch (error) {
      // Memory info not available
    }
    return null;
  }

  // 🛡️ DIAGNOSTICS: Get error statistics
  getErrorStats(): {
    totalErrors: number;
    recentErrors: ErrorContext[];
    mostCommonOperations: string[];
  } {
    const totalErrors = this.errorLog.length;
    const recentErrors = this.errorLog.slice(-10); // Last 10 errors
    
    // Count operation frequencies
    const operationCounts = new Map<string, number>();
    this.errorLog.forEach(error => {
      const count = operationCounts.get(error.operation) || 0;
      operationCounts.set(error.operation, count + 1);
    });

    // Get most common operations
    const mostCommonOperations = Array.from(operationCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([operation]) => operation);

    return {
      totalErrors,
      recentErrors,
      mostCommonOperations,
    };
  }

  // 🛡️ CLEANUP: Clear error log
  clearErrorLog(): void {
    this.errorLog = [];
    console.log('🧹 Error log cleared');
  }

  // 🛡️ SAFE JSON OPERATIONS: Handle JSON operations safely
  safeJSONParse<T = any>(jsonString: string, fallback: T): T {
    try {
      if (!jsonString || typeof jsonString !== 'string') {
        return fallback;
      }
      return JSON.parse(jsonString);
    } catch (error) {
      console.warn('⚠️ JSON parse failed, using fallback:', error);
      return fallback;
    }
  }

  safeJSONStringify(object: any, fallback: string = '{}'): string {
    try {
      return JSON.stringify(object);
    } catch (error) {
      console.warn('⚠️ JSON stringify failed, using fallback:', error);
      return fallback;
    }
  }

  // 🛡️ SAFE ASYNC OPERATIONS: Handle async operations with timeout
  async withTimeout<T>(
    operation: Promise<T>,
    timeoutMs: number = 30000,
    timeoutMessage: string = 'Operation timed out'
  ): Promise<T> {
    return Promise.race([
      operation,
      new Promise<never>((_, reject) => 
        setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs)
      ),
    ]);
  }
}

export default CrashPrevention;

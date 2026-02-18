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
        if (!skipCache) {
          await this.checkMemoryPressure();
        }

        const result = await operation();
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
        this.logError(errorContext);

        console.warn(`⚠️ Attempt ${attempt}/${maxRetries} failed for "${context}":`, lastError.message);
        if (onError) {
          try {
            onError(lastError, errorContext);
          } catch (handlerError) {
            console.error('❌ Error in error handler:', handlerError);
          }
        }

        if (attempt >= maxRetries) {
          break;
        }

        const delay = retryDelay * Math.pow(2, attempt - 1);
        await new Promise(resolve => setTimeout(resolve, Math.min(delay, 10000)));
      }
    }

    if (fallbackValue !== undefined) {
      console.log(`🔄 Using fallback value for "${context}" after ${maxRetries} failed attempts`);
      return fallbackValue;
    }

    console.error(`❌ Operation "${context}" failed after ${maxRetries} attempts`);
    throw lastError || new Error(`Operation failed after ${maxRetries} attempts`);
  }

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
        const batchResults = await Promise.allSettled(
          batch.map((item, index) => processor(item, i + index))
        );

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
        if (i + batchSize < array.length && delayBetweenBatches > 0) {
          await new Promise(resolve => setTimeout(resolve, delayBetweenBatches));
        }

        if (batchNumber % 5 === 0) {
          await this.checkMemoryPressure();
        }

      } catch (batchError) {
        console.error(`❌ Batch ${batchNumber} failed completely:`, batchError);
      }
    }

    console.log(`✅ Array processing completed: ${results.length}/${array.length} items processed successfully`);
    return results;
  }

  private async checkMemoryPressure(): Promise<void> {
    try {
      const { default: MemoryOptimizer } = await import('./MemoryOptimizer');
      const memoryOptimizer = MemoryOptimizer.getInstance();
      const stats = memoryOptimizer.getMemoryStats();

      if (stats.cacheUtilization > 85) {
        console.log('⚠️ High memory usage detected, cleaning caches...');
        memoryOptimizer.cleanup();
        
        if (global.gc) {
          global.gc();
        }
      }
    } catch (error) {
      console.debug('Memory optimizer not available:', error);
    }
  }

  private logError(errorContext: ErrorContext): void {
    this.errorLog.push(errorContext);
    if (this.errorLog.length > this.MAX_ERROR_LOG_SIZE) {
      this.errorLog = this.errorLog.slice(-this.MAX_ERROR_LOG_SIZE);
    }
  }

  private getMemoryInfo(): any {
    try {
      if (typeof process !== 'undefined' && process.memoryUsage) {
        return process.memoryUsage();
      }
      const performance = global.performance as any;
      if (performance && performance.memory) {
        return {
          used: performance.memory.usedJSHeapSize,
          total: performance.memory.totalJSHeapSize,
          limit: performance.memory.jsHeapSizeLimit,
        };
      }
    } catch (error) {
    }
    return null;
  }

  getErrorStats(): {
    totalErrors: number;
    recentErrors: ErrorContext[];
    mostCommonOperations: string[];
  } {
    const totalErrors = this.errorLog.length;
    const recentErrors = this.errorLog.slice(-10);
    
    const operationCounts = new Map<string, number>();
    this.errorLog.forEach(error => {
      const count = operationCounts.get(error.operation) || 0;
      operationCounts.set(error.operation, count + 1);
    });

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

  clearErrorLog(): void {
    this.errorLog = [];
    console.log('🧹 Error log cleared');
  }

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

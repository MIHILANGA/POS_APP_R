export const PerformanceConfig = {
  database: {
    batchSize: 50,
    maxConcurrentReads: 3,
    maxConcurrentWrites: 2,
    defaultQueryLimit: 100,
    maxQueryLimit: 500,
    queryResultCacheTTL: 60000,
    productCacheTTL: 300000,
  },

  network: {
    maxConcurrentRequests: 3,
    requestTimeout: 30000,
    retryAttempts: 2,
    retryDelay: 1000,
    syncBatchSize: 3,
    syncDelayBetweenBatches: 1000,
    maxSyncRetries: 3,
    apiResponseCacheTTL: 120000,
    categoryDataCacheTTL: 600000,
  },

  ui: {
    initialNumToRender: 10,
    maxToRenderPerBatch: 5,
    windowSize: 10,
    imageLoadTimeout: 5000,
    placeholderFadeDelay: 200,
    animationDuration: 250,
    debounceDelay: 300,
    removeClippedSubviews: true,
    getItemLayoutEnabled: true,
  },

  memory: {
    maxCacheEntries: 100,
    maxImageCacheSize: 50,
    maxQueryResultCache: 20,
    cacheCleanupInterval: 600000,
    memoryWarningCleanup: true,
    enableImageCacheOptimization: true,
    enableQueryCacheOptimization: true,
  },

  monitoring: {
    enablePerformanceMetrics: true,
    enableNetworkMetrics: true,
    enableDatabaseMetrics: true,
    maxMetricsHistory: 10,
    metricsCleanupInterval: 300000,
    logSlowOperations: true,
    slowOperationThreshold: 1000,
    verboseLogging: false,
  },

  features: {
    enableRequestDeduplication: true,
    enableResponseCaching: true,
    enableImageOptimization: true,
    enableDatabaseOptimization: true,
    enablePredictiveLoading: false,
    enableBackgroundSync: true,
    enableOfflineMode: true,
    enablePerformanceOverlay: false,
    enableDebugMetrics: false,
  },

  sync: {
    orderSyncBatchSize: 3,
    orderSyncConcurrency: 2,
    orderSyncTimeout: 60000,
    productSyncBatchSize: 100,
    lotSyncBatchSize: 200,
    categorySyncBatchSize: 50,
    maxSyncRetries: 3,
    syncRetryDelay: 2000,
    exponentialBackoff: true,
    backgroundSyncInterval: 300000,
    backgroundSyncEnabled: false,
  },

  development: {
    enableHotReload: true,
    enableFastRefresh: true,
    logPerformanceMetrics: true,
    logNetworkRequests: false,
    logDatabaseOperations: false,
    enableMockData: false,
    simulateSlowNetwork: false,
    simulateMemoryPressure: false,
  }
};

export const getPerformanceConfig = () => PerformanceConfig;

export const isDevelopment = () => __DEV__;

export const isPerformanceMonitoringEnabled = () => 
  PerformanceConfig.monitoring.enablePerformanceMetrics;

export const shouldLogSlowOperations = () => 
  PerformanceConfig.monitoring.logSlowOperations;

export const getSlowOperationThreshold = () => 
  PerformanceConfig.monitoring.slowOperationThreshold;
export const updatePerformanceConfig = (updates: Partial<typeof PerformanceConfig>) => {
  Object.assign(PerformanceConfig, updates);
  console.log('📊 Performance configuration updated:', updates);
};

export default PerformanceConfig;

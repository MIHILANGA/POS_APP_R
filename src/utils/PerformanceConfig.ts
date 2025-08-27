// 🚀 Performance Configuration
// Centralized configuration for app performance optimizations

export const PerformanceConfig = {
  // 🚀 Database Configuration
  database: {
    // Batch sizes for database operations
    batchSize: 50,
    maxConcurrentReads: 3,
    maxConcurrentWrites: 2,
    
    // Query optimization
    defaultQueryLimit: 100,
    maxQueryLimit: 500,
    
    // Cache settings
    queryResultCacheTTL: 60000, // 1 minute
    productCacheTTL: 300000, // 5 minutes
  },

  // 🚀 Network Configuration
  network: {
    // Request optimization
    maxConcurrentRequests: 3,
    requestTimeout: 30000, // 30 seconds
    retryAttempts: 2,
    retryDelay: 1000, // 1 second
    
    // Sync configuration
    syncBatchSize: 3,
    syncDelayBetweenBatches: 1000, // 1 second
    maxSyncRetries: 3,
    
    // Cache settings
    apiResponseCacheTTL: 120000, // 2 minutes
    categoryDataCacheTTL: 600000, // 10 minutes
  },

  // 🚀 UI Configuration
  ui: {
    // FlatList optimization
    initialNumToRender: 10,
    maxToRenderPerBatch: 5,
    windowSize: 10,
    
    // Image optimization
    imageLoadTimeout: 5000,
    placeholderFadeDelay: 200,
    
    // Animation settings
    animationDuration: 250,
    debounceDelay: 300,
    
    // Memory management
    removeClippedSubviews: true,
    getItemLayoutEnabled: true,
  },

  // 🚀 Memory Configuration
  memory: {
    // Cache limits
    maxCacheEntries: 100,
    maxImageCacheSize: 50, // Number of images
    maxQueryResultCache: 20,
    
    // Cleanup intervals
    cacheCleanupInterval: 600000, // 10 minutes
    memoryWarningCleanup: true,
    
    // GC optimization
    enableImageCacheOptimization: true,
    enableQueryCacheOptimization: true,
  },

  // 🚀 Performance Monitoring
  monitoring: {
    // Enable/disable performance tracking
    enablePerformanceMetrics: true,
    enableNetworkMetrics: true,
    enableDatabaseMetrics: true,
    
    // Metrics retention
    maxMetricsHistory: 10,
    metricsCleanupInterval: 300000, // 5 minutes
    
    // Logging
    logSlowOperations: true,
    slowOperationThreshold: 1000, // 1 second
    verboseLogging: false,
  },

  // 🚀 Feature Flags for Performance
  features: {
    // Enable optimizations
    enableRequestDeduplication: true,
    enableResponseCaching: true,
    enableImageOptimization: true,
    enableDatabaseOptimization: true,
    
    // Advanced features
    enablePredictiveLoading: false,
    enableBackgroundSync: true,
    enableOfflineMode: true,
    
    // Debug features
    enablePerformanceOverlay: false,
    enableDebugMetrics: false,
  },

  // 🚀 Sync Configuration
  sync: {
    // Order sync optimization
    orderSyncBatchSize: 3,
    orderSyncConcurrency: 2,
    orderSyncTimeout: 60000, // 1 minute per order
    
    // Product sync optimization
    productSyncBatchSize: 100,
    lotSyncBatchSize: 200,
    categorySyncBatchSize: 50,
    
    // Retry configuration
    maxSyncRetries: 3,
    syncRetryDelay: 2000, // 2 seconds
    exponentialBackoff: true,
    
    // Background sync
    backgroundSyncInterval: 300000, // 5 minutes
    backgroundSyncEnabled: false,
  },

  // 🚀 Development Settings
  development: {
    // Enable development optimizations
    enableHotReload: true,
    enableFastRefresh: true,
    
    // Debug settings
    logPerformanceMetrics: true,
    logNetworkRequests: false,
    logDatabaseOperations: false,
    
    // Testing
    enableMockData: false,
    simulateSlowNetwork: false,
    simulateMemoryPressure: false,
  }
};

// 🚀 Helper functions to get configuration values
export const getPerformanceConfig = () => PerformanceConfig;

export const isDevelopment = () => __DEV__;

export const isPerformanceMonitoringEnabled = () => 
  PerformanceConfig.monitoring.enablePerformanceMetrics;

export const shouldLogSlowOperations = () => 
  PerformanceConfig.monitoring.logSlowOperations;

export const getSlowOperationThreshold = () => 
  PerformanceConfig.monitoring.slowOperationThreshold;

// 🚀 Dynamic configuration updates
export const updatePerformanceConfig = (updates: Partial<typeof PerformanceConfig>) => {
  Object.assign(PerformanceConfig, updates);
  console.log('📊 Performance configuration updated:', updates);
};

export default PerformanceConfig;

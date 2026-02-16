import React, { useEffect, useState, ReactNode } from 'react';
import { View, Text, StyleSheet, Alert, ActivityIndicator, TouchableOpacity } from 'react-native';
import { OfflineManager } from '../services/OfflineManager';
import OfflineDataProvider from '../services/OfflineDataProvider';
import { WifiOffIcon, AlertCircleIcon, RefreshIcon } from './common/SvgIcons';

interface OfflineWrapperProps {
  children: ReactNode;
  screenName: string;
  requiresData?: ('customers' | 'products' | 'paymentMethods' | 'pricelists' | 'lots')[];
  showOfflineIndicator?: boolean;
  fallbackComponent?: ReactNode;
}

/**
 * OfflineWrapper - Enhances existing screens with offline capabilities
 * Does NOT replace existing functions, only adds offline support layer
 */
export const OfflineWrapper: React.FC<OfflineWrapperProps> = ({
  children,
  screenName,
  requiresData = ['customers', 'products', 'paymentMethods'],
  showOfflineIndicator = true,
  fallbackComponent,
}) => {
  const [isOnline, setIsOnline] = useState(true);
  const [isInitialized, setIsInitialized] = useState(false);
  const [dataStatus, setDataStatus] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false); // Changed to false to not block existing UI
  const [error, setError] = useState<string | null>(null);

  const offlineManager = OfflineManager.getInstance();
  const dataProvider = OfflineDataProvider.getInstance();

  useEffect(() => {
    // Initialize offline support silently in background
    initializeOfflineSupportSilently();
  }, []);

  const initializeOfflineSupportSilently = async () => {
    try {
      // Initialize offline manager silently
      await offlineManager.initialize();
      setIsOnline(offlineManager.getNetworkStatus());

      // Subscribe to network changes
      const unsubscribe = offlineManager.subscribe((online) => {
        setIsOnline(online);
        console.log(`📱 ${screenName}: Network status changed to ${online ? 'online' : 'offline'}`);
      });

      // Check data availability in background (non-blocking)
      dataProvider.ensureCriticalDataAvailable().then(result => {
        setDataStatus(result);
        if (!result.success) {
          console.warn(`⚠️ ${screenName}: Some offline data missing, but screen will continue to work`);
        }
      });

      setIsInitialized(true);

      // Cleanup subscription on unmount
      return () => {
        unsubscribe();
      };
    } catch (error) {
      console.error(`❌ ${screenName}: Failed to initialize offline support (non-critical):`, error);
      setIsInitialized(true); // Still allow screen to work
    }
  };

  const handleRetry = () => {
    initializeOfflineSupport();
  };

  const handleForceSync = async () => {
    if (!isOnline) {
      Alert.alert('Offline', 'Cannot sync while offline. Please check your internet connection.');
      return;
    }

    try {
      setIsLoading(true);
      const success = await offlineManager.forcSync();
      if (success) {
        Alert.alert('Success', 'Data synchronized successfully');
        // Reinitialize to check updated data
        await initializeOfflineSupport();
      } else {
        Alert.alert('Error', 'Failed to sync data');
      }
    } catch (error) {
      console.error('Sync error:', error);
      Alert.alert('Error', 'Failed to sync data');
    } finally {
      setIsLoading(false);
    }
  };

  // Show loading state
  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#875A7B" />
        <Text style={styles.loadingText}>Preparing {screenName} for offline use...</Text>
      </View>
    );
  }

  // Show error state with retry option
  if (error && !isInitialized) {
    return (
      <View style={styles.container}>
        <AlertCircleIcon width={48} height={48} color="#dc3545" />
        <Text style={styles.errorTitle}>Offline Setup Failed</Text>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={handleRetry}>
          <RefreshIcon width={20} height={20} color="#fff" />
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
        {fallbackComponent && (
          <View style={styles.fallbackContainer}>
            {fallbackComponent}
          </View>
        )}
      </View>
    );
  }

  // Show children with optional offline indicator
  return (
    <View style={styles.wrapper}>
      {showOfflineIndicator && !isOnline && (
        <View style={styles.offlineIndicator}>
          <WifiOffIcon width={16} height={16} color="#fff" />
          <Text style={styles.offlineText}>Offline Mode</Text>
          <TouchableOpacity onPress={handleForceSync} style={styles.syncButton}>
            <RefreshIcon width={14} height={14} color="#fff" />
          </TouchableOpacity>
        </View>
      )}
      
      {error && isInitialized && (
        <View style={styles.warningBanner}>
          <AlertCircleIcon width={16} height={16} color="#856404" />
          <Text style={styles.warningText}>{error}</Text>
        </View>
      )}
      
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#f8f9fa',
  },
  wrapper: {
    flex: 1,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#6c757d',
    textAlign: 'center',
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#dc3545',
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 14,
    color: '#6c757d',
    textAlign: 'center',
    marginBottom: 24,
    paddingHorizontal: 20,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#875A7B',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  fallbackContainer: {
    marginTop: 24,
    width: '100%',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#dc3545',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  offlineText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  syncButton: {
    padding: 4,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff3cd',
    borderColor: '#ffeaa7',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  warningText: {
    color: '#856404',
    fontSize: 12,
    flex: 1,
  },
});

export default OfflineWrapper;

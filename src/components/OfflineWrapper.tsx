import React, { useCallback, useEffect, useState, ReactNode } from 'react';
import { View, Text, StyleSheet, Alert, ActivityIndicator, TouchableOpacity } from 'react-native';
import { OfflineManager } from '../services/OfflineManager';
import OfflineDataProvider from '../services/OfflineDataProvider';
import { WifiOffIcon, AlertCircleIcon, RefreshIcon } from './common/SvgIcons';
import { appColors, appRadii, appShadows, appSpacing, appTypography } from '../theme/appTheme';

interface OfflineWrapperProps {
  children: ReactNode;
  screenName: string;
  requiresData?: ('customers' | 'products' | 'paymentMethods' | 'pricelists' | 'lots')[];
  showOfflineIndicator?: boolean;
  fallbackComponent?: ReactNode;
}

export const OfflineWrapper: React.FC<OfflineWrapperProps> = ({
  children,
  screenName,
  requiresData: _requiresData = ['customers', 'products', 'paymentMethods'],
  showOfflineIndicator = true,
  fallbackComponent,
}) => {
  const [isOnline, setIsOnline] = useState(true);
  const [isInitialized, setIsInitialized] = useState(false);
  const [_dataStatus, setDataStatus] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error] = useState<string | null>(null);

  const offlineManager = OfflineManager.getInstance();
  const dataProvider = OfflineDataProvider.getInstance();

  const initializeOfflineSupportSilently = useCallback(async () => {
    try {
      await offlineManager.initialize();
      setIsOnline(offlineManager.getNetworkStatus());

      const unsubscribe = offlineManager.subscribe((online) => {
        setIsOnline(online);
        console.log(`📱 ${screenName}: Network status changed to ${online ? 'online' : 'offline'}`);
      });

      dataProvider.ensureCriticalDataAvailable().then(result => {
        setDataStatus(result);
        if (!result.success) {
          console.warn(`⚠️ ${screenName}: Some offline data missing, but screen will continue to work`);
        }
      });

      setIsInitialized(true);

      return () => {
        unsubscribe();
      };
    } catch (offlineError) {
      console.error(`❌ ${screenName}: Failed to initialize offline support (non-critical):`, offlineError);
      setIsInitialized(true);
    }
  }, [dataProvider, offlineManager, screenName]);

  useEffect(() => {
    initializeOfflineSupportSilently();
  }, [initializeOfflineSupportSilently]);

  const handleRetry = () => {
    initializeOfflineSupportSilently();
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
        await initializeOfflineSupportSilently();
      } else {
        Alert.alert('Error', 'Failed to sync data');
      }
    } catch (syncError) {
      console.error('Sync error:', syncError);
      Alert.alert('Error', 'Failed to sync data');
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={appColors.primary} />
        <Text style={styles.loadingText}>Preparing {screenName} for offline use...</Text>
      </View>
    );
  }

  if (error && !isInitialized) {
    return (
      <View style={styles.container}>
        <AlertCircleIcon width={48} height={48} color="#C0394A" />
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
    padding: appSpacing.lg,
    backgroundColor: appColors.background,
  },
  wrapper: {
    flex: 1,
  },
  loadingText: {
    marginTop: appSpacing.md,
    fontSize: appTypography.body,
    color: appColors.textMuted,
    textAlign: 'center',
  },
  errorTitle: {
    fontSize: appTypography.heading,
    fontWeight: '800',
    color: appColors.danger,
    marginTop: appSpacing.md,
    marginBottom: appSpacing.xs,
    textAlign: 'center',
  },
  errorText: {
    fontSize: appTypography.body,
    color: appColors.textMuted,
    textAlign: 'center',
    marginBottom: appSpacing.lg,
    paddingHorizontal: appSpacing.lg,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: appColors.primary,
    paddingHorizontal: appSpacing.lg,
    paddingVertical: appSpacing.sm,
    borderRadius: appRadii.round,
    gap: appSpacing.xs,
    ...appShadows.card,
  },
  retryButtonText: {
    color: appColors.surface,
    fontSize: appTypography.body,
    fontWeight: '700',
  },
  fallbackContainer: {
    marginTop: appSpacing.lg,
    width: '100%',
  },
  offlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: appColors.danger,
    paddingHorizontal: appSpacing.md,
    paddingVertical: appSpacing.sm,
    gap: appSpacing.xs,
  },
  offlineText: {
    color: appColors.surface,
    fontSize: appTypography.body,
    fontWeight: '600',
    flex: 1,
  },
  syncButton: {
    padding: appSpacing.xs,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
    borderWidth: 1,
    paddingHorizontal: appSpacing.md,
    paddingVertical: appSpacing.sm,
    gap: appSpacing.xs,
  },
  warningText: {
    color: '#92400E',
    fontSize: appTypography.caption,
    flex: 1,
  },
});

export default OfflineWrapper;


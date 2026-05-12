import React, { useEffect, useState, ReactNode, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StatusBar, Platform } from 'react-native';
import { OfflineManager } from '../services/OfflineManager';
import { appColors, appSpacing, appTypography } from '../theme/appTheme';

interface LightOfflineWrapperProps {
  children: ReactNode;
  screenName?: string;
  showOfflineIndicator?: boolean;
  onNetworkChange?: (isOnline: boolean) => void;
}

export const LightOfflineWrapper: React.FC<LightOfflineWrapperProps> = ({
  children,
  screenName = 'Screen',
  showOfflineIndicator = true,
  onNetworkChange,
}) => {
  const [isOnline, setIsOnline] = useState(true);
  const [isReady, setIsReady] = useState(false);

  const offlineManager = OfflineManager.getInstance();
  const initializeSilently = useCallback(async () => {
    try {
      await offlineManager.initialize();
      const networkStatus = offlineManager.getNetworkStatus();

      setIsOnline(networkStatus);
      setIsReady(true);

      const unsubscribe = offlineManager.subscribe((online) => {
        setIsOnline(online);
        onNetworkChange?.(online);

        if (__DEV__) {
          console.log(`🌐 ${screenName}: ${online ? 'ONLINE' : 'OFFLINE'}`);
        }
      });

      offlineManager.quickDataCheck().catch(error => {
        if (__DEV__) {
          console.warn(`⚠️ ${screenName}: Background data check warning:`, error);
        }
      });

      return unsubscribe;
    } catch (error) {
      if (__DEV__) {
        console.warn(`⚠️ ${screenName}: Light offline features unavailable:`, error);
      }
      setIsReady(true);
    }
  }, [offlineManager, onNetworkChange, screenName]);

  useEffect(() => {
    initializeSilently();
  }, [initializeSilently]);

  const handleQuickSync = async () => {
    if (!isOnline) {
      return;
    }

    try {
      await offlineManager.forcSync();
      if (__DEV__) {
        console.log(`🔄 ${screenName}: Background sync completed`);
      }
    } catch (error) {
      if (__DEV__) {
        console.warn(`⚠️ ${screenName}: Background sync failed:`, error);
      }
    }
  };

  return (
    <View style={styles.wrapper}>
      {children}

      {showOfflineIndicator && !isOnline && isReady && (
        <View style={[
          styles.offlineBar,
          Platform.OS === 'android' && {
            top: StatusBar.currentHeight || 0,
          },
        ]}>
          <Text style={styles.offlineText}>📱 Offline</Text>
          <TouchableOpacity onPress={handleQuickSync} style={styles.syncButton}>
            <Text style={styles.syncText}>🔄</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
  },
  offlineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: appColors.primaryStrong,
    paddingHorizontal: appSpacing.md,
    paddingVertical: appSpacing.xs,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
  },
  offlineText: {
    color: appColors.surface,
    fontSize: appTypography.caption,
    fontWeight: '500',
  },
  syncButton: {
    padding: appSpacing.xs,
  },
  syncText: {
    fontSize: appTypography.body,
  },
});

export default LightOfflineWrapper;

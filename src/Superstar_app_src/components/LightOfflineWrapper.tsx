import React, { useEffect, useState, ReactNode } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StatusBar, Platform } from 'react-native';
import { OfflineManager } from '../services/OfflineManager';

interface LightOfflineWrapperProps {
  children: ReactNode;
  screenName?: string;
  showOfflineIndicator?: boolean;
  onNetworkChange?: (isOnline: boolean) => void;
}

/**
 * LightOfflineWrapper - Super lightweight offline enhancement
 * 
 * FEATURES:
 * ✅ NO blocking UI - children render immediately
 * ✅ NO existing function replacement
 * ✅ Fast network status tracking
 * ✅ Silent background initialization
 * ✅ Optional offline indicator
 * ✅ Zero performance impact on existing code
 * 
 * USAGE: Just wrap your existing screen
 * <LightOfflineWrapper screenName="ProductScreen">
 *   <YourExistingScreen />
 * </LightOfflineWrapper>
 */
export const LightOfflineWrapper: React.FC<LightOfflineWrapperProps> = ({
  children,
  screenName = 'Screen',
  showOfflineIndicator = true,
  onNetworkChange,
}) => {
  const [isOnline, setIsOnline] = useState(true);
  const [isReady, setIsReady] = useState(false);

  const offlineManager = OfflineManager.getInstance();

  useEffect(() => {
    // Fast, non-blocking initialization
    initializeSilently();
  }, []);

  const initializeSilently = async () => {
    try {
      // Quick setup without any UI blocking
      await offlineManager.initialize();
      const networkStatus = offlineManager.getNetworkStatus();
      
      setIsOnline(networkStatus);
      setIsReady(true);

      // Subscribe to future network changes
      const unsubscribe = offlineManager.subscribe((online) => {
        setIsOnline(online);
        onNetworkChange?.(online);
        
        // Optional logging for debugging
        if (__DEV__) {
          console.log(`🌐 ${screenName}: ${online ? 'ONLINE' : 'OFFLINE'}`);
        }
      });

      // Background data check (non-blocking)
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
      // Still mark as ready - don't block the UI
      setIsReady(true);
    }
  };

  const handleQuickSync = async () => {
    if (!isOnline) return;
    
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

  // ALWAYS render children immediately - no blocking
  return (
    <View style={styles.wrapper}>
      {/* Your existing screen renders here without any interference */}
      {children}
      
      {/* Super minimal offline indicator - positioned after children so it overlays properly */}
      {showOfflineIndicator && !isOnline && isReady && (
        <View style={[
          styles.offlineBar,
          Platform.OS === 'android' && { 
            top: StatusBar.currentHeight || 0 
          }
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
    backgroundColor: '#ff6b35',
    paddingHorizontal: 12,
    paddingVertical: 6,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
  },
  offlineText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  syncButton: {
    padding: 4,
  },
  syncText: {
    fontSize: 14,
  },
});

export default LightOfflineWrapper;

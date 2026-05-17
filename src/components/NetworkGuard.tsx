import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  SafeAreaView,
  StatusBar,
  Animated,
  TouchableOpacity,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import Icon from 'react-native-vector-icons/MaterialIcons';

interface NetworkGuardProps {
  children: React.ReactNode;
  enabled?: boolean;
}

const NetworkGuard: React.FC<NetworkGuardProps> = ({ children, enabled = true }) => {
  const [isOffline, setIsOffline] = useState(false);
  const [fadeAnim] = useState(new Animated.Value(0));

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      // Specifically check if either WiFi or Cellular is active
      const isWifi = state.type === 'wifi';
      const isCellular = state.type === 'cellular';
      const hasConnection = state.isConnected;
      
      // Block if neither wifi nor cellular is being used, or if disconnected
      const offline = !hasConnection || (!isWifi && !isCellular);
      setIsOffline(offline);
      
      if (offline) {
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }).start();
      } else {
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }).start();
      }
    });

    return () => unsubscribe();
  }, [fadeAnim]);

  return (
    <View style={styles.container}>
      {children}
      
      <Modal
        visible={enabled && isOffline}
        transparent={true}
        animationType="fade"
        statusBarTranslucent
      >
        <SafeAreaView style={styles.overlay}>
          <StatusBar barStyle="light-content" backgroundColor="#C0394A" />
          <Animated.View style={[styles.content, { opacity: fadeAnim }]}>
            <View style={styles.iconContainer}>
              <Icon name="signal-wifi-off" size={80} color="#fff" />
            </View>
            
            <Text style={styles.title}>Wi-Fi or Mobile Data Required</Text>
            <Text style={styles.message}>
              This application requires **Wi-Fi** or **Mobile Data** to be enabled and connected. 
              Please turn on your connection to continue using the POS system.
            </Text>
            
            <View style={styles.statusBadge}>
              <View style={styles.dot} />
              <Text style={styles.statusText}>Searching for connection...</Text>
            </View>

            <TouchableOpacity 
              style={styles.retryButton}
              onPress={() => NetInfo.refresh()}
            >
              <Text style={styles.retryText}>Retry Connection</Text>
            </TouchableOpacity>
          </Animated.View>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: '#C0394A', // Odoo-style red for warning/blocking
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  content: {
    alignItems: 'center',
    maxWidth: 400,
  },
  iconContainer: {
    marginBottom: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    padding: 30,
    borderRadius: 100,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
    textAlign: 'center',
    marginBottom: 15,
  },
  message: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.9)',
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 40,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    marginBottom: 30,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#fff',
    marginRight: 10,
    opacity: 0.8,
  },
  statusText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  retryButton: {
    backgroundColor: '#fff',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 12,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  retryText: {
    color: '#C0394A',
    fontSize: 16,
    fontWeight: 'bold',
  },
});

export default NetworkGuard;

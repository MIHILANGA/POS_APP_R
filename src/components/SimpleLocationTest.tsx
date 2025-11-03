import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native';

/**
 * Simple location test component using only basic JavaScript geolocation API
 * This should work on ALL devices without any external dependencies
 */
export const SimpleLocationTest: React.FC = () => {
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [lastLocation, setLastLocation] = useState<string>('');

  const testBasicLocation = () => {
    setIsGettingLocation(true);
    setLastLocation('Testing...');

    // Use the most basic location API available
    if (!navigator.geolocation) {
      Alert.alert('Error', 'Geolocation not supported on this device');
      setIsGettingLocation(false);
      setLastLocation('Error: Geolocation not supported');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const locationText = `Lat: ${latitude.toFixed(6)}, Lng: ${longitude.toFixed(6)}`;
        
        setLastLocation(locationText);
        setIsGettingLocation(false);
        
        Alert.alert(
          'Location Success!',
          `${locationText}\n\nThis proves basic location works on your device!`,
          [{ text: 'OK' }]
        );
      },
      (error) => {
        console.error('Location error:', error);
        let errorMsg = 'Unknown error';
        
        switch (error.code) {
          case 1:
            errorMsg = 'Location permission denied';
            break;
          case 2:
            errorMsg = 'Location unavailable';
            break;
          case 3:
            errorMsg = 'Location timeout';
            break;
        }
        
        setLastLocation(`Error: ${errorMsg}`);
        setIsGettingLocation(false);
        
        Alert.alert('Location Failed', errorMsg, [{ text: 'OK' }]);
      },
      {
        enableHighAccuracy: false,
        timeout: 15000,
        maximumAge: 60000,
      }
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Simple Location Test</Text>
      <Text style={styles.description}>
        This test uses only basic JavaScript location API that works on all devices
      </Text>
      
      <TouchableOpacity
        style={[styles.button, isGettingLocation && styles.disabledButton]}
        onPress={testBasicLocation}
        disabled={isGettingLocation}
      >
        {isGettingLocation ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.buttonText}>Test Basic Location</Text>
        )}
      </TouchableOpacity>
      
      {lastLocation ? (
        <View style={styles.resultContainer}>
          <Text style={styles.resultLabel}>Last Result:</Text>
          <Text style={styles.resultText}>{lastLocation}</Text>
        </View>
      ) : null}
      
      <View style={styles.infoContainer}>
        <Text style={styles.infoTitle}>Info:</Text>
        <Text style={styles.infoText}>
          • This test bypasses Google Play Services{'\n'}
          • Uses built-in browser geolocation API{'\n'}
          • Works on all Android devices{'\n'}
          • Should resolve the RNFusedLocation error
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: '#f5f5f5',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 10,
    color: '#333',
  },
  description: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 30,
    color: '#666',
    lineHeight: 24,
  },
  button: {
    backgroundColor: '#875A7B',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 20,
  },
  disabledButton: {
    backgroundColor: '#ccc',
  },
  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  resultContainer: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
  },
  resultLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 5,
    color: '#333',
  },
  resultText: {
    fontSize: 14,
    fontFamily: 'monospace',
    color: '#666',
  },
  infoContainer: {
    backgroundColor: '#e8f4fd',
    padding: 15,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#3498db',
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#2c3e50',
  },
  infoText: {
    fontSize: 14,
    color: '#34495e',
    lineHeight: 20,
  },
});

export default SimpleLocationTest;
import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Alert,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Geolocation from '@react-native-community/geolocation';

/**
 * Simple Location Input Component
 * Drop-in replacement for location functionality that works on ALL devices
 */
interface LocationInputProps {
  value: string;
  onLocationChange: (location: string) => void;
  placeholder?: string;
  label?: string;
}

export const LocationInput: React.FC<LocationInputProps> = ({
  value,
  onLocationChange,
  placeholder = "Tap GPS button to get current location",
  label = "Google Location"
}) => {
  const [isGettingLocation, setIsGettingLocation] = useState(false);

  const handleGetLocation = () => {
    if (isGettingLocation) return;

    setIsGettingLocation(true);

    // Use React Native Geolocation
    Geolocation.getCurrentPosition(
      (position: any) => {
        const { latitude, longitude } = position.coords;
        const googleMapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
        
        onLocationChange(googleMapsUrl);
        setIsGettingLocation(false);
        
        Alert.alert(
          'Location Captured Successfully!',
          `Latitude: ${latitude.toFixed(6)}\nLongitude: ${longitude.toFixed(6)}\n\nLocation has been saved for the customer.`,
          [{ text: 'OK' }]
        );
      },
      (error: any) => {
        console.error('Location error:', error);
        setIsGettingLocation(false);
        
        let errorMessage = 'Unable to get current location.';
        let troubleshooting = '';
        
        switch (error.code) {
          case 1: // PERMISSION_DENIED
            errorMessage = 'Location permission denied.';
            troubleshooting = 'Please enable location permission for this app in your device settings.';
            break;
          case 2: // POSITION_UNAVAILABLE
            errorMessage = 'Location information is unavailable.';
            troubleshooting = 'Please ensure GPS is enabled and move to an open area with clear sky view.';
            break;
          case 3: // TIMEOUT
            errorMessage = 'Location request timed out.';
            troubleshooting = 'Please try again. If the issue persists, restart the app or check your GPS settings.';
            break;
          default:
            errorMessage = `Location error: ${error.message || 'Unknown error'}`;
            troubleshooting = 'Please check your device location settings and try again.';
            break;
        }
        
        Alert.alert(
          'Location Capture Failed',
          `${errorMessage}\n\n${troubleshooting}\n\nYou can also enter the location manually if needed.`,
          [
            { text: 'Try Again', onPress: handleGetLocation },
            { text: 'Enter Manually', style: 'cancel' }
          ]
        );
      },
      {
        enableHighAccuracy: false, // Use network location for better compatibility
        timeout: 20000, // 20 second timeout
        maximumAge: 300000, // Accept 5 minute old location
      }
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.labelContainer}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.optional}>(Optional)</Text>
      </View>
      
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onLocationChange}
          placeholder={placeholder}
          placeholderTextColor="#999"
          multiline
          numberOfLines={2}
        />
        
        <TouchableOpacity
          style={[styles.locationButton, isGettingLocation && styles.locationButtonDisabled]}
          onPress={handleGetLocation}
          disabled={isGettingLocation}
        >
          {isGettingLocation ? (
            <ActivityIndicator size="small" color="#875A7B" />
          ) : (
            <Icon name="my-location" size={20} color="#875A7B" />
          )}
        </TouchableOpacity>
      </View>
      
      {value && (
        <Text style={styles.successMessage}>
          ✓ Location captured successfully
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 20,
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginRight: 8,
  },
  optional: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    backgroundColor: '#fff',
  },
  input: {
    flex: 1,
    padding: 12,
    fontSize: 16,
    color: '#333',
    textAlignVertical: 'top',
  },
  locationButton: {
    padding: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderLeftWidth: 1,
    borderLeftColor: '#ddd',
  },
  locationButtonDisabled: {
    opacity: 0.5,
  },
  successMessage: {
    marginTop: 8,
    fontSize: 14,
    color: '#27ae60',
    fontWeight: '500',
  },
});

export default LocationInput;
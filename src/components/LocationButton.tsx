import React, { useState } from 'react';
import { TouchableOpacity, Text, View, StyleSheet, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { simpleLocationService } from '../services/SimpleLocationService';

interface LocationButtonProps {
  onLocationCaptured: (googleMapsUrl: string, latitude: number, longitude: number) => void;
  onLocationStart?: () => void;
  onLocationError?: () => void;
  disabled?: boolean;
  style?: any;
}

/**
 * Simple, reliable location button that works on all mobile devices
 * Uses multiple fallback strategies for maximum compatibility
 */
export const LocationButton: React.FC<LocationButtonProps> = ({
  onLocationCaptured,
  onLocationStart,
  onLocationError,
  disabled = false,
  style,
}) => {
  const [isGettingLocation, setIsGettingLocation] = useState(false);

  const handleGetLocation = async () => {
    if (isGettingLocation || disabled) {
      return;
    }

    setIsGettingLocation(true);
    
    // Notify parent that location capture started
    if (onLocationStart) {
      onLocationStart();
    }
    
    console.log('📍 LocationButton: Starting enhanced location capture...');

    try {
      const result = await simpleLocationService.getCurrentLocationWithUI();
      
      if (result.success && result.coords && result.googleMapsUrl) {
        onLocationCaptured(
          result.googleMapsUrl,
          result.coords.latitude,
          result.coords.longitude
        );
        console.log('📍 LocationButton: Location captured and passed to parent');
      } else {
        console.error('📍 LocationButton: Location capture failed:', result.error);
        // Notify parent of error
        if (onLocationError) {
          onLocationError();
        }
        // The universalLocationService.getCurrentLocationWithUI() already shows error alerts
      }
    } catch (error) {
      console.error('📍 LocationButton: Unexpected error:', error);
      // Notify parent of error
      if (onLocationError) {
        onLocationError();
      }
    } finally {
      setIsGettingLocation(false);
    }
  };

  return (
    <TouchableOpacity
      style={[styles.locationButton, disabled && styles.disabledButton, style]}
      onPress={handleGetLocation}
      disabled={disabled || isGettingLocation}
    >
      <View style={styles.buttonContent}>
        <Text style={styles.buttonText}>
          Get Current Location
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  locationButton: {
    backgroundColor: '#875A7B',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginVertical: 8,
  },
  disabledButton: {
    backgroundColor: '#ccc',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#df3333ff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
});

export default LocationButton;
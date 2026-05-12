import React, { useState } from 'react';
import { TouchableOpacity, Text, View, StyleSheet } from 'react-native';
import { universalLocationService } from '../services/UniversalLocationService';

interface LocationButtonProps {
  onLocationCaptured: (googleMapsUrl: string, latitude: number, longitude: number) => void;
  onLocationStart?: () => void;
  onLocationEnd?: () => void;
  disabled?: boolean;
  style?: any;
}

export const LocationButton: React.FC<LocationButtonProps> = ({
  onLocationCaptured,
  onLocationStart,
  onLocationEnd,
  disabled = false,
  style,
}) => {
  const [isGettingLocation, setIsGettingLocation] = useState(false);

  const handleGetLocation = async () => {
    if (isGettingLocation || disabled) {
      return;
    }

    setIsGettingLocation(true);
    
    if (onLocationStart) {
      onLocationStart();
    }
    
    console.log('📍 LocationButton: Starting enhanced location capture...');

    try {
      const result = await universalLocationService.getCurrentLocation();
      
      if (result.success && result.coords && result.googleMapsUrl) {
        onLocationCaptured(
          result.googleMapsUrl,
          result.coords.latitude,
          result.coords.longitude
        );
        console.log('📍 LocationButton: Location captured and passed to parent');
      }
    } catch (error) {
      console.warn('📍 LocationButton: Location capture stopped or failed silently:', error);
    } finally {
      if (onLocationEnd) {
        onLocationEnd();
      }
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
    borderRadius: 14,
    marginVertical: 8,
  },
  disabledButton: {
    backgroundColor: '#D0C6CC',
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


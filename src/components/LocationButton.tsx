import React, { useState } from 'react';
import { TouchableOpacity, Text, View, StyleSheet, Alert } from 'react-native';
import { universalLocationService } from '../services/UniversalLocationService';

interface LocationButtonProps {
  onLocationCaptured: (googleMapsUrl: string, latitude: number, longitude: number) => void;
  onLocationStart?: () => void;
  onLocationEnd?: () => void;
  disabled?: boolean;
  style?: any;
  onProgress?: (accuracy: number) => void;
}

export const LocationButton: React.FC<LocationButtonProps> = ({
  onLocationCaptured,
  onLocationStart,
  onLocationEnd,
  disabled = false,
  style,
  onProgress,
}) => {
  const [isGettingLocation, setIsGettingLocation] = useState(false);

  const captureLocation = async (): Promise<void> => {
    const result = await universalLocationService.getCurrentLocationForRegistration(onProgress);

    if (!result.success || !result.coords || !result.googleMapsUrl) {
      return new Promise((resolve) => {
        Alert.alert(
          'Location Capture Failed',
          result.error || 'Could not get GPS location. Please enable GPS and try again outdoors.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve() },
            { text: 'Retry', onPress: () => { captureLocation().then(resolve); } },
          ],
        );
      });
    }

    const accuracy = result.coords.accuracy;
    const isCoarse =
      typeof accuracy === 'number' && accuracy > 50;

    const applyLocation = () => {
      onLocationCaptured(
        result.googleMapsUrl!,
        result.coords!.latitude,
        result.coords!.longitude,
      );
    };

    if (isCoarse) {
      return new Promise((resolve) => {
        Alert.alert(
          'Low GPS Accuracy',
          `Current accuracy is ±${accuracy!.toFixed(0)} meters (recommended: ±50m or better).\n\nMove near a window or outdoors for a better fix, or use this location anyway.`,
          [
            { text: 'Retry', onPress: () => captureLocation().then(resolve) },
            { text: 'Use Anyway', onPress: () => { applyLocation(); resolve(); } },
          ],
        );
      });
    }

    if (result.warning) {
      return new Promise((resolve) => {
        Alert.alert(
          'Location Captured',
          result.warning,
          [{ text: 'OK', onPress: () => { applyLocation(); resolve(); } }],
        );
      });
    }

    applyLocation();
  };


  const handleGetLocation = async () => {
    if (isGettingLocation || disabled) {
      return;
    }

    setIsGettingLocation(true);

    if (onLocationStart) {
      onLocationStart();
    }

    try {
      await captureLocation();
    } catch (error) {
      console.warn('📍 LocationButton: Location capture failed:', error);
      Alert.alert(
        'Location Error',
        'An unexpected error occurred while capturing location.',
        [{ text: 'OK' }],
      );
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

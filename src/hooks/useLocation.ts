import { useState, useCallback } from 'react';
import { Alert } from 'react-native';
import { simpleLocationService } from '../services/SimpleLocationService';

interface LocationState {
  isLoading: boolean;
  coordinates: {
    latitude: number;
    longitude: number;
    accuracy?: number;
  } | null;
  googleMapsUrl: string | null;
  error: string | null;
}

interface UseLocationResult extends LocationState {
  getCurrentLocation: () => Promise<void>;
  clearLocation: () => void;
  hasLocation: boolean;
}

/**
 * Enhanced location hook that works on all mobile devices
 * Provides consistent location functionality with proper error handling
 */
export const useLocation = (): UseLocationResult => {
  const [state, setState] = useState<LocationState>({
    isLoading: false,
    coordinates: null,
    googleMapsUrl: null,
    error: null,
  });

  const getCurrentLocation = useCallback(async () => {
    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      console.log('🌍 Starting location capture with enhanced compatibility...');
      
      const result = await simpleLocationService.getCurrentLocation();
      
      if (result.success && result.coords) {
        const newState: LocationState = {
          isLoading: false,
          coordinates: {
            latitude: result.coords.latitude,
            longitude: result.coords.longitude,
            accuracy: result.coords.accuracy,
          },
          googleMapsUrl: result.googleMapsUrl || null,
          error: null,
        };
        
        setState(newState);
        
        // Show success message
        Alert.alert(
          'Location Captured!',
          `Successfully captured your location:\n\nLatitude: ${result.coords.latitude.toFixed(6)}\nLongitude: ${result.coords.longitude.toFixed(6)}${
            result.coords.accuracy ? `\nAccuracy: ±${result.coords.accuracy.toFixed(0)} meters` : ''
          }`,
          [{ text: 'OK' }]
        );
        
        console.log('🌍 Location captured successfully:', result.coords);
      } else {
        setState(prev => ({
          ...prev,
          isLoading: false,
          error: result.error || 'Failed to get location',
        }));
        
        // Show error with helpful troubleshooting
        Alert.alert(
          'Location Failed',
          `Unable to get your current location.\n\n${result.error}\n\nTo fix this:\n• Enable GPS/Location Services\n• Grant location permission to this app\n• Move to an open area with clear sky view\n• Ensure location is working in other apps\n• Restart the app if needed`,
          [
            { text: 'Retry', onPress: getCurrentLocation },
            { text: 'Skip', style: 'cancel' },
          ]
        );
        
        console.error('🌍 Location capture failed:', result.error);
      }
    } catch (error) {
      const errorMessage = `Unexpected error: ${(error as any)?.message || 'Unknown error'}`;
      
      setState(prev => ({
        ...prev,
        isLoading: false,
        error: errorMessage,
      }));
      
      Alert.alert(
        'Location Service Error',
        `An unexpected error occurred while getting your location.\n\nError: ${errorMessage}\n\nThis might be due to:\n• Device GPS hardware issues\n• Location services disabled system-wide\n• App permissions not properly granted\n• Device compatibility issues\n\nPlease check your device settings and try again.`,
        [
          { text: 'Retry', onPress: getCurrentLocation },
          { text: 'Skip', style: 'cancel' },
        ]
      );
      
      console.error('🌍 Unexpected location error:', error);
    }
  }, []);

  const clearLocation = useCallback(() => {
    setState({
      isLoading: false,
      coordinates: null,
      googleMapsUrl: null,
      error: null,
    });
    console.log('🌍 Location data cleared');
  }, []);

  return {
    ...state,
    getCurrentLocation,
    clearLocation,
    hasLocation: !!state.coordinates,
  };
};

export default useLocation;
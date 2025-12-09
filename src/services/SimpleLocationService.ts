import { Platform, Alert, PermissionsAndroid } from 'react-native';
import Geolocation from '@react-native-community/geolocation';

export interface LocationCoords {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

export interface LocationResult {
  success: boolean;
  coords?: LocationCoords;
  error?: string;
  googleMapsUrl?: string;
}

class SimpleLocationService {
  private isGettingLocation = false;

  /**
   * Request location permissions for Android
   */
  async requestLocationPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
        // Check if permissions are already granted
        const coarseLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
        );

        if (coarseLocationStatus) {
          console.log('Location permission already granted');
          return true;
        }

        console.log('Requesting location permission...');
        
        // Request coarse location (more compatible than fine location)
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
          {
            title: 'Location Permission Required',
            message: 'This app needs access to your location to capture shop location',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'Allow',
          }
        );

        const granted = result === PermissionsAndroid.RESULTS.GRANTED;
        console.log('Permission result:', granted ? 'GRANTED' : 'DENIED');
        return granted;
      } else {
        // For iOS, assume permission is handled by the system
        return true;
      }
    } catch (error) {
      console.error('Location permission error:', error);
      return false;
    }
  }

  /**
   * Get current location using basic navigator.geolocation
   * This works on all devices without requiring Google Play Services
   */
  async getCurrentLocation(): Promise<LocationResult> {
    if (this.isGettingLocation) {
      return {
        success: false,
        error: 'Location request already in progress',
      };
    }

    this.isGettingLocation = true;
    console.log('Starting basic location capture...');

    try {
      // First check permissions
      const hasPermission = await this.requestLocationPermission();
      if (!hasPermission) {
        this.isGettingLocation = false;
        return {
          success: false,
          error: 'Location permission denied',
        };
      }

      console.log('Using React Native Geolocation...');

      // Try to get location with basic geolocation API
      const locationResult = await this.getLocationWithNavigator();
      
      this.isGettingLocation = false;
      return locationResult;

    } catch (error) {
      console.error('Location service error:', error);
      this.isGettingLocation = false;
      return {
        success: false,
        error: `Location service error: ${(error as any)?.message || 'Unknown error'}`,
      };
    }
  }

  /**
   * Use navigator.geolocation API with high accuracy for customer registration
   * Now with multiple fallback attempts for better device compatibility
   */
  private async getLocationWithNavigator(): Promise<LocationResult> {
    // Try low accuracy FIRST (fastest, most reliable)
    try {
      console.log('📍 Attempt 1: Getting QUICK location (fastest)...');
      const quickResult = await this.attemptLocationCapture(false, 5000);
      if (quickResult.success) {
        console.log('✅ Quick location captured successfully');
        return quickResult;
      }
      console.warn('⚠️ Quick mode failed, trying balanced mode...');
    } catch (error) {
      console.warn('⚠️ Quick mode attempt error:', error);
    }

    // Fallback: Balanced mode
    try {
      console.log('📍 Attempt 2: Getting BALANCED location...');
      const balancedResult = await this.attemptLocationCapture(true, 8000);
      if (balancedResult.success) {
        console.log('✅ Location captured in balanced mode');
        return balancedResult;
      }
    } catch (error) {
      console.error('❌ All location attempts failed:', error);
    }

    // All attempts failed
    return {
      success: false,
      error: 'Unable to get location after multiple attempts. Please ensure GPS is enabled and try again.',
    };
  }

  /**
   * Attempt to capture location with specific settings
   */
  private attemptLocationCapture(enableHighAccuracy: boolean, timeout: number): Promise<LocationResult> {
    return new Promise((resolve) => {
      const options = {
        enableHighAccuracy,
        timeout,
        maximumAge: 0, // Don't use cached location
      };

      const accuracyLabel = enableHighAccuracy ? 'HIGH' : 'LOW';
      console.log(`📍 Trying ${accuracyLabel} accuracy with ${timeout}ms timeout...`);

      Geolocation.getCurrentPosition(
        (position: any) => {
          console.log(`✅ ${accuracyLabel} accuracy success:`, position.coords);
          const { latitude, longitude, accuracy } = position.coords;
          
          // Log accuracy for monitoring
          if (accuracy) {
            console.log(`📏 GPS Accuracy: ±${accuracy.toFixed(1)} meters`);
            if (accuracy > 100) {
              console.warn('⚠️ Very low accuracy GPS reading:', accuracy.toFixed(1), 'meters');
            } else if (accuracy > 50) {
              console.warn('⚠️ Low accuracy GPS reading:', accuracy.toFixed(1), 'meters');
            } else if (accuracy <= 20) {
              console.log('✅ Excellent GPS accuracy:', accuracy.toFixed(1), 'meters');
            }
          }
          
          resolve({
            success: true,
            coords: {
              latitude,
              longitude,
              accuracy: accuracy || undefined,
            },
            googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
          });
        },
        (error: any) => {
          console.error(`❌ ${accuracyLabel} accuracy error:`, error);
          
          let errorMessage = 'Unable to get location';
          switch (error.code) {
            case 1: // PERMISSION_DENIED
              errorMessage = 'Location permission denied. Please enable location permission in settings.';
              break;
            case 2: // POSITION_UNAVAILABLE
              errorMessage = 'Location unavailable. Please ensure GPS is enabled.';
              break;
            case 3: // TIMEOUT
              errorMessage = `Location request timed out (${accuracyLabel} accuracy mode).`;
              break;
            default:
              errorMessage = `Location error: ${error.message || 'Unknown error'}`;
              break;
          }
          
          resolve({
            success: false,
            error: errorMessage,
          });
        },
        options
      );
    });
  }

  /**
   * Get location with user-friendly UI feedback and accuracy warnings
   */
  async getCurrentLocationWithUI(): Promise<LocationResult> {
    Alert.alert(
      '📍 Getting GPS Location',
      'Quick location check (5-8 seconds). Please wait...',
      [{ text: 'OK' }]
    );

    const result = await this.getCurrentLocation();
    
    if (result.success && result.coords) {
      const accuracy = result.coords.accuracy || 999;
      
      // Only warn if accuracy is VERY poor (>150m)
      if (accuracy > 150) {
        Alert.alert(
          '⚠️ Low GPS Accuracy',
          `Location captured with ±${accuracy.toFixed(0)}m accuracy.\n\nFor better results, move to an open area.\n\nUse this location?`,
          [
            { text: 'Retry', style: 'cancel' },
            { text: 'Use Location', style: 'default' },
          ]
        );
      } else {
        // Good enough accuracy (show quick success for <150m)
        console.log(`✅ Location captured with ±${accuracy.toFixed(0)}m accuracy`);
      }
    } else {
      Alert.alert(
        '❌ Location Capture Failed',
        `${result.error}\n\nTroubleshooting tips:\n• Enable GPS/Location in device settings\n• Grant location permission to this app\n• Move to an open outdoor area\n• Ensure clear view of the sky\n• Wait a moment and try again\n• Restart the app if needed`,
        [{ text: 'OK' }]
      );
    }
    
    return result;
  }

  /**
   * Check if location services are available
   */
  async isLocationAvailable(): Promise<boolean> {
    try {
      const hasPermission = await this.requestLocationPermission();
      return hasPermission;
    } catch (error) {
      console.error('Location availability check failed:', error);
      return false;
    }
  }
}

export const simpleLocationService = new SimpleLocationService();
export default simpleLocationService;
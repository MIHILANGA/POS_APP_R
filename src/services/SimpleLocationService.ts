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
   * Use navigator.geolocation API - most compatible method
   */
  private getLocationWithNavigator(): Promise<LocationResult> {
    return new Promise((resolve) => {
      const options = {
        enableHighAccuracy: false, // Use network location for better compatibility
        timeout: 30000, // 30 second timeout
        maximumAge: 300000, // Accept 5 minute old location
      };

      Geolocation.getCurrentPosition(
        (position: any) => {
          console.log('Location success:', position.coords);
          const { latitude, longitude, accuracy } = position.coords;
          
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
          console.error('Location error:', error);
          
          let errorMessage = 'Unable to get location';
          switch (error.code) {
            case 1: // PERMISSION_DENIED
              errorMessage = 'Location permission denied. Please enable location permission in settings.';
              break;
            case 2: // POSITION_UNAVAILABLE
              errorMessage = 'Location unavailable. Please ensure GPS is enabled and try in an open area.';
              break;
            case 3: // TIMEOUT
              errorMessage = 'Location request timed out. Please try again.';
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
   * Get location with user-friendly UI feedback
   */
  async getCurrentLocationWithUI(): Promise<LocationResult> {
    const result = await this.getCurrentLocation();
    
    if (result.success && result.coords) {
      Alert.alert(
        'Location Captured Successfully!',
        `Latitude: ${result.coords.latitude.toFixed(6)}\nLongitude: ${result.coords.longitude.toFixed(6)}${
          result.coords.accuracy ? `\nAccuracy: ±${result.coords.accuracy.toFixed(0)}m` : ''
        }`,
        [{ text: 'OK' }]
      );
    } else {
      Alert.alert(
        'Location Capture Failed',
        `${result.error}\n\nTroubleshooting tips:\n• Enable location services in device settings\n• Grant location permission to this app\n• Move to an open area\n• Try again in a few moments\n• Restart the app if needed`,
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
import { Platform, Alert, PermissionsAndroid } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import { request, PERMISSIONS, RESULTS, check } from 'react-native-permissions';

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

class UniversalLocationService {
  private isGettingLocation = false;

  /**
   * Request location permissions for both Android and iOS
   */
  async requestLocationPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
        // Check if permissions are already granted
        const fineLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
        );
        const coarseLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
        );

        if (fineLocationStatus || coarseLocationStatus) {
          return true;
        }

        // Request fine location first
        const fineLocationResult = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location Permission Required',
            message: 'This app needs access to your location to capture shop location',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'Allow',
          }
        );

        if (fineLocationResult === PermissionsAndroid.RESULTS.GRANTED) {
          return true;
        }

        // If fine location denied, request coarse location
        const coarseLocationResult = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
          {
            title: 'Location Permission Required',
            message: 'This app needs access to your approximate location to capture shop location',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'Allow',
          }
        );

        return coarseLocationResult === PermissionsAndroid.RESULTS.GRANTED;
      } else {
        // iOS permissions
        const permission = PERMISSIONS.IOS.LOCATION_WHEN_IN_USE;
        const currentStatus = await check(permission);

        if (currentStatus === RESULTS.GRANTED) {
          return true;
        }

        const result = await request(permission);
        return result === RESULTS.GRANTED;
      }
    } catch (error) {
      console.error('Location permission error:', error);
      return false;
    }
  }

  /**
   * Get current location with multiple fallback strategies
   */
  async getCurrentLocation(): Promise<LocationResult> {
    if (this.isGettingLocation) {
      return {
        success: false,
        error: 'Location request already in progress',
      };
    }

    this.isGettingLocation = true;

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

      console.log('📍 Starting location capture with multiple fallback strategies...');

      // Strategy 1: High accuracy GPS (for newer devices with good GPS)
      const highAccuracyResult = await this.tryGetLocationWithConfig({
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 5000,
      });

      if (highAccuracyResult.success) {
        this.isGettingLocation = false;
        return highAccuracyResult;
      }

      console.log('📍 High accuracy failed, trying network-based location...');

      // Strategy 2: Network-based location (for devices with poor GPS but good network)
      const networkResult = await this.tryGetLocationWithConfig({
        enableHighAccuracy: false,
        timeout: 20000,
        maximumAge: 30000,
      });

      if (networkResult.success) {
        this.isGettingLocation = false;
        return networkResult;
      }

      console.log('📍 Network location failed, trying passive location...');

      // Strategy 3: Passive location with longer timeout (for older devices)
      const passiveResult = await this.tryGetLocationWithConfig({
        enableHighAccuracy: false,
        timeout: 30000,
        maximumAge: 60000,
      });

      if (passiveResult.success) {
        this.isGettingLocation = false;
        return passiveResult;
      }

      console.log('📍 All location strategies failed');

      // Strategy 4: Try with watch position as last resort
      const watchResult = await this.tryWatchPosition();
      
      this.isGettingLocation = false;
      return watchResult;

    } catch (error) {
      console.error('📍 Location service error:', error);
      this.isGettingLocation = false;
      return {
        success: false,
        error: `Location service error: ${(error as any)?.message || 'Unknown error'}`,
      };
    }
  }

  /**
   * Try to get location with specific configuration
   */
  private tryGetLocationWithConfig(options: any): Promise<LocationResult> {
    return new Promise((resolve) => {
      Geolocation.getCurrentPosition(
        (position) => {
          console.log('📍 Location success with config:', options, position.coords);
          const { latitude, longitude, accuracy } = position.coords;
          
          resolve({
            success: true,
            coords: {
              latitude,
              longitude,
              accuracy,
            },
            googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
          });
        },
        (error) => {
          console.log('📍 Location failed with config:', options, error);
          resolve({
            success: false,
            error: this.getLocationErrorMessage(error),
          });
        },
        options
      );
    });
  }

  /**
   * Try using watch position as fallback (for devices that need continuous monitoring)
   */
  private tryWatchPosition(): Promise<LocationResult> {
    return new Promise((resolve) => {
      let watchId: number;
      let resolved = false;
      
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          if (watchId) {
            Geolocation.clearWatch(watchId);
          }
          resolve({
            success: false,
            error: 'Location watch timeout - GPS might be disabled or unavailable',
          });
        }
      }, 45000); // 45 second timeout for watch

      watchId = Geolocation.watchPosition(
        (position) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            Geolocation.clearWatch(watchId);
            
            console.log('📍 Watch position success:', position.coords);
            const { latitude, longitude, accuracy } = position.coords;
            
            resolve({
              success: true,
              coords: {
                latitude,
                longitude,
                accuracy,
              },
              googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
            });
          }
        },
        (error) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            Geolocation.clearWatch(watchId);
            
            console.log('📍 Watch position failed:', error);
            resolve({
              success: false,
              error: this.getLocationErrorMessage(error),
            });
          }
        },
        {
          enableHighAccuracy: false,
          interval: 2000, // Update every 2 seconds
          fastestInterval: 1000, // Fastest update interval
        }
      );
    });
  }

  /**
   * Get user-friendly error message based on error code
   */
  private getLocationErrorMessage(error: any): string {
    switch (error.code) {
      case 1: // PERMISSION_DENIED
        return 'Location access denied. Please enable location permission in settings.';
      case 2: // POSITION_UNAVAILABLE
        return 'Location unavailable. Please ensure GPS is enabled and try in an open area.';
      case 3: // TIMEOUT
        return 'Location request timed out. Please ensure GPS is enabled and try again.';
      default:
        return `Location error: ${error.message || 'Unknown error occurred'}`;
    }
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

  /**
   * Get location with user-friendly UI feedback
   */
  async getCurrentLocationWithUI(): Promise<LocationResult> {
    const result = await this.getCurrentLocation();
    
    if (result.success && result.coords) {
      Alert.alert(
        'Location Captured Successfully! 📍',
        `Latitude: ${result.coords.latitude.toFixed(6)}\nLongitude: ${result.coords.longitude.toFixed(6)}${
          result.coords.accuracy ? `\nAccuracy: ±${result.coords.accuracy.toFixed(0)}m` : ''
        }`,
        [{ text: 'OK' }]
      );
    } else {
      Alert.alert(
        'Location Capture Failed',
        `${result.error}\n\nTroubleshooting tips:\n• Ensure GPS is enabled\n• Move to an open area\n• Check location permissions\n• Try again in a few moments`,
        [{ text: 'OK' }]
      );
    }
    
    return result;
  }
}

export const universalLocationService = new UniversalLocationService();
export default universalLocationService;
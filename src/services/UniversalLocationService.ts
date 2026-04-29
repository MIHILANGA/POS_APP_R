import { Platform, Alert, PermissionsAndroid } from 'react-native';
import Geolocation from 'react-native-geolocation-service';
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
  warning?: string;
}

class UniversalLocationService {
  private isGettingLocation = false;
  private readonly targetAccuracyMeters = 15;
  private readonly acceptableAccuracyMeters = 50;
  private readonly fallbackWaitMs = 90000;

  async requestLocationPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
        const fineLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
        );
        const coarseLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
        );

        if (fineLocationStatus || coarseLocationStatus) {
          return true;
        }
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

  async getCurrentLocation(): Promise<LocationResult> {
    if (this.isGettingLocation) {
      return {
        success: false,
        error: 'Location request already in progress',
      };
    }

    this.isGettingLocation = true;

    try {
      const hasPermission = await this.requestLocationPermission();
      if (!hasPermission) {
        this.isGettingLocation = false;
        return {
          success: false,
          error: 'Location permission denied',
        };
      }

      console.log('📍 Starting location capture with multiple fallback strategies...');

      const highAccuracyResult = await this.tryGetLocationWithConfig({
        enableHighAccuracy: true,
        timeout: 30000,
        maximumAge: 0,
        forceRequestLocation: true,
        showLocationDialog: true,
        forceLocationManager: false,
        accuracy: {
          android: 'high',
          ios: 'bestForNavigation',
        },
      });

      if (highAccuracyResult.success) {
        if (highAccuracyResult.warning) {
          console.warn('⚠️ High accuracy fused fix is coarse:', highAccuracyResult.warning);
        }
        this.isGettingLocation = false;
        return highAccuracyResult;
      }

      console.log('📍 High accuracy failed or was too coarse, trying continuous fused capture...');
      const watchResult = await this.tryWatchPosition();

      if (watchResult.success) {
        this.isGettingLocation = false;
        return watchResult;
      }

      console.log('📍 Continuous fused capture failed');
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

  private tryGetLocationWithConfig(options: any): Promise<LocationResult> {
    return new Promise((resolve) => {
      Geolocation.getCurrentPosition(
        (position) => {
          console.log('📍 Location success with config:', options, position.coords);
          const { latitude, longitude, accuracy } = position.coords;

          const warning =
            typeof accuracy === 'number' && accuracy > this.acceptableAccuracyMeters
              ? `Location acquired with low accuracy (±${accuracy.toFixed(0)}m). Move closer to a window or go outdoors for a more precise fused fix.`
              : undefined;
          
          resolve({
            success: true,
            coords: {
              latitude,
              longitude,
              accuracy,
            },
            googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
            warning,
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

  private tryWatchPosition(): Promise<LocationResult> {
    return new Promise((resolve) => {
      let watchId: number | null = null;
      let resolved = false;
      let bestPosition: any | null = null;
      
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          if (watchId !== null) {
            Geolocation.clearWatch(watchId);
          }
          if (bestPosition?.coords) {
            const { latitude, longitude, accuracy } = bestPosition.coords;
            const warning =
              typeof accuracy === 'number' && accuracy > this.acceptableAccuracyMeters
                ? `Best available fused fix is still coarse (±${accuracy.toFixed(0)}m). Use it now, then retry near a window or outdoors for a better fix.`
                : undefined;
            resolve({
              success: true,
              coords: {
                latitude,
                longitude,
                accuracy,
              },
              googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
              warning,
            });
            return;
          }
          resolve({
            success: false,
            error: 'Location watch timeout - GPS might be disabled or unavailable',
          });
        }
      }, this.fallbackWaitMs);

      watchId = Geolocation.watchPosition(
        (position) => {
          if (resolved) {
            return;
          }

          const { latitude, longitude, accuracy } = position.coords;
          if (!bestPosition || (typeof accuracy === 'number' && accuracy < (bestPosition.coords?.accuracy ?? Number.POSITIVE_INFINITY))) {
            bestPosition = position;
          }

          console.log('📍 Watch position update:', position.coords);

          if (typeof accuracy === 'number' && accuracy <= this.targetAccuracyMeters) {
            resolved = true;
            clearTimeout(timeout);
            if (watchId !== null) {
              Geolocation.clearWatch(watchId);
            }

            resolve({
              success: true,
              coords: {
                latitude,
                longitude,
                accuracy,
              },
              googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
            });
            return;
          }

          if (typeof accuracy === 'number' && accuracy <= this.acceptableAccuracyMeters) {
            console.log(`📍 Acceptable fused fix captured: ±${accuracy.toFixed(0)}m`);
          }
        },
        (error) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            if (watchId !== null) {
              Geolocation.clearWatch(watchId);
            }
            
            console.log('📍 Watch position failed:', error);
            resolve({
              success: false,
              error: this.getLocationErrorMessage(error),
            });
          }
        },
        {
          enableHighAccuracy: true,
          interval: 1500,
          fastestInterval: 1000,
          distanceFilter: 0,
          forceRequestLocation: true,
          showLocationDialog: true,
          forceLocationManager: false,
          accuracy: {
            android: 'high',
            ios: 'bestForNavigation',
          },
        }
      );
    });
  }

  private getLocationErrorMessage(error: any): string {
    switch (error.code) {
      case 1:
        return 'Location access denied. Please enable location permission in settings.';
      case 2:
        return 'Location unavailable. Please ensure GPS is enabled and try in an open area.';
      case 3:
        return 'Location request timed out. Please ensure GPS is enabled and try again.';
      default:
        return `Location error: ${error.message || 'Unknown error occurred'}`;
    }
  }

  async isLocationAvailable(): Promise<boolean> {
    try {
      const hasPermission = await this.requestLocationPermission();
      return hasPermission;
    } catch (error) {
      console.error('Location availability check failed:', error);
      return false;
    }
  }

  async getCurrentLocationWithUI(): Promise<LocationResult> {
    const result = await this.getCurrentLocation();
    
    if (result.success && result.coords) {
      const accuracyText = result.coords.accuracy ? `\nAccuracy: ±${result.coords.accuracy.toFixed(0)}m` : '';
      const warningText = result.warning ? `\n\n⚠️ ${result.warning}` : '';
      Alert.alert(
        result.warning ? 'Location Captured With Low Accuracy 📍' : 'Location Captured Successfully! 📍',
        `Latitude: ${result.coords.latitude.toFixed(6)}\nLongitude: ${result.coords.longitude.toFixed(6)}${accuracyText}${warningText}`,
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
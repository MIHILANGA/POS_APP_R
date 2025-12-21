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

  // If GPS accuracy is worse than this, we'll try to improve it briefly.
  private readonly desiredAccuracyMeters = 30;
  private readonly maxImproveWaitMs = 8000;

  /**
   * Request location permissions for Android
   */
  async requestLocationPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
        // Prefer FINE location for accurate GPS. Fall back to COARSE if user denies.
        const fineLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        );
        const coarseLocationStatus = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
        );

        if (fineLocationStatus || coarseLocationStatus) {
          console.log('Location permission already granted');
          return true;
        }

        console.log('Requesting location permission...');

        const fineResult = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location Permission Required',
            message: 'This app needs access to your location to capture shop location',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'Allow',
          },
        );

        if (fineResult === PermissionsAndroid.RESULTS.GRANTED) {
          console.log('Permission result: GRANTED (FINE)');
          return true;
        }

        const coarseResult = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
          {
            title: 'Location Permission Required',
            message: 'This app needs access to your approximate location to capture shop location',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'Allow',
          },
        );

        const granted = coarseResult === PermissionsAndroid.RESULTS.GRANTED;
        console.log('Permission result:', granted ? 'GRANTED (COARSE)' : 'DENIED');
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
    // Prefer HIGH accuracy first (GPS). If the fix is poor, briefly watch for a better accuracy.
    try {
      console.log('📍 Attempt 1: Getting HIGH accuracy GPS location...');
      const highResult = await this.attemptLocationCapture(true, 10000);

      if (highResult.success && highResult.coords) {
        const accuracy = highResult.coords.accuracy;

        if (accuracy !== undefined && accuracy > this.desiredAccuracyMeters) {
          console.warn(
            `⚠️ GPS accuracy is ±${accuracy.toFixed(0)}m (target ≤ ${this.desiredAccuracyMeters}m). Watching for improvement...`,
          );

          const improved = await this.tryImproveAccuracyWithWatch(
            this.maxImproveWaitMs,
            this.desiredAccuracyMeters,
          );

          if (improved.success) {
            console.log('✅ Improved GPS accuracy via watchPosition');
            return improved;
          }
        }

        console.log('✅ High accuracy location captured successfully');
        return highResult;
      }

      console.warn('⚠️ High accuracy failed, trying to improve using watchPosition...');

      // If getCurrentPosition(high) fails (often TIMEOUT indoors), try watchPosition(high)
      // to allow the GPS to warm up and still produce a usable fix.
      const watchResult = await this.tryImproveAccuracyWithWatch(
        this.maxImproveWaitMs,
        this.desiredAccuracyMeters,
      );

      if (watchResult.success) {
        console.log('✅ Location captured via watchPosition fallback');
        return watchResult;
      }

      console.warn('⚠️ watchPosition fallback failed, trying balanced mode...');
    } catch (error) {
      console.warn('⚠️ High accuracy attempt error:', error);
    }

    // Fallback: Balanced mode (network). This may be less accurate.
    try {
      console.log('📍 Attempt 2: Getting BALANCED (network) location...');
      const balancedResult = await this.attemptLocationCapture(false, 12000);
      if (balancedResult.success) {
        const accuracy = balancedResult.coords?.accuracy;
        if (typeof accuracy === 'number' && accuracy > 250) {
          // This reading is too imprecise to be useful for shop/customer validation.
          console.warn(`⚠️ Balanced location accuracy is very poor: ±${accuracy.toFixed(0)}m`);
          return {
            success: false,
            error:
              `GPS accuracy is too low (±${accuracy.toFixed(0)}m). Please move outdoors, turn on Precise location, and try again.`,
          };
        }

        console.log('✅ Location captured in balanced mode');
        return balancedResult;
      }
    } catch (error) {
      console.error('❌ All location attempts failed:', error);
    }

    return {
      success: false,
      error:
        'Unable to get a reliable GPS location. Please ensure Location is ON, allow Precise location, and try in an open outdoor area.',
    };
  }

  /**
   * Watch briefly for a better GPS fix and return the best reading.
   */
  private tryImproveAccuracyWithWatch(
    maxWaitMs: number,
    desiredAccuracyMeters: number,
  ): Promise<LocationResult> {
    return new Promise(resolve => {
      let bestPosition: any | null = null;
      let watchId: number | null = null;
      let finished = false;

      const finish = (result: LocationResult) => {
        if (finished) return;
        finished = true;
        if (watchId !== null) {
          try {
            Geolocation.clearWatch(watchId);
          } catch {
            // ignore
          }
        }
        resolve(result);
      };

      const timeout = setTimeout(() => {
        clearTimeout(timeout);
        if (bestPosition?.coords) {
          const { latitude, longitude, accuracy } = bestPosition.coords;
          finish({
            success: true,
            coords: { latitude, longitude, accuracy: accuracy || undefined },
            googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
          });
          return;
        }
        finish({
          success: false,
          error: 'Unable to improve GPS accuracy. Please try again in an open area.',
        });
      }, maxWaitMs);

      watchId = Geolocation.watchPosition(
        (position: any) => {
          if (finished) return;
          const accuracy = position?.coords?.accuracy;

          if (!bestPosition) {
            bestPosition = position;
          } else {
            const bestAcc = bestPosition.coords?.accuracy;
            if (
              typeof accuracy === 'number' &&
              (typeof bestAcc !== 'number' || accuracy < bestAcc)
            ) {
              bestPosition = position;
            }
          }

          if (typeof accuracy === 'number') {
            console.log(`📏 watchPosition accuracy: ±${accuracy.toFixed(0)}m`);
            if (accuracy <= desiredAccuracyMeters) {
              clearTimeout(timeout);
              const { latitude, longitude } = position.coords;
              finish({
                success: true,
                coords: { latitude, longitude, accuracy },
                googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
              });
            }
          }
        },
        (error: any) => {
          if (finished) return;
          clearTimeout(timeout);
          finish({ success: false, error: this.getErrorMessageFromCode(error) });
        },
        {
          enableHighAccuracy: true,
          distanceFilter: 0,
        },
      );
    });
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

  private getErrorMessageFromCode(error: any): string {
    let errorMessage = 'Unable to get location';
    switch (error?.code) {
      case 1:
        errorMessage = 'Location permission denied. Please enable Precise location in settings.';
        break;
      case 2:
        errorMessage = 'Location unavailable. Please ensure GPS is enabled.';
        break;
      case 3:
        errorMessage = 'Location request timed out. Please try again.';
        break;
      default:
        errorMessage = `Location error: ${error?.message || 'Unknown error'}`;
        break;
    }
    return errorMessage;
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
      
      // Warn if accuracy is poor and allow an actual retry flow.
      if (accuracy > this.desiredAccuracyMeters) {
        const shouldRetry = await new Promise<boolean>(resolve => {
          Alert.alert(
            '⚠️ Low GPS Accuracy',
            `Location captured with ±${accuracy.toFixed(0)}m accuracy.\n\nFor better results, move to an open area and try again.\n\nUse this location?`,
            [
              { text: 'Retry', style: 'cancel', onPress: () => resolve(true) },
              { text: 'Use Location', style: 'default', onPress: () => resolve(false) },
            ],
          );
        });

        if (shouldRetry) {
          return this.getCurrentLocationWithUI();
        }
      }

      console.log(`✅ Location captured with ±${accuracy.toFixed(0)}m accuracy`);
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
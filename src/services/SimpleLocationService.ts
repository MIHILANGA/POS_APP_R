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

  // 🎯 Improved accuracy thresholds for better GPS positioning
  private readonly desiredAccuracyMeters = 20; // Target: 20m (increased from 30m)
  private readonly acceptableAccuracyMeters = 40; // Accept: 40m (reasonable for customer validation)
  private readonly maxImproveWaitMs = 15000; // Wait up to 15s for accuracy improvement (increased from 8s)
  private readonly gpsWarmupWaitMs = 3000; // Initial 3s warmup for GPS to stabilize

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
   * 🎯 IMPROVED: Multi-stage GPS acquisition with accuracy optimization
   * Stage 1: GPS warmup (allow satellites to lock)
   * Stage 2: High accuracy acquisition with extended timeout
   * Stage 3: Continuous improvement via watchPosition
   * Stage 4: Balanced fallback if GPS completely fails
   */
  private async getLocationWithNavigator(): Promise<LocationResult> {
    // 🌟 Stage 1: GPS Warmup - Allow GPS to stabilize before main capture
    console.log('🛰️ Stage 1: GPS warmup (3 seconds)...');
    try {
      // Start watchPosition early to warm up GPS satellites
      const warmupPromise = this.quickGPSWarmup();
      await warmupPromise;
      console.log('✅ GPS warmup complete');
    } catch (warmupError) {
      console.warn('⚠️ GPS warmup had issues, continuing anyway:', warmupError);
    }

    // 🎯 Stage 2: Primary HIGH accuracy capture with extended timeout
    try {
      console.log('📍 Stage 2: Getting HIGH accuracy GPS location (15s timeout)...');
      const highResult = await this.attemptLocationCapture(true, 15000);

      if (highResult.success && highResult.coords) {
        const accuracy = highResult.coords.accuracy;

        // Check if accuracy is excellent (≤20m)
        if (accuracy !== undefined && accuracy <= this.desiredAccuracyMeters) {
          console.log(`✅ Excellent GPS accuracy: ±${accuracy.toFixed(0)}m`);
          return highResult;
        }

        // Check if accuracy is acceptable (≤40m) - good enough for validation
        if (accuracy !== undefined && accuracy <= this.acceptableAccuracyMeters) {
          console.log(`✅ Good GPS accuracy: ±${accuracy.toFixed(0)}m (acceptable)`);
          return highResult;
        }

        // Accuracy is poor (>40m) - try to improve it
        if (accuracy !== undefined && accuracy > this.acceptableAccuracyMeters) {
          console.warn(
            `⚠️ GPS accuracy is ±${accuracy.toFixed(0)}m (target ≤ ${this.desiredAccuracyMeters}m). Trying to improve...`,
          );

          // 🎯 Stage 3: Try to improve accuracy with continuous monitoring
          const improved = await this.tryImproveAccuracyWithWatch(
            this.maxImproveWaitMs,
            this.acceptableAccuracyMeters, // Accept 40m or better
          );

          if (improved.success) {
            console.log('✅ Improved GPS accuracy via continuous monitoring');
            return improved;
          }

          // If improvement failed but we have a reading, use it if not too bad
          if (accuracy < 100) {
            console.warn(`⚠️ Using initial reading with ±${accuracy.toFixed(0)}m accuracy`);
            return highResult;
          }
        }

        console.log('✅ High accuracy location captured successfully');
        return highResult;
      }

      console.warn('⚠️ Initial high accuracy failed, trying extended watchPosition...');

      // If getCurrentPosition(high) fails (often TIMEOUT indoors), try extended watchPosition
      // to allow the GPS to warm up and produce a usable fix
      const watchResult = await this.tryImproveAccuracyWithWatch(
        this.maxImproveWaitMs * 1.5, // Extra time for difficult conditions (22.5s)
        this.acceptableAccuracyMeters, // Accept 40m or better
      );

      if (watchResult.success) {
        console.log('✅ Location captured via extended watchPosition');
        return watchResult;
      }

      console.warn('⚠️ Extended watchPosition failed, trying balanced mode...');
    } catch (error) {
      console.warn('⚠️ High accuracy attempt error:', error);
    }

    // 🎯 Stage 4: Final fallback - Balanced mode (network-assisted)
    try {
      console.log('📍 Stage 4: FINAL FALLBACK - Getting BALANCED (network) location...');
      const balancedResult = await this.attemptLocationCapture(false, 15000);
      if (balancedResult.success) {
        const accuracy = balancedResult.coords?.accuracy;
        if (typeof accuracy === 'number' && accuracy > 200) {
          // This reading is too imprecise to be useful for customer validation.
          console.warn(`⚠️ Balanced location accuracy is very poor: ±${accuracy.toFixed(0)}m`);
          return {
            success: false,
            error:
              `GPS accuracy is extremely low (±${accuracy.toFixed(0)}m).\n\n📱 Troubleshooting:\n• Move to an open outdoor area\n• Enable "High accuracy" location mode in device settings\n• Wait 10-15 seconds for GPS to stabilize\n• Ensure clear view of the sky\n• Restart device if GPS not working`,
          };
        }

        console.log(`✅ Location captured in balanced mode with ±${accuracy?.toFixed(0)}m accuracy`);
        return balancedResult;
      }
    } catch (error) {
      console.error('❌ All location attempts failed:', error);
    }

    return {
      success: false,
      error:
        'Unable to get GPS location after all attempts.\n\n📱 Please:\n• Enable Location/GPS in device settings\n• Grant "Precise location" permission\n• Move to an open outdoor area\n• Wait 10-15 seconds\n• Ensure device has GPS capability\n• Restart the app and try again',
    };
  }

  /**
   * 🛰️ GPS Warmup: Start watchPosition briefly to help satellites lock
   */
  private quickGPSWarmup(): Promise<void> {
    return new Promise(resolve => {
      let watchId: number | null = null;
      const timeout = setTimeout(() => {
        if (watchId !== null) {
          try {
            Geolocation.clearWatch(watchId);
          } catch {
            // ignore
          }
        }
        resolve();
      }, this.gpsWarmupWaitMs);

      watchId = Geolocation.watchPosition(
        (position: any) => {
          // GPS is responding, warmup successful
          console.log('🛰️ GPS satellites locked');
        },
        (error: any) => {
          // Warmup failed but continue anyway
          console.warn('⚠️ GPS warmup error (continuing):', error?.message);
        },
        {
          enableHighAccuracy: true,
          distanceFilter: 0,
          timeout: this.gpsWarmupWaitMs,
        },
      );
    });
  }

  /**
   * 🎯 IMPROVED: Continuously monitor GPS for better fix and return the best reading
   * Now with smarter accuracy tracking and longer patience for difficult conditions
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
          console.log(`⏱️ Timeout reached. Best accuracy achieved: ±${accuracy?.toFixed(0) || '?'}m`);
          finish({
            success: true,
            coords: { latitude, longitude, accuracy: accuracy || undefined },
            googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
          });
          return;
        }
        finish({
          success: false,
          error: 'Unable to get GPS fix. Please move to an open area and ensure GPS is enabled.',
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
            console.log(`📏 GPS reading: ±${accuracy.toFixed(0)}m (target: ≤${desiredAccuracyMeters}m)`);
            
            // Accept reading if it meets desired accuracy
            if (accuracy <= desiredAccuracyMeters) {
              clearTimeout(timeout);
              const { latitude, longitude } = position.coords;
              console.log(`✅ Excellent accuracy achieved: ±${accuracy.toFixed(0)}m`);
              finish({
                success: true,
                coords: { latitude, longitude, accuracy },
                googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
              });
            } else if (accuracy <= desiredAccuracyMeters * 1.5) {
              // If we get close to target (within 1.5x), it's good enough
              console.log(`✅ Good accuracy achieved: ±${accuracy.toFixed(0)}m (acceptable)`);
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
   * 🎯 IMPROVED: Attempt to capture location with optimized settings
   */
  private attemptLocationCapture(enableHighAccuracy: boolean, timeout: number): Promise<LocationResult> {
    return new Promise((resolve) => {
      const options = {
        enableHighAccuracy,
        timeout,
        maximumAge: 0, // Never use cached location - always get fresh GPS reading
        distanceFilter: 0, // Report all location updates
      };

      const accuracyLabel = enableHighAccuracy ? 'HIGH' : 'LOW';
      console.log(`📍 Trying ${accuracyLabel} accuracy with ${timeout}ms timeout...`);

      Geolocation.getCurrentPosition(
        (position: any) => {
          console.log(`✅ ${accuracyLabel} accuracy success:`, position.coords);
          const { latitude, longitude, accuracy } = position.coords;
          
          // Log accuracy with detailed quality assessment
          if (accuracy) {
            console.log(`📏 GPS Accuracy: ±${accuracy.toFixed(1)} meters`);
            if (accuracy > 100) {
              console.warn('⚠️ Very poor GPS accuracy:', accuracy.toFixed(1), 'meters - May not be reliable');
            } else if (accuracy > 50) {
              console.warn('⚠️ Poor GPS accuracy:', accuracy.toFixed(1), 'meters - Move to open area for better signal');
            } else if (accuracy > 30) {
              console.log('📍 Acceptable GPS accuracy:', accuracy.toFixed(1), 'meters');
            } else if (accuracy <= 20) {
              console.log('✅ Excellent GPS accuracy:', accuracy.toFixed(1), 'meters');
            } else {
              console.log('✅ Good GPS accuracy:', accuracy.toFixed(1), 'meters');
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
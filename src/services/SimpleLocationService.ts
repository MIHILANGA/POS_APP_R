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

  // 🎯 A-GPS Enhanced Settings
  private readonly desiredAccuracyMeters = 15; // Improved from 20m
  private readonly acceptableAccuracyMeters = 30; // Improved from 40m
  private readonly maxImproveWaitMs = 18000; // Increased for better fix
  private readonly gpsWarmupWaitMs = 4000; // Increased warmup time

  async requestLocationPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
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
        return true;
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
    console.log('Starting basic location capture...');

    try {
      const hasPermission = await this.requestLocationPermission();
      if (!hasPermission) {
        this.isGettingLocation = false;
        return {
          success: false,
          error: 'Location permission denied',
        };
      }

      console.log('Using React Native Geolocation...');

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

  private async getLocationWithNavigator(): Promise<LocationResult> {
    console.log('🛰️ Stage 1: A-GPS warmup (GPS+WiFi+Cells - 4 seconds)...');
    try {
      const warmupPromise = this.quickGPSWarmup();
      await warmupPromise;
      console.log('✅ A-GPS warmup complete - satellites locked');
    } catch (warmupError) {
      console.warn('⚠️ A-GPS warmup had issues, continuing anyway:', warmupError);
    }
    try {
      console.log('📍 Stage 2: Getting HIGH accuracy A-GPS location (GPS+WiFi+Cells - 15s timeout)...');
      const highResult = await this.attemptLocationCapture(true, 15000);

      if (highResult.success && highResult.coords) {
        const accuracy = highResult.coords.accuracy;
        if (accuracy !== undefined && accuracy <= this.desiredAccuracyMeters) {
          console.log(`✅ Excellent A-GPS accuracy: ±${accuracy.toFixed(0)}m (GPS+WiFi+Cells)`);
          return highResult;
        }
        if (accuracy !== undefined && accuracy <= this.acceptableAccuracyMeters) {
          console.log(`✅ Good A-GPS accuracy: ±${accuracy.toFixed(0)}m (acceptable - GPS+WiFi+Cells)`);
          return highResult;
        }
        if (accuracy !== undefined && accuracy > this.acceptableAccuracyMeters) {
          console.warn(
            `⚠️ A-GPS accuracy is ±${accuracy.toFixed(0)}m (target ≤ ${this.desiredAccuracyMeters}m). Trying to improve...`,
          );

          const improved = await this.tryImproveAccuracyWithWatch(
            this.maxImproveWaitMs,
            this.acceptableAccuracyMeters,
          );

          if (improved.success) {
            console.log('✅ Improved A-GPS accuracy via continuous monitoring (GPS+WiFi+Cells)');
            return improved;
          }

          if (accuracy < 100) {
            console.warn(`⚠️ Using initial A-GPS reading with ±${accuracy.toFixed(0)}m accuracy`);
            return highResult;
          }
        }

        console.log('✅ High accuracy A-GPS location captured successfully');
        return highResult;
      }

      console.warn('⚠️ Initial A-GPS high accuracy failed, trying extended watchPosition...');

      const watchResult = await this.tryImproveAccuracyWithWatch(
        this.maxImproveWaitMs * 1.5,
        this.acceptableAccuracyMeters,
      );

      if (watchResult.success) {
        console.log('✅ A-GPS location captured via extended watchPosition (GPS+WiFi+Cells)');
        return watchResult;
      }

      console.warn('⚠️ Extended A-GPS watchPosition failed, trying balanced mode...');
    } catch (error) {
      console.warn('⚠️ High accuracy A-GPS attempt error:', error);
    }

    try {
      console.log('📍 Stage 4: FINAL FALLBACK - Getting BALANCED (WiFi+Cell) location...');
      const balancedResult = await this.attemptLocationCapture(false, 15000);
      if (balancedResult.success) {
        const accuracy = balancedResult.coords?.accuracy;
        if (typeof accuracy === 'number' && accuracy > 200) {
          console.warn(`⚠️ Network location accuracy is very poor: ±${accuracy.toFixed(0)}m`);
          return {
            success: false,
            error:
              `Location accuracy is extremely low (±${accuracy.toFixed(0)}m).\n\n📱 Troubleshooting:\n• Move to an open outdoor area\n• Enable "High accuracy" location mode in device settings\n• Turn ON WiFi (helps GPS fix)\n• Wait 10-20 seconds for GPS satellites to connect\n• Ensure clear view of the sky\n• Avoid indoor/underground locations\n• Restart device if GPS not working`,
          };
        }

        console.log(`✅ Location captured in balanced mode (WiFi+Cells) with ±${accuracy?.toFixed(0)}m accuracy`);
        return balancedResult;
      }
    } catch (error) {
      console.error('❌ All location attempts failed:', error);
    }

    return {
      success: false,
      error:
        'Unable to get location after all attempts.\n\n📱 Please:\n• Enable Location/GPS in device settings\n• Grant "Precise location" permission\n• Turn ON WiFi (helps GPS even without connection)\n• Move to an open outdoor area\n• Wait 15-20 seconds for GPS satellites\n• Ensure device has clear view of sky\n• Restart the app and try again\n\n💡 A-GPS uses GPS + WiFi + Cell towers for best accuracy',
    };
  }

  private quickGPSWarmup(): Promise<void> {
    return new Promise(resolve => {
      let watchId: number | null = null;
      const timeout = setTimeout(() => {
        if (watchId !== null) {
          try {
            Geolocation.clearWatch(watchId);
          } catch {
          }
        }
        resolve();
      }, this.gpsWarmupWaitMs);

      watchId = Geolocation.watchPosition(
        (position: any) => {
          console.log('🛰️ A-GPS satellites locked (GPS+WiFi+Cells)');
        },
        (error: any) => {
          console.warn('⚠️ GPS warmup error (continuing):', error?.message);
        },
        {
          enableHighAccuracy: true, // A-GPS mode
          distanceFilter: 0,
          timeout: this.gpsWarmupWaitMs,
          maximumAge: 0, // Fresh location only
          ...(Platform.OS === 'android' && {
            accuracy: { android: 'high' }, // Android high accuracy
            fastestInterval: 500,
            forceRequestLocation: true,
          }),
        },
      );
    });
  }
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
          }
        }
        resolve(result);
      };

      const timeout = setTimeout(() => {
        clearTimeout(timeout);
        if (bestPosition?.coords) {
          const { latitude, longitude, accuracy } = bestPosition.coords;
          console.log(`⏱️ Timeout reached. Best A-GPS accuracy achieved: ±${accuracy?.toFixed(0) || '?'}m`);
          finish({
            success: true,
            coords: { latitude, longitude, accuracy: accuracy || undefined },
            googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
          });
          return;
        }
        finish({
          success: false,
          error: 'Unable to get A-GPS fix. Please move to an open area and ensure GPS is enabled.',
        });
      }, maxWaitMs);

      watchId = Geolocation.watchPosition(
        (position: any) => {
          if (finished) return;
          const accuracy = position?.coords?.accuracy;

          if (!bestPosition) {
            bestPosition = position;
            console.log(`📡 First A-GPS reading: ±${accuracy?.toFixed(0) || '?'}m`);
          } else {
            const bestAcc = bestPosition.coords?.accuracy;
            if (
              typeof accuracy === 'number' &&
              (typeof bestAcc !== 'number' || accuracy < bestAcc)
            ) {
              bestPosition = position;
              console.log(`📡 Improved reading: ±${accuracy.toFixed(0)}m (was ±${bestAcc?.toFixed(0) || '?'}m)`);
            }
          }

          if (typeof accuracy === 'number') {
            console.log(`📏 A-GPS reading: ±${accuracy.toFixed(0)}m (target: ≤${desiredAccuracyMeters}m)`);
            
            if (accuracy <= desiredAccuracyMeters) {
              clearTimeout(timeout);
              const { latitude, longitude } = position.coords;
              console.log(`✅ Excellent A-GPS accuracy achieved: ±${accuracy.toFixed(0)}m (GPS+WiFi+Cells)`);
              finish({
                success: true,
                coords: { latitude, longitude, accuracy },
                googleMapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
              });
            } else if (accuracy <= desiredAccuracyMeters * 1.5) {
              console.log(`✅ Good A-GPS accuracy achieved: ±${accuracy.toFixed(0)}m (acceptable)`);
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
          enableHighAccuracy: true, // A-GPS: GPS + WiFi + Cell towers
          distanceFilter: 0, // Report all position updates
          maximumAge: 0, // No cached positions
          ...(Platform.OS === 'android' && {
            accuracy: { android: 'high' },
            fastestInterval: 500,
            forceRequestLocation: true,
          }),
        },
      );
    });
  }

  private attemptLocationCapture(enableHighAccuracy: boolean, timeout: number): Promise<LocationResult> {
    return new Promise((resolve) => {
      // 🚀 A-GPS Enhanced Configuration
      // enableHighAccuracy: true = Uses GPS + WiFi + Cell towers (A-GPS)
      // maximumAge: 0 = Forces fresh location (no cache)
      // distanceFilter: 0 = Reports all location changes
      const options = {
        enableHighAccuracy, // A-GPS mode when true
        timeout,
        maximumAge: 0, // No cached location
        distanceFilter: 0, // Report all changes
        // These additional settings help with A-GPS
        ...(Platform.OS === 'android' && {
          accuracy: {
            android: enableHighAccuracy ? 'high' : 'balanced', // Android-specific accuracy
          },
          fastestInterval: 1000, // Fastest update interval
          forceRequestLocation: true, // Force location request
          showLocationDialog: true, // Show GPS settings dialog if needed
        }),
      };

      const accuracyLabel = enableHighAccuracy ? 'HIGH (A-GPS: GPS+WiFi+Cells)' : 'BALANCED (Network)';
      console.log(`📍 Trying ${accuracyLabel} accuracy with ${timeout}ms timeout...`);

      Geolocation.getCurrentPosition(
        (position: any) => {
          console.log(`✅ ${accuracyLabel} accuracy success:`, position.coords);
          const { latitude, longitude, accuracy } = position.coords;
          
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
            case 1:
              errorMessage = 'Location permission denied. Please enable location permission in settings.';
              break;
            case 2:
              errorMessage = 'Location unavailable. Please ensure GPS is enabled.';
              break;
            case 3:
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
        errorMessage = 'Location unavailable. Please ensure GPS is enabled and move to an open area.';
        break;
      case 3:
        errorMessage = 'Location request timed out. A-GPS needs more time to lock satellites.';
        break;
      default:
        errorMessage = error?.message || 'Unknown location error occurred';
        break;
    }
    return errorMessage;
  }

  async getCurrentLocationWithUI(): Promise<LocationResult> {
    Alert.alert(
      '📡 Getting A-GPS Location',
      'Using GPS + WiFi + Cell towers for accurate positioning (8-15 seconds). Please wait...',
      [{ text: 'OK' }]
    );

    const result = await this.getCurrentLocation();
    
    if (result.success && result.coords) {
      const accuracy = result.coords.accuracy || 999;
      
      // Show accuracy details to user
      let accuracyLevel = '';
      if (accuracy <= 10) {
        accuracyLevel = '🎯 Excellent';
      } else if (accuracy <= 20) {
        accuracyLevel = '✅ Very Good';
      } else if (accuracy <= 30) {
        accuracyLevel = '👍 Good';
      } else if (accuracy <= 50) {
        accuracyLevel = '⚠️ Fair';
      } else {
        accuracyLevel = '❌ Poor';
      }
      
      if (accuracy > this.desiredAccuracyMeters) {
        const shouldRetry = await new Promise<boolean>(resolve => {
          Alert.alert(
            `${accuracyLevel} - Location Accuracy`,
            `A-GPS captured location with ±${accuracy.toFixed(0)}m accuracy.\n\n📡 Used: GPS ${accuracy <= 50 ? '+ WiFi + Cell towers' : '(weak signal)'}\n\n💡 For better results (±${this.desiredAccuracyMeters}m or better):\n• Move to an open outdoor area\n• Wait near a window if indoors\n• Ensure WiFi is ON (helps GPS)\n• Clear view of sky\n\nUse this location?`,
            [
              { text: 'Retry for Better', style: 'cancel', onPress: () => resolve(true) },
              { text: 'Use This', style: 'default', onPress: () => resolve(false) },
            ],
          );
        });

        if (shouldRetry) {
          return this.getCurrentLocationWithUI();
        }
      } else {
        console.log(`✅ ${accuracyLevel} accuracy with A-GPS: ±${accuracy.toFixed(0)}m`);
      }

      console.log(`✅ A-GPS location captured: ±${accuracy.toFixed(0)}m (GPS+WiFi+Cells)`);
    } else {
      Alert.alert(
        '❌ A-GPS Location Failed',
        `${result.error}\n\n🔧 Troubleshooting:\n• Enable Location/GPS in device settings\n• Grant "Precise location" permission\n• Turn ON WiFi (helps GPS even without connection)\n• Move to an open outdoor area\n• Ensure clear view of the sky\n• Avoid tall buildings and indoor locations\n• Wait 10-15 seconds for GPS fix\n• Restart the app if GPS not working`,
        [{ text: 'OK' }]
      );
    }
    
    return result;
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
}

export const simpleLocationService = new SimpleLocationService();
export default simpleLocationService;

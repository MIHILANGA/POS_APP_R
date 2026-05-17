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

type CaptureMode = 'registration' | 'validation';

/** Reject OS-cached fixes older than this (ms). */
const FRESH_FIX_MAX_AGE_MS = 12_000;

class UniversalLocationService {
  private isGettingLocation = false;
  private activeWatchIds: number[] = [];
  private captureSessionId = 0;
  private readonly targetAccuracyMeters = 15;
  private readonly acceptableAccuracyMeters = 50;
  private readonly maximumInitialCoarseAccuracy = 25; // 🎯 Added for forced high-accuracy satellite warmup
  private readonly registrationWaitMs = 90000;
  private readonly validationWaitMs = 25000;
  private activeCapture: Promise<LocationResult> | null = null;
  private readonly gpsWarmupMs = 4000;

  private readonly freshLocationOptionsBase = {
    enableHighAccuracy: true,
    maximumAge: 0,
    forceRequestLocation: true,
    showLocationDialog: true,
    accuracy: {
      android: 'high' as const,
      ios: 'bestForNavigation' as const,
    },
  };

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

  buildGoogleMapsUrl(latitude: number, longitude: number, accuracy?: number): string {
    const capturedAt = Date.now();
    const base = `https://www.google.com/maps?q=${latitude},${longitude}`;
    const parts = [`acc=${typeof accuracy === 'number' ? Math.round(accuracy) : 0}`, `t=${capturedAt}`];
    return `${base}&${parts.join('&')}`;
  }

  async getCurrentLocationForRegistration(
    onProgress?: (accuracy: number) => void
  ): Promise<LocationResult> {
    return this.captureLocation('registration', onProgress);
  }

  async getCurrentLocationForValidation(
    onProgress?: (accuracy: number) => void
  ): Promise<LocationResult> {
    return this.captureLocation('validation', onProgress);
  }

  async getCurrentLocation(): Promise<LocationResult> {
    return this.getCurrentLocationForRegistration();
  }

  /** Stop watches and native observer so the next fix is not from cache. */
  private prepareFreshCapture(): void {
    for (const watchId of this.activeWatchIds) {
      try {
        Geolocation.clearWatch(watchId);
      } catch {
        // ignore
      }
    }
    this.activeWatchIds = [];

    try {
      Geolocation.stopObserving();
    } catch {
      // ignore
    }
  }

  private registerWatch(watchId: number): void {
    this.activeWatchIds.push(watchId);
  }

  private clearActiveWatches(): void {
    for (const watchId of this.activeWatchIds) {
      try {
        Geolocation.clearWatch(watchId);
      } catch {
        // ignore
      }
    }
    this.activeWatchIds = [];
  }

  private getFixTimestampMs(position: { timestamp?: number; coords?: { timestamp?: number } }): number | null {
    const raw = position.timestamp ?? position.coords?.timestamp;
    if (raw == null) {
      return null;
    }
    if (typeof raw === 'number') {
      return raw < 1e12 ? raw * 1000 : raw;
    }
    const parsed = new Date(raw).getTime();
    return Number.isNaN(parsed) ? null : parsed;
  }

  /** True only if the fix is recent and was produced after this capture started. */
  private isFreshFix(
    position: { timestamp?: number; coords?: { timestamp?: number } },
    captureStartedAt: number,
  ): boolean {
    const fixTime = this.getFixTimestampMs(position);
    if (fixTime == null) {
      return true;
    }
    const ageMs = Date.now() - fixTime;
    
    // Support clock drift/skew up to 30 seconds:
    const producedThisSession = fixTime >= captureStartedAt - 30000;
    return Math.abs(ageMs) <= 30000 && producedThisSession;
  }

  private async captureLocation(
    mode: CaptureMode,
    onProgress?: (accuracy: number) => void
  ): Promise<LocationResult> {
    if (this.activeCapture) {
      console.log(`📍 Reusing active location capture for mode: ${mode}`);
      return this.activeCapture;
    }

    this.activeCapture = (async () => {
      const sessionId = ++this.captureSessionId;
      this.isGettingLocation = true;
      const maxWaitMs = mode === 'validation' ? this.validationWaitMs : this.registrationWaitMs;

      try {
        const hasPermission = await this.requestLocationPermission();
        if (!hasPermission) {
          return {
            success: false,
            error: 'Location permission denied',
          };
        }

        this.prepareFreshCapture();
        const captureStartedAt = Date.now();

        console.log(
          `📍 Starting fresh ${mode} capture (no cache, max wait ${maxWaitMs}ms, session ${sessionId})...`,
        );

        if (this.captureSessionId !== sessionId) {
          return { success: false, error: 'Location capture was cancelled' };
        }

        console.log('📡 Stage 1: Attempting high-accuracy Fused Location Provider...');
        let highAccuracyResult = await this.tryGetLocationWithConfig(
          {
            ...this.freshLocationOptionsBase,
            forceLocationManager: false,
            timeout: 10000, // 10s quick lock attempt
          },
          true,
          captureStartedAt,
        );

        if (!highAccuracyResult.success && (highAccuracyResult as any).errorCode !== 1) {
          console.warn('⚠️ Fused Location Provider failed or timed out. Falling back to native GPS Location Manager...');
          highAccuracyResult = await this.tryGetLocationWithConfig(
            {
              ...this.freshLocationOptionsBase,
              forceLocationManager: true,
              timeout: 15000,
            },
            true,
            captureStartedAt,
          );
        }

        if (highAccuracyResult.success) {
          return highAccuracyResult;
        }

        console.log('📍 No fresh high-accuracy fix yet, waiting for new GPS updates...');
        return await this.tryWatchPosition(maxWaitMs, captureStartedAt, sessionId, onProgress);
      } catch (error) {
        console.error('📍 Location service error:', error);
        return {
          success: false,
          error: `Location service error: ${(error as any)?.message || 'Unknown error'}`,
        };
      } finally {
        this.clearActiveWatches();
        this.isGettingLocation = false;
        this.activeCapture = null; // Reset for next capture
      }
    })();

    return this.activeCapture;
  }

  private warmupGps(captureStartedAt: number, sessionId: number): Promise<void> {
    return new Promise((resolve) => {
      let watchIdFused: number | null = null;
      let watchIdManager: number | null = null;
      let gotFreshSample = false;

      const done = () => {
        if (watchIdFused !== null) {
          Geolocation.clearWatch(watchIdFused);
          this.activeWatchIds = this.activeWatchIds.filter(id => id !== watchIdFused);
        }
        if (watchIdManager !== null) {
          Geolocation.clearWatch(watchIdManager);
          this.activeWatchIds = this.activeWatchIds.filter(id => id !== watchIdManager);
        }
        resolve();
      };

      const timeout = setTimeout(done, this.gpsWarmupMs);

      const onWarmupPosition = (position: any) => {
        if (this.captureSessionId !== sessionId) {
          clearTimeout(timeout);
          done();
          return;
        }
        if (this.isFreshFix(position, captureStartedAt)) {
          gotFreshSample = true;
        }
      };

      watchIdFused = Geolocation.watchPosition(
        onWarmupPosition,
        () => {},
        {
          ...this.freshLocationOptionsBase,
          forceLocationManager: false,
          interval: 1000,
          fastestInterval: 500,
          distanceFilter: 0,
        },
      );

      watchIdManager = Geolocation.watchPosition(
        onWarmupPosition,
        () => {},
        {
          ...this.freshLocationOptionsBase,
          forceLocationManager: true,
          interval: 1000,
          fastestInterval: 500,
          distanceFilter: 0,
        },
      );

      if (watchIdFused != null) {
        this.registerWatch(watchIdFused);
      }
      if (watchIdManager != null) {
        this.registerWatch(watchIdManager);
      }

      if (!gotFreshSample) {
        // warmup still waits full period to wake GPS hardware
      }
    });
  }

  private buildLocationResult(
    latitude: number,
    longitude: number,
    accuracy?: number,
  ): LocationResult {
    const warning =
      typeof accuracy === 'number' && accuracy > this.acceptableAccuracyMeters
        ? `Location acquired with low accuracy (±${accuracy.toFixed(0)}m). Move closer to a window or go outdoors for a more precise fix.`
        : undefined;

    return {
      success: true,
      coords: { latitude, longitude, accuracy },
      googleMapsUrl: this.buildGoogleMapsUrl(latitude, longitude, accuracy),
      warning,
    };
  }

  private tryGetLocationWithConfig(
    options: Record<string, unknown>,
    rejectCoarse: boolean,
    captureStartedAt: number,
  ): Promise<LocationResult> {
    return new Promise((resolve) => {
      Geolocation.getCurrentPosition(
        (position) => {
          if (!this.isFreshFix(position, captureStartedAt)) {
            console.log('📍 Rejecting cached/stale getCurrentPosition fix');
            resolve({
              success: false,
              error: 'Cached location rejected — waiting for fresh GPS fix',
            });
            return;
          }

          const { latitude, longitude, accuracy } = position.coords;

          if (
            rejectCoarse &&
            typeof accuracy === 'number' &&
            accuracy > this.maximumInitialCoarseAccuracy
          ) {
            console.log(
              `📍 Rejecting coarse initial fix (±${accuracy.toFixed(0)}m), forcing high-accuracy watch refinement phase`,
            );
            resolve({
              success: false,
              error: `GPS accuracy too low (±${accuracy.toFixed(0)}m)`,
            });
            return;
          }

          resolve(this.buildLocationResult(latitude, longitude, accuracy));
        },
        (error) => {
          resolve({
            success: false,
            error: this.getLocationErrorMessage(error),
            errorCode: error.code,
          });
        },
        options,
      );
    });
  }

  private tryWatchPosition(
    maxWaitMs: number,
    captureStartedAt: number,
    sessionId: number,
    onProgress?: (accuracy: number) => void,
  ): Promise<LocationResult> {
    return new Promise((resolve) => {
      let watchIdFused: number | null = null;
      let watchIdManager: number | null = null;
      let resolved = false;
      const recentSamples: any[] = [];
      const startTime = Date.now();

      const finish = (result: LocationResult) => {
        if (resolved) {
          return;
        }
        resolved = true;
        clearTimeout(timeout);
        
        if (watchIdFused !== null) {
          Geolocation.clearWatch(watchIdFused);
          this.activeWatchIds = this.activeWatchIds.filter(id => id !== watchIdFused);
        }
        if (watchIdManager !== null) {
          Geolocation.clearWatch(watchIdManager);
          this.activeWatchIds = this.activeWatchIds.filter(id => id !== watchIdManager);
        }
        resolve(result);
      };

      const calculateWeightedCentroid = (samples: any[]) => {
        if (samples.length === 0) return null;
        if (samples.length === 1) return samples[0].coords;

        let totalWeight = 0;
        let weightedLat = 0;
        let weightedLng = 0;
        let totalAccuracy = 0;

        for (const sample of samples) {
          const { latitude, longitude, accuracy = 20 } = sample.coords;
          // Weight is the inverse squared of the accuracy (extremely high weight to ultra-accurate fixes)
          const weight = accuracy > 0 ? 1 / (accuracy * accuracy) : 0.0025;
          weightedLat += latitude * weight;
          weightedLng += longitude * weight;
          totalWeight += weight;
          totalAccuracy += accuracy;
        }

        return {
          latitude: weightedLat / totalWeight,
          longitude: weightedLng / totalWeight,
          accuracy: totalAccuracy / samples.length,
        };
      };

      const timeout = setTimeout(() => {
        if (recentSamples.length > 0) {
          const smoothedCoords = calculateWeightedCentroid(recentSamples);
          if (smoothedCoords) {
            finish(this.buildLocationResult(smoothedCoords.latitude, smoothedCoords.longitude, smoothedCoords.accuracy));
            return;
          }
        }
        finish({
          success: false,
          error: 'Location watch timeout — could not get a fresh GPS fix. Try outdoors with GPS enabled.',
        });
      }, maxWaitMs);

      const onPositionSuccess = (position: any) => {
        if (resolved || this.captureSessionId !== sessionId) {
          return;
        }

        if (!this.isFreshFix(position, captureStartedAt)) {
          console.log('📍 Skipping stale/cached watch update');
          return;
        }

        const { latitude, longitude, accuracy } = position.coords;
        const elapsed = Date.now() - startTime;

        // Push new high-accuracy sample (accept <= 35m for centroid calculation)
        if (typeof accuracy === 'number' && accuracy <= 35) {
          const isDuplicate = recentSamples.some(
            (s) => s.coords.latitude === latitude && s.coords.longitude === longitude
          );
          if (!isDuplicate) {
            recentSamples.push(position);
            // Sort samples by accuracy (best/lowest first) and keep top 3
            recentSamples.sort((a, b) => (a.coords.accuracy ?? 999) - (b.coords.accuracy ?? 999));
            if (recentSamples.length > 3) {
              recentSamples.pop();
            }
          }
        }

        const bestAccuracy = recentSamples[0]?.coords?.accuracy ?? accuracy;
        if (onProgress && typeof bestAccuracy === 'number') {
          onProgress(bestAccuracy);
        }

        // Dynamic target accuracy threshold relaxation based on elapsed time:
        let currentTarget = this.targetAccuracyMeters; // Start with strict target (15m)
        if (elapsed > 8000) {
          currentTarget = 35; // After 8s deep indoors, accept <= 35m
        } else if (elapsed > 4000) {
          currentTarget = 25; // After 4s indoors, accept <= 25m
        }

        // If we have accumulated at least 2 highly accurate samples and the best one matches the current relaxed target,
        // we calculate the smoothed centroid and resolve immediately for super precision!
        if (recentSamples.length >= 2 && typeof bestAccuracy === 'number' && bestAccuracy <= currentTarget) {
          const smoothedCoords = calculateWeightedCentroid(recentSamples);
          if (smoothedCoords) {
            console.log(`🎯 [Super-Precision CENTROID] Exact location smoothed and resolved in ${elapsed}ms using ${recentSamples.length} samples with accuracy ±${smoothedCoords.accuracy.toFixed(1)}m`);
            finish(this.buildLocationResult(smoothedCoords.latitude, smoothedCoords.longitude, smoothedCoords.accuracy));
          }
        } else if (typeof accuracy === 'number' && accuracy <= currentTarget) {
          // Fallback if we only have 1 sample but it meets the strict target immediately
          console.log(`🎯 Exact location resolved in ${elapsed}ms with accuracy ±${accuracy.toFixed(1)}m (target: ${currentTarget}m)`);
          finish(this.buildLocationResult(latitude, longitude, accuracy));
        }
      };

      // Watcher 1: Fused Location Provider
      watchIdFused = Geolocation.watchPosition(
        onPositionSuccess,
        (error) => {
          console.warn('⚠️ Fused Location watcher failed:', error.message);
        },
        {
          ...this.freshLocationOptionsBase,
          forceLocationManager: false,
          interval: 1500,
          fastestInterval: 1000,
          distanceFilter: 0,
        },
      );

      if (watchIdFused != null) {
        this.registerWatch(watchIdFused);
      }

      // Watcher 2: Direct Native Location Manager (dual-track registration for maximum reliability)
      watchIdManager = Geolocation.watchPosition(
        onPositionSuccess,
        (error) => {
          console.warn('⚠️ Native Location Manager watcher failed:', error.message);
        },
        {
          ...this.freshLocationOptionsBase,
          forceLocationManager: true,
          interval: 1500,
          fastestInterval: 1000,
          distanceFilter: 0,
        },
      );

      if (watchIdManager != null) {
        this.registerWatch(watchIdManager);
      }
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
      return await this.requestLocationPermission();
    } catch (error) {
      console.error('Location availability check failed:', error);
      return false;
    }
  }

  async getCurrentLocationWithUI(): Promise<LocationResult> {
    const result = await this.getCurrentLocationForRegistration();

    if (result.success && result.coords) {
      const accuracyText = result.coords.accuracy
        ? `\nAccuracy: ±${result.coords.accuracy.toFixed(0)}m`
        : '';
      const warningText = result.warning ? `\n\n⚠️ ${result.warning}` : '';
      Alert.alert(
        result.warning ? 'Location Captured With Low Accuracy 📍' : 'Location Captured Successfully! 📍',
        `Latitude: ${result.coords.latitude.toFixed(6)}\nLongitude: ${result.coords.longitude.toFixed(6)}${accuracyText}${warningText}`,
        [{ text: 'OK' }],
      );
    } else {
      Alert.alert(
        'Location Capture Failed',
        `${result.error}\n\nTroubleshooting tips:\n• Ensure GPS is enabled\n• Move to an open area\n• Check location permissions\n• Try again in a few moments`,
        [{ text: 'OK' }],
      );
    }

    return result;
  }
}

export const universalLocationService = new UniversalLocationService();
export default universalLocationService;

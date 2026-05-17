import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { universalLocationService } from '../services/UniversalLocationService';

export interface LocationCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
  storedAccuracy?: number;
}

export function parseStoredAccuracy(googleLocation: string): number | undefined {
  if (!googleLocation) {
    return undefined;
  }
  const accMatch = googleLocation.match(/[?&]acc=(\d+(?:\.\d+)?)/i);
  if (accMatch) {
    const acc = parseFloat(accMatch[1]);
    return isNaN(acc) ? undefined : acc;
  }
  return undefined;
}

/** Parse capture timestamp from URL `t=` param (ignored for distance math). */
export function parseStoredCaptureTime(googleLocation: string): number | undefined {
  if (!googleLocation) {
    return undefined;
  }
  const tMatch = googleLocation.match(/[?&]t=(\d+)/i);
  if (tMatch) {
    const t = parseInt(tMatch[1], 10);
    return Number.isNaN(t) ? undefined : t;
  }
  return undefined;
}

export function parseGoogleMapsUrl(googleLocation: string): LocationCoordinates | null {
  try {
    if (!googleLocation || typeof googleLocation !== 'string') {
      return null;
    }
    const cleanUrl = googleLocation.trim();

    const urlMatch = cleanUrl.match(/[?&]q=([0-9.-]+),([0-9.-]+)/);
    const storedAccuracy = parseStoredAccuracy(cleanUrl);

    if (urlMatch) {
      const latitude = parseFloat(urlMatch[1]);
      const longitude = parseFloat(urlMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from ?q= format:', { latitude, longitude });
        return { latitude, longitude, storedAccuracy };
      }
    }

    const placeMatch = cleanUrl.match(/@([0-9.-]+),([0-9.-]+)(?:,|\/)/);
    if (placeMatch) {
      const latitude = parseFloat(placeMatch[1]);
      const longitude = parseFloat(placeMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from /@lat,lng format:', { latitude, longitude });
        return { latitude, longitude, storedAccuracy };
      }
    }

    const mapsAtMatch = cleanUrl.match(/\/maps\/@([0-9.-]+),([0-9.-]+)/);
    if (mapsAtMatch) {
      const latitude = parseFloat(mapsAtMatch[1]);
      const longitude = parseFloat(mapsAtMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from /maps/@ format:', { latitude, longitude });
        return { latitude, longitude, storedAccuracy };
      }
    }

    const coordMatch = cleanUrl.match(/^([0-9.-]+),\s*([0-9.-]+)$/);
    if (coordMatch) {
      const latitude = parseFloat(coordMatch[1]);
      const longitude = parseFloat(coordMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from direct format:', { latitude, longitude });
        return { latitude, longitude, storedAccuracy };
      }
    }

    if (cleanUrl.includes('maps.app.goo.gl') || cleanUrl.includes('goo.gl')) {
      console.warn('⚠️ Short link detected - cannot parse without network request:', googleLocation);
      console.warn('💡 Solution: Open the link in browser and copy the full URL with coordinates');
      return null;
    }

    console.warn('⚠️ Could not parse coordinates from:', googleLocation);
    console.warn('💡 Supported formats: ?q=lat,lng OR /@lat,lng OR direct lat,lng');
    return null;
  } catch (error) {
    console.error('❌ Error parsing Google Maps URL:', error);
    return null;
  }
}

export function calculateDistance(
  coord1: LocationCoordinates,
  coord2: LocationCoordinates
): number {
  const R = 6371e3;
  const φ1 = (coord1.latitude * Math.PI) / 180;
  const φ2 = (coord2.latitude * Math.PI) / 180;
  const Δφ = ((coord2.latitude - coord1.latitude) * Math.PI) / 180;
  const Δλ = ((coord2.longitude - coord1.longitude) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  const distance = R * c;
  return distance;
}

export async function getCurrentLocationCoordinates(): Promise<LocationCoordinates | null> {
  try {
    console.log('📍 Getting current location for validation...');
    const netInfo = await NetInfo.fetch();
    console.log(`📡 Network status: ${netInfo.isConnected ? 'Online' : 'Offline'}`);
    console.log('📍 Location validation works offline - using device GPS only');
    
    const result = await universalLocationService.getCurrentLocationForValidation();
    
    if (result.success && result.coords) {
      console.log('✅ Current location retrieved:', result.coords);
      console.log(`📍 Mode: ${netInfo.isConnected ? 'Online' : 'Offline (GPS only)'}`);
      return {
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
        accuracy: result.coords.accuracy,
      };
    } else {
      console.error('❌ Failed to get current location:', result.error);
      return null;
    }
  } catch (error) {
    console.error('❌ Error getting current location:', error);
    return null;
  }
}

export async function validateCustomerLocation(
  customerLocation: string | undefined,
  maxDistanceMeters: number = 100
): Promise<{
  isValid: boolean;
  distance?: number;
  error?: string;
  warning?: string;
  currentLocation?: LocationCoordinates;
  customerCoords?: LocationCoordinates;
  isOffline?: boolean;
}> {
  try {
    const netInfo = await NetInfo.fetch();
    const isOffline = !netInfo.isConnected;
    
    console.log(`📍 Location validation starting (${isOffline ? 'OFFLINE' : 'ONLINE'} mode)`);
    console.log('📍 Note: Location validation uses GPS only - works offline');

    if (!customerLocation) {
      return {
        isValid: false,
        error: 'Customer does not have a registered location',
        isOffline,
      };
    }

    const customerCoords = parseGoogleMapsUrl(customerLocation);
    if (!customerCoords) {
      if (customerLocation.includes('maps.app.goo.gl') || customerLocation.includes('goo.gl')) {
        return {
          isValid: false,
          error: 'Short link format not supported. Please update customer location in Odoo:\n\n1. Open the short link in browser\n2. Copy the full URL with coordinates\n3. Update customer location in Odoo',
          isOffline,
        };
      }
      
      return {
        isValid: false,
        error: 'Customer location format is invalid or could not be parsed.\n\nSupported formats:\n• https://www.google.com/maps?q=LAT,LNG\n• https://www.google.com/maps/place/@LAT,LNG\n• Direct coordinates: LAT,LNG',
        isOffline,
      };
    }

    const currentLocation = await getCurrentLocationCoordinates();
    if (!currentLocation) {
      return {
        isValid: false,
        error: 'Unable to get your current location. Please enable GPS and try again.',
        isOffline,
      };
    }

    const deviceAccuracy = currentLocation.accuracy;
    const storedAccuracy = customerCoords.storedAccuracy;
    const effectiveRadius = Math.max(
      maxDistanceMeters,
      typeof deviceAccuracy === 'number' ? deviceAccuracy : 0,
      typeof storedAccuracy === 'number' ? storedAccuracy * 0.5 : 0,
    );
    const warningAccuracyLimit = Math.min(90, effectiveRadius * 1.8);
    const lowAccuracy =
      typeof deviceAccuracy === 'number' && deviceAccuracy > warningAccuracyLimit;

    const distance = calculateDistance(currentLocation, customerCoords);
    const accuracyInfo = deviceAccuracy ? ` (±${deviceAccuracy.toFixed(0)}m accuracy)` : '';
    const storedAccInfo = storedAccuracy ? ` [registered ±${storedAccuracy}m]` : '';
    console.log(
      `📏 Distance to customer: ${distance.toFixed(2)} meters${accuracyInfo}${storedAccInfo} (effective radius ${effectiveRadius.toFixed(0)}m)`,
    );

    let warning: string | undefined;
    if (lowAccuracy) {
      warning = `GPS accuracy is low (±${deviceAccuracy?.toFixed(0)}m). Validation used fused location estimate.`;
    }

    if (distance <= effectiveRadius) {
      return {
        isValid: true,
        distance,
        warning,
        currentLocation,
        customerCoords,
        isOffline,
      };
    } else {
      const estimatedCoverage = typeof deviceAccuracy === 'number' ? deviceAccuracy * 0.9 : 0;
      if (lowAccuracy && distance <= effectiveRadius + estimatedCoverage) {
        return {
          isValid: true,
          distance,
          warning:
            `Distance is near limit (${distance.toFixed(0)}m), but GPS accuracy is ±${deviceAccuracy?.toFixed(0)}m. Allowed with low-accuracy warning.`,
          currentLocation,
          customerCoords,
          isOffline,
        };
      }

      const accuracyWarning =
        deviceAccuracy && deviceAccuracy > 30
          ? `\n\n⚠️ Note: GPS accuracy is ±${deviceAccuracy.toFixed(0)}m. Actual distance may vary.`
          : '';
      const storedWarning = storedAccuracy
        ? `\n\n📍 Customer location was registered with ±${storedAccuracy}m accuracy.`
        : '';
      
      return {
        isValid: false,
        distance,
        currentLocation,
        customerCoords,
        error: `Customer is ${distance.toFixed(0)} meters away.\n\nYou must be within ${effectiveRadius.toFixed(0)} meters to place an order.${accuracyWarning}${storedWarning}`,
        isOffline,
      };
    }
  } catch (error) {
    console.error('❌ Error validating customer location:', error);
    
    const netInfo = await NetInfo.fetch();
    const isOffline = !netInfo.isConnected;
    
    return {
      isValid: false,
      error: `Location validation failed: ${(error as Error).message}`,
      isOffline,
    };
  }
}

export function showLocationValidationAlert(
  validation: Awaited<ReturnType<typeof validateCustomerLocation>>,
  customerName: string,
  onRetry?: () => void
): void {
  const offlineIndicator = validation.isOffline ? ' (📴 Offline - GPS Only)' : '';
  const accuracy = validation.currentLocation?.accuracy;
  
  if (validation.isValid) {
    const accuracyInfo = accuracy 
      ? ` (±${accuracy.toFixed(0)}m accuracy)`
      : '';
    const qualityBadge = validation.warning
      ? '⚠️'
      : accuracy && accuracy <= 20
        ? '🎯'
        : accuracy && accuracy <= 40
          ? '✅'
          : '📍';
    const warningInfo = validation.warning ? `\n\n${validation.warning}` : '';
    
    Alert.alert(
      `${qualityBadge} Location Verified${offlineIndicator}`,
      `You are ${validation.distance?.toFixed(0) || 0} meters from ${customerName}'s location${accuracyInfo}.${
        validation.isOffline ? '\n\n📴 Validated offline using GPS only.' : ''
      }${warningInfo}`,
      [{ text: 'OK' }]
    );
  } else {
    const message = validation.error || 'Unknown error';
    const distanceInfo = validation.distance 
      ? `\n\n📏 Distance: ${validation.distance.toFixed(0)} meters`
      : '';
    const accuracyInfo = accuracy
      ? `\n📶 GPS Accuracy: ±${accuracy.toFixed(0)}m`
      : '';
    
    const offlineNote = validation.isOffline 
      ? '\n\n📴 Note: You are offline. Location validation uses GPS only and works without internet.'
      : '';
    
    const buttons: any[] = [];
    
    if (onRetry) {
      buttons.push({ text: 'Retry', onPress: onRetry });
    }
    
    buttons.push({ text: 'Cancel', style: 'cancel' });

    Alert.alert(
      `❌ Location Validation Failed${offlineIndicator}`,
      `Cannot select ${customerName}\n\n${message}${distanceInfo}${accuracyInfo}\n\nYou must be within 50 meters of the customer's location to place an order.${offlineNote}`,
      buttons
    );
  }
}

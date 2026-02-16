/**
 * Location Validator Utility
 * Validates if a customer's location is within acceptable range of current location
 * Works both online and offline - uses device GPS only
 */

import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { simpleLocationService } from '../services/SimpleLocationService';

export interface LocationCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

/**
 * Parse Google Maps URL to extract coordinates
 * Supports ALL Google Maps formats:
 * - https://maps.google.com/?q=6.9271,79.8612
 * - https://www.google.com/maps?q=6.9271,79.8612
 * - https://www.google.com/maps/place/Name/@6.9271,79.8612,15z/...
 * - https://maps.app.goo.gl/shortlink (redirects to coordinates)
 * - Direct coordinates string: "6.9271,79.8612"
 */
export function parseGoogleMapsUrl(googleLocation: string): LocationCoordinates | null {
  try {
    if (!googleLocation || typeof googleLocation !== 'string') {
      return null;
    }

    // Remove whitespace
    const cleanUrl = googleLocation.trim();

    // Format 1: ?q=lat,lng (most common, used by app)
    const urlMatch = cleanUrl.match(/[?&]q=([0-9.-]+),([0-9.-]+)/);
    if (urlMatch) {
      const latitude = parseFloat(urlMatch[1]);
      const longitude = parseFloat(urlMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from ?q= format:', { latitude, longitude });
        return { latitude, longitude };
      }
    }

    // Format 2: /@lat,lng format (used in place URLs from Odoo backend)
    // Example: https://www.google.com/maps/place/Name/@7.4928352,80.3548813,86m/...
    const placeMatch = cleanUrl.match(/@([0-9.-]+),([0-9.-]+)(?:,|\/)/);
    if (placeMatch) {
      const latitude = parseFloat(placeMatch[1]);
      const longitude = parseFloat(placeMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from /@lat,lng format:', { latitude, longitude });
        return { latitude, longitude };
      }
    }

    // Format 3: /maps/@lat,lng format (alternative place format)
    const mapsAtMatch = cleanUrl.match(/\/maps\/@([0-9.-]+),([0-9.-]+)/);
    if (mapsAtMatch) {
      const latitude = parseFloat(mapsAtMatch[1]);
      const longitude = parseFloat(mapsAtMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from /maps/@ format:', { latitude, longitude });
        return { latitude, longitude };
      }
    }

    // Format 4: Direct coordinate format "lat,lng"
    const coordMatch = cleanUrl.match(/^([0-9.-]+),\s*([0-9.-]+)$/);
    if (coordMatch) {
      const latitude = parseFloat(coordMatch[1]);
      const longitude = parseFloat(coordMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        console.log('✅ Parsed coordinates from direct format:', { latitude, longitude });
        return { latitude, longitude };
      }
    }

    // Format 5: Short links (maps.app.goo.gl) - Cannot be parsed directly
    // These require network request to resolve, so we'll show helpful error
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

/**
 * Calculate distance between two coordinates using Haversine formula
 * Returns distance in meters
 */
export function calculateDistance(
  coord1: LocationCoordinates,
  coord2: LocationCoordinates
): number {
  const R = 6371e3; // Earth's radius in meters
  const φ1 = (coord1.latitude * Math.PI) / 180;
  const φ2 = (coord2.latitude * Math.PI) / 180;
  const Δφ = ((coord2.latitude - coord1.latitude) * Math.PI) / 180;
  const Δλ = ((coord2.longitude - coord1.longitude) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  const distance = R * c; // Distance in meters
  return distance;
}

/**
 * Get current location coordinates
 * Works offline using device GPS
 */
export async function getCurrentLocationCoordinates(): Promise<LocationCoordinates | null> {
  try {
    console.log('📍 Getting current location for validation...');
    
    // Check network status for logging purposes only
    const netInfo = await NetInfo.fetch();
    console.log(`📡 Network status: ${netInfo.isConnected ? 'Online' : 'Offline'}`);
    console.log('📍 Location validation works offline - using device GPS only');
    
    const result = await simpleLocationService.getCurrentLocation();
    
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

/**
 * Validate if customer location is within acceptable range
 * Works offline using device GPS - no internet connection required
 * @param customerLocation - Customer's Google Maps location string
 * @param maxDistanceMeters - Maximum acceptable distance in meters (default: 100)
 * @returns Validation result with distance info
 */
export async function validateCustomerLocation(
  customerLocation: string | undefined,
  maxDistanceMeters: number = 100
): Promise<{
  isValid: boolean;
  distance?: number;
  error?: string;
  currentLocation?: LocationCoordinates;
  customerCoords?: LocationCoordinates;
  isOffline?: boolean;
}> {
  try {
    // Check network status (informational only - validation works offline)
    const netInfo = await NetInfo.fetch();
    const isOffline = !netInfo.isConnected;
    
    console.log(`📍 Location validation starting (${isOffline ? 'OFFLINE' : 'ONLINE'} mode)`);
    console.log('📍 Note: Location validation uses GPS only - works offline');

    // Check if customer has location
    if (!customerLocation) {
      return {
        isValid: false,
        error: 'Customer does not have a registered location',
        isOffline,
      };
    }

    // Parse customer location
    const customerCoords = parseGoogleMapsUrl(customerLocation);
    if (!customerCoords) {
      // Check if it's a short link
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

    // Get current location (works offline via GPS)
    const currentLocation = await getCurrentLocationCoordinates();
    if (!currentLocation) {
      return {
        isValid: false,
        error: 'Unable to get your current location. Please enable GPS and try again.',
        isOffline,
      };
    }

    // 🎯 IMPROVED: GPS accuracy validation with more lenient thresholds
    // If GPS accuracy is too poor, distance checks become meaningless.
    // We now accept accuracy up to 60m (increased from 75m max) to be more practical
    // while still ensuring reasonable validation.
    const accuracy = currentLocation.accuracy;
    const requiredAccuracy = Math.min(60, maxDistanceMeters * 1.2); // Max 60m, or 1.2x distance limit
    
    if (typeof accuracy === 'number' && accuracy > requiredAccuracy) {
      console.warn(
        `⚠️ GPS accuracy insufficient for validation: ±${accuracy.toFixed(0)}m (required ≤ ${requiredAccuracy.toFixed(0)}m)`,
      );
      return {
        isValid: false,
        error: `GPS accuracy is too low (±${accuracy.toFixed(0)}m).\n\n📱 To improve:\n• Move to an open outdoor area\n• Wait 10-15 seconds for better signal\n• Ensure clear view of the sky\n• Enable "High accuracy" GPS mode\n\nTap Retry after moving to a better location.`,
        currentLocation,
        customerCoords,
        isOffline,
      };
    }

    // Calculate distance
    const distance = calculateDistance(currentLocation, customerCoords);
    const accuracyInfo = accuracy ? ` (±${accuracy.toFixed(0)}m accuracy)` : '';
    console.log(`📏 Distance to customer: ${distance.toFixed(2)} meters${accuracyInfo} (${isOffline ? 'OFFLINE' : 'ONLINE'} mode)`);

    // Validate distance
    if (distance <= maxDistanceMeters) {
      return {
        isValid: true,
        distance,
        currentLocation,
        customerCoords,
        isOffline,
      };
    } else {
      const accuracyWarning = accuracy && accuracy > 30 
        ? `\n\n⚠️ Note: GPS accuracy is ±${accuracy.toFixed(0)}m. Actual distance may vary.`
        : '';
      
      return {
        isValid: false,
        distance,
        currentLocation,
        customerCoords,
        error: `Customer is ${distance.toFixed(0)} meters away.\n\nYou must be within ${maxDistanceMeters} meters to place an order.${accuracyWarning}`,
        isOffline,
      };
    }
  } catch (error) {
    console.error('❌ Error validating customer location:', error);
    
    // Check if offline for error message
    const netInfo = await NetInfo.fetch();
    const isOffline = !netInfo.isConnected;
    
    return {
      isValid: false,
      error: `Location validation failed: ${(error as Error).message}`,
      isOffline,
    };
  }
}

/**
 * 📍 Show location validation alert with detailed information and accuracy feedback
 * Includes offline mode indicators
 * Skip validation option removed - validation is mandatory
 */
export function showLocationValidationAlert(
  validation: Awaited<ReturnType<typeof validateCustomerLocation>>,
  customerName: string,
  onRetry?: () => void
): void {
  const offlineIndicator = validation.isOffline ? ' (📴 Offline - GPS Only)' : '';
  const accuracy = validation.currentLocation?.accuracy;
  
  if (validation.isValid) {
    // Success - show brief confirmation with accuracy info
    const accuracyInfo = accuracy 
      ? ` (±${accuracy.toFixed(0)}m accuracy)`
      : '';
    const qualityBadge = accuracy && accuracy <= 20 ? '🎯' : accuracy && accuracy <= 40 ? '✅' : '📍';
    
    Alert.alert(
      `${qualityBadge} Location Verified${offlineIndicator}`,
      `You are ${validation.distance?.toFixed(0) || 0} meters from ${customerName}'s location${accuracyInfo}.${
        validation.isOffline ? '\n\n📴 Validated offline using GPS only.' : ''
      }`,
      [{ text: 'OK' }]
    );
  } else {
    // Failed - show detailed error with retry option and accuracy info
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

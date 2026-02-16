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
}

/**
 * Parse Google Maps URL to extract coordinates
 * Supports formats:
 * - https://maps.google.com/?q=6.9271,79.8612
 * - https://www.google.com/maps?q=6.9271,79.8612
 * - Direct coordinates string: "6.9271,79.8612"
 */
export function parseGoogleMapsUrl(googleLocation: string): LocationCoordinates | null {
  try {
    if (!googleLocation || typeof googleLocation !== 'string') {
      return null;
    }

    // Remove whitespace
    const cleanUrl = googleLocation.trim();

    // Try to extract coordinates from URL parameter
    const urlMatch = cleanUrl.match(/[?&]q=([0-9.-]+),([0-9.-]+)/);
    if (urlMatch) {
      const latitude = parseFloat(urlMatch[1]);
      const longitude = parseFloat(urlMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        return { latitude, longitude };
      }
    }

    // Try direct coordinate format "lat,lng"
    const coordMatch = cleanUrl.match(/^([0-9.-]+),\s*([0-9.-]+)$/);
    if (coordMatch) {
      const latitude = parseFloat(coordMatch[1]);
      const longitude = parseFloat(coordMatch[2]);
      
      if (!isNaN(latitude) && !isNaN(longitude)) {
        return { latitude, longitude };
      }
    }

    console.warn('⚠️ Could not parse coordinates from:', googleLocation);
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
      return {
        isValid: false,
        error: 'Customer location format is invalid',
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

    // Calculate distance
    const distance = calculateDistance(currentLocation, customerCoords);
    console.log(`📏 Distance to customer: ${distance.toFixed(2)} meters (${isOffline ? 'OFFLINE' : 'ONLINE'} mode)`);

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
      return {
        isValid: false,
        distance,
        currentLocation,
        customerCoords,
        error: `Customer is ${distance.toFixed(0)} meters away. Must be within ${maxDistanceMeters} meters to place order.`,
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
 * Show location validation alert with detailed information
 * Includes offline mode indicators
 * Skip validation option removed - validation is mandatory
 */
export function showLocationValidationAlert(
  validation: Awaited<ReturnType<typeof validateCustomerLocation>>,
  customerName: string,
  onRetry?: () => void
): void {
  const offlineIndicator = validation.isOffline ? ' (Offline Mode - GPS Only)' : '';
  
  if (validation.isValid) {
    // Success - show brief confirmation with offline indicator
    Alert.alert(
      `✅ Location Verified${offlineIndicator}`,
      `You are ${validation.distance?.toFixed(0) || 0} meters from ${customerName}'s location.${
        validation.isOffline ? '\n\n📴 Validated offline using GPS only.' : ''
      }`,
      [{ text: 'OK' }]
    );
  } else {
    // Failed - show detailed error with retry option only
    const message = validation.error || 'Unknown error';
    const distanceInfo = validation.distance 
      ? `\n\nDistance: ${validation.distance.toFixed(0)} meters`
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
      `Cannot select ${customerName}\n\n${message}${distanceInfo}\n\nYou must be within 100 meters of the customer's location to place an order.${offlineNote}`,
      buttons
    );
  }
}

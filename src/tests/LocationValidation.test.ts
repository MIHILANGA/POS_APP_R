/**
 * Test file for Location Validation Feature
 * Run these tests manually in the app to verify functionality
 */

import {
  parseGoogleMapsUrl,
  calculateDistance,
  validateCustomerLocation,
} from '../utils/LocationValidator';/**
 * Test 1: Parse Google Maps URLs
 */
export const testParseGoogleMapsUrl = () => {
  console.log('🧪 Testing parseGoogleMapsUrl...');
  
  const testCases = [
    {
      input: 'https://maps.google.com/?q=6.9271,79.8612',
      expected: { latitude: 6.9271, longitude: 79.8612 },
      description: 'Google Maps URL',
    },
    {
      input: 'https://www.google.com/maps?q=6.9271,79.8612',
      expected: { latitude: 6.9271, longitude: 79.8612 },
      description: 'Google.com Maps URL',
    },
    {
      input: '6.9271,79.8612',
      expected: { latitude: 6.9271, longitude: 79.8612 },
      description: 'Direct coordinates',
    },
    {
      input: '',
      expected: null,
      description: 'Empty string',
    },
    {
      input: 'invalid',
      expected: null,
      description: 'Invalid format',
    },
  ];

  testCases.forEach(({ input, expected, description }) => {
    const result = parseGoogleMapsUrl(input);
    const passed = JSON.stringify(result) === JSON.stringify(expected);
    console.log(`  ${passed ? '✅' : '❌'} ${description}: ${JSON.stringify(result)}`);
  });
};

/**
 * Test 2: Calculate Distance
 */
export const testCalculateDistance = () => {
  console.log('🧪 Testing calculateDistance...');
  
  // Test case: Two points approximately 100 meters apart
  const coord1 = { latitude: 6.9271, longitude: 79.8612 }; // Colombo
  const coord2 = { latitude: 6.9280, longitude: 79.8612 }; // About 100m north
  
  const distance = calculateDistance(coord1, coord2);
  console.log(`  Distance calculated: ${distance.toFixed(2)} meters`);
  console.log(`  ${distance >= 90 && distance <= 110 ? '✅' : '❌'} Expected ~100m`);
  
  // Test case: Same location
  const distance2 = calculateDistance(coord1, coord1);
  console.log(`  Same location distance: ${distance2.toFixed(2)} meters`);
  console.log(`  ${distance2 < 1 ? '✅' : '❌'} Expected ~0m`);
  
  // Test case: Far apart (1km+)
  const coord3 = { latitude: 7.0000, longitude: 80.0000 }; // Far location
  const distance3 = calculateDistance(coord1, coord3);
  console.log(`  Far location distance: ${distance3.toFixed(2)} meters`);
  console.log(`  ${distance3 > 1000 ? '✅' : '❌'} Expected >1000m`);
};

/**
 * Test 3: Mock Customer Location Validation
 * Note: This requires actual GPS location, so it's a manual test
 */
export const testValidateCustomerLocation = async () => {
  console.log('🧪 Testing validateCustomerLocation (requires GPS)...');
  
  // Test with a mock customer location (update with actual test coordinates)
  const testCustomerLocation = 'https://maps.google.com/?q=6.9271,79.8612';
  
  try {
    const result = await validateCustomerLocation(testCustomerLocation, 100);
    
    console.log('  Validation result:', {
      isValid: result.isValid,
      distance: result.distance?.toFixed(2),
      error: result.error,
    });
    
    if (result.isValid) {
      console.log(`  ✅ Customer within 100m (${result.distance?.toFixed(0)}m)`);
    } else {
      console.log(`  ❌ Customer not within range: ${result.error}`);
    }
  } catch (error) {
    console.error('  ❌ Error during validation:', error);
  }
};

/**
 * Run all tests
 */
export const runAllLocationTests = async () => {
  console.log('🚀 Starting Location Validation Tests...\n');
  
  testParseGoogleMapsUrl();
  console.log('');
  
  testCalculateDistance();
  console.log('');
  
  await testValidateCustomerLocation();
  console.log('');
  
  console.log('✅ All tests completed!');
};

/**
 * Integration Test Checklist
 *
 * Manual testing steps:
 *
 * 1. Test Normal Customer Selection:
 *    - Open customer list
 *    - Select a customer with registered location
 *    - Verify location validation runs
 *    - Check success/error message
 *
 * 2. Test Within Range (< 100m):
 *    - Be near a customer's location
 *    - Select that customer
 *    - Should show success message with distance
 *    - Should allow selection
 *
 * 3. Test Out of Range (> 100m):
 *    - Select a customer far from current location
 *    - Should show error with distance
 *    - Should offer Retry and Skip options
 *    - Retry should re-check location
 *    - Skip should require confirmation
 *
 * 4. Test No Customer Location:
 *    - Select a customer without google_location
 *    - Should show error message
 *    - Should not allow selection
 *
 * 5. Test GPS Disabled:
 *    - Disable device GPS
 *    - Try to select customer
 *    - Should show error about GPS
 *    - Enable GPS and retry should work
 *
 * 6. Test Skip Validation:
 *    - Select out-of-range customer
 *    - Choose "Skip Validation"
 *    - Should show confirmation dialog
 *    - Confirm skip should allow selection
 *    - Cancel should go back
 *
 * 7. Test Performance:
 *    - Select multiple customers in sequence
 *    - Validation should be fast (< 3 seconds)
 *    - UI should show loading indicator
 *
 * 8. Test Different Location Formats:
 *    - Test customer with maps.google.com URL
 *    - Test customer with www.google.com/maps URL
 *    - Test customer with direct coordinates
 *    - All should parse correctly
 */

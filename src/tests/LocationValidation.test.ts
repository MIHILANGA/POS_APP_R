import {
  parseGoogleMapsUrl,
  calculateDistance,
  validateCustomerLocation,
} from '../utils/LocationValidator';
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

export const testCalculateDistance = () => {
  console.log('🧪 Testing calculateDistance...');
  
  const coord1 = { latitude: 6.9271, longitude: 79.8612 };
  const coord2 = { latitude: 6.9280, longitude: 79.8612 }; 
  
  const distance = calculateDistance(coord1, coord2);
  console.log(`  Distance calculated: ${distance.toFixed(2)} meters`);
  console.log(`  ${distance >= 90 && distance <= 110 ? '✅' : '❌'} Expected ~100m`);
  
  const distance2 = calculateDistance(coord1, coord1);
  console.log(`  Same location distance: ${distance2.toFixed(2)} meters`);
  console.log(`  ${distance2 < 1 ? '✅' : '❌'} Expected ~0m`);

  const coord3 = { latitude: 7.0000, longitude: 80.0000 };
  const distance3 = calculateDistance(coord1, coord3);
  console.log(`  Far location distance: ${distance3.toFixed(2)} meters`);
  console.log(`  ${distance3 > 1000 ? '✅' : '❌'} Expected >1000m`);
};


export const testValidateCustomerLocation = async () => {
  console.log('🧪 Testing validateCustomerLocation (requires GPS)...');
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

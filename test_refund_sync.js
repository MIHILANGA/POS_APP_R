// Test script to verify refund quantity handling
console.log('🧪 Testing refund quantity handling...');

// Simulate the safeDecimal function with the fix
const safeDecimal = (value, precision = 2, max = 999999.99) => {
  if (value == null || isNaN(value) || !isFinite(value)) {
    return 0.00;
  }
  
  // CRITICAL FIX: Preserve the sign (negative values for refunds)
  const isNegative = value < 0;
  const absoluteValue = Math.abs(value);
  
  // Ensure within max range (but preserve negative sign)
  const safeAbsValue = Math.min(absoluteValue, max);
  const result = Math.round(safeAbsValue * Math.pow(10, precision)) / Math.pow(10, precision);
  
  // Restore the original sign
  const finalResult = isNegative ? -result : result;
  
  console.log(`🔧 safeDecimal: ${value} -> ${finalResult} (preservedSign: ${isNegative})`);
  return finalResult;
};

const safeQuantity = (value, precision = 3) => {
  return safeDecimal(value, precision, 9999);
};

// Test cases
const testCases = [
  { input: -1, expected: -1, description: 'Refund quantity' },
  { input: 1, expected: 1, description: 'Regular quantity' },
  { input: -2.5, expected: -2.5, description: 'Decimal refund quantity' },
  { input: 0, expected: 0, description: 'Zero quantity' },
  { input: -0.333, expected: -0.333, description: 'Small refund quantity' }
];

console.log('\n📋 Testing safeQuantity function:');
testCases.forEach(({ input, expected, description }) => {
  const result = safeQuantity(input);
  const passed = result === expected;
  console.log(`${passed ? '✅' : '❌'} ${description}: ${input} -> ${result} (expected: ${expected})`);
});

console.log('\n🎯 Test complete! Refund quantities should now preserve negative values.');
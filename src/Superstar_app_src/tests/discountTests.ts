// Test script to validate customer discount functionality
// Run this in a React Native test environment or simulator

import CustomerDiscountService, { CustomerDiscountRule } from '../services/CustomerDiscountService';
import { findBestDiscountRule, calculateOrderDiscountSummary } from '../utils/discountUtils';

// Mock discount rules for testing
const mockDiscountRules: CustomerDiscountRule[] = [
  {
    id: 1,
    discount_percentage: 5,
    required_amount: 1000,
    formula: 'greater',
    partner_id: 123,
  },
  {
    id: 2,
    discount_percentage: 10,
    required_amount: 5000,
    formula: 'greater',
    partner_id: 123,
  },
  {
    id: 3,
    discount_percentage: 15,
    required_amount: 10000,
    formula: 'greater',
    partner_id: 123,
  },
];

// Mock order items
const mockOrderItems = [
  { id: 1, name: 'Product 1', quantity: 2, lst_price: 100, total: 200 },
  { id: 2, name: 'Product 2', quantity: 1, lst_price: 300, total: 300 },
  { id: 3, name: 'Product 3', quantity: 3, lst_price: 150, total: 450 },
];

// Test cases
const testCases = [
  { total: 500, expected: null, description: 'Below minimum discount threshold' },
  { total: 1500, expected: 5, description: 'Qualifies for 5% discount' },
  { total: 6000, expected: 10, description: 'Qualifies for 10% discount' },
  { total: 12000, expected: 15, description: 'Qualifies for 15% discount' },
];

export function runDiscountTests() {
  console.log('🧪 Running Customer Discount Tests...');

  // Test 1: findBestDiscountRule function
  console.log('\n📋 Test 1: Finding Best Discount Rules');
  testCases.forEach((testCase, index) => {
    const rule = findBestDiscountRule(mockDiscountRules, testCase.total);
    const actualDiscount = rule?.discount_percentage || 0;
    const passed = actualDiscount === testCase.expected;
    
    console.log(`${passed ? '✅' : '❌'} Test ${index + 1}: ${testCase.description}`);
    console.log(`   Total: ${testCase.total}, Expected: ${testCase.expected}%, Got: ${actualDiscount}%`);
    
    if (rule) {
      console.log(`   Applied Rule: ID=${rule.id}, Formula=${rule.formula}, Required=${rule.required_amount}`);
    }
  });

  // Test 2: calculateOrderDiscountSummary function
  console.log('\n📊 Test 2: Order Discount Summary Calculation');
  const subtotal = mockOrderItems.reduce((sum, item) => sum + item.total, 0);
  console.log(`Order Subtotal: ${subtotal}`);
  
  const applicableRule = findBestDiscountRule(mockDiscountRules, subtotal);
  if (applicableRule) {
    const summary = calculateOrderDiscountSummary(
      mockOrderItems,
      applicableRule.discount_percentage,
      applicableRule
    );
    
    console.log('✅ Discount Summary:');
    console.log(`   Subtotal: ${summary.subtotal}`);
    console.log(`   Discount Percentage: ${summary.discountPercentage}%`);
    console.log(`   Total Discount Amount: ${summary.totalDiscountAmount}`);
    console.log(`   Final Total: ${summary.totalAfterDiscount}`);
    console.log(`   Applied Rule ID: ${summary.appliedRule?.id}`);
  } else {
    console.log('❌ No applicable discount rule found');
  }

  // Test 3: CustomerDiscountService.calculateDiscount
  console.log('\n🧮 Test 3: CustomerDiscountService Calculation');
  const customerId = 123;
  
  testCases.forEach((testCase, index) => {
    const result = CustomerDiscountService.calculateDiscount(
      customerId,
      testCase.total,
      mockDiscountRules
    );
    
    const passed = result.discountPercentage === (testCase.expected || 0);
    console.log(`${passed ? '✅' : '❌'} Test ${index + 1}: ${testCase.description}`);
    console.log(`   Total: ${testCase.total}`);
    console.log(`   Discount Percentage: ${result.discountPercentage}%`);
    console.log(`   Discount Amount: ${result.discountAmount}`);
    console.log(`   Applied Rule ID: ${result.appliedRule?.id || 'None'}`);
  });

  console.log('\n🎉 Customer Discount Tests Completed!');
}

// Export for use in development
export { mockDiscountRules, mockOrderItems };
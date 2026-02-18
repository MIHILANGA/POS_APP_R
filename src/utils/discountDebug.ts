import CustomerDiscountService from '../services/CustomerDiscountService';

export async function debugDiscountService() {
  console.log('🔍 === Discount Service Debug Info ===');
  
  try {
    const sessionAvailable = await CustomerDiscountService.isSessionAvailable();
    console.log('🔐 Session Available:', sessionAvailable);
    
    const cachedData = CustomerDiscountService.getCachedDiscountRules();
    const customerCount = Object.keys(cachedData).length;
    const totalRules = Object.values(cachedData).reduce((sum, rules) => sum + rules.length, 0);
    
    console.log('📋 Cache Status:', {
      customers: customerCount,
      totalRules: totalRules,
      cachedCustomers: Object.keys(cachedData),
    });

    if (customerCount > 0) {
      const firstCustomerId = parseInt(Object.keys(cachedData)[0], 10);
      const firstCustomerRules = cachedData[firstCustomerId];
      console.log('📝 Example Rules for Customer', firstCustomerId, ':', firstCustomerRules);
    }
    
  } catch (error) {
    console.error('❌ Debug error:', error);
  }
  
  console.log('🔍 === End Debug Info ===');
}

export function testDiscountCalculation(customerId: number, billTotal: number) {
  console.log('🧪 Testing discount for customer:', customerId, 'amount:', billTotal);
  
  const result = CustomerDiscountService.calculateDiscount(customerId, billTotal);
  
  console.log('💰 Discount Result:', {
    customerId,
    billTotal,
    discountPercentage: result.discountPercentage,
    discountAmount: result.discountAmount,
    appliedRule: result.appliedRule,
  });
  
  return result;
}

if (__DEV__) {
  (global as any).debugDiscountService = debugDiscountService;
  (global as any).testDiscountCalculation = testDiscountCalculation;
}
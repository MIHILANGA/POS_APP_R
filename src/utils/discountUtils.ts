import { CustomerDiscountRule } from '../services/CustomerDiscountService';

export interface DiscountedOrderItem {
  id: number;
  name: string;
  quantity: number;
  originalPrice: number;
  discountedPrice: number;
  originalTotal: number;
  discountedTotal: number;
  discountAmount: number;
  discountPercentage: number;
}

export interface OrderDiscountSummary {
  subtotal: number;
  totalDiscountAmount: number;
  totalAfterDiscount: number;
  discountPercentage: number;
  appliedRule: CustomerDiscountRule | null;
  discountedItems: DiscountedOrderItem[];
}

export function applyDiscountToOrderItems(
  orderItems: any[],
  discountPercentage: number
): DiscountedOrderItem[] {
  return orderItems.map(item => {
    const originalPrice = item.lst_price || 0;
    const originalTotal = item.total || (item.quantity * originalPrice);
    const discountAmount = (originalTotal * discountPercentage) / 100;
    const discountedTotal = originalTotal - discountAmount;
    const discountedPrice = item.quantity > 0 ? discountedTotal / item.quantity : originalPrice;

    return {
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      originalPrice,
      discountedPrice,
      originalTotal,
      discountedTotal,
      discountAmount,
      discountPercentage,
    };
  });
}

export function calculateOrderDiscountSummary(
  orderItems: any[],
  discountPercentage: number,
  appliedRule: CustomerDiscountRule | null
): OrderDiscountSummary {
  const discountedItems = applyDiscountToOrderItems(orderItems, discountPercentage);
  
  const subtotal = discountedItems.reduce((sum, item) => sum + item.originalTotal, 0);
  const totalDiscountAmount = discountedItems.reduce((sum, item) => sum + item.discountAmount, 0);
  const totalAfterDiscount = subtotal - totalDiscountAmount;

  return {
    subtotal,
    totalDiscountAmount,
    totalAfterDiscount,
    discountPercentage,
    appliedRule,
    discountedItems,
  };
}

export function findBestDiscountRule(
  discountRules: CustomerDiscountRule[],
  billTotal: number
): CustomerDiscountRule | null {
  if (discountRules.length === 0) {
    return null;
  }

  const sortedRules = [...discountRules].sort((a, b) => b.required_amount - a.required_amount);

  for (const rule of sortedRules) {
    if (rule.formula === 'equal' && billTotal === rule.required_amount) {
      return rule;
    } else if (rule.formula === 'greater' && billTotal >= rule.required_amount) {
      return rule;
    }
  }

  return null;
}

export function updateOrderItemsWithDiscount(
  orderItems: any[],
  discountPercentage: number
): any[] {
  if (discountPercentage === 0) {
    return orderItems;
  }

  return orderItems.map(item => {
    const originalTotal = item.total || (item.quantity * item.lst_price);
    const discountAmount = (originalTotal * discountPercentage) / 100;
    const discountedTotal = originalTotal - discountAmount;
    const discountedPrice = item.quantity > 0 ? discountedTotal / item.quantity : item.lst_price;

    return {
      ...item,
      lst_price: discountedPrice,
      total: discountedTotal, 
      _originalPrice: item._originalPrice || item.lst_price,
      _originalTotal: item._originalTotal || originalTotal,
      _discountPercentage: discountPercentage,
      _discountAmount: discountAmount,
    };
  });
}

export function restoreOriginalPrices(orderItems: any[]): any[] {
  return orderItems.map(item => {
    if (item._originalPrice && item._originalTotal) {
      return {
        ...item,
        lst_price: item._originalPrice,
        total: item._originalTotal,
        _originalPrice: undefined,
        _originalTotal: undefined,
        _discountPercentage: undefined,
        _discountAmount: undefined,
      };
    }
    return item;
  });
}

export function hasDiscountApplied(orderItems: any[]): boolean {
  return orderItems.some(item => item._discountPercentage && item._discountPercentage > 0);
}

export function getDiscountSummaryFromItems(orderItems: any[]): {
  discountPercentage: number;
  totalDiscountAmount: number;
} {
  if (!hasDiscountApplied(orderItems)) {
    return {
      discountPercentage: 0,
      totalDiscountAmount: 0,
    };
  }

  const discountPercentage = orderItems[0]?._discountPercentage || 0;
  const totalDiscountAmount = orderItems.reduce(
    (sum, item) => sum + (item._discountAmount || 0),
    0
  );

  return {
    discountPercentage,
    totalDiscountAmount,
  };
}

export function formatDiscountPercentage(percentage: number): string {
  return `${percentage.toFixed(1)}%`;
}

export function formatDiscountAmount(amount: number): string {
  return `LKR ${amount.toFixed(2)}`;
}

export function validateDiscountRules(rules: CustomerDiscountRule[]): {
  isValid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (rules.length === 0) {
    return { isValid: true, errors: [] };
  }
  const seen = new Map<string, CustomerDiscountRule>();
  for (const rule of rules) {
    const key = `${rule.required_amount}-${rule.formula}`;
    if (seen.has(key)) {
      errors.push(
        `Duplicate rule found: ${rule.formula} ${rule.required_amount} (${rule.discount_percentage}% and ${seen.get(key)?.discount_percentage}%)`
      );
    }
    seen.set(key, rule);
  }

  for (const rule of rules) {
    if (rule.discount_percentage < 0 || rule.discount_percentage > 100) {
      errors.push(
        `Invalid discount percentage: ${rule.discount_percentage}% (must be between 0% and 100%)`
      );
    }
  }

  for (const rule of rules) {
    if (rule.required_amount <= 0) {
      errors.push(
        `Invalid required amount: ${rule.required_amount} (must be greater than 0)`
      );
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}
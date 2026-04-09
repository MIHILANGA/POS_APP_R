export interface POSAppConfigCustomerFields {
  id?: number;
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  credit?: number;
  total_due?: number;
  customer_rank?: number;
  is_company?: boolean;
  route_id?: number | [number, string];
  allowed_assortment_id?: number | [number, string];
  property_product_pricelist?: number | [number, string];
  customer_code?: string;
  address_code?: string;
  street_custom?: string;
  village_name?: string;
  city_custom?: string;
  google_location?: string;
  image_128?: string;
  image_1920?: string;
  shop_front_photo?: string;
  shop_front_photo_filename?: string;
  discount_precentage?: number;
  sales_discount_line_ids?: number[];
}

export const validatePOSAppConfigFields = (customerData: any): string[] => {
  const requiredFields = [
    'name',
    'phone',
    'address_code',
    'street_custom',
    'village_name',
    'city_custom',
  ];

  const missingFields: string[] = [];

  requiredFields.forEach(field => {
    if (!customerData[field] || (typeof customerData[field] === 'string' && customerData[field].trim() === '')) {
      missingFields.push(field);
    }
  });

  return missingFields;
};

export const transformCustomerDataForOdoo = (customerData: any): POSAppConfigCustomerFields => {
  return {
    name: customerData.name?.trim() || '',
    phone: customerData.phone?.trim() || false,
    mobile: customerData.mobile?.trim() || false,
    email: customerData.email?.trim() || false,
    street: customerData.street?.trim() || false,
    street2: customerData.street2?.trim() || false,
    city: customerData.city?.trim() || false,
    is_company: customerData.is_company || false,
    customer_rank: customerData.customer_rank || 1,
    route_id: customerData.route_id || false,
    allowed_assortment_id: customerData.allowed_assortment_id || false,
    property_product_pricelist: customerData.property_product_pricelist || false,
    customer_code: customerData.customer_code?.trim() || false,
    address_code: customerData.address_code?.trim() || false,
    street_custom: customerData.street_custom?.trim() || false,
    village_name: customerData.village_name?.trim() || false,
    city_custom: customerData.city_custom?.trim() || false,
    google_location: customerData.google_location?.trim() || false,
    image_1920: customerData.shop_front_photo || customerData.image_1920 || false,
    shop_front_photo_filename: customerData.shop_front_photo_filename?.trim() || false,
    discount_precentage: customerData.discount_precentage || 0,
  };
};

export const validateOdooCompatibility = (customerData: any): { isValid: boolean; errors: string[] } => {
  const errors: string[] = [];
  if (!customerData.name || customerData.name.trim() === '') {
    errors.push('Customer name is required');
  }

  if (!customerData.phone || customerData.phone.trim() === '') {
    errors.push('Phone number is required');
  }
  const customFieldValidation = validatePOSAppConfigFields(customerData);
  if (customFieldValidation.length > 0) {
    errors.push(`Missing required custom fields: ${customFieldValidation.join(', ')}`);
  }
  if (customerData.route_id && typeof customerData.route_id !== 'number' && !Array.isArray(customerData.route_id)) {
    errors.push('Route ID should be a number or Odoo relation format [id, name]');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
};

export const getPOSAppConfigCustomFields = (): string[] => {
  return [
    'customer_code',
    'address_code',
    'street_custom',
    'village_name',
    'city_custom',
    'google_location',
    'shop_front_photo',
    'shop_front_photo_filename',
    'discount_precentage',
    'sales_discount_line_ids',
  ];
};

export const getOdooAPIFields = (): string[] => {
  return [
    'id', 'name', 'street', 'street2', 'city', 'phone', 'mobile', 'email',
    'credit', 'total_due', 'unpaid_invoices_count', 'customer_rank', 'is_company', 'route_id',
    'allowed_assortment_id', 'property_product_pricelist', 'image_128',
    ...getPOSAppConfigCustomFields(),
  ];
};

export const logCustomerDataDebug = (customerData: any, action: string): void => {
  const customFields = getPOSAppConfigCustomFields();
  const standardFields = ['id', 'name', 'street', 'street2', 'city', 'phone', 'mobile', 'email', 'route_id'];

  console.log(`🔍 Customer ${action} - Debug Info:`, {
    name: customerData.name,
    action,
    standardFields: Object.keys(customerData).filter(key => standardFields.includes(key)),
    customFields: Object.keys(customerData).filter(key => customFields.includes(key)),
    hasAllRequiredFields: validatePOSAppConfigFields(customerData).length === 0,
    route_id: customerData.route_id,
    customer_code: customerData.customer_code || 'will be auto-generated',
  });
};
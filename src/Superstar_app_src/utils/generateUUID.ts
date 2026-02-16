/**
 * Generate a UUID v4 (random) without external dependencies
 * Format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
 * where x is any hexadecimal digit and y is one of 8, 9, A, or B
 */
export const generateUUID = (): string => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

/**
 * Generate a short unique ID (12 characters) for app orders
 * Format: XXXXXXXXXXXX (uppercase alphanumeric)
 */
export const generateShortUUID = (): string => {
  const timestamp = Date.now().toString(36).toUpperCase(); // Base36 timestamp
  const random = Math.random().toString(36).substr(2, 5).toUpperCase(); // Random string
  return `${timestamp}${random}`.substr(0, 12); // 12 character unique ID
};

/**
 * Generate app order ID with session, receipt number, date, time, and unique suffix
 * 🔒 DUPLICATE PREVENTION: This ID is used to prevent duplicate orders in Odoo backend
 * 
 * Format: APP-S{sessionId}-R{receiptNum}-{YYMMDDHHmmss}-{milliseconds}{random}
 * Example: APP-S123-R0001-260113143052-456A7
 * 
 * Components:
 * - APP-S123: Session ID
 * - R0001: Receipt number (last 4 digits)
 * - 260113143052: Date/Time (YYMMDDHHmmss)
 * - 456A7: Milliseconds (3) + Random (2) characters
 * 
 * @param sessionId - POS session ID
 * @param receiptNumber - Order receipt number/reference
 * @returns Unique app order ID
 */
export const generateAppOrderId = (sessionId: number, receiptNumber: string): string => {
  const now = new Date();
  
  // Format date as YYMMDD
  const year = now.getFullYear().toString().slice(-2);
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const day = now.getDate().toString().padStart(2, '0');
  
  // Format time as HHmmss
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');
  
  // Combine date and time
  const dateTimeStr = `${year}${month}${day}${hours}${minutes}${seconds}`;
  
  // Get milliseconds (3 digits)
  const milliseconds = now.getMilliseconds().toString().padStart(3, '0');
  
  // Generate 2-character random string for extra uniqueness
  const random = Math.random().toString(36).substr(2, 2).toUpperCase();
  
  // Extract just the number from receipt (e.g., "Order-123" -> "123")
  const receiptNum = receiptNumber.replace(/\D/g, '').slice(-4).padStart(4, '0');
  
  return `APP-S${sessionId}-R${receiptNum}-${dateTimeStr}-${milliseconds}${random}`;
};

/**
 * Generate app payment ID with journal, user, date, time, and unique suffix
 * 🔒 DUPLICATE PREVENTION: This ID is used to prevent duplicate payments in Odoo backend
 * 
 * Format: PAY-J{journalId}-U{userId}-{YYMMDDHHmmss}-{milliseconds}{random}
 * Example: PAY-J24-U1-260114152030-789BC
 * 
 * Components:
 * - PAY-J24: Journal ID
 * - U1: User ID
 * - 260114152030: Date/Time (YYMMDDHHmmss)
 * - 789BC: Milliseconds (3) + Random (2) characters
 * 
 * @param journalId - Payment journal ID
 * @param userId - User ID creating the payment
 * @returns Unique app payment ID
 */
export const generateAppPaymentId = (journalId: number, userId: number): string => {
  const now = new Date();
  
  // Format date as YYMMDD
  const year = now.getFullYear().toString().slice(-2);
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const day = now.getDate().toString().padStart(2, '0');
  
  // Format time as HHmmss
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');
  
  // Combine date and time
  const dateTimeStr = `${year}${month}${day}${hours}${minutes}${seconds}`;
  
  // Get milliseconds (3 digits)
  const milliseconds = now.getMilliseconds().toString().padStart(3, '0');
  
  // Generate 2-character random string for extra uniqueness
  const random = Math.random().toString(36).substr(2, 2).toUpperCase();
  
  return `PAY-J${journalId}-U${userId}-${dateTimeStr}-${milliseconds}${random}`;
};

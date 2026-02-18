export const generateUUID = (): string => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

export const generateShortUUID = (): string => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substr(2, 5).toUpperCase();
  return `${timestamp}${random}`.substr(0, 12);
};

export const generateAppOrderId = (sessionId: number, receiptNumber: string): string => {
  const now = new Date();

  const year = now.getFullYear().toString().slice(-2);
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const day = now.getDate().toString().padStart(2, '0');
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');
  const dateTimeStr = `${year}${month}${day}${hours}${minutes}${seconds}`;
  const milliseconds = now.getMilliseconds().toString().padStart(3, '0');
  const random = Math.random().toString(36).substr(2, 2).toUpperCase();
  const receiptNum = receiptNumber.replace(/\D/g, '').slice(-4).padStart(4, '0');
  
  return `APP-S${sessionId}-R${receiptNum}-${dateTimeStr}-${milliseconds}${random}`;
};

export const generateAppPaymentId = (journalId: number, userId: number): string => {
  const now = new Date();
  const year = now.getFullYear().toString().slice(-2);
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const day = now.getDate().toString().padStart(2, '0');
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');
  const dateTimeStr = `${year}${month}${day}${hours}${minutes}${seconds}`;
  const milliseconds = now.getMilliseconds().toString().padStart(3, '0');
  const random = Math.random().toString(36).substr(2, 2).toUpperCase();
  
  return `PAY-J${journalId}-U${userId}-${dateTimeStr}-${milliseconds}${random}`;
};

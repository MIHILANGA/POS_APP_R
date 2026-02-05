export const getTodayRange = () => {
  const today = new Date();
  const startDate = today.toISOString().split('T')[0] + ' 00:00:00';
  const endDate = today.toISOString().split('T')[0] + ' 23:59:59';
  return { startDate, endDate };
};

export const getMonthRange = () => {
  const today = new Date();
  const firstDayOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);

  const startDate = firstDayOfMonth.toISOString().split('T')[0] + ' 00:00:00';
  const endDate = lastDayOfMonth.toISOString().split('T')[0] + ' 23:59:59';

  return { startDate, endDate };
};

export const formatDate = (date: Date): string => {
  return date.toISOString().split('T')[0];
};

/**
 * Format UTC date string to Sri Lankan date and time
 * Odoo stores dates in UTC, so we need to convert to Sri Lanka time (UTC+5:30)
 * @param utcDateString - UTC date string from server or Date object (e.g., "2024-12-30 05:53:00")
 * @returns Formatted date string in Sri Lankan time (e.g., "2024-12-30 11:23 AM")
 */
export const formatSriLankanDateTime = (utcDateString: string | Date): string => {
  try {
    if (!utcDateString) return 'N/A';
    
    let utcDate: Date;
    
    // Handle both Date objects and strings
    if (utcDateString instanceof Date) {
      utcDate = utcDateString;
    } else {
      // Handle different date string formats:
      // 1. ISO format: "2024-12-30T05:53:00.000Z" or "2024-12-30T05:53:00Z"
      // 2. Odoo format: "2024-12-30 05:53:00" (needs 'Z' added)
      let dateStr = utcDateString;
      
      // If it's Odoo format (has space, no 'T'), convert to ISO and add Z
      if (dateStr.includes(' ') && !dateStr.includes('T')) {
        dateStr = dateStr.replace(' ', 'T') + 'Z';
      }
      // If it already has Z or +offset, use as-is
      // Otherwise, add Z to indicate UTC
      else if (!dateStr.endsWith('Z') && !dateStr.match(/[+-]\d{2}:\d{2}$/)) {
        dateStr = dateStr + 'Z';
      }
      
      utcDate = new Date(dateStr);
    }
    
    if (isNaN(utcDate.getTime())) {
      console.warn('Invalid date format:', utcDateString);
      return typeof utcDateString === 'string' ? utcDateString : 'Invalid Date';
    }

    // Convert to Sri Lankan time zone (Asia/Colombo = UTC+5:30)
    // Add 5 hours 30 minutes to UTC time
    const slTime = new Date(utcDate.getTime() + (5.5 * 60 * 60 * 1000));
    
    // Extract components
    const year = slTime.getUTCFullYear();
    const month = String(slTime.getUTCMonth() + 1).padStart(2, '0');
    const day = String(slTime.getUTCDate()).padStart(2, '0');
    let hours = slTime.getUTCHours();
    const minutes = String(slTime.getUTCMinutes()).padStart(2, '0');
    
    // Convert to 12-hour format with AM/PM
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12; // Convert 0 to 12
    const hoursStr = String(hours).padStart(2, '0');
    
    // Format as "YYYY-MM-DD HH:MM AM/PM"
    return `${year}-${month}-${day} ${hoursStr}:${minutes} ${ampm}`;
  } catch (error) {
    console.error('Error formatting date:', error, 'Input:', utcDateString);
    return typeof utcDateString === 'string' ? utcDateString : 'Error';
  }
};

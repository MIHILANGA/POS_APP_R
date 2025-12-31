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
      // Odoo sends dates in format "2024-12-30 05:53:00" which is UTC
      // We need to treat this as UTC and convert to Sri Lankan time
      const dateStr = utcDateString.replace(' ', 'T') + 'Z'; // Add Z to indicate UTC
      utcDate = new Date(dateStr);
    }
    
    if (isNaN(utcDate.getTime())) {
      console.warn('Invalid date format:', utcDateString);
      return typeof utcDateString === 'string' ? utcDateString : 'Invalid Date';
    }

    // Convert to Sri Lankan time zone (Asia/Colombo = UTC+5:30)
    const options: Intl.DateTimeFormatOptions = {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    };

    const formatter = new Intl.DateTimeFormat('en-GB', options);
    const parts = formatter.formatToParts(utcDate);
    
    // Extract parts
    const dateParts: any = {};
    parts.forEach(part => {
      dateParts[part.type] = part.value;
    });

    // Format as "YYYY-MM-DD HH:MM AM/PM"
    return `${dateParts.year}-${dateParts.month}-${dateParts.day} ${dateParts.hour}:${dateParts.minute} ${dateParts.dayPeriod}`;
  } catch (error) {
    console.error('Error formatting date:', error, 'Input:', utcDateString);
    return typeof utcDateString === 'string' ? utcDateString : 'Error';
  }
};

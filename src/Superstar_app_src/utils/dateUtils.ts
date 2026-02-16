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
 * Format a date/time in short Sri Lankan time format
 * @param dateInput - Date object or ISO string
 * @returns Formatted string like "Feb 9, 10:30 AM"
 */
export const formatSriLankanTimeShort = (dateInput: Date | string): string => {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  
  if (isNaN(date.getTime())) {
    return 'Invalid Date';
  }

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  
  const month = months[date.getMonth()];
  const day = date.getDate();
  let hours = date.getHours();
  const minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  
  hours = hours % 12;
  hours = hours ? hours : 12; // 0 should be 12
  const minutesStr = minutes < 10 ? '0' + minutes : minutes;
  
  return `${month} ${day}, ${hours}:${minutesStr} ${ampm}`;
};

/**
 * Format a UTC date string to Sri Lankan time (UTC+5:30) in a readable format
 * @param utcDateString - ISO date string in UTC
 * @returns Formatted string like "2024-02-12 10:30:45 AM"
 */
export const formatSriLankanDateTime = (utcDateString: string): string => {
  const date = new Date(utcDateString);
  
  if (isNaN(date.getTime())) {
    return 'Invalid Date';
  }

  // Format using toLocaleString with Sri Lanka timezone
  const options: Intl.DateTimeFormatOptions = {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  };
  
  const slDateString = date.toLocaleString('en-US', options);
  
  // Parse the formatted string and reformat to match expected output
  // Format: "02/12/2024, 05:13:45 PM" -> "2024-02-12 05:13:45 PM"
  const parts = slDateString.split(', ');
  if (parts.length === 2) {
    const [datePart, timePart] = parts;
    const [month, day, year] = datePart.split('/');
    return `${year}-${month}-${day} ${timePart}`;
  }
  
  return slDateString;
};

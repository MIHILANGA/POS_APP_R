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

export const formatSriLankanDateTime = (utcDateString: string | Date): string => {
  try {
    if (!utcDateString) return 'N/A';
    
    let utcDate: Date;
    
    if (utcDateString instanceof Date) {
      utcDate = utcDateString;
    } else {
      let dateStr = utcDateString;

      if (dateStr.includes(' ') && !dateStr.includes('T')) {
        dateStr = dateStr.replace(' ', 'T') + 'Z';
      }
      else if (!dateStr.endsWith('Z') && !dateStr.match(/[+-]\d{2}:\d{2}$/)) {
        dateStr = dateStr + 'Z';
      }
      
      utcDate = new Date(dateStr);
    }
    
    if (isNaN(utcDate.getTime())) {
      console.warn('Invalid date format:', utcDateString);
      return typeof utcDateString === 'string' ? utcDateString : 'Invalid Date';
    }
    const slTime = new Date(utcDate.getTime() + (5.5 * 60 * 60 * 1000));
    const year = slTime.getUTCFullYear();
    const month = String(slTime.getUTCMonth() + 1).padStart(2, '0');
    const day = String(slTime.getUTCDate()).padStart(2, '0');
    let hours = slTime.getUTCHours();
    const minutes = String(slTime.getUTCMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const hoursStr = String(hours).padStart(2, '0');
    return `${year}-${month}-${day} ${hoursStr}:${minutes} ${ampm}`;
  } catch (error) {
    console.error('Error formatting date:', error, 'Input:', utcDateString);
    return typeof utcDateString === 'string' ? utcDateString : 'Error';
  }
};

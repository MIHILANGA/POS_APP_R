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
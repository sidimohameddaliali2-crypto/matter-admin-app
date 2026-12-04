const dayKey = (utcMs) => new Date(utcMs).toISOString().slice(0, 10);

export function isMatterCoreDoubleDay(dateKey, deliveryDates, doubleDeliveryDates) {
  if (Array.isArray(doubleDeliveryDates)) return Array.isArray(deliveryDates)
    && deliveryDates.includes(dateKey) && doubleDeliveryDates.includes(dateKey);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || '')) || !Array.isArray(deliveryDates)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (dow !== 1 && dow !== 3) return false;
  const dates = new Set(deliveryDates);
  const monday = Date.UTC(y, m - 1, d - (dow - 1));
  const at = (offset) => dayKey(monday + offset * 86400000);
  return dates.has(at(0)) && dates.has(at(2)) && dates.has(at(4)) && !dates.has(at(1)) && !dates.has(at(3));
}

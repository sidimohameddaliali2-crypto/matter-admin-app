import User from '../models/User.js';
import Delivery from '../models/Delivery.js';

const DRIVER_KPI_GRACE_MINUTES = Number.parseInt(process.env.DRIVER_KPI_GRACE_MINUTES || '5', 10);
const DRIVER_KPI_WEIGHT_OTD = Number.parseFloat(process.env.DRIVER_KPI_WEIGHT_OTD || '0.5');
const DRIVER_KPI_WEIGHT_UPDATE = Number.parseFloat(process.env.DRIVER_KPI_WEIGHT_UPDATE || '0.4');
const DRIVER_KPI_WEIGHT_DELAY = Number.parseFloat(process.env.DRIVER_KPI_WEIGHT_DELAY || '1.0');

const TERMINAL_STATUSES = ['delivered', 'completed', 'collected', 'failed'];

const LOCAL_TZ_OFFSET_MINUTES = Number.parseInt(
  process.env.LOCAL_TIMEZONE_OFFSET_MINUTES || process.env.BUSINESS_TZ_OFFSET_MINUTES || '0',
  10
);
const LOCAL_TZ_OFFSET_MS = LOCAL_TZ_OFFSET_MINUTES * 60 * 1000;

function currentMonthBoundsLocal() {
  const now = new Date();
  const local = new Date(now.getTime() + LOCAL_TZ_OFFSET_MS);
  const monthStartMs = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 0, 0, 0, 0) - LOCAL_TZ_OFFSET_MS;
  const period = `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
  return { monthStart: new Date(monthStartMs), now, period };
}

export async function recalculateDriverKPI(driverId) {
  try {
    const { monthStart, now, period } = currentMonthBoundsLocal();

    const deliveries = await Delivery.find({
      driver: driverId,
      type: 'Delivery',
      scheduledTime: { $gte: monthStart, $lte: now }
    }).select('scheduledTime deliveredTime completedAt status').lean();

    const totalDeliveries = deliveries.length;
    let onTimeDeliveries = 0;
    let lateDeliveries = 0;
    let updatedDeliveries = 0;
    let totalDelayMinutes = 0;

    for (const d of deliveries) {
      if (TERMINAL_STATUSES.includes(d.status)) updatedDeliveries += 1;

      const doneAt = d.deliveredTime || d.completedAt;
      if (!doneAt) continue;

      const diffMinutes = Math.round((new Date(doneAt).getTime() - new Date(d.scheduledTime).getTime()) / 60000);
      if (diffMinutes <= DRIVER_KPI_GRACE_MINUTES) {
        onTimeDeliveries += 1;
      } else {
        lateDeliveries += 1;
        totalDelayMinutes += diffMinutes;
      }
    }

    const otdRate = totalDeliveries > 0 ? (onTimeDeliveries / totalDeliveries) * 100 : 0;
    const updateRate = totalDeliveries > 0 ? (updatedDeliveries / totalDeliveries) * 100 : 0;
    const avgDelayMinutes = lateDeliveries > 0 ? totalDelayMinutes / lateDeliveries : 0;

    const rawScore =
      DRIVER_KPI_WEIGHT_OTD * otdRate +
      DRIVER_KPI_WEIGHT_UPDATE * updateRate -
      DRIVER_KPI_WEIGHT_DELAY * avgDelayMinutes;
    const kpiScore = Math.max(0, Math.min(100, rawScore));

    await User.findByIdAndUpdate(driverId, {
      'kpi.score': Math.round(kpiScore),
      'kpi.accuracyRate': Math.round(otdRate),
      'kpi.avgLateTime': Math.round(avgDelayMinutes * 10) / 10,
      'kpi.updateRate': Math.round(updateRate),
      'kpi.totalDeliveries': totalDeliveries,
      'kpi.onTimeDeliveries': onTimeDeliveries,
      'kpi.lateDeliveries': lateDeliveries,
      'kpi.updatedDeliveries': updatedDeliveries,
      'kpi.period': period,
      'kpi.lastCalculatedAt': new Date()
    });
  } catch (error) {
    console.error('Recalculate KPI error:', error);
  }
}

export async function recalculateAllDriverKPIs() {
  const drivers = await User.find({ role: 'driver' }).select('_id').lean();
  let processed = 0;
  for (const driver of drivers) {
    await recalculateDriverKPI(driver._id);
    processed += 1;
  }
  return { processed };
}

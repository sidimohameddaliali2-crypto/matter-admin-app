import express from 'express';
import User from '../models/User.js';
import Delivery from '../models/Delivery.js';
import Vehicle from '../models/Vehicle.js';
import { protect, admin } from '../middleware/auth.js';
import { getDirections } from '../services/googleDirectionsService.js';
import { addressForDriver } from '../services/reverseGeocode.js';
import { mapWithLimit } from '../utils/concurrency.js';
import { fleetChanged, fleetError, fleetRoster, legacyFleetConflict, trackerAlias } from '../services/fleetDispatch.js';
import { withFleetAssignmentWrite } from '../services/fleetAssignmentGuard.js';
import { trackerAliasFilter, trackerField } from '../services/fleetDispatchStore.js';
import { postDriverLocations, observedTime } from '../services/driverLocationIngest.js';

const router = express.Router();

router.post('/:id/locations', protect, postDriverLocations);

router.get('/', protect, async (req, res) => {
  try {
    const drivers = await User.find({ role: 'driver' })
      .select('-password')
      .populate('profile')
      .lean();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const driverIds = drivers.map(d => d._id);

    const [todayStats, allTimeStats, assignedVehicles] = await Promise.all([
      Delivery.aggregate([
        { $match: { driver: { $in: driverIds }, scheduledTime: { $gte: today, $lt: tomorrow } } },
        {
          $group: {
            _id: '$driver',
            deliveriesCount: { $sum: { $cond: [{ $ne: ['$type', 'Task'] }, 1, 0] } },
            tasksCount: { $sum: { $cond: [{ $eq: ['$type', 'Task'] }, 1, 0] } },
            performedCount: { $sum: { $cond: [{ $in: ['$status', ['delivered', 'completed', 'collected']] }, 1, 0] } }
          }
        }
      ]),
      Delivery.aggregate([
        { $match: { driver: { $in: driverIds }, type: { $in: ['Delivery', 'Collection'] } } },
        {
          $group: {
            _id: '$driver',
            complaintsCount: { $sum: { $cond: [{ $eq: ['$complaint.hasComplaint', true] }, 1, 0] } }
          }
        }
      ]),
      driverIds.length ? Vehicle.find({ assignedDriver: { $in: driverIds } })
        .select('_id vehicleId plateNumber type assignedDriver').lean() : Promise.resolve([])
    ]);

    const todayByDriver = new Map(todayStats.map((s) => [s._id.toString(), s]));
    const allTimeByDriver = new Map(allTimeStats.map((s) => [s._id.toString(), s]));
    const vehiclesByDriver = new Map();
    for (const vehicle of assignedVehicles) {
      const key = String(vehicle.assignedDriver);
      if (!vehiclesByDriver.has(key)) vehiclesByDriver.set(key, []);
      vehiclesByDriver.get(key).push({ _id: String(vehicle._id), vehicleId: vehicle.vehicleId,
        plateNumber: vehicle.plateNumber, type: vehicle.type });
    }

    const driversWithStats = drivers.map((driver) => {
      const driverKey = driver._id.toString();
      const today = todayByDriver.get(driverKey) || { deliveriesCount: 0, tasksCount: 0, performedCount: 0 };
      const allTime = allTimeByDriver.get(driverKey) || { complaintsCount: 0 };

      return {
        ...driver,
        assignedVehicles: vehiclesByDriver.get(driverKey) || [],
        todayDeliveries: today.deliveriesCount,
        deliveriesCount: today.deliveriesCount,
        tasksCount: today.tasksCount,
        performedCount: today.performedCount,
        kpi: {
          ...(driver.kpi || {}),
          complaintsCount: allTime.complaintsCount
        }
      };
    });

    res.json(driversWithStats);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/locations', protect, async (req, res) => {
  try {
    const includeInactive = req.query.includeInactive === 'true';

    const drivers = await User.find({
      role: 'driver',
      ...(includeInactive ? {} : { isActive: true })
    })
      .select('-password')
      .select('email profile location isActive kpi lastLogin updatedAt createdAt')
      .lean();

    const driverLocations = await mapWithLimit(drivers, 5, async (driver) => {
      const rawLat = driver.location?.latitude;
      const rawLng = driver.location?.longitude;
      const latitude = rawLat !== undefined && rawLat !== null ? Number(rawLat) : null;
      const longitude = rawLng !== undefined && rawLng !== null ? Number(rawLng) : null;
      const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);

      const address = hasCoordinates
        ? driver.location?.address || (await addressForDriver(driver._id, latitude, longitude)) || null
        : null;

      return {
        _id: driver._id,
        email: driver.email,
        profile: driver.profile || {},
        isActive: driver.isActive,
        kpi: driver.kpi || {},
        lastLogin: driver.lastLogin,
        location: hasCoordinates
          ? {
              latitude,
              longitude,
              lastUpdated: driver.location?.lastUpdated || null,
              recordedAt: driver.location?.recordedAt || null,
              receivedAt: driver.location?.receivedAt || null,
              address
            }
          : null
      };
    });

    res.json(driverLocations);
  } catch (error) {
    console.error('Error fetching driver locations:', error);
    res.status(500).json({ message: 'Failed to fetch driver locations', error: error.message });
  }
});

router.get('/:id/location', protect, async (req, res) => {
  try {
    const isOwnLocation = String(req.user.id || req.user._id) === String(req.params.id);
    if (req.user.role === 'driver' && !isOwnLocation) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const driver = await User.findOne({ _id: req.params.id, role: 'driver' })
      .select('email profile.firstName profile.lastName location')
      .lean();
    if (!driver) {
      return res.status(404).json({ success: false, message: 'Driver not found' });
    }
    const latitude = driver.location?.latitude == null ? NaN : Number(driver.location.latitude);
    const longitude = driver.location?.longitude == null ? NaN : Number(driver.location.longitude);
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
    const address = hasCoordinates
      ? driver.location?.address || (await addressForDriver(driver._id, latitude, longitude)) || null
      : null;
    res.json({
      success: true,
      data: {
        driverId: String(driver._id),
        location: hasCoordinates
          ? { latitude, longitude, lastUpdated: driver.location?.lastUpdated || null,
              recordedAt: driver.location?.recordedAt || null, receivedAt: driver.location?.receivedAt || null, address }
          : null
      }
    });
  } catch (error) {
    console.error('Error fetching driver location:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch driver location' });
  }
});

router.put('/:id/location', protect, async (req, res) => {
  try {
    const driverId = req.params.id;

    const canUpdate =
      req.user.role === 'super_admin' ||
      req.user.role === 'admin' ||
      (req.user.role === 'driver' && String(req.user.id || req.user._id) === String(driverId));

    if (!canUpdate) {
      return res.status(403).json({ message: 'You do not have permission to update this driver location' });
    }

    const receivedAt = new Date();
    const normalizedLocation = normalizeDriverLocationPayload(req.body, receivedAt);

    if (!normalizedLocation) {
      return res.status(400).json({ message: 'Valid coordinates and the original GPS observation timestamp are required. Check the phone clock.' });
    }

    let driver = await User.findOneAndUpdate(
      { _id: driverId, role: 'driver', $or: [
        { 'location.lastUpdated': { $lt: normalizedLocation.recordedAt } },
        { 'location.lastUpdated': null },
      ] },
      {
        $set: {
          location: normalizedLocation
        }
      },
      { new: true, select: '_id email profile isActive kpi location' }
    );

    const accepted = Boolean(driver);
    if (!driver) driver = await User.findOne({ _id: driverId, role: 'driver' })
      .select('_id email profile isActive kpi location').lean();
    if (!driver) return res.status(404).json({ message: 'Driver not found' });

    res.json({
      success: true,
      accepted,
      ...(accepted ? {} : { message: 'A newer or identical GPS observation is already stored. The current position was preserved.' }),
      driverId: driver._id,
      driver,
      location: driver.location
    });
  } catch (error) {
    console.error('Error updating driver location:', error);
    res.status(500).json({ message: 'Failed to update driver location', error: error.message });
  }
});

router.post('/:id/route-directions', protect, async (req, res) => {
  try {
    const driverId = req.params.id;

    const canView =
      req.user.role === 'super_admin' ||
      req.user.role === 'admin' ||
      req.user.id === driverId;

    if (!canView) {
      return res.status(403).json({ message: 'You do not have permission to request directions for this driver' });
    }

    const points = Array.isArray(req.body?.points) ? req.body.points : [];
    const validPoints = points.filter(
      (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng))
    );

    if (validPoints.length < 2) {
      return res.status(400).json({ message: 'At least two valid {lat, lng} points are required' });
    }

    const directions = await getDirections(validPoints);
    res.json({ success: true, ...directions });
  } catch (error) {
    console.error('Error fetching route directions:', error);
    res.status(500).json({ message: 'Failed to fetch route directions', error: error.message });
  }
});

router.get('/:id', protect, async (req, res) => {
  try {
    const driver = await User.findById(req.params.id)
      .select('-password')
      .populate('profile');

    if (!driver || driver.role !== 'driver') {
      return res.status(404).json({ message: 'Driver not found' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayDeliveries = await Delivery.find({
      driver: driver._id,
      scheduledTime: {
        $gte: today,
        $lt: tomorrow
      }
    }).sort({ scheduledTime: 1 });

    const recentDeliveries = await Delivery.find({ driver: driver._id })
      .sort({ scheduledTime: -1 })
      .limit(30);

    const driverWithStats = {
      ...driver.toObject(),
      todayDeliveries: todayDeliveries.map(d => ({
        id: d._id,
        customer: d.customerName,
        scheduled: d.scheduledTime.toLocaleTimeString(),
        status: d.status,
        late: d.lateMinutes
      })),
      recentDeliveries: recentDeliveries.map(d => ({
        id: d._id,
        date: d.scheduledTime,
        customer: d.customerName,
        status: d.status,
        lateMinutes: d.lateMinutes || 0,
        proof: d.proof?.images || []
      })),
      kpi: {
        ...(driver.kpi?.toObject ? driver.kpi.toObject() : driver.kpi || {}),
        complaintsCount: await getComplaintsCount(driver._id)
      }
    };

    res.json(driverWithStats);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id/stats/weekly', protect, async (req, res) => {
  try {
    const driver = await User.findById(req.params.id);
    if (!driver || driver.role !== 'driver') {
      return res.status(404).json({ message: 'Driver not found' });
    }

    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay());
    weekStart.setHours(0, 0, 0, 0);

    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 7);

    const weekDeliveries = await Delivery.find({
      driver: driver._id,
      scheduledTime: { $gte: weekStart, $lt: weekEnd }
    });

    const lastWeekStart = new Date(weekStart);
    lastWeekStart.setDate(weekStart.getDate() - 7);
    const lastWeekEnd = new Date(weekStart);

    const lastWeekDeliveries = await Delivery.find({
      driver: driver._id,
      scheduledTime: { $gte: lastWeekStart, $lt: lastWeekEnd }
    });

    const calculateWeeklyStats = (deliveries) => {
      const onTime = deliveries.filter(d => 
        d.status === 'delivered' && d.lateMinutes <= 0
      ).length;
      const late = deliveries.filter(d => 
        d.status === 'delivered' && d.lateMinutes > 0
      ).length;

      return {
        total: deliveries.length,
        completed: deliveries.filter(d => d.status === 'delivered').length,
        pending: deliveries.filter(d => d.status !== 'delivered').length,
        onTime,
        late,
        avgLateMinutes: deliveries.length > 0 
          ? Math.round(deliveries.reduce((sum, d) => sum + d.lateMinutes, 0) / deliveries.length)
          : 0
      };
    };

    res.json({
      period: 'weekly',
      currentWeek: {
        startDate: weekStart.toISOString().split('T')[0],
        endDate: new Date(weekEnd.getTime() - 1).toISOString().split('T')[0],
        stats: calculateWeeklyStats(weekDeliveries)
      },
      lastWeek: {
        startDate: lastWeekStart.toISOString().split('T')[0],
        endDate: new Date(lastWeekEnd.getTime() - 1).toISOString().split('T')[0],
        stats: calculateWeeklyStats(lastWeekDeliveries)
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id/stats/monthly', protect, async (req, res) => {
  try {
    const driver = await User.findById(req.params.id);
    if (!driver || driver.role !== 'driver') {
      return res.status(404).json({ message: 'Driver not found' });
    }

    const today = new Date();
    
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 1);

    const lastMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 1);

    const currentMonthDeliveries = await Delivery.find({
      driver: driver._id,
      scheduledTime: { $gte: monthStart, $lt: monthEnd }
    });

    const lastMonthDeliveries = await Delivery.find({
      driver: driver._id,
      scheduledTime: { $gte: lastMonthStart, $lt: lastMonthEnd }
    });

    const calculateMonthlyStats = (deliveries) => {
      const onTime = deliveries.filter(d => 
        d.status === 'delivered' && d.lateMinutes <= 0
      ).length;
      const late = deliveries.filter(d => 
        d.status === 'delivered' && d.lateMinutes > 0
      ).length;

      return {
        total: deliveries.length,
        completed: deliveries.filter(d => d.status === 'delivered').length,
        pending: deliveries.filter(d => d.status !== 'delivered').length,
        onTime,
        late,
        avgLateMinutes: deliveries.length > 0 
          ? Math.round(deliveries.reduce((sum, d) => sum + d.lateMinutes, 0) / deliveries.length)
          : 0
      };
    };

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    res.json({
      period: 'monthly',
      currentMonth: {
        month: monthNames[today.getMonth()],
        year: today.getFullYear(),
        startDate: monthStart.toISOString().split('T')[0],
        endDate: new Date(monthEnd.getTime() - 1).toISOString().split('T')[0],
        stats: calculateMonthlyStats(currentMonthDeliveries)
      },
      lastMonth: {
        month: monthNames[today.getMonth() - 1 < 0 ? 11 : today.getMonth() - 1],
        year: today.getMonth() - 1 < 0 ? today.getFullYear() - 1 : today.getFullYear(),
        startDate: lastMonthStart.toISOString().split('T')[0],
        endDate: new Date(lastMonthEnd.getTime() - 1).toISOString().split('T')[0],
        stats: calculateMonthlyStats(lastMonthDeliveries)
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id/stats', protect, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const driver = await User.findById(req.params.id);
    if (!driver || driver.role !== 'driver') {
      return res.status(404).json({ message: 'Driver not found' });
    }

    if (!startDate || !endDate) {
      return res.status(400).json({ message: 'startDate and endDate query parameters are required (YYYY-MM-DD format)' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    end.setDate(end.getDate() + 1);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD' });
    }

    const deliveries = await Delivery.find({
      driver: driver._id,
      scheduledTime: { $gte: start, $lt: end }
    });

    const onTime = deliveries.filter(d => 
      d.status === 'delivered' && d.lateMinutes <= 0
    ).length;
    const late = deliveries.filter(d => 
      d.status === 'delivered' && d.lateMinutes > 0
    ).length;

    const stats = {
      total: deliveries.length,
      completed: deliveries.filter(d => d.status === 'delivered').length,
      pending: deliveries.filter(d => d.status !== 'delivered').length,
      onTime,
      late,
      avgLateMinutes: deliveries.length > 0 
        ? Math.round(deliveries.reduce((sum, d) => sum + d.lateMinutes, 0) / deliveries.length)
        : 0
    };

    res.json({
      period: 'custom',
      startDate: startDate,
      endDate: endDate,
      stats
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/', protect, admin, async (req, res) => {
  try {
    const {
      email, password, firstName, lastName, phone, status, colorCode, picture,
      licenseNumber, licenseExpiry, nationalId,
      assignedZone, shiftTiming,
      vehicleId, vehicleType, vehiclePaper, stopCapacity,
      baseSalary, contractType, joiningDate
    } = req.body;

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists with this email' });
    }

    const driver = new User({
      email,
      password,
      role: 'driver',
      profile: {
        firstName,
        lastName,
        phone,
        status: status ?? 'offline',
        colorCode: colorCode ?? '#000000',
        picture,
        licenseNumber,
        licenseExpiry,
        nationalId,
        assignedZone,
        shiftTiming,
        vehicleId,
        vehicleType,
        vehiclePaper,
        stopCapacity,
        baseSalary,
        contractType,
        joiningDate
      }
    });

    await driver.save();

    const driverResponse = await User.findById(driver._id).select('-password');
    res.status(201).json(driverResponse);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id', protect, admin, async (req, res) => {
  try {
    const { firstName, lastName, phone, status, email, colorCode, profile } = req.body;

    const changesTracker = profile && Object.hasOwn(profile, 'truckoomVehicleNo');
    const save = async session => {
      const driver = await User.findById(req.params.id).session(session);
      if (!driver || driver.role !== 'driver') {
        throw fleetError(404, 'Driver not found');
      }

      if (changesTracker) {
        const alias = profile.truckoomVehicleNo;
        if (alias != null && typeof alias !== 'string' && typeof alias !== 'number') {
          throw fleetError(400, 'Choose a tracker alias or explicitly clear its link.');
        }
        const roster = fleetRoster();
        const saved = driver.profile?.truckoomVehicleNo ?? null;
        const previous = trackerAlias(saved);
        const requested = trackerAlias(alias);
        if (previous !== requested) {
          if (roster && (roster.driverIds.has(String(driver._id))
            || roster.trackerAliases.has(previous) || roster.trackerAliases.has(requested))) throw legacyFleetConflict();
          if (requested && await User.exists({ _id: { $ne: driver._id }, ...trackerAliasFilter([requested]) }).session(session)) {
            throw fleetError(409, 'This tracker is linked to another account. Release the existing link first.');
          }
          driver.$where = { role: 'driver', ...trackerAliasFilter([previous ?? '']) };
          driver.set(trackerField, requested);
        }
      }

      if (email) {
        driver.email = email;
      }

      if (!driver.profile) {
        driver.profile = {};
      }

      const directProfileUpdates = { firstName, lastName, phone, status, colorCode };
      Object.entries(directProfileUpdates).forEach(([field, value]) => {
        if (value !== undefined) {
          driver.profile[field] = value;
        }
      });

      if (profile && typeof profile === 'object') {
        Object.entries(profile).forEach(([field, value]) => {
          if (value !== undefined && field !== 'truckoomVehicleNo') {
            driver.profile[field] = value;
          }
        });
      }

      try { await driver.save({ session }); }
      catch (error) {
        if (changesTracker && error.name === 'DocumentNotFoundError') throw fleetChanged();
        throw error;
      }
      return driver._id;
    };
    const driverId = await (changesTracker ? withFleetAssignmentWrite(save) : save(null));

    const updatedDriver = await User.findById(driverId).select('-password');
    res.json(updatedDriver);
  } catch (error) {
    if ([400, 404, 409, 503].includes(error.status)) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.patch('/:id/status', protect, admin, async (req, res) => {
  try {
    const { isActive } = req.body;

    const driver = await User.findById(req.params.id);
    if (!driver || driver.role !== 'driver') {
      return res.status(404).json({ message: 'Driver not found' });
    }

    driver.isActive = isActive;
    await driver.save();

    res.json({ message: `Driver ${isActive ? 'enabled' : 'disabled'} successfully` });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});


router.post('/returns',  async (req, res) => {
  try {
    const { bagId, reason, notes, location, driverId, driverName } = req.body;

    console.log('Bag return request:', req.body);

    res.status(200).json({
      message: 'Bag returned successfully',
      bagId: bagId,
      status: 'returned',
      timestamp: new Date().toISOString(),
      returnId: 'temp-' + Date.now()
    });

  } catch (error) {
    console.error('Return bag error:', error);
    res.status(500).json({ message: 'Server error during bag return' });
  }
});


async function getComplaintsCount(driverId) {
  return await Delivery.countDocuments({
    driver: driverId,
    'complaint.hasComplaint': true
  });
}

router.get('/debug/deliveries', protect, admin, async (req, res) => {
  try {
    const deliveries = await Delivery.find({})
      .select('_id customerId customerName driver scheduledTime status')
      .populate('driver', 'email profile.firstName profile.lastName')
      .limit(50)
      .sort({ scheduledTime: -1 })
      .lean();

    const stats = {
      total: deliveries.length,
      withDriver: deliveries.filter(d => d.driver).length,
      withoutDriver: deliveries.filter(d => !d.driver).length,
      deliveries: deliveries.map(d => ({
        id: d._id.toString(),
        customer: d.customerName,
        driverId: d.driver?._id?.toString() || null,
        driverName: d.driver ? `${d.driver.profile?.firstName || ''} ${d.driver.profile?.lastName || ''}`.trim() : 'No driver',
        scheduledTime: d.scheduledTime,
        status: d.status
      }))
    };

    res.json(stats);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

export function normalizeDriverLocationPayload(payload = {}, receivedAt = new Date()) {
  if (!payload || typeof payload !== 'object') return null;

  const source = payload.coords || payload.location || payload;

  const rawLat = source.latitude ?? source.lat;
  const rawLng = source.longitude ?? source.lng;

  const number = value => (typeof value === 'number' || typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  const latitude = number(rawLat);
  const longitude = number(rawLng);

  if (!Number.isFinite(latitude) || Math.abs(latitude)>90 || !Number.isFinite(longitude) || Math.abs(longitude)>180) {
    return null;
  }
  const suppliedTime = payload.recordedAt ?? payload.timestamp ?? source.recordedAt ?? source.timestamp;
  const recordedAt = typeof suppliedTime === 'number' && Number.isFinite(suppliedTime) && suppliedTime>0
    ? new Date(suppliedTime) : observedTime(suppliedTime);
  if (!recordedAt || !Number.isFinite(+recordedAt) || +recordedAt>+receivedAt+5*60_000) return null;

  return {
    latitude,
    longitude,
    accuracy: source.accuracy ?? source.precision ?? null,
    heading: source.heading ?? null,
    speed: source.speed ?? null,
    altitude: source.altitude ?? null,
    address: payload.address ?? source.address ?? payload.formattedAddress ?? null,
    // lastUpdated remains the observed clock for existing map clients. Receipt
    // time is independent and never makes a delayed fix appear live.
    lastUpdated: recordedAt,
    recordedAt,
    receivedAt,
  };
}

export default router;

import express from 'express';
import { captureMetadata, driverMappings, CAPTURE_FIELDS, serializeHistoryPoint } from '../services/vehicleLocationView.js';
import User from '../models/User.js';
import truckoomApiService from '../services/truckoomApiService.js';
import VehicleLocationHistory from '../models/VehicleLocationHistory.js';
import { protect, checkPermission } from '../middleware/auth.js';
import { addressForDriver } from '../services/reverseGeocode.js';
import { mapWithLimit } from '../utils/concurrency.js';
import { isPlausibleCoordinate } from '../services/geocoding.js';
import { driverSourceId, fleetChanged, fleetError, fleetRoster, isFleetSourceId, legacyFleetConflict, trackerAlias } from '../services/fleetDispatch.js';
import { saveReviewedFleetEdit } from '../services/fleetDispatchAdapter.js';
import { saveTrackerAssignment } from '../services/fleetAssignmentGuard.js';
import { trackerAliasFilter, trackerField } from '../services/fleetDispatchStore.js';

// Live vehicle GPS (owner, 2026-09-24) — gated by the existing "live_map"
// permission (already on for admin/manager/dispatcher by default, see
// client/src/constants/permissions.js) rather than a new permission key.
const router = express.Router();
router.use(protect, checkPermission('live_map'));

function nameOf(driver) {
  const parts = [driver.profile?.firstName, driver.profile?.lastName].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : driver.email || 'Driver';
}

// A phone position older than this is still returned (as "last seen"), but
// flagged `stale` so the map can dim it instead of passing it off as live.
const APP_LOCATION_STALE_MS = 12 * 60 * 60 * 1000;

// The driver app's own reported position (User.location) with its street
// address (the app sends coordinates only — see services/reverseGeocode.js).
async function appLocationOf(driver) {
  if (driver.location?.latitude == null || driver.location?.longitude == null) return null;
  const latitude = Number(driver.location?.latitude);
  const longitude = Number(driver.location?.longitude);
  if (!isPlausibleCoordinate(latitude, longitude)) return null;
  const lastUpdated = driver.location?.lastUpdated || null;
  const address = driver.location?.address || (await addressForDriver(driver._id, latitude, longitude)) || null;
  return {
    latitude,
    longitude,
    lastUpdated,
    address,
    stale: !lastUpdated || Date.now() - new Date(lastUpdated).getTime() > APP_LOCATION_STALE_MS,
  };
}

// @desc    Every tracked vehicle, its live GPS location and street address, and
//          the driver it's mapped to (if any) with that driver's own phone
//          position + address — so Live Tracking can show two pins per driver
//          (tracker and app). `appOnlyDrivers` are active drivers with a phone
//          position but no tracker on the map: one pin (the app's).
//          Used by Live Tracking and the Driver Routes "vehicle GPS" overlay.
// @route   GET /api/truckoom/vehicles
router.get('/vehicles', async (req, res) => {
  try {
    const [trackerResult, drivers] = await Promise.all([
      truckoomApiService.getFleetStatus()
        .then((fleet) => ({ fleet, warning: null }))
        .catch((error) => {
          if (res.locals) res.locals.traceOutcome = 'degraded';
          console.warn('Truckoom unavailable; returning phone locations.');
          return { fleet: [], warning: 'Tracker locations are unavailable. Showing driver phone locations.' };
        }),
      User.find({ role: 'driver', $or: [{ 'profile.truckoomVehicleNo': { $ne: null } }, { isActive: true }] })
        .select('profile.firstName profile.lastName profile.truckoomVehicleNo profile.colorCode email location')
        .lean(),
    ]);
    const { fleet, warning: trackerWarning } = trackerResult;

    const mappingByVehicleNo = driverMappings(drivers);

    const appLocations = new Map();
    await mapWithLimit(drivers, 5, async (d) => { appLocations.set(String(d._id), await appLocationOf(d)); });

    const vehicles = await mapWithLimit(fleet, 5, async (v) => {
      const mapping = mappingByVehicleNo.get(v.vehicleNo);
      const driver = mapping?.driver;
      const { rawCoordinates, sourceReceipt, sourceRow, sourceQualityFlags, trackerIdentity, ...publicVehicle } = v;
      const hasFix = Number.isFinite(v.latitude) && Number.isFinite(v.longitude);
      return {
        ...publicVehicle,
        driverMappingState: mapping?.state || 'unmapped',
        address: hasFix ? v.address || (await addressForDriver(`vehicle:${v.vehicleNo}`, v.latitude, v.longitude)) || null : null,
        driver: driver
          ? {
              id: String(driver._id),
              name: nameOf(driver),
              colorCode: driver.profile?.colorCode || null,
              appLocation: appLocations.get(String(driver._id)) || null,
            }
          : null,
      };
    });

    const onMapWithTracker = new Set(vehicles.filter((v) => v.driver).map((v) => v.driver.id));
    const appOnlyDrivers = drivers
      .filter((d) => !onMapWithTracker.has(String(d._id)) && appLocations.get(String(d._id)))
      .map((d) => ({
        id: String(d._id),
        name: nameOf(d),
        colorCode: d.profile?.colorCode || null,
        appLocation: appLocations.get(String(d._id)),
      }));

    res.json({ success: true, data: vehicles, appOnlyDrivers, trackerWarning, fetchedAt: new Date().toISOString() });
  } catch (error) {
    console.error('Truckoom vehicles error:', error.message);
    res.status(502).json({ success: false, message: error.message || 'Failed to fetch vehicle data' });
  }
});

const DRIVER_MAPPING_FIELDS = 'profile.firstName profile.lastName profile.colorCode email';
const publicMapping = driver => driver
  ? { id: String(driver._id), name: nameOf(driver), colorCode: driver.profile?.colorCode || null } : null;

// @route PUT /api/truckoom/vehicles/:vehicleNo/driver
// Managed aliases require a reviewed Dispatch operation. Legacy callers can
// explicitly release a mapping or send a keyed transfer naming both holders.
router.put('/vehicles/:vehicleNo/driver', async (req, res) => {
  try {
    const alias = trackerAlias(req.params.vehicleNo);
    const { driverId: submittedId } = req.body || {};
    const driverId = typeof submittedId === 'string' ? driverSourceId(submittedId) : null;
    if ((submittedId !== null && !isFleetSourceId(driverId)) || !alias) {
      throw fleetError(400, 'Invalid vehicle or driver assignment.');
    }

    if (Object.hasOwn(req.body, 'fleetAssignment')) {
      const fleetAssignment = await saveReviewedFleetEdit(req, { alias, driverId });
      const holders = await User.find({ role: 'driver', ...trackerAliasFilter([alias]) })
        .select(DRIVER_MAPPING_FIELDS).limit(2).lean();
      const driver = holders.length === 1 ? holders[0] : null;
      return res.json({ success: true, data: { driver: publicMapping(driver) }, fleetAssignment });
    }

    const roster = fleetRoster();
    if (roster && (roster.trackerAliases.has(alias) || roster.driverIds.has(driverId))) throw legacyFleetConflict();

    const { expectedDriverId, releaseDriverId, operationId } = req.body;
    if (expectedDriverId != null && !isFleetSourceId(expectedDriverId)) {
      throw fleetError(400, 'Invalid current tracker holder.');
    }
    if (releaseDriverId !== undefined && (!isFleetSourceId(releaseDriverId) || releaseDriverId !== expectedDriverId
        || releaseDriverId === driverId || !driverId || !operationId)) {
      throw fleetError(400, 'A tracker transfer must name the current and next driver.');
    }
    const { result: driver, replayed } = await saveTrackerAssignment({
      operationId,
      actorId: String(req.user._id),
      input: [alias, driverId, Object.hasOwn(req.body, 'expectedDriverId'), expectedDriverId, releaseDriverId],
    }, async session => {
      const destination = driverId && await User.findOne({ _id: driverId, role: 'driver' }).select(trackerField).session(session).lean();
      if (driverId && !destination) throw fleetError(404, 'Driver not found');
      if (roster?.trackerAliases.has(trackerAlias(destination?.profile?.truckoomVehicleNo))) throw legacyFleetConflict();

      const holders = await User.find(trackerAliasFilter([alias])).select('role ' + trackerField).limit(2).session(session).lean();
      if (roster && holders.some(holder => roster.driverIds.has(driverSourceId(holder)))) throw legacyFleetConflict();
      if (expectedDriverId !== undefined && (holders.length > 1
          || (driverSourceId(holders[0]?._id) ?? null) !== expectedDriverId)) throw fleetChanged();
      if (driverId && holders.some(holder => driverSourceId(holder) !== driverId)) {
        const holder = holders[0];
        if (holders.length !== 1 || holder.role !== 'driver' || driverSourceId(holder) !== releaseDriverId) {
          throw fleetError(409, 'This tracker is linked to another account. Release the existing link first.');
        }
        const released = await User.updateOne(
          { _id: holder._id, role: 'driver', ...trackerAliasFilter([alias]) },
          { $set: { [trackerField]: null } }, { session }
        );
        if (released.matchedCount !== 1) throw fleetChanged();
      }
      if (!driverId && (holders.length > 1 || (holders[0] && holders[0].role !== 'driver'))) {
        throw fleetError(409, 'This tracker has conflicting links. Review the affected accounts.');
      }

      const driverToUpdate = destination || holders[0];
      if (!driverToUpdate) return null;

      const previous = trackerAlias(driverToUpdate.profile?.truckoomVehicleNo);
      const driver = await User.findOneAndUpdate(
        { _id: driverToUpdate._id, role: 'driver', ...trackerAliasFilter([previous ?? '']) },
        { $set: { [trackerField]: driverId ? alias : null } },
        { new: true, runValidators: true, session }
      ).select(DRIVER_MAPPING_FIELDS);
      if (!driver) throw fleetChanged();
      return driverId ? publicMapping(driver) : null;
    });
    return res.json({ success: true, data: { driver }, ...(replayed && { replayed }) });
  } catch (error) {
    if ([400, 403, 404, 409, 422, 503].includes(error.status)) return res.status(error.status).json({ success: false, message: error.message });
    console.error('Truckoom vehicle driver assignment error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to update vehicle driver assignment' });
  }
});

// @desc    Recorded GPS trail for a vehicle or driver over a time range —
//          the history jobs/recordVehicleLocations.js builds every minute,
//          separate from vendor history; times remain observation vs fix clocks.
// @route   GET /api/truckoom/history?vehicleNo=...&driverId=...&from=...&to=...
router.get('/history', async (req, res) => {
  try {
    const { vehicleNo, driverId, from, to } = req.query;
    if ([vehicleNo, driverId, from, to].some(value => value !== undefined && typeof value !== 'string')
      || driverId && !/^[a-f\d]{24}$/i.test(driverId)
      || vehicleNo !== undefined && (!vehicleNo.trim() || vehicleNo.length > 80)
      || [from, to].some(value => value !== undefined && !Number.isFinite(Date.parse(value)))
      || from && to && Date.parse(from) > Date.parse(to)) {
      return res.status(400).json({ success: false, message: 'Invalid history scope or clock' });
    }
    if (!vehicleNo && !driverId) {
      return res.status(400).json({ success: false, message: 'vehicleNo or driverId is required' });
    }

    const query = {};
    if (vehicleNo) query.vehicleNo = vehicleNo.trim();
    if (driverId) query.driver = driverId;
    if (from || to) {
      query.recordedAt = {};
      if (from) query.recordedAt.$gte = new Date(from);
      if (to) query.recordedAt.$lte = new Date(to);
    }

    const points = await VehicleLocationHistory.find(query)
      .sort({ recordedAt: 1, _id: 1 })
      .limit(10001)
      .select('vehicleNo driver latitude longitude gpsTime recordedAt ' + CAPTURE_FIELDS)
      .lean();

    const data = points.slice(0, 10000).map(serializeHistoryPoint);
    res.json({ success: true, data, range: { filteredBy: 'recordedAt' },
      pagination: { limit: 10000, returned: data.length, truncated: points.length > 10000 } });
  } catch (error) {
    console.error('Truckoom history error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to fetch vehicle location history' });
  }
});

export default router;

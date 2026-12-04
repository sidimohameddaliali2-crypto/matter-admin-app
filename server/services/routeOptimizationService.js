import { collectionAssignmentDateError } from './collectionAssignmentDate.js';
import { openCollectionStatuses } from './collectionOperations.js';
import { refundError } from './collectionRefund.js';
import {
  assignmentHistoryEvent, deliveryHistoryError, deliveryHistoryEvent, deliveryOperationId, deliveryRelationId,
  recordDeliveryHistoryReporting,
} from './deliveryHistory.js';
import { withAssignmentReceipt } from './deliveryAssignmentOperation.js';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import Delivery from '../models/Delivery.js';
import Handoff from '../models/Handoff.js';
import User, { effectivePermissions } from '../models/User.js';
import { resolveDeliveryCoordinatesCached } from './geocoding.js';
import { buildDistanceMatrix, UNREACHABLE_PENALTY } from './distanceMatrixService.js';
import { findMeetingPois } from './poiService.js';
import {
  findHandoffs,
  BIKE_TRIP_CAPACITY,
  HANDOFF_RESERVE_SECONDS
} from './handoffPlanner.js';
import { sendRouteAssignedPushToDriver } from './pushNotificationService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SOLVER_SCRIPT_PATH = path.join(__dirname, '..', 'optimizer', 'solve_routes.py');

const PYTHON_BIN = process.env.PYTHON_BIN || 'python3';
const SOLVER_PROCESS_TIMEOUT_MS = 30000;
const COORD_RESOLUTION_CONCURRENCY = 15;

const DEPOT = {
  lat: Number(process.env.DELIVERY_DEPOT_LAT),
  lng: Number(process.env.DELIVERY_DEPOT_LNG),
  label: process.env.DELIVERY_DEPOT_LABEL || 'Depot'
};

export const TZ_OFFSET_MS = Number(process.env.LOCAL_TIMEZONE_OFFSET_MINUTES || 240) * 60 * 1000;
const businessDateOf = (dateLike) => new Date(new Date(dateLike).getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);

export function optimizationSoftDeadline(delivery) {
  if (!delivery.scheduledTime || delivery.type === 'Collection') return null;
  const local = new Date(new Date(delivery.scheduledTime).getTime() + TZ_OFFSET_MS);
  return local.getUTCHours() * 3600 + local.getUTCMinutes() * 60 + local.getUTCSeconds();
}

export function collectionRouteAssignmentOperation(record, stop, driver, actor, optimizedAt = new Date()) {
  if (!['admin', 'super_admin', 'dispatcher', 'manager'].includes(actor?.role) || !effectivePermissions(actor).deliveries) throw refundError('Collection access denied.', 403);
  if (record.type !== 'Collection' || record.collectionArchive?.archivedAt || !openCollectionStatuses.includes(record.status)) throw refundError('A collection is closed or archived. Refresh the route plan.', 409);
  const dateError = collectionAssignmentDateError(record, optimizedAt);
  if (dateError) throw refundError(dateError, 409);
  if (!driver || driver.role !== 'driver' || driver.isActive !== true) throw refundError('Choose an active collection driver. Refresh the route plan.', 409);
  if (stop.expectedUpdatedAt !== undefined && new Date(stop.expectedUpdatedAt).getTime() !== new Date(record.updatedAt).getTime()) throw refundError('A collection changed after this route was previewed. Generate a fresh plan.', 409);
  return { updateOne: {
    filter: { _id: record._id, type: 'Collection', status: record.status, updatedAt: record.updatedAt, driver: record.driver || null, 'collectionArchive.archivedAt': null },
    update: { $set: { driver: driver._id, routeOrder: stop.routeOrder, routeOptimizedAt: optimizedAt, handoff: null, ...(record.status === 'pending' ? { status: 'assigned' } : {}) } }
  } };
}

const parseClockSeconds = (value, fallbackSeconds) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return fallbackSeconds;
  return Number(m[1]) * 3600 + Number(m[2]) * 60;
};
export const KITCHEN_DEPARTURE_DEFAULT_SECONDS = parseClockSeconds(process.env.KITCHEN_DEPARTURE_TIME, 2 * 3600);
export const KITCHEN_DEPARTURE_EARLIEST_SECONDS = parseClockSeconds(process.env.KITCHEN_EARLIEST_DEPARTURE_TIME, 1 * 3600);

export const HUB_MODE_START_WALLCLOCK_SECONDS = parseClockSeconds(process.env.HUB_MODE_START_TIME, 6 * 3600);
export const HUB_MODE_SHIFT_GRACE_SECONDS = Number(process.env.HUB_MODE_SHIFT_GRACE_MINUTES || 15) * 60;

export const DELIVERY_WINDOW_SECONDS = Number(process.env.DELIVERY_WINDOW_HOURS || 3) * 3600;

const VEHICLE_STOP_CAPACITY = { bike: BIKE_TRIP_CAPACITY, van: 100, car: 40 };
const DEFAULT_STOP_CAPACITY = 40;

const HOUR = 60 * 60;
const SHIFT_DURATION_SECONDS = { morning: 8 * HOUR, afternoon: 8 * HOUR, night: 8 * HOUR, flexible: 12 * HOUR };
const DEFAULT_SHIFT_DURATION_SECONDS = 8 * HOUR;

const MIN_SPARE_FOR_SECOND_TRIP_SECONDS = 1 * HOUR;

const SERVICE_TIME_SECONDS_BY_VEHICLE = { bike: 10 * 60, van: 5 * 60 };
export function serviceSecondsForVehicleType(vehicleType) {
  return SERVICE_TIME_SECONDS_BY_VEHICLE[vehicleType] ?? SERVICE_TIME_SECONDS_BY_VEHICLE.bike;
}

function driverStopCapacity(driver) {
  const override = Number(driver.profile?.stopCapacity);
  if (Number.isFinite(override) && override > 0) return override;
  return VEHICLE_STOP_CAPACITY[driver.profile?.vehicleType] ?? DEFAULT_STOP_CAPACITY;
}

function driverShiftSeconds(driver) {
  return SHIFT_DURATION_SECONDS[driver.profile?.shiftTiming] ?? DEFAULT_SHIFT_DURATION_SECONDS;
}

const driverDisplayName = (driver) =>
  [driver.profile?.firstName, driver.profile?.lastName].filter(Boolean).join(' ') || driver.email;

function runSolver(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [SOLVER_SCRIPT_PATH]);
    let stdout = '';
    let stderr = '';

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Route solver timed out'));
    }, SOLVER_PROCESS_TIMEOUT_MS);

    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(
        `Failed to start route solver (is Python installed and on PATH? tried "${PYTHON_BIN}"): ${err.message}`
      ));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) {
        return reject(new Error(stderr.trim() || `Route solver exited with code ${code}`));
      }
      try {
        const result = JSON.parse(stdout);
        if (!result.success) return reject(new Error(result.error || 'Route solver reported failure'));
        resolve(result);
      } catch (err) {
        reject(new Error(`Could not parse route solver output: ${err.message}${stderr ? ` (stderr: ${stderr.trim()})` : ''}`));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

async function resolveCoordinatesForAll(deliveries) {
  const coordsByDeliveryId = new Map();
  const unresolvedDeliveries = [];

  for (let i = 0; i < deliveries.length; i += COORD_RESOLUTION_CONCURRENCY) {
    const batch = deliveries.slice(i, i + COORD_RESOLUTION_CONCURRENCY);
    await Promise.all(batch.map(async (delivery) => {
      try {
        const coords = await resolveDeliveryCoordinatesCached(delivery);
        if (coords) {
          coordsByDeliveryId.set(String(delivery._id), coords);
        } else {
          unresolvedDeliveries.push({ id: String(delivery._id), customerName: delivery.customerName });
        }
      } catch (err) {
        unresolvedDeliveries.push({ id: String(delivery._id), customerName: delivery.customerName, error: err.message });
      }
    }));
  }

  return { coordsByDeliveryId, unresolvedDeliveries };
}

/**
 * Compute an optimized set of driver routes for a set of deliveries. Does
 * NOT write anything to the database — the result is meant to be reviewed
 * (e.g. in a dispatcher preview UI) before calling applyRoutePlan.
 *
 * Two-pass: pass 1 is the plain solve. If anything was left unassigned and a
 * bike has spare shift time, pass 2 re-solves letting it take a second trip
 * (capacity doubled, shift reduced by the handoff reserve) — a bike's real
 * daily capacity is 20 stops per trip, up to 2 trips (40/day), not a flat 20.
 * handoffPlanner then gets the second trip's bags to the bike: a van + meeting
 * point if one fits, otherwise the bike rides back to the kitchen itself
 * (neither mechanism requires the other to exist); only truncates the bike
 * back to one trip if NEITHER fits its shift.
 *
 * @param {string[]} deliveryIds - Mongo ObjectIds of deliveries to route
 * @param {string[]} driverIds - Mongo ObjectIds of drivers to route them across
 * @param {object} [options]
 * @param {number|null} [options.fixedDepartureSeconds] - Pin every vehicle's
 *   kitchen departure to this exact wall-clock time (seconds from local
 *   midnight) instead of letting the solver float between
 *   KITCHEN_EARLIEST_DEPARTURE_TIME and KITCHEN_DEPARTURE_TIME. Dispatcher-set,
 *   one-time per plan — nothing is persisted.
 * @param {{driverId: string, hubReadySeconds: number, hubLocation?: {lat:number,lng:number}}[]} [options.hubVans] -
 *   Vans the dispatcher has dragged into "Hub" for this plan. Each entry hard-
 *   caps that van's OWN deliveries so it finishes them (incl. the modeled
 *   return-to-depot leg) by hubReadySeconds — a real wall-clock cutoff, not a
 *   preference — freeing the rest of its true shift for handoffPlanner's van-
 *   as-hub matching (which still sees the van's full shift for that purpose;
 *   only the solve's own-delivery budget is reduced). An optional hubLocation
 *   (a dragged 🚚 pin) forces every bike to meet that van at that exact point
 *   instead of near the bike's own route. One-time per plan.
 * @param {number|null} [options.bikeTripCapacity] - Simulation-only override
 *   of the real 20-stops-per-trip rule for every bike in this plan (both the
 *   solve's capacity dimension and handoffPlanner's trip-split point). Real
 *   dispatching should never pass this — it exists so a "what if bikes could
 *   carry more/fewer per trip" run can be previewed without touching any
 *   driver's actual profile.stopCapacity.
 * @param {number|null} [options.maxEarlyDepartureSeconds] - Simulation-only:
 *   when the departure is left floating (no fixedDepartureSeconds), caps how
 *   much earlier than KITCHEN_DEPARTURE_DEFAULT_SECONDS the solver may pull
 *   the start, replacing the real KITCHEN_EARLIEST_DEPARTURE_TIME floor for
 *   this plan only (e.g. 3*3600 means "never more than 3 hours early").
 *   Ignored when fixedDepartureSeconds is also set.
 */
export async function optimizeRoutes(deliveryIds, driverIds, options = {}) {
  const { fixedDepartureSeconds = null, hubVans = [], bikeTripCapacity = null, maxEarlyDepartureSeconds = null } = options;
  if (!Number.isFinite(DEPOT.lat) || !Number.isFinite(DEPOT.lng)) {
    throw new Error('DELIVERY_DEPOT_LAT/DELIVERY_DEPOT_LNG are not configured');
  }
  if (!Array.isArray(deliveryIds) || deliveryIds.length === 0) {
    throw new Error('At least one delivery is required');
  }
  if (!Array.isArray(driverIds) || driverIds.length === 0) {
    throw new Error('At least one driver is required');
  }
  if (fixedDepartureSeconds != null && (!Number.isFinite(fixedDepartureSeconds) || fixedDepartureSeconds < 0 || fixedDepartureSeconds >= 24 * 3600)) {
    throw new Error('fixedDepartureSeconds must be seconds from midnight (0-86399)');
  }
  if (maxEarlyDepartureSeconds != null && (!Number.isFinite(maxEarlyDepartureSeconds) || maxEarlyDepartureSeconds < 0)) {
    throw new Error('maxEarlyDepartureSeconds must be a non-negative number of seconds');
  }
  if (bikeTripCapacity != null && (!Number.isFinite(bikeTripCapacity) || bikeTripCapacity < 1 || bikeTripCapacity > 200)) {
    throw new Error('bikeTripCapacity must be a positive number of stops (1-200)');
  }

  const [deliveries, drivers] = await Promise.all([
    Delivery.find({ _id: { $in: deliveryIds } }),
    User.find({ _id: { $in: driverIds } }).select('profile email')
  ]);

  if (deliveries.length === 0) throw new Error('No matching deliveries found');
  if (drivers.length === 0) throw new Error('No matching drivers found');

  const { coordsByDeliveryId, unresolvedDeliveries } = await resolveCoordinatesForAll(deliveries);

  const routableDeliveries = deliveries.filter((d) => coordsByDeliveryId.has(String(d._id)));
  if (routableDeliveries.length === 0) {
    throw new Error('None of the selected deliveries have a resolvable address/location');
  }

  const points = [
    { lat: DEPOT.lat, lng: DEPOT.lng },
    ...routableDeliveries.map((d) => coordsByDeliveryId.get(String(d._id)))
  ];
  const stopIds = routableDeliveries.map((d) => String(d._id));

  const { durations: fullDurations } = await buildDistanceMatrix(points);

  const reachableIndexes = [];
  routableDeliveries.forEach((d, i) => {
    const matrixIndex = i + 1;
    const reachableFromDepot = fullDurations[0][matrixIndex] < UNREACHABLE_PENALTY;
    const reachableToDepot = fullDurations[matrixIndex][0] < UNREACHABLE_PENALTY;
    if (reachableFromDepot && reachableToDepot) {
      reachableIndexes.push(i);
    } else {
      unresolvedDeliveries.push({ id: String(d._id), customerName: d.customerName });
    }
  });

  const solvableDeliveries = reachableIndexes.map((i) => routableDeliveries[i]);
  if (solvableDeliveries.length === 0) {
    throw new Error('None of the selected deliveries are reachable by road from the depot.');
  }
  const solvableStopIds = reachableIndexes.map((i) => stopIds[i]);
  const keepIndexes = [0, ...reachableIndexes.map((i) => i + 1)];
  const durations = keepIndexes.map((row) => keepIndexes.map((col) => fullDurations[row][col]));

  const deliveryById = new Map(solvableDeliveries.map((d) => [String(d._id), d]));
  const subIndexByStopId = new Map(solvableStopIds.map((id, i) => [id, i + 1]));

  const baseCapacities = drivers.map((d) => (
    bikeTripCapacity != null && d.profile?.vehicleType === 'bike' ? bikeTripCapacity : driverStopCapacity(d)
  ));
  const shiftSeconds = drivers.map(driverShiftSeconds);

  const hubReadyByDriverId = new Map(
    (hubVans || [])
      .filter((h) => h && h.driverId != null && Number.isFinite(Number(h.hubReadySeconds)))
      .map((h) => [String(h.driverId), Number(h.hubReadySeconds)])
  );
  const vehicleHubReadySeconds = drivers.map((d) => hubReadyByDriverId.get(String(d._id)) ?? null);
  const hasHubVans = vehicleHubReadySeconds.some((v) => v != null);
  const hubLocationByDriverId = {};
  (hubVans || []).forEach((h) => {
    const lat = Number(h?.hubLocation?.lat);
    const lng = Number(h?.hubLocation?.lng);
    if (h?.driverId != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      hubLocationByDriverId[String(h.driverId)] = { lat, lng };
    }
  });
  const vehicleServiceSeconds = drivers.map((d) => serviceSecondsForVehicleType(d.profile?.vehicleType));

  const softDeadlines = [null, ...solvableDeliveries.map(optimizationSoftDeadline)];
  const hasAnyDeadline = softDeadlines.some((v) => v !== null);
  const sendTimeWindow = hasAnyDeadline || fixedDepartureSeconds != null || maxEarlyDepartureSeconds != null || hasHubVans;
  const earliestDepartureSeconds = maxEarlyDepartureSeconds != null
    ? Math.max(0, KITCHEN_DEPARTURE_DEFAULT_SECONDS - maxEarlyDepartureSeconds)
    : KITCHEN_DEPARTURE_EARLIEST_SECONDS;

  const solveWith = (capacities, maxDurations) => runSolver({
    depot_index: 0,
    num_vehicles: drivers.length,
    duration_matrix: durations,
    stop_ids: solvableStopIds,
    vehicle_service_seconds: vehicleServiceSeconds,
    vehicle_capacities: capacities,
    vehicle_max_route_durations: maxDurations,
    ...(sendTimeWindow ? {
      soft_deadlines: softDeadlines,
      start_window_seconds: fixedDepartureSeconds != null
        ? [fixedDepartureSeconds, fixedDepartureSeconds]
        : [
          Math.min(earliestDepartureSeconds, KITCHEN_DEPARTURE_DEFAULT_SECONDS),
          Math.max(earliestDepartureSeconds, KITCHEN_DEPARTURE_DEFAULT_SECONDS)
        ],
      ...(hasHubVans ? { vehicle_hub_ready_seconds: vehicleHubReadySeconds } : {})
    } : {})
  });

  const buildRoutes = (solverResult, capacities, maxDurations) => drivers.map((driver, vehicleIndex) => {
    const orderedDeliveryIds = solverResult.routes[String(vehicleIndex)] || [];
    const arrivals = solverResult.arrivals || {};
    return {
      driverId: String(driver._id),
      driverName: driverDisplayName(driver),
      vehicleType: driver.profile?.vehicleType || null,
      capacity: capacities[vehicleIndex],
      maxDurationSeconds: maxDurations[vehicleIndex],
      hubReadySeconds: vehicleHubReadySeconds[vehicleIndex] ?? null,
      estimatedDurationSeconds: solverResult.route_durations?.[String(vehicleIndex)] ?? null,
      latenessSeconds: solverResult.route_lateness_seconds?.[String(vehicleIndex)] ?? 0,
      stops: orderedDeliveryIds.map((deliveryId, index) => {
        const delivery = deliveryById.get(deliveryId);
        const arrival = arrivals[deliveryId];
        const deadline = softDeadlines[subIndexByStopId.get(deliveryId)];
        return {
          deliveryId,
          routeOrder: index,
          customerName: delivery?.customerName,
          address: delivery?.address,
          scheduledTime: delivery?.scheduledTime ?? null,
          ...(delivery?.type === 'Collection' ? { expectedUpdatedAt: delivery.updatedAt } : {}),
          etaSeconds: arrival ?? null,
          lateSeconds: (arrival != null && deadline != null) ? Math.max(0, arrival - deadline) : 0
        };
      })
    };
  });

  const toUnassignedEntries = (ids) => ids.map((deliveryId) => {
    const delivery = deliveryById.get(deliveryId);
    return { id: deliveryId, customerName: delivery?.customerName };
  });

  const pass1 = await solveWith(baseCapacities, shiftSeconds);
  let routes = buildRoutes(pass1, baseCapacities, shiftSeconds);
  let unassignedIds = pass1.unassigned || [];
  let totalDurationSeconds = pass1.total_duration_seconds;
  let handoffs = [];
  let kitchenReturns = [];
  let handoffDiagnostics = [];
  let passes = 1;

  const secondTripBikes = drivers
    .map((d, i) => ({ d, i }))
    .filter(({ d, i }) => d.profile?.vehicleType === 'bike'
      && routes[i].stops.length > 0
      && (shiftSeconds[i] - (routes[i].estimatedDurationSeconds ?? 0)) >= MIN_SPARE_FOR_SECOND_TRIP_SECONDS);

  if (unassignedIds.length > 0 && secondTripBikes.length > 0) {
    const capacities2 = [...baseCapacities];
    const maxDurations2 = [...shiftSeconds];
    for (const { i } of secondTripBikes) {
      capacities2[i] = baseCapacities[i] * 2;
      maxDurations2[i] = shiftSeconds[i] - HANDOFF_RESERVE_SECONDS;
    }

    const pass2 = await solveWith(capacities2, maxDurations2);
    const routes2 = buildRoutes(pass2, capacities2, maxDurations2);

    const serviceTimesByLocation = new Array(durations.length).fill(0);
    routes2.forEach((route, vehicleIndex) => {
      const seconds = vehicleServiceSeconds[vehicleIndex];
      route.stops.forEach((stop) => {
        serviceTimesByLocation[subIndexByStopId.get(stop.deliveryId)] = seconds;
      });
    });

    const planned = await findHandoffs({
      routes: routes2,
      durations,
      serviceTimes: serviceTimesByLocation,
      indexOf: (stopId) => subIndexByStopId.get(stopId),
      pointOf: (stopId) => coordsByDeliveryId.get(stopId),
      depot: { lat: DEPOT.lat, lng: DEPOT.lng },
      drivers,
      fetchTable: buildDistanceMatrix,
      fetchPois: findMeetingPois,
      hubModeStartSeconds: Math.max(0, HUB_MODE_START_WALLCLOCK_SECONDS - KITCHEN_DEPARTURE_DEFAULT_SECONDS),
      hubModeShiftGraceSeconds: HUB_MODE_SHIFT_GRACE_SECONDS,
      ...(bikeTripCapacity != null ? { tripCapacity: bikeTripCapacity } : {}),
      ...(Object.keys(hubLocationByDriverId).length > 0 ? { hubLocationByDriverId } : {})
    });

    routes = planned.adjustedRoutes.map((r, i) => ({
      ...r,
      maxDurationSeconds: shiftSeconds[i]
    }));
    unassignedIds = [...(pass2.unassigned || []), ...planned.unassignedFromTruncation];
    totalDurationSeconds = routes.reduce((sum, r) => sum + (r.estimatedDurationSeconds || 0), 0);
    handoffs = planned.handoffs;
    kitchenReturns = planned.kitchenReturns;
    handoffDiagnostics = planned.diagnostics;
    passes = 2;
  }

  const totalLatenessSeconds = routes.reduce((sum, r) => sum + (r.latenessSeconds || 0), 0);
  const lateStops = routes.reduce((n, r) => n + r.stops.filter((s) => (s.lateSeconds || 0) > 0).length, 0);
  const totalStops = routes.reduce((n, r) => n + r.stops.length, 0);

  return {
    routes,
    unresolvedDeliveries,
    unassignedDeliveries: toUnassignedEntries(unassignedIds),
    handoffs,
    kitchenReturns,
    handoffDiagnostics,
    passes,
    totalDurationSeconds,
    scheduleAware: hasAnyDeadline,
    totalLatenessSeconds,
    lateStops,
    onTimeStops: totalStops - lateStops,
    depot: DEPOT
  };
}

/**
 * Persist a (possibly dispatcher-edited) route plan onto the underlying
 * Delivery documents — sets driver, routeOrder and routeOptimizedAt — and,
 * when the plan includes van↔bike handoffs, records those too: supersedes
 * any still-"planned" handoff for the same drivers on that day, creates the
 * new Handoff docs, and links each bike's second-trip deliveries to theirs.
 *
 * @param {{driverId: string, stops: {deliveryId: string, routeOrder: number}[]}[]} routes
 * @param {Array} [handoffs] as returned by optimizeRoutes
 * @param {{createdBy?: string}} [meta]
 */
export async function applyRoutePlan(routes, handoffs = [], kitchenReturns = [], { createdBy, actor = createdBy, key, onChanged } = {}) {
  const operationId = deliveryOperationId(actor, 'optimizer', key);
  const stops = new Map();
  for (const route of routes) {
    for (const stop of route.stops) {
      const id = deliveryRelationId(stop.deliveryId);
      if (stops.has(id)) throw deliveryHistoryError(400, 'A delivery appears more than once in this route plan');
      stops.set(id, { ...stop, driverId: route.driverId });
    }
  }

  const optimizedAt = new Date();
  let changes = [];

  const result = await withAssignmentReceipt(operationId, key ? { routes, handoffs, kitchenReturns } : null, async (session, enqueue) => {
    if (!stops.size) return { modifiedCount: 0, handoffsCreated: 0 };
    const vanHandoffs = Array.isArray(handoffs) ? handoffs : [];
    const kitchenReturnList = Array.isArray(kitchenReturns) ? kitchenReturns : [];
    const plannedHandoffs = [...vanHandoffs, ...kitchenReturnList];
    const ids = [...new Set([...stops.keys(), ...plannedHandoffs.flatMap(h => (h.deliveryIds || []).map(deliveryRelationId))])];
    const deliveries = await Delivery.find({ _id: { $in: ids } })
      .select('type status driver scheduledTime updatedAt collectionArchive routeOrder handoff timeline.operationId +routePlanNoOpIds').sort({ _id: 1 }).session(session).lean();
    if (deliveries.length !== ids.length) throw deliveryHistoryError(409, 'A delivery in this route plan no longer exists');
    if (deliveries.some(delivery => delivery.routePlanNoOpIds?.includes(operationId)
      || delivery.timeline?.some(entry => entry.operationId === operationId))) {
      throw deliveryHistoryError(409, 'This older route save has no complete operation receipt. Refresh before choosing a new action.');
    }
    const driverIds = [...new Set([
      ...deliveries.map(delivery => deliveryRelationId(delivery.driver)).filter(Boolean),
      ...routes.map(route => route.driverId),
    ])];
    const drivers = await User.find({ _id: { $in: driverIds } }).select('role isActive profile.firstName profile.lastName email').session(session).lean();
    const driverById = new Map(drivers.map(driver => [deliveryRelationId(driver), driver]));

    const collectionGuards = new Map();
    for (const delivery of deliveries) {
      const id = String(delivery._id), stop = stops.get(id);
      if (stop?.expectedUpdatedAt !== undefined && delivery.type !== 'Collection') throw refundError('A collection from this preview is no longer available. Generate a fresh plan.', 409);
      if (delivery.type !== 'Collection') continue;
      if (!stop) throw refundError('Each collection must appear exactly once in the assigned route plan.', 409);
      collectionGuards.set(id, collectionRouteAssignmentOperation(delivery, stop, driverById.get(deliveryRelationId(stop.driverId)), actor, optimizedAt).updateOne);
    }

    const handoffByDelivery = new Map();
    let handoffsCreated = 0;
    if (plannedHandoffs.length) {
      const handoffDeliveryIds = new Set(plannedHandoffs.flatMap(h => (h.deliveryIds || []).map(String)));
      const sample = deliveries.find(delivery => handoffDeliveryIds.has(String(delivery._id)));
      const date = businessDateOf(sample?.scheduledTime || optimizedAt);
      const handoffDriverIds = [...new Set([
        ...vanHandoffs.flatMap(h => [h.bikeDriverId, h.vanDriverId]),
        ...kitchenReturnList.map(h => h.bikeDriverId),
      ])];
      await Handoff.updateMany(
        { date, status: 'planned', $or: [{ bike: { $in: handoffDriverIds } }, { van: { $in: handoffDriverIds } }] },
        { $set: { status: 'cancelled' } },
        { session },
      );
      const docs = await Handoff.insertMany([
        ...vanHandoffs.map(h => ({
          type: 'van_handoff', van: h.vanDriverId, bike: h.bikeDriverId, date,
          meetingPoint: h.meetingPoint, plannedVanArrivalSeconds: h.plannedVanArrivalSeconds,
          plannedBikeArrivalSeconds: h.plannedBikeArrivalSeconds, expectedWaitSeconds: h.expectedWaitSeconds,
          vanAfterRouteOrder: h.vanAfterRouteOrder, bikeAfterRouteOrder: h.bikeAfterRouteOrder,
          deliveryIds: h.deliveryIds, status: 'planned', createdBy: createdBy || undefined,
        })),
        ...kitchenReturnList.map(h => ({
          type: 'kitchen_return', bike: h.bikeDriverId, date,
          meetingPoint: { ...DEPOT, name: DEPOT.label, poiType: 'kitchen' },
          plannedBikeDepartSeconds: h.plannedDepartSeconds, detourSeconds: h.detourSeconds,
          vanReason: h.vanReason, bikeAfterRouteOrder: h.afterRouteOrder,
          deliveryIds: h.deliveryIds, status: 'planned', createdBy: createdBy || undefined,
        })),
      ], { session });
      handoffsCreated = docs.length;
      for (const doc of docs) {
        for (const deliveryId of doc.deliveryIds) handoffByDelivery.set(String(deliveryId), doc._id);
      }
    }

    const writes = [];
    changes = [];
    for (const delivery of deliveries) {
      const id = String(delivery._id);
      const stop = stops.get(id);
      const handoff = handoffByDelivery.get(id) || null;
      const update = { $set: { handoff } };
      const collectionGuard = collectionGuards.get(id);
      const collectionStatusChanged = collectionGuard?.update.$set.status && collectionGuard.update.$set.status !== delivery.status;
      if (collectionStatusChanged) update.$set.status = collectionGuard.update.$set.status;
      const meta = { at: optimizedAt, actor, operationId };
      let event;
      if (stop) {
        update.$set = { ...update.$set, driver: stop.driverId, routeOrder: stop.routeOrder, routeOptimizedAt: optimizedAt };
        const previous = driverById.get(deliveryRelationId(delivery.driver)) || delivery.driver;
        const next = driverById.get(deliveryRelationId(stop.driverId)) || stop.driverId;
        event = assignmentHistoryEvent(previous, next, meta);
      }
      const changedOrder = stop && (delivery.routeOrder ?? null) !== Number(stop.routeOrder);
      const changedHandoff = deliveryRelationId(delivery.handoff) !== deliveryRelationId(handoff);
      if (!event && (changedOrder || changedHandoff || collectionStatusChanged)) {
        event = deliveryHistoryEvent('route_optimized', {
          ...meta,
          oldValues: { routeOrder: delivery.routeOrder ?? null, handoff: deliveryRelationId(delivery.handoff) },
          newValues: { routeOrder: stop ? Number(stop.routeOrder) : delivery.routeOrder ?? null, handoff: deliveryRelationId(handoff) },
        });
      }
      if (!event) continue;
      if (collectionStatusChanged) {
        event.oldValues = { ...event.oldValues, status: delivery.status };
        event.newValues = { ...event.newValues, status: update.$set.status };
      }
      if (collectionGuard) update.$addToSet = { 'collectionRequest.assignedServiceDates': businessDateOf(delivery.scheduledTime) };
      changes.push({ record: { _id: delivery._id, driver: stop?.driverId || delivery.driver, updatedAt: optimizedAt }, previous: delivery.driver });
      update.$push = { timeline: event };
      writes.push({ updateOne: { filter: collectionGuard?.filter || { _id: delivery._id }, update } });
    }

    const saved = writes.length ? await Delivery.bulkWrite(writes, { session }) : { modifiedCount: 0, matchedCount: 0 };
    if (collectionGuards.size && saved.matchedCount !== writes.length) throw refundError('A collection or route stop changed during assignment. Refresh before retrying.', 409);
    const { modifiedCount } = saved;
    if (writes.length) {
      await recordDeliveryHistoryReporting(session, enqueue, writes.map(write => write.updateOne.filter._id));
    }
    return { modifiedCount, handoffsCreated };
  }, ({ modifiedCount, handoffsCreated }) => ({ modifiedCount, handoffsCreated }));

  if (!result.replayed && (result.modifiedCount || result.handoffsCreated)) {
    changes.forEach(({ record, previous }) => onChanged?.(record, previous));
    const pushJobs = routes
      .filter(({ stops }) => Array.isArray(stops) && stops.length > 0)
      .map(({ driverId, stops }) => sendRouteAssignedPushToDriver({ driverId, stopCount: stops.length }));
    Promise.allSettled(pushJobs).catch(() => {});
  }
  return result;
}

import { fleetError, fleetRoster, fleetUnavailable, legacyFleetConflict, operatorAllowed, readFleetCommand } from './fleetDispatch.js';
import { dispatchFleet } from './fleetDispatchStore.js';
import { reportingCaptureEnabled } from './reportingOutbox.js';

export function fleetRequestContext(req) {
  const actorId = String(req.user._id);
  if (!operatorAllowed(req.user, process.env)) throw fleetError(404, 'Vehicle assignments are unavailable for this account.');
  if (req.headers['sec-fetch-site'] === 'cross-site') throw fleetError(403, 'Vehicle assignments require a same-site request.');
  if (req.get('x-matter-fleet-actor') !== actorId) {
    throw fleetError(403, 'The Dispatch account changed. Reload to continue with the current account.');
  }
  const secret = process.env.MATTER_FLEET_LINK_SECRET;
  if (!reportingCaptureEnabled() || !/^[\x21-\x7e]{32,256}$/.test(secret ?? '')) throw fleetUnavailable();
  return { actorId, secret, roster: fleetRoster() };
}

// The URL and ordinary assignment field constrain the signed Dispatch command.
// A retry carries the exact reviewed command, even after custody has changed.
export async function saveReviewedFleetEdit(req, { sourceVehicleId, alias, driverId }) {
  const context = fleetRequestContext(req);
  const { roster } = context;
  const scopeVehicleId = sourceVehicleId ?? [...roster.assets].find(([, asset]) => asset.trackerAlias === alias)?.[0];
  if (!roster.assets.has(scopeVehicleId)) throw legacyFleetConflict();

  const input = req.body.fleetAssignment;
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 3) {
    throw fleetError(422, 'Supply the reviewed pairing and its operation ID.');
  }
  const { command: rawCommand, operationId, reviewProof } = input;
  const command = readFleetCommand(rawCommand);
  const [pair] = command.pairs;
  if (!roster.driverIds.has(pair.driverId)
      || (driverId ? command.kind !== 'assign' || pair.driverId !== driverId || pair.sourceVehicleId !== scopeVehicleId
        : command.kind !== 'end')) {
    throw fleetError(422, 'The reviewed pairing does not match this assignment.');
  }

  try {
    return await dispatchFleet({ phase: 'commit', command, operationId, reviewProof }, { ...context, scopeVehicleId });
  } catch (error) {
    if (error.status) throw error;
    throw fleetError(503, 'Vehicle save could not be confirmed. Retry this same request.');
  }
}

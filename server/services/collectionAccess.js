import { effectivePermissions } from '../models/User.js';

export const collectionDispatchRoles = ['super_admin', 'admin', 'manager', 'dispatcher'];
const noStaffDesk = ['driver', 'kitchen', 'yellowblock_user', 'store_keeper'];

// Who may use Bag collections, and how much of it.
// 'dispatch': the whole page (assign, reschedule, refunds, archive).
// 'cs': Customer Service books pickups and follows them; it never assigns drivers or changes records.
export function collectionAccess(user) {
  if (!user || user.isActive === false) return null;
  const permissions = effectivePermissions(user);
  if (collectionDispatchRoles.includes(user.role) && permissions.deliveries) return 'dispatch';
  if (!noStaffDesk.includes(user.role) && permissions.customer_service) return 'cs';
  return null;
}

const csRoutes = [
  ['GET', /^\/$/], ['GET', /^\/summary$/], ['GET', /^\/calendar$/], ['GET', /^\/people$/],
  ['GET', /^\/[a-f\d]{24}\/detail$/i], ['POST', /^\/$/],
];

export function collectionRouteAllowed(access, method, path) {
  if (access === 'dispatch') return true;
  if (access !== 'cs') return false;
  return csRoutes.some(([verb, pattern]) => verb === method && pattern.test(path));
}

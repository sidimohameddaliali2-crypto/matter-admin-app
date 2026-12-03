import { effectivePermissions } from '../models/User.js';
import { refundError } from './collectionRefund.js';
import { openCollectionStatuses } from './collectionOperations.js';
const relation = value => String(value?._id || value || '');
export function guardCollectionEdit(record, fields, actor) {
  if (record.type !== 'Collection') return;
  if (!effectivePermissions(actor).deliveries) throw refundError('Collection access denied.', 403);
  const dateChanged = fields.scheduledTime !== undefined && new Date(fields.scheduledTime).getTime() !== new Date(record.scheduledTime).getTime();
  const driverChanged = fields.driver !== undefined && relation(fields.driver) !== relation(record.driver);
  const statusChanged = fields.status !== undefined && fields.status !== record.status;
  if (dateChanged || driverChanged || statusChanged || (fields.type !== undefined && fields.type !== 'Collection') || (fields.customerId !== undefined && fields.customerId !== record.customerId) || Object.keys(fields).some(key => key === 'collectionDetails' || key.startsWith('collectionDetails.') || key.startsWith('$'))) throw refundError('Use Collection to reschedule, assign a driver or record a result. Collection identity and evidence cannot be overwritten by delivery edits.', 409);
}
export function guardCollectionProgress(record, status, actor) {
  if (record.type !== 'Collection') return;
  if (!effectivePermissions(actor).deliveries) throw refundError('Collection access denied.', 403);
  if (record.collectionArchive?.archivedAt || !openCollectionStatuses.includes(record.status) || !['pending', 'assigned', 'on_route', 'picked_up', 'failed'].includes(status)) throw refundError('Use the collection result action. Closed or archived collections cannot be updated.', 409);
}

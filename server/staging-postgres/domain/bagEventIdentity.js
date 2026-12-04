import { createHash } from 'node:crypto';
import { normalizeBagId } from './bagInventoryAudit.js';
export function bagEventId(prefix, label) {
  const full = prefix + label;
  return full.length <= 200 ? full : prefix + createHash('sha256').update(label).digest('hex');
}
export function exceptionKey(bagId, command, user) {
  const label = normalizeBagId(bagId);
  const parts = [label, String(user._id), command.action, command.eventId,
    String(command.deliveryId || ''), String(command.driverId || '')];
  if (command.deliveryId && ['collect','deliver'].includes(command.action)
    && command.eventId === bagEventId(`delivery:${command.deliveryId}:${command.action}:`, label)) {
    const scan = command.acquisition === 'qr' && Date.parse(command.scannedAt);
    if (Number.isFinite(scan) && scan <= Date.now()) parts.push('qr', new Date(scan).toISOString());
    else if (command.acquisition === 'manual') parts.push('manual');
  }
  return 'movement:' + createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

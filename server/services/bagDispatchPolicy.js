const warehouseStates = new Set(['ready', 'received', 'cleaning', 'quarantined', 'legacy_unverified']);
export const isOutsideWarehouse = bag => ['customer', 'driver'].includes(bag.location);

export function dispatcherStockBlock(bag, physicalScan = false) {
  if (bag.isActive === false || bag.status === 'retired' || bag.lifecycleState === 'retired') {
    return 'Retired or inactive bags cannot re-enter circulation.';
  }
  if (physicalScan && isOutsideWarehouse(bag)) return '';
  if (bag.location !== 'warehouse') return 'Receive this bag at the warehouse before preparing a handover.';
  if (!warehouseStates.has(bag.lifecycleState || 'legacy_unverified') ||
      ['assigned', 'in_use'].includes(bag.status) || bag.assignedTo?.driver ||
      bag.assignedTo?.customer?.customerId || bag.currentDelivery ||
      bag.pendingHandover?.eventId || bag.pendingHandover?.driver) {
    return 'This bag already has an assignment or handover. Check its recorded custody.';
  }
  return '';
}

export function latestBagUseException(history = []) {
  const preparations = new Map();
  let latest = null;
  for (const event of history) {
    if (event.eventType === 'pack' && event.eventId) preparations.set(event.eventId, event);
    if (event.eventType !== 'accept' && !(event.eventType === 'deliver' && event.physicalScan === true)) continue;
    const prepared = preparations.get(event.before?.pendingHandover?.eventId);
    const previous = prepared?.before || event.before;
    if (!previous) continue;
    const custodyCorrected = prepared?.reassignment?.source === 'dispatcher_scan';
    const unready = custodyCorrected || previous.location === 'warehouse' && warehouseStates.has(previous.state) &&
      (previous.state !== 'ready' || previous.status !== 'available');
    if (!unready && previous.condition !== 'poor' && !previous.isFlagged) continue;
    latest = {
      action: event.eventType,
      usedAt: event.timestamp || event.occurredAt,
      usedBy: event.assignedBy?.name,
      preparedBy: prepared?.assignedBy?.name,
      previousState: previous.state,
      previousLocation: previous.location,
      custodyCorrected,
      condition: previous.condition,
      wasFlagged: !!previous.isFlagged
    };
  }
  return latest;
}

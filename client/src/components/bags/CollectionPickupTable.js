import React from 'react';
import { Link } from 'react-router-dom';
import { collectionIsOpen, dubaiDateKey } from '../../utils/collectionOperations';

const outcomes = {
  completed: 'Pickup recorded', partial: 'Partial return', no_bags: 'No bags available',
  review: 'Needs review', cancelled: 'Cancelled', in_progress: 'In progress',
  to_assign: 'Need a driver', unverified: 'Outcome unverified',
};
export function pickupOutcome(row, today = dubaiDateKey()) {
  const outcome = row.pickup?.outcome;
  const past = row.pickup?.serviceDate && row.pickup.serviceDate < today;
  if (past && outcome === 'in_progress') return 'Not collected';
  if (past && outcome === 'to_assign') return 'Missed, no driver';
  return outcomes[outcome] || 'Outcome unavailable';
}
export function canAssign(row, today = dubaiDateKey()) {
  return collectionIsOpen(row.status) && !row.collectionArchive?.archivedAt && row.updatedAt &&
    Boolean(row.scheduledTime) && dubaiDateKey(row.scheduledTime) >= today;
}
export function timestamp(value) {
  return value ? new Date(value).toLocaleString('en-GB', {
    timeZone: 'Asia/Dubai', dateStyle: 'medium', timeStyle: 'short',
  }) : 'Not recorded';
}
export function selectedBags(rows) {
  return rows.reduce((total, row) => {
    const quantity = row.pickup?.expectedQuantity;
    if (Number.isInteger(quantity)) total.known += quantity;
    else total.unknown++;
    return total;
  }, { known: 0, unknown: 0 });
}
export default function CollectionPickupTable({ rows, selected, onSelect, onDetails, onAssign, onSchedule, completed, disabled, canLoadDrivers }) {
  const today = dubaiDateKey();
  const eligible = rows.filter(row => canAssign(row, today));
  const all = eligible.length > 0 && eligible.every(row => selected.has(row._id));
  return <div className="collection-table-scroll" role="region" aria-label="Matching collection requests" tabIndex={0}>
    <table className="collection-table">
      <thead><tr>
        <th scope="col"><input type="checkbox" aria-label="Select eligible pickups on this page" disabled={disabled || !eligible.length} checked={all} onChange={() => onSelect(eligible, !all)} /></th>
        <th scope="col">Customer</th><th scope="col">Due · Dubai</th><th scope="col">Expected bags</th><th scope="col">Driver</th><th scope="col">Outcome</th>
        {completed && <><th scope="col">Recorded bags</th><th scope="col">Completed · Dubai</th><th scope="col">Evidence</th></>}
        <th scope="col">Actions</th>
      </tr></thead>
      <tbody>{rows.map(row => {
        const due = dubaiDateKey(row.scheduledTime);
        const pickup = row.pickup || {};
        const assigned = row.driver && [row.driver.profile?.firstName, row.driver.profile?.lastName].filter(Boolean).join(' ');
        return <tr key={row._id}>
          <td><input type="checkbox" aria-label={'Select ' + row.customerName} checked={selected.has(row._id)} disabled={disabled || (!canAssign(row, today) && !selected.has(row._id))} onChange={event => onSelect([row], event.target.checked)} /></td>
          <th scope="row"><button type="button" className="collection-name-link" onClick={() => onDetails(row)}>{row.customerName || 'Customer unavailable'}</button>
            <small>{pickup.user_id ? 'User ID ' + pickup.user_id : 'User ID unavailable'}</small>
            {row.possibleDuplicateId && <small>Possible duplicate request. <Link to={'/deliveries/' + row.possibleDuplicateId}>Review the other request</Link></small>}
          </th>
          <td>{due === today ? 'Due today' : due || 'Date unavailable'}<small>{due && due < today && collectionIsOpen(row.status) ? 'Overdue · ' : ''}Time not confirmed</small></td>
          <td>{pickup.expectedQuantity ?? 'Not confirmed'}</td>
          <td>{assigned || (row.driver ? 'Assigned driver' : 'Unassigned')}</td>
          <td><span className={'collection-outcome outcome-' + (pickup.outcome || 'unverified')}>{pickupOutcome(row)}</span>
            {row.collectionRequest?.followUpId && <small><Link to={'/deliveries/'+row.collectionRequest.followUpId}>Follow-up scheduled</Link></small>}
            {row.collectionRequest?.previousAttemptId && <small><Link to={'/deliveries/'+row.collectionRequest.previousAttemptId}>Original no-bag attempt</Link></small>}
          </td>
          {completed && <><td>{pickup.reportedQuantity ?? 'Not recorded'}<small>{Number.isInteger(pickup.validatedLabelCount) ? pickup.validatedLabelCount + ' validated labels' : 'Label count not recorded'}</small></td><td>{timestamp(pickup.occurredAt)}</td><td>{pickup.evidenceMethod || 'Not recorded'}</td></>}
          <td>{pickup.outcome === 'no_bags' && !row.collectionArchive?.archivedAt && !row.collectionRequest?.followUpId &&
            <button type="button" className="collection-secondary" disabled={disabled || !canLoadDrivers || !row.updatedAt} onClick={() => onSchedule(row)}>Schedule pickup</button>}
            {collectionIsOpen(row.status) && <button type="button" className="collection-secondary" disabled={disabled || !canAssign(row, today) || !canLoadDrivers} onClick={() => onAssign(row)}>{row.driver ? 'Change driver' : 'Assign driver'}</button>} <button type="button" className="collection-secondary" onClick={() => onDetails(row)}>Details</button></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

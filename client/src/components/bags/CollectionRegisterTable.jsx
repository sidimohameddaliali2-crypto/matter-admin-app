import React, {useEffect, useRef, useState} from 'react';
import {MoreHorizontal} from 'lucide-react';
import {Link} from 'react-router-dom';
import {canCancelPickup, canChangeDay, dubaiDateKey} from '../../utils/collectionOperations';
import {canAssign, pickupOutcome, timestamp} from './CollectionPickupTable';

function evidence(row) {
  const qr = row.pickup?.qrCount;
  if (qr > 0) return qr+' QR '+(qr===1?'ID':'IDs');
  const labels = row.pickup?.validatedLabelCount;
  if (labels > 0) return labels+(labels===1?' validated label':' validated labels');
  const photo = row.pickup?.photoUrl || row.collectionDetails?.collectedPhotoUrl;
  const note = row.pickup?.attemptNote || row.collectionDetails?.manualReport?.reason;
  if (photo) return note ? 'Photo + note' : 'Photo';
  if (row.pickup?.reportedQuantity != null && row.pickup?.reportedQuantity > 0) return 'Manual count';
  return note ? 'Note' : 'Not recorded';
}
function driverName(row) {
  return [row.driver?.profile?.firstName,row.driver?.profile?.lastName].filter(Boolean).join(' ') || (row.driver ? 'Assigned driver':'Unassigned');
}
export function addedByText(row) {
  if (!row.addedBy) return '';
  const at = row.addedBy.at ? new Date(row.addedBy.at).toLocaleString('en-GB',{timeZone:'Asia/Dubai',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : '';
  return 'Added by '+row.addedBy.name+(at ? ' · '+at : '');
}
const tones = {completed:'done', partial:'late', no_bags:'muted', review:'late', cancelled:'muted', in_progress:'assigned', to_assign:'attention', unverified:'muted'};
export function statusTone(row, today = dubaiDateKey()) {
  const outcome = row.pickup?.outcome;
  if (['in_progress','to_assign'].includes(outcome) && row.pickup?.serviceDate && row.pickup.serviceDate < today) return 'late';
  return tones[outcome] || 'muted';
}
function place(row) {
  return row.addressDetails?.label || (row.address || '').split(',').slice(0, 2).join(',').trim();
}
function bags(row) {
  const pickup = row.pickup || {};
  if (pickup.reportedQuantity != null) return pickup.reportedQuantity + ' reported by driver' + (pickup.expectedQuantity != null ? ' · ' + pickup.expectedQuantity + ' expected' : '');
  return pickup.expectedQuantity != null ? pickup.expectedQuantity + ' expected' : '';
}
export function RowActions({row,onDetails,onAssign,onReschedule,onCancel}) {
  const [open,setOpen] = useState(null);
  const box = useRef(null);
  const assign = onAssign && canAssign(row);
  const move = onReschedule && canChangeDay(row);
  const cancel = onCancel && canCancelPickup(row);
  useEffect(() => {
    if (!open) return undefined;
    const close = event => { if (event.type === 'keydown' ? event.key === 'Escape' : !box.current?.contains(event.target)) setOpen(null); };
    const drop = () => setOpen(null);
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    window.addEventListener('resize', drop); window.addEventListener('scroll', drop, true);
    box.current?.querySelector('[role=menuitem]')?.focus();
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); window.removeEventListener('resize', drop); window.removeEventListener('scroll', drop, true); };
  }, [open]);
  if (!assign && !move && !cancel) return <button className="dots" aria-label={'Details for '+row.customerName} title={'Details · '+timestamp(row.pickup?.occurredAt)} onClick={()=>onDetails(row)}><MoreHorizontal/></button>;
  const pick = action => () => { setOpen(null); action(row); };
  const toggle = event => {
    if (open) { setOpen(null); return; }
    const rect = event.currentTarget.getBoundingClientRect(), right = Math.max(8, window.innerWidth - rect.right);
    setOpen(rect.bottom + 200 > window.innerHeight ? { right, bottom: window.innerHeight - rect.top + 4 } : { right, top: rect.bottom + 4 });
  };
  return <span className="row-menu" ref={box}>
    <button className="dots" aria-haspopup="menu" aria-expanded={Boolean(open)} aria-label={'Change or cancel '+row.customerName} onClick={toggle}><MoreHorizontal/></button>
    {open && <span className="row-menu-list" role="menu" style={open}>
      {assign && <button type="button" role="menuitem" onClick={pick(onAssign)}>{row.driver ? 'Change driver' : 'Assign a driver'}</button>}
      {move && <button type="button" role="menuitem" onClick={pick(onReschedule)}>Change day</button>}
      {cancel && <button type="button" role="menuitem" className="danger" onClick={pick(onCancel)}>Cancel pickup</button>}
      <button type="button" role="menuitem" onClick={pick(onDetails)}>View details</button>
    </span>}
  </span>;
}
export default function CollectionRegisterTable({rows,view,onDetails,onAssign,onReschedule,onCancel}) {
  const completed = view==='completed';
  const history = view==='history' || view==='archived';
  const showBags = !history && rows.some(row => bags(row));
  const showEvidence = rows.some(row => evidence(row) !== 'Not recorded');
  return <div className="scroll" role="region" aria-label="Matching pickups" tabIndex={0}>
    <table className="pickup-register"><thead><tr>
      <th>Customer</th>
      {history ? <><th>Visit date · Dubai</th><th>Outcome</th><th>Driver</th><th>Follow-up</th></> :
        <><th>Driver</th><th>Status</th>{showBags && <th>Bags</th>}</>}
      {showEvidence && <th>Evidence</th>}<th className="added-col">Added by</th><th><span className="sr-only">Details</span></th>
    </tr></thead><tbody>{rows.map(row=>{
      const pickup=row.pickup || {};
      const occurred = pickup.occurredAt || row.collectionDetails?.attemptedAt ||
        (['completed','no_bags','partial'].includes(pickup.outcome) && row.completedAt);
      const visitDate = (occurred && dubaiDateKey(occurred)) || row.collectionDetails?.manualReport?.businessDate;
      const manual = !row.customerId || String(row.customerId).startsWith('MANUAL-');
      return <tr key={row._id}>
        <td><button className="name" onClick={()=>onDetails(row)}>{row.customerName || 'Customer unavailable'}</button>
          <small>{place(row) || (manual ? 'Address not recorded' : row.customerId)}</small>
          {row.possibleDuplicateId && <small>Possible duplicate request. <Link to={'/deliveries/'+row.possibleDuplicateId}>Review the other request</Link></small>}</td>
        {history ? <><td>{visitDate ? new Date(visitDate+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',year:'numeric'}) : 'Not recorded'}{!visitDate && pickup.serviceDate && <small>Scheduled {new Date(pickup.serviceDate+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short'})}</small>}</td><td>{pickupOutcome(row)}</td>
          <td>{driverName(row)}</td><td>{row.collectionRequest?.followUpId ? <Link to={'/deliveries/'+row.collectionRequest.followUpId}>Follow-up scheduled</Link> :
            row.collectionRequest?.previousAttemptId ? <Link to={'/deliveries/'+row.collectionRequest.previousAttemptId}>Original no-bag attempt</Link> :
            pickup.outcome==='no_bags'?'Awaiting scheduling':'—'}</td></> :
          <><td>{pickup.outcome==='to_assign' && onAssign && canAssign(row) ? <button type="button" className="row-assign" onClick={()=>onAssign(row)}>Assign</button> : row.driver ? driverName(row) : <span className="no-driver">No driver</span>}</td>
            <td><span className={'status-pill '+statusTone(row)}>{completed && pickup.occurredAt ? 'Collected '+new Date(pickup.occurredAt).toLocaleTimeString('en-GB',{timeZone:'Asia/Dubai',hour:'2-digit',minute:'2-digit'}) : pickupOutcome(row)}</span></td>
            {showBags && <td>{bags(row) || '—'}</td>}</>}
        {showEvidence && <td>{evidence(row) === 'Not recorded' ? '—' : evidence(row)}</td>}
        <td className="added-col">{row.addedBy ? <>{row.addedBy.name}{row.addedBy.at && <small>{new Date(row.addedBy.at).toLocaleString('en-GB',{timeZone:'Asia/Dubai',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</small>}</> : <small>Not recorded</small>}</td>
        <td>{history ? <button className="dots" aria-label={'Details for '+row.customerName} title={'Details · '+timestamp(pickup.occurredAt)} onClick={()=>onDetails(row)}><MoreHorizontal/></button>
          : <RowActions row={row} onDetails={onDetails} onAssign={onAssign} onReschedule={onReschedule} onCancel={onCancel}/>}</td>
      </tr>;
    })}</tbody></table>
  </div>;
}

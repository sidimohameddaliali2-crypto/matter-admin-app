import React from 'react';
import {MoreHorizontal} from 'lucide-react';
import {Link} from 'react-router-dom';
import {dubaiDateKey} from '../../utils/collectionOperations';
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
export default function CollectionRegisterTable({rows,view,onDetails,onAssign}) {
  const completed = view==='completed';
  const history = view==='history' || view==='archived';
  return <div className="scroll" role="region" aria-label="Matching collection requests" tabIndex={0}>
    <table className="pickup-register"><thead><tr>
      <th>Customer</th>
      {history ? <><th>Visit date · Dubai</th><th>Outcome</th><th>Driver</th><th>Follow-up</th></> :
        <><th>Expected bags</th><th>Bags recorded</th><th>Driver</th><th>{completed ? 'Collected at':'Pickup status'}</th></>}
      <th>Evidence</th><th aria-label="Row actions"><MoreHorizontal aria-hidden="true"/></th>
    </tr></thead><tbody>{rows.map(row=>{
      const pickup=row.pickup || {};
      const occurred = pickup.occurredAt || row.collectionDetails?.attemptedAt ||
        (['completed','no_bags','partial'].includes(pickup.outcome) && row.completedAt);
      const visitDate = (occurred && dubaiDateKey(occurred)) || row.collectionDetails?.manualReport?.businessDate;
      return <tr key={row._id}>
        <td><button className="name" onClick={()=>onDetails(row)}>{row.customerName || 'Customer unavailable'}</button>
          <small>{pickup.user_id ? 'user_id '+pickup.user_id : row.customerId ? 'Customer ID '+row.customerId : 'User ID unavailable'}</small>
          {row.addedBy && <small className="added-by">{addedByText(row)}</small>}
          {row.possibleDuplicateId && <small>Possible duplicate request. <Link to={'/deliveries/'+row.possibleDuplicateId}>Review the other request</Link></small>}</td>
        {history ? <><td>{visitDate || 'Not recorded'}{!visitDate && pickup.serviceDate && <small>Scheduled {pickup.serviceDate}</small>}</td><td>{pickupOutcome(row)}</td>
          <td>{driverName(row)}</td><td>{row.collectionRequest?.followUpId ? <Link to={'/deliveries/'+row.collectionRequest.followUpId}>Follow-up scheduled</Link> :
            row.collectionRequest?.previousAttemptId ? <Link to={'/deliveries/'+row.collectionRequest.previousAttemptId}>Original no-bag attempt</Link> :
            pickup.outcome==='no_bags'?'Awaiting scheduling':'—'}</td></> :
          <><td>{pickup.expectedQuantity ?? 'Not confirmed'}</td><td>{pickup.reportedQuantity == null ? 'Not recorded':<strong>{pickup.reportedQuantity}</strong>}</td>
            <td>{pickup.outcome==='to_assign' && onAssign && canAssign(row) ? <button type="button" className="row-assign" onClick={()=>onAssign(row)}>Assign</button> : driverName(row)}</td><td>{completed ?
              (pickup.occurredAt ? new Date(pickup.occurredAt).toLocaleTimeString('en-GB',{timeZone:'Asia/Dubai',hour:'2-digit',minute:'2-digit'}) : 'Not recorded')
              : pickupOutcome(row)}</td></>}
        <td>{evidence(row)}</td>
        <td><button className="dots" aria-label={'Details for '+row.customerName} title={'Details · '+timestamp(pickup.occurredAt)} onClick={()=>onDetails(row)}><MoreHorizontal/></button></td>
      </tr>;
    })}</tbody></table>
  </div>;
}

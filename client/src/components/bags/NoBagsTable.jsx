import React from 'react';
import NoBagPhoto from './NoBagPhoto';
import { addedByText } from './CollectionRegisterTable';

export default function NoBagsTable({rows, onSchedule, onDetails, disabled = false, canSchedule = true}) {
  return <div className="collection-table-scroll" role="region" aria-label="Unscheduled no-bag attempts" tabIndex={0}>
    <table className="collection-table">
      <thead><tr>
        <th scope="col">Customer</th><th scope="col">Attempted · Dubai</th>
        <th scope="col">Driver</th><th scope="col">Attempt note</th><th scope="col">Door photo</th><th scope="col">Actions</th>
      </tr></thead>
      <tbody>{rows.map(row=><tr key={row._id}>
        <th scope="row">
          <button type="button" className="collection-name-link" onClick={()=>onDetails(row)}>{row.customerName || 'Customer unavailable'}</button>
          <small>{row.userId ? 'User ID '+row.userId : 'User ID unavailable'}</small>
          {row.addedBy && <small className="added-by">{addedByText(row)}</small>}
        </th>
        <td>{row.attemptDate || 'Date unavailable'}</td><td>{row.driverName || 'Not recorded'}</td>
        <td>{row.note || 'No note available'}</td>
        <td><NoBagPhoto photoUrl={row.collectionDetails?.collectedPhotoUrl} visit={row}/></td>
        <td>{canSchedule ? <button type="button" className="collection-secondary" disabled={disabled || !row.attemptDate} onClick={()=>onSchedule(row)}>Schedule pickup</button> : 'No bags found · call the customer'}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

import React, {useState} from 'react';
import {X} from 'lucide-react';
import {Dialog, Photos} from '../deliveries/DeliveryDetailModal';
import {resolveDeliveryPhotoUrl} from '../deliveries/deliveryEvidenceFormatting';

export default function NoBagPhoto({photoUrl, visit}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState('');
  const url = photoUrl && /^(?:https:\/\/|\/uploads\/)/i.test(photoUrl) ? resolveDeliveryPhotoUrl(photoUrl) : null;
  if (!url) return <span className="collection-hint">No photo recorded</span>;
  const primary = visit.proof?.photoUrl || visit.proof?.images?.[0];
  const proof = primary && resolveDeliveryPhotoUrl(primary) === url ? visit.proof : undefined;
  const name = visit.customerName;
  const date = visit.attemptDate || visit.pickup?.attemptDate;
  const driver = visit.driverName || [visit.driver?.profile?.firstName, visit.driver?.profile?.lastName].filter(Boolean).join(' ');
  const note = visit.note || visit.pickup?.attemptNote || visit.collectionDetails?.manualReport?.reason;
  return <>
    <button type="button" className="no-bag-photo-trigger" aria-label={'View door photo for '+name}
      onClick={() => { setFailed(''); setOpen(true); }}>
      {failed !== url && <img src={url} alt="" loading="lazy" onError={() => setFailed(url)}/>}
      View photo
    </button>
    {open && <Dialog className="delivery-detail" name={'Door photo for '+name} onClose={()=>setOpen(false)}>
      <div className="delivery-scroll">
        <header className="delivery-header">
          <div><h2>{name}</h2><p>{visit.customerId || visit.userId}</p><p className="delivery-context">Bag collection</p></div>
          <div className="delivery-header-actions"><button type="button" aria-label="Close visit details" className="delivery-x" data-dialog-close onClick={()=>setOpen(false)}><X size={27}/></button></div>
        </header>
        <section className="delivery-timing" aria-label="Pickup attempt">
          <div><h3>Visit date · Dubai</h3><strong>{date ? new Date(date+'T12:00:00+04:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Dubai'}) : 'Unknown'}</strong></div>
          <div><h3>Driver</h3><strong>{driver || 'Unknown'}</strong></div>
          <div><h3>Outcome</h3><strong className="delivery-late">No bags</strong></div>
        </section>
        <div className="delivery-columns">
          <section className="delivery-main-facts">
            <div className="delivery-section-heading"><h3>Visit details</h3></div>
            <dl className="delivery-fields"><dt>Address</dt><dd>{visit.address || 'Not recorded'}</dd>
              <dt>Attempt note</dt><dd>{note || 'No note recorded'}</dd></dl>
          </section>
          <Photos proof={proof} primaryProofUrl={proof ? url : null} showSource title="Door photo" photoAlt={'door photo for '+name} urls={[url]}/>
        </div>
      </div>
    </Dialog>}
  </>;
}

import { acquisitionForProof } from './arrivalSourceEvidence.js';
import Bag from '../models/Bag.js';
import {moveBag} from './bagMovementStore.js';
import {normalizeBagId} from './bagInventoryAudit.js';
import {findRegisteredBag} from './bagRecordLookup.js';

// Physical movements own the normalized stock references. Photo-only updates
// can replace the photographed evidence without erasing earlier bag receipts.
const custodyFields = ['bagId', 'bagIds', 'bagScanCodes', 'returnedBags', 'scannedBags', 'bagAcquisitions'];
export function submittedProofFields(proof) {
  const fields = Object.fromEntries(Object.entries(proof || {}).filter(([field]) => field !== 'receivedAt' && !custodyFields.includes(field)));
  if (fields.photoUrl && !fields.images?.length) fields.images = [fields.photoUrl];
  if (!fields.photoUrl && fields.images?.length) fields.photoUrl = fields.images[0];
  return fields;
}

export function savedCustodyFields(proof) {
  return Object.fromEntries(custodyFields.filter(field => proof?.[field] != null).map(field => [field, proof[field]]));
}

export async function recordDeliveryBagMovements(delivery,payload,user,transaction) {
  if(!['delivered','completed','collected'].includes(payload.status))return;
  const proof=payload.proof?.toObject?.()||payload.proof||{};
  const collection=delivery.type==='Collection'||delivery.taskType==='Bag Collection'||proof.type==='bag_collection';
  const codes=items=>[...new Set(items.flat().filter(v=>typeof v==='string'&&v.trim()).map(normalizeBagId))];
  const outgoingCodes=collection?[]:codes([payload.bagIds||[],proof.bagIds||[],payload.bagId||proof.bagId||[]]);
  const incomingCodes=codes([proof.returnedBags||[],collection?(proof.scannedBags||payload.bagIds||proof.bagIds||[]):[]]);
  const scanned=proof.qrSkipped===true?[]:codes([proof.bagId||[],proof.bagIds||[],payload.bagIds||[]]);
  const registered=new Map();const scanCodes=new Map();
  for(const code of [...new Set([...outgoingCodes,...incomingCodes])]){
    const bag=await findRegisteredBag(Bag.collection,code,transaction?.session);
    const newDeliveryScan=!collection&&user.role==='driver'&&outgoingCodes.includes(code)&&scanned.includes(code);
    if(!bag&&!newDeliveryScan)throw Object.assign(new Error(`Bag ${code} is not registered. Check the full printed label, including leading zeros.`),{statusCode:404,bagId:code});
    const stockId=bag?normalizeBagId(bag.bagId):code;
    registered.set(code,stockId);
    scanCodes.set(stockId,code);
  }
  const outgoing=[...new Set(outgoingCodes.map(code=>registered.get(code)))];
  const incoming=[...new Set(incomingCodes.map(code=>registered.get(code)))];
  const scannedStock=new Set(scanned.map(code=>registered.get(code)).filter(Boolean));
  if(outgoing.some(code=>incoming.includes(code)))throw Object.assign(new Error('A bag cannot be delivered and collected in the same stop. Check both lists.'),{statusCode:400});
  for(const [action,list] of [['deliver',outgoing],['collect',incoming]])for(const bagId of list){
    await moveBag(bagId,{action,eventId:`delivery:${delivery._id}:${action}:${bagId}`,physicalScan:scannedStock.has(bagId),
      ...(!collection && scannedStock.has(bagId) ? acquisitionForProof(proof,scanCodes.get(bagId),delivery._id) : {}),
      scanCode:scanCodes.get(bagId),occurredAt:proof.timestamp||payload.capturedAt,note:`${action} at delivery ${delivery._id}`,deliveryId:String(delivery._id),customerId:delivery.customerId},user,transaction);
  }
  if (!outgoing.length && !incoming.length) return;
  if (outgoing.length && (delivery.bagAssignment?.bagId !== outgoing[0] || !['delivered', 'returned'].includes(delivery.bagAssignment.status))) {
    delivery.bagAssignment = {bagId:outgoing[0], assignedAt:new Date(), assignedBy:user._id, status:'delivered'};
  }
  delivery.proof ??= {};
  const saved = delivery.proof;
  const appendCodes = (previous, next) => [...new Set([...(previous || []), ...next])];
  saved.bagId = outgoing[0] || saved.bagId;
  saved.bagIds = appendCodes(saved.bagIds, outgoing);
  saved.bagScanCodes = appendCodes(saved.bagScanCodes, scanned);
  saved.returnedBags = appendCodes(saved.returnedBags, incoming);
  if (collection) saved.scannedBags = appendCodes(saved.scannedBags, incoming);
  for (const acquisition of Array.isArray(proof.bagAcquisitions) ? proof.bagAcquisitions : []) {
    if (!acquisition || typeof acquisition !== 'object') continue;
    const existing = saved.bagAcquisitions || [];
    if (!existing.some(item => item.orderId === acquisition.orderId && item.bagId === acquisition.bagId
      && item.method === acquisition.method && (item.scannedAt == null && acquisition.scannedAt == null
        || +new Date(item.scannedAt) === +new Date(acquisition.scannedAt)))) {
      saved.bagAcquisitions = [...existing, acquisition];
    }
  }
}

export async function legacyBagReturn(identifier,payload,user){
  const bag=await findRegisteredBag(Bag.collection,identifier);
  if(!bag)throw Object.assign(new Error(`Bag ${normalizeBagId(identifier)} is not registered. Check the full printed label, including leading zeros.`),{statusCode:404});
  const action=user.role==='driver'?'collect':'receive';
  const cycle=String(payload.deliveryId||bag.currentDelivery||bag.returnedAt?.toISOString()||'opening');
  return moveBag(bag.bagId,{action,eventId:payload.eventId||`legacy:${cycle}:${action}:${bag.bagId}`,note:payload.notes||payload.reason||`Physical ${action} recorded`,deliveryId:payload.deliveryId,customerId:payload.customerId},user);
}

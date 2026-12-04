import { acquisitionForProof } from './arrivalSourceEvidence.js';
import Bag from '../models/Bag.js';
import Delivery from '../models/Delivery.js';
import mongoose from 'mongoose';
import { effectivePermissions } from '../models/User.js';
import { findBagMovementReview, isReviewableBagFailure, recordBagMovementReview } from './bagMovementReview.js';
import {moveBag} from './bagMovementStore.js';
import {normalizeBagId} from './bagInventoryAudit.js';
import {findRegisteredBag} from './bagRecordLookup.js';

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

function reviewOperationId(payload) {
  const value = payload.operationId || payload.eventId || 'legacy';
  if (typeof value !== 'string' || !value.trim() || value.length > 200) {
    throw Object.assign(new Error('Provide a valid bag action ID.'), { statusCode: 400 });
  }
  return value;
}

export async function recordDeliveryBagMovements(delivery, payload, user, transaction) {
  if (!['delivered', 'completed', 'collected'].includes(payload.status)) return [];
  const proof = payload.proof?.toObject?.() || payload.proof || {};
  const reviewId = reviewOperationId(payload);
  const collection = delivery.type === 'Collection' || delivery.taskType === 'Bag Collection' || proof.type === 'bag_collection';
  const codes = items => [...new Set(items.flat().filter(v => typeof v === 'string' && v.trim()).map(normalizeBagId))];
  const outgoingCodes = collection ? [] : codes([payload.bagIds || [], proof.bagIds || [], payload.bagId || proof.bagId || []]);
  const incomingCodes = codes([proof.returnedBags || [], collection ? (proof.scannedBags || payload.bagIds || proof.bagIds || []) : []]);
  const scanned = proof.qrSkipped === true ? [] : codes([proof.bagId || [], proof.bagIds || [], payload.bagIds || []]);
  if (outgoingCodes.length + incomingCodes.length > 100) throw Object.assign(new Error('Submit at most 100 bag IDs per stop.'), { statusCode: 400 });
  const accepted = { deliver: [], collect: [] }, bagExceptions = [], scannedStock = [], acceptedCodes = new Set();
  const overlapping = new Set(outgoingCodes.filter(code => incomingCodes.includes(code)));
  const registered = new Map(), lookupErrors = new Map();

  for (const code of new Set([...outgoingCodes, ...incomingCodes])) {
    try {
      registered.set(code, await findRegisteredBag(Bag.collection, code, transaction?.session));
    } catch (error) {
      if (!isReviewableBagFailure(error)) throw error;
      lookupErrors.set(code, error);
    }
  }
  const stockId = code => normalizeBagId(registered.get(code)?.bagId || code);
  const outgoingStock = new Set(outgoingCodes.map(stockId));
  const incomingStock = new Set(incomingCodes.map(stockId));
  for (const code of [...outgoingCodes, ...incomingCodes]) if (outgoingStock.has(stockId(code)) && incomingStock.has(stockId(code))) overlapping.add(code);
  for (const [action, list] of [['deliver', outgoingCodes], ['collect', incomingCodes]]) {
    const seen = new Set();
    for (const code of list) {
      const bagId = stockId(code);
      if (seen.has(bagId)) continue;
      seen.add(bagId);
      const command = { action, eventId: `delivery:${delivery._id}:${action}:${bagId}`, physicalScan: scanned.includes(code),
        reviewOperationId: reviewId,
        ...acquisitionForProof(proof, code, delivery._id), scanCode: code,
        occurredAt: proof.timestamp || payload.occurredAt || payload.capturedAt,
        proofPhotoUrl: proof.photoUrl || payload.photoUrl,
        note: `${action} at delivery ${delivery._id}`, deliveryId: String(delivery._id), customerId: delivery.customerId };
      try {
        const priorReview = await findBagMovementReview(bagId, command, user, transaction);
        if (priorReview) { bagExceptions.push(priorReview); continue; }
        if (lookupErrors.has(code)) throw lookupErrors.get(code);
        if (overlapping.has(code)) throw Object.assign(new Error('A bag cannot be delivered and collected in the same stop. Check both lists.'), { statusCode: 409 });
        const newDeliveryScan = action === 'deliver' && user.role === 'driver' && command.physicalScan;
        if (!registered.get(code) && !newDeliveryScan) throw Object.assign(new Error(`Bag ${code} is not registered. Check the full printed label, including leading zeros.`), { statusCode: 404 });
        await moveBag(bagId, command, user, transaction);
        accepted[action].push(bagId);
        acceptedCodes.add(code);
        if (scanned.includes(code)) scannedStock.push(code);
      } catch (error) {
        if (!isReviewableBagFailure(error)) throw error;
        bagExceptions.push(await recordBagMovementReview(bagId, command, user, error, transaction));
      }
    }
  }
  const outgoing = accepted.deliver, incoming = accepted.collect;
  if (outgoing.length && (delivery.bagAssignment?.bagId !== outgoing[0] || !['delivered', 'returned'].includes(delivery.bagAssignment.status))) {
    delivery.bagAssignment = { bagId: outgoing[0], assignedAt: new Date(), assignedBy: user._id, status: 'delivered' };
  }
  delivery.proof ??= {};
  const saved = delivery.proof;
  const appendCodes = (previous, next) => [...new Set([...(previous || []), ...next])];
  saved.bagId = outgoing[0] || saved.bagId;
  saved.bagIds = appendCodes(saved.bagIds, outgoing);
  saved.bagScanCodes = appendCodes(saved.bagScanCodes, scannedStock);
  saved.returnedBags = appendCodes(saved.returnedBags, incoming);
  if (collection) saved.scannedBags = appendCodes(saved.scannedBags, incoming);
  for (const acquisition of Array.isArray(proof.bagAcquisitions) ? proof.bagAcquisitions : []) {
    if (!acquisition || typeof acquisition !== 'object' || !acceptedCodes.has(normalizeBagId(acquisition.bagId))) continue;
    const existing = saved.bagAcquisitions || [];
    if (!existing.some(item => item.orderId === acquisition.orderId && item.bagId === acquisition.bagId
      && item.method === acquisition.method && (item.scannedAt == null && acquisition.scannedAt == null
        || +new Date(item.scannedAt) === +new Date(acquisition.scannedAt)))) saved.bagAcquisitions = [...existing, acquisition];
  }
  return bagExceptions;
}

function standaloneReturnEvidence(payload, now = new Date()) {
  const raw = payload.acquisition;
  const method = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.method : raw;
  const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  if (raw != null && !['qr', 'manual', 'unknown'].includes(method)) fail('Provide a valid bag acquisition method.');
  const date = (value, label) => {
    if (value == null || value === '') return undefined;
    const time = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
    if (!time || !Number.isFinite(+time) || +time > +now + 60_000) fail(`${label} is invalid. Check the device clock.`);
    return time;
  };
  const nestedScan = date(raw && typeof raw === 'object' ? raw.scannedAt : undefined, 'Bag scan time');
  const topScan = date(payload.scannedAt, 'Bag scan time');
  if (nestedScan && topScan && +nestedScan !== +topScan) fail('Bag scan times disagree. Keep the original scan.');
  const scannedAt = nestedScan || topScan;
  if (scannedAt && method !== 'qr') fail('A manual or unknown bag acquisition cannot declare a QR scan time.');
  const suppliedTime = date(payload.occurredAt || payload.capturedAt, 'Bag occurrence time');
  const occurredAt = suppliedTime || scannedAt;
  const requestedSource = payload.occurredAtSource;
  if (requestedSource != null && !['qr_scan', 'manual_entry', 'queue_submission', 'reported_time'].includes(requestedSource)) {
    fail('Provide a valid bag occurrence time source.');
  }
  if (requestedSource && !occurredAt) fail('A bag occurrence time source requires its original time.');
  const occurredAtSource = occurredAt ? requestedSource || (suppliedTime ? 'reported_time' : 'qr_scan') : 'server_received';
  if (occurredAtSource === 'qr_scan' && (method !== 'qr' || !scannedAt || +scannedAt !== +occurredAt)) {
    fail('QR occurrence time must match the original scan.');
  }
  if (occurredAtSource === 'manual_entry' && method !== 'manual') fail('Manual entry time requires manual acquisition.');
  return { acquisition: method === 'qr' || method === 'manual' ? method : undefined, scannedAt, occurredAt, occurredAtSource };
}

export async function legacyBagReturn(identifier, payload, user) {
  if (user.role !== 'driver' && (!['super_admin', 'admin', 'manager', 'store_keeper'].includes(user.role) || !effectivePermissions(user).bags)) {
    throw Object.assign(new Error('Bag movement access denied.'), { statusCode: 403 });
  }
  if (payload.deliveryId) {
    if (!mongoose.isValidObjectId(payload.deliveryId)) throw Object.assign(new Error('Invalid delivery reference.'), { statusCode: 400 });
    const delivery = await Delivery.findById(payload.deliveryId).select('driver customerId');
    if (!delivery || user.role === 'driver' && String(delivery.driver) !== String(user._id)) throw Object.assign(new Error('This delivery is not assigned to you.'), { statusCode: 403 });
    if (payload.customerId && payload.customerId !== delivery.customerId) throw Object.assign(new Error('Customer does not match the delivery.'), { statusCode: 409 });
    payload = { ...payload, customerId: delivery.customerId };
  }
  const reviewId = reviewOperationId(payload);
  const evidence = standaloneReturnEvidence(payload);
  let bag, lookupError;
  try { bag = await findRegisteredBag(Bag.collection, identifier); }
  catch (error) {
    if (!isReviewableBagFailure(error)) throw error;
    lookupError = error;
  }
  const action = user.role === 'driver' ? 'collect' : 'receive';
  const cycle = String(payload.deliveryId || bag?.currentDelivery || bag?.returnedAt?.toISOString() || 'opening');
  const bagId = normalizeBagId(bag?.bagId || identifier);
  if (!bagId || bagId.length > 160) throw Object.assign(new Error('Provide a valid bag label.'), { statusCode: 400 });
  const command = { action, eventId: payload.eventId || `legacy:${cycle}:${action}:${bagId}`,
    reviewOperationId: reviewId,
    note: payload.notes || payload.reason || `Physical ${action} recorded`, deliveryId: payload.deliveryId,
    customerId: payload.customerId, scanCode: identifier, ...evidence };
  try {
    const priorReview = await findBagMovementReview(bagId, command, user);
    if (priorReview) return { bag: bag || null, bagExceptions: [priorReview] };
    if (lookupError) throw lookupError;
    if (!bag) throw Object.assign(new Error(`Bag ${bagId} is not registered. Check the full printed label, including leading zeros.`), { statusCode: 404 });
    return { ...await moveBag(bag.bagId, command, user), bagExceptions: [] };
  } catch (error) {
    if (!isReviewableBagFailure(error)) throw error;
    return { bag: bag || null, bagExceptions: [await recordBagMovementReview(bagId, command, user, error)] };
  }
}

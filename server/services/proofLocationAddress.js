import Delivery from '../models/Delivery.js';
import { reverseGeocode } from './reverseGeocode.js';


const coordsOf = (location) => {
  if (!location) return null;
  const lat = Number(location.lat ?? location.latitude);
  const lng = Number(location.lng ?? location.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

export async function resolveProofAddress(delivery) {
  try {
    const plain = typeof delivery?.toObject === 'function' ? delivery.toObject() : delivery;
    const location = plain?.proof?.location;
    if (!location) return null;
    if (location.address) return location.address;

    const coords = coordsOf(location);
    if (!coords) return null;

    const address = await reverseGeocode(coords.lat, coords.lng);
    if (!address) return null;

    await Delivery.updateOne(
      {
        _id: plain._id,
        $or: [{ 'proof.location.address': { $exists: false } }, { 'proof.location.address': null }, { 'proof.location.address': '' }]
      },
      { $set: { 'proof.location.address': address } }
    );
    return address;
  } catch (err) {
    console.warn('[proof-address] failed (ignored):', err.message);
    return null;
  }
}

export function fillProofAddressInBackground(delivery) {
  resolveProofAddress(delivery).catch(() => {});
}

export async function resolveProofAddressWithin(delivery, ms = 2500) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([resolveProofAddress(delivery), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

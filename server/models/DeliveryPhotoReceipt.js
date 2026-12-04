import mongoose from 'mongoose';
import { createHash } from 'node:crypto';

export function deliveryPhotoReceiptId(actorId, clientId) {
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9:._-]{1,160}$/.test(clientId)) {
    throw Object.assign(new Error('Invalid photo upload ID.'), { statusCode: 400 });
  }
  return createHash('sha256').update(JSON.stringify([String(actorId), clientId])).digest('hex');
}

const schema = new mongoose.Schema({
  _id: String,
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  clientId: { type: String, required: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery', default: null },
  contentHash: { type: String, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  key: { type: String, required: true },
  storageBucket: { type: String, required: true },
  storageBase: { type: String, required: true },
  url: String,
  createdAt: { type: Date, required: true },
  confirmedAt: Date,
}, { versionKey: false });

export default mongoose.model('DeliveryPhotoReceipt', schema);

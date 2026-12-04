import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getS3Client } from '../config/spaces.js';
import Delivery from '../models/Delivery.js';
import DeliveryPhotoReceipt from '../models/DeliveryPhotoReceipt.js';

const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const hash = value => createHash('sha256').update(value).digest('hex');
const actorId = actor => String(actor?._id || actor?.id || '');
const extension = type => ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' }[type] || '.image');

export async function uploadDriverPhoto({ file, body = {}, actor }, dependencies = {}) {
  const s3 = dependencies.s3 || getS3Client();
  const bucket = dependencies.bucket || process.env.SPACES_BUCKET;
  const base = dependencies.publicBase || process.env.SPACES_CDN_URL?.replace(/\/$/, '')
    || (bucket && process.env.SPACES_ENDPOINT && `https://${bucket}.${process.env.SPACES_ENDPOINT.replace(/^https?:\/\//, '')}`);
  const receipts = dependencies.receipts || DeliveryPhotoReceipt;
  if (!file?.buffer?.length) throw fail('No photo uploaded.', 400);
  if (file.buffer.length > 10 * 1024 * 1024) throw fail('File is too large. Maximum size is 10MB.', 413);
  if (!file.mimetype?.startsWith('image/')) throw fail('Only image files are allowed.', 400);
  if (!s3 || !bucket || !base) throw fail('Photo storage is not configured.', 503);
  const owner = actorId(actor);
  if (!mongoose.isValidObjectId(owner)) throw fail('Sign in before uploading proof.', 401);
  if (body.orderId != null) {
    if (!mongoose.isValidObjectId(body.orderId)) throw fail('Invalid delivery reference.', 400);
    const delivery = await (dependencies.deliveries || Delivery).findById(body.orderId).select('driver').lean();
    if (!delivery || actor.role === 'driver' && String(delivery.driver) !== owner) throw fail('This photo is not for your assigned delivery.', 403);
  }
  const contentHash = hash(file.buffer);
  const clientId = body.clientId;
  let receipt;
  let key = `photos/delivery-${randomUUID()}${extension(file.mimetype)}`;
  if (clientId != null) {
    if (typeof clientId !== 'string' || !/^[A-Za-z0-9:._-]{1,160}$/.test(clientId)) throw fail('Invalid photo upload ID.', 400);
    const receiptId = hash(JSON.stringify([owner, clientId]));
    key = `photos/delivery-${receiptId}${extension(file.mimetype)}`;
    const draft = { _id: receiptId, actor: owner, clientId, orderId: body.orderId || null,
      contentHash, contentType: file.mimetype, size: file.buffer.length, key, storageBucket: bucket, storageBase: base, createdAt: new Date() };
    try {
      receipt = await receipts.findOneAndUpdate({ _id: receiptId }, { $setOnInsert: draft }, { upsert: true, new: true }).lean();
    } catch (error) {
      if (error.code !== 11000) throw error;
      receipt = await receipts.findById(receiptId).lean();
    }
    if (!receipt || String(receipt.actor) !== owner || receipt.clientId !== clientId || receipt.key !== key || receipt.size !== file.buffer.length ||
      receipt.contentHash !== contentHash || receipt.contentType !== file.mimetype
      || String(receipt.orderId || '') !== String(body.orderId || '')) throw fail('This upload ID belongs to different photo evidence.', 409);
    if (receipt.storageBucket !== bucket || receipt.storageBase !== base) throw fail('This photo belongs to a different storage configuration. Keep the original evidence for review.', 409);
  }
  let stored = false;
  if (receipt) {
    try {
      const existing = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      if (existing.Metadata?.sha256 !== contentHash || existing.ContentLength !== file.buffer.length ||
          (existing.ContentType && existing.ContentType !== file.mimetype)) {
        throw fail('Stored photo evidence does not match this upload. Keep the local photo.', 409);
      }
      stored = true;
    } catch (error) {
      const missing = error.$metadata?.httpStatusCode === 404 || error.statusCode === 404 ||
        [error.name, error.Code, error.code].some(code => code === 'NotFound' || code === 'NoSuchKey');
      if (!missing) throw error;
    }
  }
  if (!stored) {
    const params = { Bucket: bucket, Key: key, Body: file.buffer, ContentType: file.mimetype, Metadata: { sha256: contentHash } };
    try { await s3.send(new PutObjectCommand({ ...params, ACL: 'public-read' })); }
    catch (error) {
      const code = error.Code || error.code || error.$metadata?.httpStatusCode;
      if (!['AccessControlListNotSupported', 'AccessDenied', 'InvalidArgument'].includes(String(code)) && !String(error.message).toLowerCase().includes('acl')) throw error;
      await s3.send(new PutObjectCommand(params));
    }
  }
  const url = receipt?.url || `${base}/${key}`;
  if (receipt && !receipt.confirmedAt) await receipts.updateOne(
    { _id: receipt._id, contentHash, confirmedAt: null }, { $set: { url, confirmedAt: new Date() } });
  return { url, filename: key, size: file.buffer.length, duplicate: stored, ...(clientId && { clientId }) };
}

export const deliveryPhotoHandler = (dependencies = {}) => async (req, res) => {
  try { return res.json({ success: true, message: 'Photo uploaded successfully', ...await uploadDriverPhoto({ file: req.file, body: req.body, actor: req.user }, dependencies) }); }
  catch (error) { return res.status(error.statusCode || 503).json({ success: false, message: error.statusCode ? error.message : 'Photo upload could not be confirmed. Keep the photo and retry.' }); }
};

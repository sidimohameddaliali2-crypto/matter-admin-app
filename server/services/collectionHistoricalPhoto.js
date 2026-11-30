import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getS3Client } from '../config/spaces.js';
import { refundError } from './collectionRefund.js';
export async function storeHistoricalCollectionPhoto(file, eventId) {
  const metadata = await sharp(file.buffer).metadata();
  if (!['jpeg', 'png', 'webp'].includes(metadata.format)) throw refundError('Use a JPEG, PNG or WebP photo.');
  const s3 = getS3Client(), bucket = process.env.SPACES_BUCKET;
  if (!s3 || !bucket) throw refundError('Photo storage is unavailable. No collection was changed.', 503);
  const hash = createHash('sha256').update(file.buffer).digest('hex');
  const key = `photos/collection-history-${eventId}-${hash}.${metadata.format === 'jpeg' ? 'jpg' : metadata.format}`;
  const params = { Bucket: bucket, Key: key, Body: file.buffer, ContentType: `image/${metadata.format}`, Metadata: { sha256: hash } };
  try { await s3.send(new PutObjectCommand({ ...params, ACL: 'public-read' })); }
  catch (error) { if (!/acl|AccessControlListNotSupported|AccessDenied|InvalidArgument/i.test(`${error.name} ${error.message}`)) throw error; await s3.send(new PutObjectCommand(params)); }
  const stored = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const bytes = await stored.Body.transformToByteArray();
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw refundError('Photo verification failed. No collection was changed.', 503);
  const base = process.env.SPACES_CDN_URL?.replace(/\/$/, '') || `https://${bucket}.${process.env.SPACES_ENDPOINT?.replace(/^https?:\/\//, '')}`;
  return { photoUrl: `${base}/${key}`, photoSha256: hash };
}

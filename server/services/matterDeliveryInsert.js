import Delivery from '../models/Delivery.js';
import { MATTER_IMPORT_IDENTITIES, matterImportIdentityKeys } from '../config/matterImportIdentity.js';
import { reportingCaptureEnabled, saveReportingDelivery } from './reportingOutbox.js';

export const matterImportKey = (subscriptionId, serviceDate) => `${serviceDate}:${String(subscriptionId)}`;

export async function ensureMatterDeliveryIdempotency() {
  for (const [field, name] of MATTER_IMPORT_IDENTITIES) {
    await Delivery.collection.createIndex({ [field]: 1 }, {
      name, unique: true, partialFilterExpression: { [field]: { $type: 'string' } }
    });
  }
}

export async function insertMatterDelivery(snapshot, serviceDate, { beforeWrite } = {}) {
  const keys = matterImportIdentityKeys(snapshot, serviceDate);
  try {
    const delivery = { ...snapshot, ...keys };
    if (reportingCaptureEnabled()) await saveReportingDelivery(new Delivery(delivery), { beforeWrite });
    else {
      if (beforeWrite) await beforeWrite();
      await Delivery.create(delivery);
    }
    return true;
  } catch (error) {
    if (error.code === 11000 && Object.entries(keys).some(([field, key]) =>
      error.keyPattern?.[field] === 1 || error.keyValue?.[field] === key)) return false;
    throw error;
  }
}

import Delivery from '../models/Delivery.js';

export const CHANGE_TRACKED_FIELDS = [
  'customerName',
  'address',
  'addressDetails',
  'zone',
  'scheduledTime',
  'notes',
  'gpsLocation',
];

const CHANGE_FIELD_LABELS = {
  customerName: 'Customer name',
  address: 'Address',
  addressDetails: 'Address details',
  zone: 'Zone',
  scheduledTime: 'Time window',
  notes: 'Notes',
  gpsLocation: 'Pin location',
};

export function buildChangeNote(changedFields) {
  return changedFields.map((f) => CHANGE_FIELD_LABELS[f] || f).join(', ') + ' updated';
}

export async function flagDeliveryChangeIfNeeded(originalDoc, updatedFields) {
  if (!originalDoc?._id) return;

  const changedFields = CHANGE_TRACKED_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(updatedFields, field) &&
    JSON.stringify(originalDoc[field]) !== JSON.stringify(updatedFields[field])
  );
  if (changedFields.length === 0) return;

  await Delivery.findByIdAndUpdate(originalDoc._id, {
    $set: {
      changeFlag: {
        active: true,
        changedAt: new Date(),
        changedFields,
        note: buildChangeNote(changedFields),
        acknowledgedAt: null,
        acknowledgedBy: null,
      },
    },
  });
}

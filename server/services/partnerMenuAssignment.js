import Partner from '../models/Partner.js';
import PartnerMenuItem from '../models/PartnerMenuItem.js';
import SpaceMenu from '../models/SpaceMenu.js';

const ensureAssigned = (spaceId, menuItemId) =>
  SpaceMenu.updateOne(
    { space: spaceId, menuItem: menuItemId },
    { $setOnInsert: { isActive: true } },
    { upsert: true }
  );

export const assignItemToAllActivePartners = async (menuItemId) => {
  const partners = await Partner.find({ isActive: true }).select('_id').lean();
  await Promise.all(partners.map((p) => ensureAssigned(p._id, menuItemId)));
};

export const assignAllMasterItemsToPartner = async (partnerId) => {
  const items = await PartnerMenuItem.find({ isAvailable: true }).select('_id').lean();
  await Promise.all(items.map((it) => ensureAssigned(partnerId, it._id)));
};

import Customer from '../models/Customer.js';
import matterApiService from './matterApiService.js';

const isNotFound = (error) => error?.response?.status === 404;

async function persistMatterLink(nutrition, { matterCustomerId, matterSubscriptionId }) {
  try {
    const newCustomerId = nutrition?.customer_id != null ? String(nutrition.customer_id) : null;
    const newSubscriptionId = nutrition?.subscription_id != null ? String(nutrition.subscription_id) : null;
    const filters = [];
    if (matterCustomerId) filters.push({ matterCustomerId: String(matterCustomerId) });
    if (matterSubscriptionId) filters.push({ matterSubscriptionId: String(matterSubscriptionId) });
    if (filters.length === 0 || (!newCustomerId && !newSubscriptionId)) return;

    const docs = await Customer.find({ $or: filters }).select('_id matterCustomerId matterSubscriptionId');
    for (const doc of docs) {
      const set = {};
      if (newCustomerId && doc.matterCustomerId !== newCustomerId) set.matterCustomerId = newCustomerId;
      const currentSub = doc.matterSubscriptionId ? String(doc.matterSubscriptionId) : '';
      const staleOrEmpty = !currentSub || currentSub === String(matterSubscriptionId || '');
      if (newSubscriptionId && currentSub !== newSubscriptionId && staleOrEmpty) set.matterSubscriptionId = newSubscriptionId;
      if (Object.keys(set).length === 0) continue;

      try {
        await Customer.updateOne({ _id: doc._id }, { $set: set });
        if (set.matterSubscriptionId) {
          console.log(`Relinked customer ${doc._id} to Matter subscription ${set.matterSubscriptionId} (was ${currentSub || 'empty'})`);
        }
      } catch (error) {
        if (set.matterSubscriptionId && set.matterCustomerId) {
          await Customer.updateOne({ _id: doc._id }, { $set: { matterCustomerId: set.matterCustomerId } }).catch(() => {});
        }
        console.error(`Could not relink customer ${doc._id}:`, error.message);
      }
    }
  } catch (error) {
    console.error('persistMatterLink failed:', error.message);
  }
}

export async function getNutritionForCustomerLink({ matterCustomerId, matterSubscriptionId, email } = {}) {
  let nutrition = null;

  if (matterCustomerId) {
    try {
      nutrition = await matterApiService.getSubscriptionNutritionByCustomerId(matterCustomerId);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  if (!nutrition && matterSubscriptionId) {
    try {
      nutrition = await matterApiService.getSubscriptionNutritionBySubscriptionId(matterSubscriptionId);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  if (!nutrition && email) {
    nutrition = await matterApiService.getSubscriptionNutritionByEmail(email);
  }

  if (nutrition) await persistMatterLink(nutrition, { matterCustomerId, matterSubscriptionId });
  return nutrition;
}

export async function getNutritionForLinkedSubscription(subscriptionId, email) {
  return getNutritionForCustomerLink({ matterSubscriptionId: subscriptionId, email });
}

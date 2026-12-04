import Customer from '../models/Customer.js';
import { nextCustomerId } from './customerIdSequence.js';


const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const buildEmailRegex = (email) => {
  const cleaned = String(email || '').trim();
  return new RegExp(`^${escapeRegex(cleaned)}$`, 'i');
};
const normalizePhoneDigits = (value) => String(value || '').replace(/\D/g, '');
const phoneSuffix = (value, len = 9) => normalizePhoneDigits(value).slice(-len);
const collapseWhitespace = (value) => String(value || '').trim().replace(/\s+/g, ' ');
const normalizeName = (first, last) => collapseWhitespace([first, last].filter(Boolean).join(' ')).toLowerCase();

export const MATCH_PROJECTION = 'customerId email firstName lastName phone company planStartDate cycleDuration amountPaid discount mealExclusion matterSubscriptionId matterCustomerId gpsLocation';

export async function resolveCustomerMatch({ email, phone, name, subscriptionId, matterCustomerId, replacesSubscriptionId } = {}) {
  let customer = null;
  let matchedBy = null;

  if (matterCustomerId != null && String(matterCustomerId).trim()) {
    const identity = String(matterCustomerId).trim();
    customer = await Customer.findOne({ matterCustomerId: identity }).select(MATCH_PROJECTION);
    if (customer) {
      const other = await Customer.findOne({ matterCustomerId: identity, customerId: { $ne: customer.customerId } }).select('customerId');
      if (other && other.customerId !== customer.customerId) throw new Error('Permanent Matter customer identity matches multiple internal customers.');
      matchedBy = 'matterCustomerId';
    }
  }

  if (!customer && subscriptionId && String(subscriptionId).trim()) {
    customer = await Customer.findOne({ matterSubscriptionId: String(subscriptionId).trim() }).select(MATCH_PROJECTION);
    if (customer) matchedBy = 'manual';
  }

  if (!customer && matterCustomerId != null && replacesSubscriptionId != null
    && String(replacesSubscriptionId).trim() && String(replacesSubscriptionId) !== String(subscriptionId)) {
    customer = await Customer.findOne({ matterSubscriptionId: String(replacesSubscriptionId).trim() }).select(MATCH_PROJECTION);
    if (customer) matchedBy = 'manual';
  }

  if (!customer && email && String(email).trim()) {
    customer = await Customer.findOne({ email: buildEmailRegex(email) }).select(MATCH_PROJECTION);
    if (customer) matchedBy = 'email';
  }

  if (!customer && phone) {
    const suffix = phoneSuffix(phone);
    if (suffix) {
      const candidates = await Customer.find({ phone: { $exists: true, $ne: '' } }).select(MATCH_PROJECTION);
      customer = candidates.find((c) => phoneSuffix(c.phone) === suffix) || null;
      if (customer) matchedBy = 'phone';
    }
  }

  if (!customer && name && String(name).trim()) {
    const parts = String(name).trim().split(/\s+/);
    const firstName = parts[0];
    const lastName = parts.slice(1).join(' ');
    const query = lastName
      ? { firstName: new RegExp(`^${escapeRegex(firstName)}$`, 'i'), lastName: new RegExp(`^${escapeRegex(lastName)}$`, 'i') }
      : { firstName: new RegExp(`^${escapeRegex(firstName)}$`, 'i') };
    customer = await Customer.findOne(query).select(MATCH_PROJECTION);
    if (customer) matchedBy = 'name';
  }

  if (customer?.matterCustomerId && matterCustomerId != null && String(customer.matterCustomerId) !== String(matterCustomerId).trim()) {
    throw new Error('Matched internal customer has a different permanent Matter identity.');
  }
  return { customer, matchedBy };
}

export function resolveCustomerMatchBulk(customers, subscriptions) {
  const byManualLink = new Map();
  const byEmail = new Map();
  const byPhoneSuffix = new Map();
  const byName = new Map();

  for (const c of customers) {
    if (c.matterSubscriptionId) byManualLink.set(String(c.matterSubscriptionId), c);
    const email = String(c.email || '').trim().toLowerCase();
    if (email && !byEmail.has(email)) byEmail.set(email, c);
    const suffix = phoneSuffix(c.phone);
    if (suffix && !byPhoneSuffix.has(suffix)) byPhoneSuffix.set(suffix, c);
    const name = normalizeName(c.firstName, c.lastName);
    if (name && !byName.has(name)) byName.set(name, c);
  }

  const results = new Map();
  for (const sub of subscriptions) {
    const rawSubId = sub?.subscriptionId ?? sub?.subscription_id;
    if (!sub || rawSubId == null) continue;
    const subId = String(rawSubId);

    let customer = byManualLink.get(subId) || null;
    let matchedBy = customer ? 'manual' : null;

    if (!customer && sub.email) {
      customer = byEmail.get(String(sub.email).trim().toLowerCase()) || null;
      if (customer) matchedBy = 'email';
    }

    if (!customer && sub.phone) {
      const suffix = phoneSuffix(sub.phone);
      if (suffix) {
        customer = byPhoneSuffix.get(suffix) || null;
        if (customer) matchedBy = 'phone';
      }
    }

    if (!customer && sub.name) {
      customer = byName.get(collapseWhitespace(sub.name).toLowerCase()) || null;
      if (customer) matchedBy = 'name';
    }

    results.set(subId, { customer, matchedBy });
  }

  return results;
}

export function resolveMatterSubscriptionId(customer) {
  return customer?.matterSubscriptionId || null;
}

export async function createCustomerFromMatterSubscription(sub) {
  const email = String(sub?.email || sub?.customer_email || '').trim().toLowerCase();
  const name = String(sub?.name || sub?.customer_name || '').trim();
  const [firstName, ...rest] = name.split(/\s+/).filter(Boolean);
  const subscriptionId = String(sub?.subscription_id || sub?.subscriptionId || '').trim();

  const customerId = await nextCustomerId();

  const customer = new Customer({
    customerId,
    firstName: firstName || name || 'Matter Customer',
    lastName: rest.join(' ') || '',
    email: email || undefined,
    phone: sub?.phone || '',
    matterSubscriptionId: subscriptionId || undefined,
    matterCustomerId: sub?.customer_id == null ? undefined : String(sub.customer_id),
    dataSource: 'MatterApi'
  });

  await customer.save();
  return customer;
}

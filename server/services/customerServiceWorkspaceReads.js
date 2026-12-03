import { supportOperationalReads } from './customerServiceStaffAuth.js';
import Customer from '../models/Customer.js';
import { cloudCustomerContext } from './customerServiceCloudDirectory.js';
import {
  cloudInbox,
  cloudSqlText as lit
} from './customerServiceCloudStore.js';
import {
  getServiceCapabilities,
  serviceError,
  serviceId
} from './customerServicePolicy.js';
import { conversationNavigationLink } from './customerServiceContactLinks.js';
import Delivery from '../models/Delivery.js';
import Bag from '../models/Bag.js';

const table = 'gallabox_private.inbox_record';
function runtime(actor, profile) {
  const caps = getServiceCapabilities(actor, profile);
  if (!caps.view)
    throw serviceError('Active customer-service membership required.', 403);
  const store = cloudInbox()?.workflow && cloudInbox().store;
  if (!store) throw serviceError('Canonical support storage unavailable.', 503);
  return { store, caps };
}
export async function verifiedWorkspaceAccount({
  actor,
  profile,
  conversationId
}) {
  const { store } = runtime(actor, profile);
  if (
    typeof conversationId !== 'string' ||
    !/^[a-f0-9]{24}$/i.test(conversationId)
  )
    throw serviceError('Invalid conversation reference.', 400);
  const c = await store.record('serviceconversations', conversationId);
  if (
    !c ||
    c.source !== 'gallabox' ||
    c.sourceMetadata?.captureIdentityConflict ||
    !c.customerId ||
    !c.sourceMetadata?.externalContactId ||
    c.sourceMetadata?.identityMatch?.kind !== 'current_contact' ||
    c.sourceMetadata.identityMatch.state === 'needs_revalidation'
  )
    return null;
  const conflicting =
    await store.query(`SELECT EXISTS(SELECT 1 FROM ${table} WHERE kind='serviceconversations'
    AND body->>'source'='gallabox' AND body->>'scope'=${lit(c.scope)}
    AND body#>>'{sourceMetadata,externalContactId}'=${lit(c.sourceMetadata.externalContactId)}
    AND (COALESCE(body#>'{sourceMetadata,captureIdentityConflict}','false'::jsonb) NOT IN ('false'::jsonb,'null'::jsonb) OR
         (nullif(body->>'customerId','') IS NOT NULL AND body->>'customerId'<>${lit(c.customerId)})))`);
  if (conflicting) return null;
  const nav = await conversationNavigationLink(store, c);
  if (nav.linkOverride || nav.navigationCustomerId !== c.customerId)
    return null;
  const contacts =
    await store.query(`SELECT coalesce(json_agg(body),'[]') FROM ${table} WHERE kind='servicesourcecontacts'
    AND body->>'scope'=${lit(c.scope)} AND body->>'externalContactId'=${lit(c.sourceMetadata.externalContactId)}`);
  if (
    contacts.length !== 1 ||
    contacts[0].customerId !== c.customerId ||
    contacts[0].matchState !== 'matched'
  )
    return null;
  const data = await cloudCustomerContext({
    store,
    actor,
    profile,
    customerId: c.customerId
  });
  return data.sourceState === 'available' && data.customer.user_id
    ? data.customer
    : null;
}
const views = ['open', 'mine', 'unassigned', 'waiting', 'resolved', 'overdue'];
export async function workspaceTickets({ actor, profile, filters = {} }) {
  const { store, caps } = runtime(actor, profile);
  const {
    view = 'open',
    sort = 'newest',
    priority = '',
    type = '',
    q = ''
  } = filters;
  const offset = Number(filters.offset || 0);
  if (
    !views.includes(view) ||
    !['newest', 'due'].includes(sort) ||
    !['', 'high', 'medium', 'low', 'unset'].includes(priority) ||
    typeof type !== 'string' ||
    type.length > 100 ||
    typeof q !== 'string' ||
    q.length > 200 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 1000000
  )
    throw serviceError('Invalid ticket filters.', 400);
  const self = `body->>'ownerId'=${lit(serviceId(actor._id))}`;
  const where = ["kind='servicerequests'", "body->>'status'<>'non_customer'"];
  if (!caps.supervise && !caps.assignRequests) where.push(self);
  if (filters.user_id !== undefined) {
    if (typeof filters.user_id !== 'string' || filters.user_id.length > 160)
      throw serviceError('Invalid account reference.', 400);
    where.push(`body->>'user_id'=${lit(filters.user_id)}`);
  }
  if (priority)
    where.push(
      priority === 'unset'
        ? "body->>'priority' IS NULL"
        : `body->>'priority'=${lit(priority)}`
    );
  if (type) where.push(`body#>>'{classification,subtopic}'=${lit(type)}`);
  if (q)
    where.push(
      `position(${lit(q.toLowerCase())} in lower(concat_ws(' ',id,body->>'title',body->>'excerpt',body->>'user_id',body->>'customerName'))) > 0`
    );
  const due = "(body#>>'{nextAction,dueAt}')::timestamptz",
    open = "body->>'status' IN ('open','waiting')";
  const conditions = {
    open,
    mine: open + ' AND ' + self,
    unassigned: open + " AND body->>'ownerId' IS NULL",
    waiting: "body->>'status'='waiting'",
    resolved: "body->>'status'='resolved'",
    overdue: open + ' AND ' + due + '<now()'
  };
  const ordering =
    (sort === 'due' ? due + ' ASC NULLS LAST,' : '') +
    "coalesce(body->>'updatedAt',body->>'receivedAt') DESC NULLS LAST,id";
  return store.query(`WITH population AS (SELECT id,body FROM ${table} WHERE ${where.join(' AND ')}),
    page AS (SELECT id,body FROM population WHERE ${conditions[view]} ORDER BY ${ordering} LIMIT 50 OFFSET ${offset})
    SELECT jsonb_build_object('counts',jsonb_build_object(${views.map((v) => lit(v) + ',count(*) FILTER(WHERE ' + conditions[v] + ')').join(',')}),
    'tickets',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'title',coalesce(body->>'title',body->>'excerpt'),'customerName',body->>'customerName','user_id',body->>'user_id',
    'ownerId',body->>'ownerId','status',body->>'status','dueAt',body#>>'{nextAction,dueAt}','priority',body->>'priority','receivedAt',body->>'receivedAt') ORDER BY ${ordering}),'[]') FROM page),
    'workload',(SELECT coalesce(jsonb_agg(jsonb_build_object('ownerId',owner,'open',n) ORDER BY n DESC,owner),'[]') FROM
      (SELECT body->>'ownerId' owner,count(*) n FROM population WHERE ${open} GROUP BY 1) work),
    'asOf',now()) FROM population`);
}

// Each read starts from a permitted ticket, its captured source, and current verified directory identity.
export async function workspaceOperations({
  actor,
  profile,
  ticket,
  kind = 'delivery',
  targetId,
  before
}) {
  if (!['delivery', 'collection', 'bag'].includes(kind))
    throw serviceError('Choose a record type.', 400);
  if (!supportOperationalReads(actor)[kind])
    throw serviceError(
      'Your existing staff login lacks access to these records.',
      403
    );
  if (targetId !== undefined && !/^[a-f0-9]{24}$/i.test(targetId))
    throw serviceError('Invalid operation reference.', 400);
  const account = await verifiedWorkspaceAccount({
    actor,
    profile,
    conversationId: String(ticket.conversationId)
  });
  if (!account || (ticket.user_id && account.user_id !== ticket.user_id))
    throw serviceError('A verified source-to-account link is required.', 409);
  if (
    before !== undefined &&
    (typeof before !== 'string' || !/^[a-f0-9]{24}$/i.test(before))
  )
    throw serviceError('Invalid record cursor.', 400);
  const keys = (
    await Customer.distinct('customerId', { matterCustomerId: account.user_id })
  ).filter((key) => typeof key === 'string' && key.length > 0);
  let query;
  if (kind === 'bag') {
    query = Bag.find({
      location: 'customer',
      'assignedTo.customer.customerId': { $in: keys }
    }).select('bagId status lifecycleState location verifiedAt');
  } else {
    query = Delivery.find({
      $or: [
        { matterCustomerId: account.user_id },
        { matterCustomerId: { $in: [null, ''] }, customerId: { $in: keys } }
      ],
      type: kind === 'collection' ? 'Collection' : 'Delivery'
    }).select(
      'type status scheduledTime matterSubscriptionId customerId addressDetails.area'
    );
  }
  if (targetId) query.where('_id').equals(targetId);
  if (before) query.where('_id').lt(before);
  const records = await query.sort({ _id: -1 }).limit(26).lean();
  return {
    user_id: account.user_id,
    kind,
    records: records.slice(0, 25),
    nextCursor: records.length > 25 ? String(records[24]._id) : null
  };
}

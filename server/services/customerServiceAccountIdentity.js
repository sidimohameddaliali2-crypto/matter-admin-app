import { cloudSqlText as lit } from './customerServiceCloudStore.js';
import { conversationNavigationLink } from './customerServiceContactLinks.js';
import { canonicalContactIdentityCtes } from './customerServiceContactIdentityRead.js';

const table = 'gallabox_private.inbox_record';

function sourceGroupIdentity(conversation, related) {
  const contactId = conversation?.sourceMetadata?.externalContactId;
  if (conversation?.source !== 'gallabox' || !conversation.scope || !contactId)
    return null;
  if (!Array.isArray(related) || !related.length || related.some(c =>
    c.source !== 'gallabox' || c.scope !== conversation.scope ||
    c.sourceMetadata?.externalContactId !== contactId ||
    c.sourceMetadata?.captureIdentityConflict ||
    c.sourceMetadata?.identityMatch?.state === 'needs_revalidation'
  )) return null;
  const customerIds = new Set(related.map(c => c.customerId).filter(Boolean));
  if (customerIds.size !== 1) return null;
  const customerId = [...customerIds][0];
  const current = related.find(c => c.customerId === customerId &&
    c.sourceMetadata?.identityMatch?.kind === 'current_contact');
  if (!current) return null;
  return { customerId, identityConversationId: String(current._id) };
}

export function verifiedSourceAccountRecords({ conversation, threads, contacts, navigation }) {
  const identity = sourceGroupIdentity(conversation, threads);
  if (!identity || navigation?.linkOverride !== false || !Array.isArray(contacts) || contacts.length !== 1)
    return null;
  const contact = contacts[0];
  if (contact.scope !== conversation.scope || contact.externalContactId !== conversation.sourceMetadata.externalContactId ||
    contact.customerId !== identity.customerId || contact.matchState !== 'matched') return null;
  return identity;
}

export async function verifiedSourceAccount({ store, conversation, threads }) {
  const contactId = conversation?.sourceMetadata?.externalContactId;
  if (conversation?.source !== 'gallabox' || !conversation.scope || !contactId)
    return null;
  const related = threads || await store.query(`SELECT COALESCE(json_agg(body ORDER BY id),'[]') FROM ${table}
    WHERE kind='serviceconversations' AND body->>'source'='gallabox'
    AND body->>'scope'=${lit(conversation.scope)}
    AND body#>>'{sourceMetadata,externalContactId}'=${lit(contactId)}`);
  const navigation = await conversationNavigationLink(store, conversation);
  if (navigation.linkOverride) return null;
  const contacts = await store.query(`SELECT COALESCE(json_agg(body),'[]') FROM ${table}
    WHERE kind='servicesourcecontacts' AND body->>'scope'=${lit(conversation.scope)}
    AND body->>'externalContactId'=${lit(contactId)}`);
  const captured = verifiedSourceAccountRecords({ conversation, threads: related, contacts, navigation });
  if (captured) return captured;
  if (!Array.isArray(related) || !related.length || related.some(c =>
    c.source !== 'gallabox' || c.scope !== conversation.scope ||
    c.sourceMetadata?.externalContactId !== contactId ||
    c.sourceMetadata?.captureIdentityConflict ||
    c.sourceMetadata?.identityMatch?.state === 'needs_revalidation'
  )) return null;
  return store.query(`WITH ${canonicalContactIdentityCtes()}
    SELECT jsonb_build_object('customerId',m.customer_id,'identityConversationId',${lit(String(conversation._id))},
      'identityBasis','published_directory_contact','matchedBy',m.matched_by,
      'directoryGeneration',m.directory_generation,'directoryObservedAt',m.directory_observed_at,
      'contactObservedAt',m.contact_observed_at)
    FROM canonical_contact_matches m
    WHERE m.scope=${lit(conversation.scope)} AND m.external_contact_id=${lit(contactId)}
      AND EXISTS(SELECT 1 FROM ${table} c WHERE c.kind='serviceconversations' AND c.id=${lit(String(conversation._id))}
        AND c.body->>'source'='gallabox' AND c.body->>'scope'=m.scope
        AND c.body#>>'{sourceMetadata,externalContactId}'=m.external_contact_id)`);
}

const table = 'gallabox_private.inbox_record';

function normalizedPhone(value) {
  const digits = `regexp_replace(btrim(${value}), '[^0-9]', '', 'g')`;
  const international = `regexp_replace(${digits}, '^00', '')`;
  const local = `CASE WHEN ${international} ~ '^05[0-9]{8}$' THEN '971' || substring(${international} FROM 2)
    WHEN ${international} ~ '^97105[0-9]{8}$' THEN '971' || substring(${international} FROM 5)
    ELSE ${international} END`;
  return `CASE WHEN btrim(${value}) ~ '^[+0-9[:space:]().-]+$' AND (${local}) ~ '^[1-9][0-9]{7,14}$' THEN (${local}) END`;
}

function normalizedEmail(value) {
  return `CASE WHEN btrim(${value}) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN lower(btrim(${value})) END`;
}

export function canonicalContactIdentityCtes() {
  return `account_directory AS MATERIALIZED (
    SELECT (array_agg(body))[1] manifest FROM ${table}
    WHERE kind='servicecustomerdirectorystates' AND body->>'key'='matter_customer_directory'
    HAVING count(*)=1
  ), account_roster AS MATERIALIZED (
    SELECT r.body, r.body->>'customerId' customer_id, d.manifest,
      count(*) OVER (PARTITION BY r.body->>'customerId') customer_record_count,
      jsonb_typeof(r.body->'matterCustomerId')='string'
      AND nullif(r.body->>'matterCustomerId','') IS NOT NULL
      AND r.body->>'customerId'='matter:' || (r.body->>'matterCustomerId')
      AND coalesce(r.body->>'eligibleForAutomaticMatching','true')<>'false'
      AND r.body#>>'{sourceStates,nutritionDatabase,state}'='available'
      AND coalesce(r.body#>>'{sourceStates,nutritionDatabase,eligibleForAutomaticMatching}','true')<>'false' eligible
    FROM ${table} r CROSS JOIN account_directory d
    WHERE r.kind='servicecustomers' AND r.body->>'active'='true'
      AND r.body->>'generation'=d.manifest->>'activeGeneration'
      AND d.manifest->>'status'='ready' AND nullif(d.manifest->>'lastSuccessfulAt','') IS NOT NULL
  ), account_roster_complete AS MATERIALIZED (
    SELECT manifest FROM account_directory
    WHERE manifest#>>'{report,nutritionDatabaseRead,fullCustomerDirectory}'='true'
      AND manifest#>>'{report,nutritionDatabaseRead,reconciled}'='true'
      AND manifest#>>'{report,nutritionDatabaseRead,sourcePagesExhausted}'='true'
      AND manifest#>>'{report,uniqueCustomers}'=(SELECT count(*)::text FROM account_roster)
      AND manifest#>>'{report,nutritionDatabaseRead,sourceCustomerTotal}'=(SELECT count(*)::text FROM account_roster WHERE eligible)
  ), account_matching_roster AS MATERIALIZED (
    SELECT * FROM account_roster WHERE EXISTS(SELECT 1 FROM account_roster_complete)
  ), account_profiles AS (
    SELECT customer_id,eligible AND customer_record_count=1 eligible,body profile,true current_profile FROM account_matching_roster
    UNION ALL SELECT customer_id,eligible AND customer_record_count=1,jsonb_build_object('phone',body->'telephone'),true FROM account_matching_roster
    UNION ALL SELECT customer_id,eligible AND customer_record_count=1,jsonb_build_object('phone',body->'whatsappNumber'),true FROM account_matching_roster
    UNION ALL SELECT customer_id,eligible AND customer_record_count=1,p,false FROM account_matching_roster
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(body->'profileObservations')='array' THEN body->'profileObservations' ELSE '[]'::jsonb END) p
    UNION ALL SELECT customer_id,eligible AND customer_record_count=1,p,false FROM account_matching_roster
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(body->'deliveryProfiles')='array' THEN body->'deliveryProfiles' ELSE '[]'::jsonb END) p
  ), account_identifiers AS MATERIALIZED (
    SELECT customer_id,eligible,current_profile,'phone' kind,${normalizedPhone("profile->>'phone'")} value FROM account_profiles
    UNION ALL SELECT customer_id,eligible,current_profile,'email',${normalizedEmail("profile->>'email'")} FROM account_profiles
  ), account_contacts AS MATERIALIZED (
    SELECT min(id) contact_id,(array_agg(body))[1] body FROM ${table}
    WHERE kind='servicesourcecontacts'
    GROUP BY body->>'scope',body->>'externalContactId' HAVING count(*)=1
  ), account_contact_identifiers AS (
    SELECT contact_id,body,'phone' kind,${normalizedPhone("body->>'phone'")} value FROM account_contacts
    UNION ALL SELECT contact_id,body,'email',${normalizedEmail("body->>'email'")} FROM account_contacts
  ), account_identifier_owners AS MATERIALIZED (
    SELECT kind,value,min(customer_id) customer_id,count(DISTINCT customer_id) owner_count,
      bool_or(eligible AND current_profile) primary_match
    FROM account_identifiers WHERE value IS NOT NULL GROUP BY kind,value
  ), account_identifier_lookup AS MATERIALIZED (
    SELECT coalesce(jsonb_object_agg(jsonb_build_array(kind,value)::text,
      jsonb_build_object('customerId',customer_id,'ownerCount',owner_count,'primaryMatch',primary_match)),'{}'::jsonb) owners
    FROM account_identifier_owners
  ), account_contact_evidence AS MATERIALIZED (
    SELECT c.contact_id,c.body,c.kind,r.owners->(jsonb_build_array(c.kind,c.value)::text) ownership
    FROM account_contact_identifiers c CROSS JOIN account_identifier_lookup r
    WHERE c.value IS NOT NULL AND r.owners ? (jsonb_build_array(c.kind,c.value)::text)
  ), account_identifier_matches AS (
    SELECT c.contact_id,(array_agg(c.body))[1] body,min(c.ownership->>'customerId') customer_id,
      bool_or((c.ownership->>'primaryMatch')::boolean) primary_match,
      string_agg(DISTINCT c.kind, '_and_' ORDER BY c.kind) matched_by
    FROM account_contact_evidence c GROUP BY c.contact_id
      HAVING bool_and((c.ownership->>'ownerCount')::bigint<=1) AND count(DISTINCT c.ownership->>'customerId')=1
  ), account_latest_links AS (
    SELECT DISTINCT ON(body#>>'{result,contactId}') body->'result' decision FROM ${table}
    WHERE kind='servicecommands' AND body->>'kind'='contact.link'
    ORDER BY body#>>'{result,contactId}',(body#>>'{result,version}')::bigint DESC
  ), account_link_lookup AS MATERIALIZED (
    SELECT coalesce(jsonb_object_agg(decision->>'contactId',decision),'{}'::jsonb) decisions
    FROM account_latest_links WHERE decision->>'contactId' IS NOT NULL
  ), canonical_contact_matches AS MATERIALIZED (
    SELECT c.contact_id,c.body->>'scope' scope,c.body->>'externalContactId' external_contact_id,c.customer_id,
      c.body->>'observedAt' contact_observed_at,
      coalesce(d.manifest->>'sourceObservedAt',d.manifest->>'lastSuccessfulAt') directory_observed_at,
      d.manifest->>'activeGeneration' directory_generation,c.matched_by
    FROM account_identifier_matches c
      CROSS JOIN account_roster_complete d CROSS JOIN account_link_lookup l
    WHERE c.primary_match AND c.body->>'origin'='gallabox_api'
      AND nullif(c.body->>'scope','') IS NOT NULL
      AND c.body->>'externalContactId' ~ '^[a-zA-Z0-9_-]{1,120}$'
      AND c.body->>'observedAt' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
      AND c.body->>'matchState' IN ('pending','unmatched','matched')
      AND coalesce(c.body->>'multiplePhones','false')='false' AND coalesce(c.body->>'multipleEmails','false')='false'
      AND coalesce(c.body->'reviewedPhoneProof','null'::jsonb)='null'::jsonb
      AND coalesce(c.body->'reviewedNativeSenderProof','null'::jsonb)='null'::jsonb
      AND (nullif(c.body->>'customerId','') IS NULL OR c.body->>'customerId'=c.customer_id)
      AND (NOT coalesce(l.decisions ? c.contact_id,false) OR (l.decisions->c.contact_id)->>'operation'='revert')
      AND NOT EXISTS(SELECT 1 FROM ${table} t WHERE t.kind='serviceconversations' AND t.body->>'source'='gallabox'
        AND t.body->>'scope'=c.body->>'scope' AND t.body#>>'{sourceMetadata,externalContactId}'=c.body->>'externalContactId'
        AND (coalesce(t.body#>'{sourceMetadata,captureIdentityConflict}','false'::jsonb) NOT IN ('false'::jsonb,'null'::jsonb)
          OR t.body#>>'{sourceMetadata,identityMatch,state}'='needs_revalidation'
          OR (nullif(t.body->>'customerId','') IS NOT NULL AND t.body->>'customerId'<>c.customer_id)))
  )`;
}

export async function canonicalContactPopulationAvailable(store) {
  return store.query(`WITH ${canonicalContactIdentityCtes()}
    SELECT EXISTS(SELECT 1 FROM account_roster_complete)`);
}

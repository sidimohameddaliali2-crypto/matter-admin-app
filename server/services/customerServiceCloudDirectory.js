import {searchNutritionRoster} from './customerServiceHostedRoster.js';
import {cloudInbox,cloudSqlText as lit} from './customerServiceCloudStore.js';
import {getServiceCapabilities,serviceId,serviceError} from './customerServicePolicy.js';
import {getScopedServiceIssues} from './customerServiceWorkflow.js';
import {captureRange} from './customerServiceCaptureFormat.js';
import {SERVICE_CATEGORY_IDS} from '../config/customerServiceCategories.js';
import {verifiedSourceAccount,verifiedSourceAccountRecords} from './customerServiceAccountIdentity.js';
const table='gallabox_private.inbox_record';
// Only the reconciled MySQL users.id observation establishes the upstream user key.
export function upstreamUserId(customer) {
 const value = customer.matterCustomerId;
 return typeof value === 'string' && value && customer.customerId === 'matter:' + value &&
   customer.eligibleForAutomaticMatching !== false && customer.sourceStates?.nutritionDatabase?.state === 'available' &&
   customer.sourceStates.nutritionDatabase.eligibleForAutomaticMatching !== false ? value : null;
}
const fields=c=>({user_id:upstreamUserId(c),key:c.customerId,customerId:c.customerId,name:c.name||'Name not recorded',email:c.email||'',phone:c.phone||'',source:c.source,sourceObservedAt:c.sourceObservedAt});
function scope(actor,profile,filters){
 const caps=getServiceCapabilities(actor,profile);if(!caps.view)throw serviceError('Active customer-service membership required.',403);
 const user=lit(serviceId(actor._id)),conditions=[];
 if(!caps.supervise)conditions.push(`(EXISTS(SELECT 1 FROM ${table} i JOIN ${table} a ON a.kind IN ('servicereviews','serviceactions') AND a.body->>'issueId'=i.id WHERE i.kind='serviceissues' AND i.body->>'conversationId'=c.id AND (a.body->>'reviewerId'=${user} OR a.body->>'ownerId'=${user})) OR EXISTS(SELECT 1 FROM ${table} r WHERE r.kind='servicerequests' AND r.body->>'conversationId'=c.id AND r.body->>'ownerId'=${user}))`);
 if(filters.categoryId){if(!SERVICE_CATEGORY_IDS.includes(filters.categoryId))throw serviceError('Choose a known category.',400);conditions.push(`EXISTS(SELECT 1 FROM ${table} i WHERE i.kind='serviceissues' AND i.body->>'conversationId'=c.id AND i.body->'categoryIds' ? ${lit(filters.categoryId)})`);}
 if(filters.from||filters.to){const range=captureRange({from:filters.from||'1900-01-01',to:filters.to||'9999-12-31'});if(filters.from)conditions.push(`c.body->>'lastMessageAt'>=${lit(range.from.toISOString())}`);if(filters.to)conditions.push(`c.body->>'lastMessageAt'<${lit(range.to.toISOString())}`);}
 return {caps,cte:`WITH contacts AS MATERIALIZED(SELECT id,body FROM ${table} WHERE kind='servicesourcecontacts'), links AS(SELECT DISTINCT ON(body#>>'{result,contactId}') body->'result' decision FROM ${table} WHERE kind='servicecommands' AND body->>'kind'='contact.link' ORDER BY body#>>'{result,contactId}',(body#>>'{result,version}')::bigint DESC), assigned AS(SELECT c.id,c.body,CASE WHEN l.decision IS NOT NULL AND l.decision->>'operation'<>'revert' THEN l.decision->>'customerId' ELSE c.body->>'customerId' END customer_id,(l.decision IS NOT NULL AND l.decision->>'operation'<>'revert') navigation_override FROM ${table} c LEFT JOIN links l ON l.decision->>'scope'=c.body->>'scope' AND l.decision->>'externalContactId'=c.body#>>'{sourceMetadata,externalContactId}' WHERE c.kind='serviceconversations' ${conditions.length?'AND '+conditions.join(' AND '):''})`};
}
async function snapshot(store){const manifest=await store.query(`SELECT body FROM ${table} WHERE kind='servicecustomerdirectorystates' AND body->>'key'='matter_customer_directory' LIMIT 1;`);return {generation:manifest?.activeGeneration||'__unavailable__',source:{state:manifest?.activeGeneration?(manifest.status==='ready'?'available':'stale'):'unavailable',message:'Saved canonical customer directory',coverage:manifest?.report?.coverage||'unknown',observedAt:manifest?.sourceObservedAt||manifest?.lastSuccessfulAt||null,automaticSupabaseSync:manifest?.report?.automaticRefresh?.supabase===true}};}
async function unchanged(store,before){if((await snapshot(store)).generation!==before.generation)throw serviceError('Customer directory refreshed. Reload to see the current snapshot.',409);}
function currentCustomer(store,customerId,snap) {
 return store.query(`SELECT body FROM ${table} WHERE kind='servicecustomers' AND body->>'customerId'=${lit(customerId)} AND body->>'active'='true' AND body->>'generation'=${lit(snap.generation)} LIMIT 1;`);
}

// Creation can precede the first assignment. This internal lookup returns only
// the proven ticket key and never authorizes a customer profile read.
export async function verifiedTicketUserId({store,conversation,nutritionRoster=cloudInbox()?.nutritionRoster}) {
 const identity = await verifiedSourceAccount({store,conversation});
 if (!identity) return null;
 if (nutritionRoster) return (await nutritionRoster.read()).accounts.get(identity.customerId)?.user_id || null;
 const snap = await snapshot(store);
 if (snap.source.state !== 'available') return null;
 const customer = await currentCustomer(store,identity.customerId,snap);
 await unchanged(store,snap);
 return customer ? upstreamUserId(customer) : null;
}

async function resolvedScope(store,cte,customerId){
 // Recover an older blank anchor only after the ordinary assignment scope has
 // admitted that exact thread. A matching source contact narrows the candidates;
 // the shared source proof still rejects ambiguous, stale or overridden groups.
 const proofFields=alias=>`jsonb_build_object('_id',${alias}.id,'source',${alias}.body->'source','scope',${alias}.body->'scope','customerId',${alias}.body->'customerId',
  'sourceMetadata',jsonb_build_object('externalContactId',${alias}.body#>'{sourceMetadata,externalContactId}',
   'identityMatch',${alias}.body#>'{sourceMetadata,identityMatch}','captureIdentityConflict',${alias}.body#>'{sourceMetadata,captureIdentityConflict}'))`;
 const evidence=await store.query(`SET LOCAL jit=off; ${cte}, candidates AS(
  SELECT s.id,s.body FROM assigned s WHERE COALESCE(s.customer_id,'')='' AND NOT s.navigation_override AND s.body->>'source'='gallabox'
  AND EXISTS(SELECT 1 FROM contacts c WHERE c.body->>'scope'=s.body->>'scope'
   AND c.body->>'externalContactId'=s.body#>>'{sourceMetadata,externalContactId}'
   AND c.body->>'matchState'='matched' ${customerId===undefined?'':`AND c.body->>'customerId'=${lit(customerId)}`})),
 native_groups AS(SELECT DISTINCT body->>'scope' scope,body#>>'{sourceMetadata,externalContactId}' contact_id FROM candidates),
 source_threads AS(SELECT c.id,c.body FROM ${table} c JOIN native_groups g ON g.scope=c.body->>'scope'
  AND g.contact_id=c.body#>>'{sourceMetadata,externalContactId}' WHERE c.kind='serviceconversations' AND c.body->>'source'='gallabox'),
 source_contacts AS(SELECT c.id,c.body FROM contacts c JOIN native_groups g ON g.scope=c.body->>'scope' AND g.contact_id=c.body->>'externalContactId')
 SELECT jsonb_build_object('candidates',COALESCE((SELECT jsonb_agg(${proofFields('c')}) FROM candidates c),'[]'),
  'threads',COALESCE((SELECT jsonb_agg(${proofFields('c')} ORDER BY c.id) FROM source_threads c),'[]'),
  'contacts',COALESCE((SELECT jsonb_agg(jsonb_build_object('_id',id,'scope',body->'scope','externalContactId',body->'externalContactId','customerId',body->'customerId','matchState',body->'matchState')) FROM source_contacts),'[]'),
  'decisions',COALESCE((SELECT jsonb_agg(decision) FROM links WHERE decision->>'contactId' IN(SELECT id FROM source_contacts)),'[]'));`);
 const groupKey=(row,contact=false)=>JSON.stringify([row.scope,contact?row.externalContactId:row.sourceMetadata.externalContactId]);
 const byGroup=(rows,contact=false)=>{const grouped=new Map();for(const row of rows){const key=groupKey(row,contact);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(row);}return grouped;};
 const threads=byGroup(evidence.threads),contacts=byGroup(evidence.contacts,true),decisions=new Map(evidence.decisions.map(d=>[d.contactId,d]));
 const recovered=[],groups=new Map();
 for(const conversation of evidence.candidates){
  const key=groupKey(conversation);
  if(!groups.has(key)){
   const sourceContacts=contacts.get(key)||[],decision=sourceContacts.length===1?decisions.get(String(sourceContacts[0]._id)):null;
   groups.set(key,verifiedSourceAccountRecords({conversation,threads:threads.get(key)||[],contacts:sourceContacts,navigation:{linkOverride:Boolean(decision&&decision.operation!=='revert')}}));
  }
  const identity=groups.get(key);
  if(identity&&(customerId===undefined||identity.customerId===customerId))recovered.push({id:String(conversation._id),customerId:identity.customerId});
 }
 return `${cte}, recovered AS(SELECT item->>'id' id,item->>'customerId' customer_id FROM jsonb_array_elements(${lit(JSON.stringify(recovered))}::jsonb) item),
  scoped AS(SELECT s.id,s.body,CASE WHEN COALESCE(s.customer_id,'')='' AND NOT s.navigation_override THEN COALESCE(r.customer_id,s.customer_id) ELSE s.customer_id END customer_id,
   s.navigation_override FROM assigned s LEFT JOIN recovered r ON r.id=s.id)`;
}
export async function cloudCustomerDirectory({store,actor,profile,view='customers',page=1,pageSize=50,q='',filters={},subscriptionStatus='',rosterOnly=false,subscriptionSource,nutritionRoster=cloudInbox()?.nutritionRoster}){
 const {caps,cte:assigned}=scope(actor,profile,filters),search=lit(q.toLowerCase()),filtered=Boolean(filters.from||filters.to||filters.categoryId);
 const cte=await resolvedScope(store,assigned);
 if(typeof subscriptionStatus!=='string'||subscriptionStatus.length>80)throw serviceError('Invalid subscription status.',400);
 const live = view==='customers' && subscriptionSource ? await subscriptionSource.index() : null;
 if(subscriptionStatus && live?.source.state!=='available')throw serviceError('Live subscription status is unavailable. Clear the status filter to search all permitted users.',503);
 if(nutritionRoster && rosterOnly && view==='customers'){
  const {accounts,source}=await nutritionRoster.read();
  const scoped=await store.query(`SET LOCAL jit=off; ${cte} SELECT jsonb_build_object(
    'linked',COALESCE(jsonb_agg(DISTINCT customer_id) FILTER(WHERE COALESCE(customer_id,'')<>''),'[]'),
    'unmatchedConversations',count(*) FILTER(WHERE COALESCE(customer_id,'')=''),
    'unmatchedContacts',count(DISTINCT concat(body->>'source',':',body->>'scope',':',coalesce(body#>>'{sourceMetadata,externalContactId}',id))) FILTER(WHERE COALESCE(customer_id,'')='')) FROM scoped;`);
  const results=searchNutritionRoster({accounts,linked:new Set(scoped.linked),restricted:!caps.supervise||filtered,
    q,status:subscriptionStatus,subscriptionIndex:live,page,pageSize});
  const keys=results.records.map(r=>r.customerId);
  const issueIds=await store.query(`SELECT coalesce(json_agg(id),'[]') FROM ${table} WHERE kind='serviceissues'
    AND body->>'customerId' IN(SELECT jsonb_array_elements_text(${lit(JSON.stringify(keys))}::jsonb));`);
  const details=await getScopedServiceIssues({actor,profile,filters,issueIds});
  return {records:results.records.map(r=>({...r,issues:details.filter(i=>i.customerId===r.customerId)})),
    total:results.total,page:results.page,pageSize,source,subscriptionSource:live?.source,
    counts:{directoryCustomers:results.directoryCustomers,linkedCustomers:results.linkedCustomers,
      unmatchedContacts:scoped.unmatchedContacts,unmatchedConversations:scoped.unmatchedConversations}};
 }
 const snap=await snapshot(store);
 const verifiedRoster = "body->>'customerId'=concat('matter:',body->>'matterCustomerId') AND coalesce(body->>'matterCustomerId','')<>'' AND body#>>'{sourceStates,nutritionDatabase,state}'='available' AND coalesce(body->>'eligibleForAutomaticMatching','true')<>'false' AND coalesce(body#>>'{sourceStates,nutritionDatabase,eligibleForAutomaticMatching}','true')<>'false'";
 const base=`kind='servicecustomers' AND body->>'active'='true' AND body->>'generation'=${lit(snap.generation)} ${rosterOnly?'AND '+verifiedRoster:''} ${!caps.supervise||filtered?"AND body->>'customerId' =ANY(ARRAY(SELECT DISTINCT customer_id FROM scoped))":''}`;
 const matchingIds = subscriptionStatus ? [...live.byUser].filter(([,plans])=>plans.some(plan=>plan.status.toLowerCase()===subscriptionStatus.toLowerCase())).map(([id])=>'matter:'+id) : [];
 const statusCondition=subscriptionStatus?` AND (${verifiedRoster}) AND body->>'customerId' IN (SELECT jsonb_array_elements_text(${lit(JSON.stringify(matchingIds))}::jsonb))`:'';
 const match=`(${search}='' OR position(${search} in lower(coalesce(body->>'name','')||' '||coalesce(body->>'email','')||' '||coalesce(body->>'phone','')||' '||coalesce(body->>'customerId','')))>0)`;
 const groups=`SELECT g.*,sc.contact_id,sc.contact,sc.contact_count FROM(SELECT concat(body->>'source',':',body->>'scope',':',coalesce(body#>>'{sourceMetadata,externalContactId}',id)) key,(array_agg(body))[1] conversation,array_agg(id) conversation_ids FROM scoped WHERE coalesce(customer_id,'')='' GROUP BY concat(body->>'source',':',body->>'scope',':',coalesce(body#>>'{sourceMetadata,externalContactId}',id)))g LEFT JOIN LATERAL(SELECT count(*) contact_count,CASE WHEN count(*)=1 THEN min(id) END contact_id,CASE WHEN count(*)=1 THEN (array_agg(body))[1] END contact FROM contacts sc WHERE sc.body->>'scope'=g.conversation->>'scope' AND sc.body->>'externalContactId'=g.conversation#>>'{sourceMetadata,externalContactId}')sc ON true`;
 const counts=await store.query(`SET LOCAL jit=off; ${cte} SELECT jsonb_build_object('directoryCustomers',(SELECT count(*) FROM ${table} WHERE ${base}),'linkedCustomers',(SELECT count(*) FROM ${table} WHERE ${base} AND body->>'customerId' =ANY(ARRAY(SELECT DISTINCT customer_id FROM scoped))),'unmatchedContacts',(SELECT count(DISTINCT concat(body->>'source',':',body->>'scope',':',coalesce(body#>>'{sourceMetadata,externalContactId}',id))) FROM scoped WHERE coalesce(customer_id,'')=''),'unmatchedConversations',(SELECT count(*) FROM scoped WHERE coalesce(customer_id,'')=''));`);
 const where=view==='unmatched'?`(${search}='' OR position(${search} in lower(coalesce(contact->>'name',conversation->>'customerName','')||' '||coalesce(contact->>'email','')||' '||coalesce(contact->>'phone','')))>0)`:match;
 const from=view==='unmatched'?`(${groups})g`:`${table} directory`,total=Number(await store.query(`SET LOCAL jit=off; ${cte} SELECT count(*) FROM ${from} WHERE ${view==='customers'?base+statusCondition+' AND ':''}${where};`)),actualPage=Math.min(page,Math.max(1,Math.ceil(total/pageSize)));
 const rows=await store.query(`SET LOCAL jit=off; ${cte} SELECT coalesce(jsonb_agg(x),'[]') FROM(SELECT ${view==='customers'?"body,EXISTS(SELECT 1 FROM scoped s WHERE s.customer_id=directory.body->>'customerId') AS linked":'*'} FROM ${from} WHERE ${view==='customers'?base+statusCondition+' AND ':''}${where} ORDER BY ${view==='customers'?"body->>'name',body->>'customerId'":"coalesce(contact->>'name',conversation->>'customerName'),key"} LIMIT ${pageSize} OFFSET ${(actualPage-1)*pageSize})x;`);
 const pageReferences=view==='customers'?rows.map(r=>r.body.customerId):rows.flatMap(r=>r.conversation_ids);
 const issueIds=await store.query(`SELECT coalesce(json_agg(id),'[]') FROM ${table} WHERE kind='serviceissues' AND body->>${lit(view==='customers'?'customerId':'conversationId')} IN(SELECT jsonb_array_elements_text(${lit(JSON.stringify(pageReferences))}::jsonb));`);
 const details=await getScopedServiceIssues({actor,profile,filters,issueIds});
 const records=rows.map(row=>{if(view==='customers'){const c=row.body,related=details.filter(i=>i.customerId===c.customerId);const userId=upstreamUserId(c);return {...fields(c),subscriptions:live?.byUser.get(userId)||[],subscriptionState:userId?live?.source.state||'unavailable':'unverified',issues:related,matchState:row.linked?'linked_identity_unverified':'no_linked_conversations'};}return {key:row.key,sourceContactId:row.contact_id,customerId:'',name:row.contact?.name||row.conversation.customerName||'Name not recorded',email:row.contact?.email||'',phone:row.contact?.phone||'',subscriptions:[],source:row.conversation.source,matchState:Number(row.contact_count)>1?'ambiguous':row.contact?.matchState==='matched'?'linked_identity_unverified':row.contact?.matchState||'unmatched',issues:details.filter(i=>row.conversation_ids.includes(String(i.conversationId)))};});
 await unchanged(store,snap);return {records,total,page:actualPage,pageSize,counts,source:snap.source,subscriptionSource:live?.source};
}
export async function cloudCustomerContext({store,actor,profile,customerId,filters={},conversationOffset=0,subscriptionSource,nutritionRoster=cloudInbox()?.nutritionRoster}){
 if(!['string','number'].includes(typeof conversationOffset)||
  (typeof conversationOffset==='string'&&!/^\d+$/.test(conversationOffset))||
  !Number.isSafeInteger(Number(conversationOffset))||Number(conversationOffset)<0||Number(conversationOffset)>1000000)
  throw serviceError('Invalid conversation history page.',400);
 const offset=Number(conversationOffset),{caps,cte:assigned}=scope(actor,profile,filters);
 const scoped=await resolvedScope(store,assigned,customerId);
 const cte=`${scoped}, customer_scoped AS(SELECT id,body,navigation_override FROM scoped WHERE customer_id=${lit(customerId)})`;
 if(!caps.supervise&&!await store.query(`SET LOCAL jit=off; ${cte} SELECT EXISTS(SELECT 1 FROM customer_scoped);`))
  throw serviceError('Only your assigned customer records are available.',403);
 const snap=await snapshot(store);
 const saved=await currentCustomer(store,customerId,snap);
 const roster=nutritionRoster && customerId.startsWith('matter:') ? await nutritionRoster.read() : null;
 const customer=roster ? roster.accounts.get(customerId) : saved;
 const source=roster?.source||snap.source;
 if(!customer)throw serviceError('Customer not found in the current directory.',404);
 const related=await getScopedServiceIssues({actor,profile,filters,customerId});
 // Reuse the same staff-scoped customer relation. These are captured source
 // observations; a navigation override never grants operational authority.
 const history=await store.query(`${cte} SELECT jsonb_build_object('count',(SELECT count(*) FROM customer_scoped),
  'records',COALESCE((SELECT jsonb_agg(row) FROM (
   SELECT id,body->>'source' AS source,body->>'externalConversationId' AS "externalConversationId",
    body->>'customerName' AS "customerName",body->>'lastMessageAt' AS "lastMessageAt",
    COALESCE(body#>>'{sourceMetadata,providerInbox,status}','unknown') AS "providerStatus",
    CASE WHEN navigation_override THEN 'navigation_override'
     WHEN COALESCE(body#>'{sourceMetadata,captureIdentityConflict}','false'::jsonb) NOT IN ('false'::jsonb,'null'::jsonb) THEN 'conflict'
     WHEN body#>>'{sourceMetadata,identityMatch,state}'='needs_revalidation' THEN 'needs_revalidation'
     WHEN body#>>'{sourceMetadata,identityMatch,kind}'='current_contact' THEN 'current_contact_recorded'
     ELSE 'unverified' END AS "identityState",
    navigation_override AS "navigationOverride"
   FROM customer_scoped ORDER BY body->>'lastMessageAt' DESC NULLS LAST,id DESC LIMIT 26 OFFSET ${offset}
  ) row),'[]'::jsonb));`);
 const user_id=roster ? customer.user_id : upstreamUserId(customer);
 const plans=subscriptionSource ? await subscriptionSource.account(user_id) : {};
 await unchanged(store,snap);
 return {
  customer:{user_id,customerId,name:customer.name,email:customer.email,phone:customer.phone},
  ...plans,
  operationalProfiles:(saved?.deliveryProfiles||[]).filter(p=>p.matterCustomerId===user_id&&p.matterCustomerId).map(p=>({customerId:p.customerId,subscriptionId:p.matterSubscriptionId||null})),
  conversations:history.records.slice(0,25),conversationsHasMore:history.records.length>25,
  conversationsNextOffset:history.records.length>25?offset+25:null,conversationOffset:offset,conversationCount:Number(history.count),
  issues:related,source,sourceState:source.state,
  observedAt:customer.sourceObservedAt||snap.source.observedAt,
  matchState:Number(history.count)>0?'linked_identity_unverified':'no_linked_conversations'
 };
}

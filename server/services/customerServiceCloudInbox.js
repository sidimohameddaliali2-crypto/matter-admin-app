import {withConversationHistory,conversationSessions} from './customerServiceConversationHistory.js';
import {conversationNavigationLink} from './customerServiceContactLinks.js';
import {verifiedSourceAccount} from './customerServiceAccountIdentity.js';
import {canonicalContactIdentityCtes} from './customerServiceContactIdentityRead.js';
import {currentProviderInbox,inboxFilters} from './customerServiceProviderInbox.js';
import {cloudSqlText as lit} from './customerServiceCloudStore.js';
import {getServiceCapabilities,serviceError,serviceId} from './customerServicePolicy.js';
import {captureRange} from './customerServiceCaptureFormat.js';
import {SERVICE_CATEGORY_IDS} from '../config/customerServiceCategories.js';
import {publicConversation,publicMessage} from './customerServiceInbox.js';
const table='gallabox_private.inbox_record';
const isId=x=>/^[a-f0-9]{24}$/i.test(String(x||''));
const access=(actor,profile)=>{const caps=getServiceCapabilities(actor,profile);if(!caps.view)throw serviceError('Active customer-service membership required.',403);return caps;};
function size(value,fallback,max){if(value===undefined)return fallback;const n=Number(value);if(!Number.isInteger(n)||n<1||n>max)throw serviceError('Invalid page size.',400);return n;}
function decode(value,kind){if(!value)return null;try{if(typeof value!=='string'||value.length>1000)throw Error();const c=JSON.parse(Buffer.from(value,'base64url'));if(c.kind!==kind||!isId(c.id)||c.at!==null&&!Number.isFinite(Date.parse(c.at)))throw Error();return c;}catch{throw serviceError('Invalid conversation page cursor.',400);}}
const encode=(kind,row,field)=>Buffer.from(JSON.stringify({kind,id:row._id,at:row[field]||null})).toString('base64url');
const array=(query)=>`COALESCE((SELECT jsonb_agg(v) FROM (${query}) sub(v)),'[]'::jsonb)`;
const blindSql=actor=>`SELECT body->>'issueId' FROM ${table} WHERE kind='servicereviews' AND body->>'reviewerId'=${lit(serviceId(actor._id))} AND body->>'sampleType'='calibration' AND COALESCE(jsonb_array_length(body->'revisions'),0)=0`;
export function cloudInboxSourceGroupSql(source='native'){
 if(!['native','history','all'].includes(source))throw serviceError('Invalid source.',400);
 return `SELECT (array_agg(body ORDER BY id))[1] || jsonb_build_object(
   'providerInbox',(array_agg(body#>'{sourceMetadata,providerInbox}' ORDER BY body#>>'{sourceMetadata,providerInbox,observedAt}' DESC NULLS LAST))[1],
   'lastMessageAt',max(body->>'lastMessageAt'),'threadCount',count(*),'groupCustomerIds',array_agg(DISTINCT body->>'customerId'),
   'groupIdentityConflict',bool_or(COALESCE(body#>'{sourceMetadata,captureIdentityConflict}','false'::jsonb) NOT IN ('false'::jsonb,'null'::jsonb))) anchor,
   array_agg(id ORDER BY id) ids, max(nullif(body->>'customerId','')) captured_id,
   count(DISTINCT nullif(body->>'customerId',''))=1
     AND bool_or(nullif(body->>'customerId','') IS NOT NULL AND body#>>'{sourceMetadata,identityMatch,kind}'='current_contact')
     AND NOT bool_or(COALESCE(body#>>'{sourceMetadata,identityMatch,state}','')='needs_revalidation') AS current_identity
 FROM ${table} WHERE kind='serviceconversations' AND body->>'source' ${source==='all'?"IN ('gallabox','gallabox_history')":'='+lit(source==='native'?'gallabox':'gallabox_history')}
 GROUP BY body->>'source',body->>'scope',CASE WHEN body->>'source'='gallabox' THEN COALESCE(body#>>'{sourceMetadata,externalContactId}',id) ELSE id END`;
}
export function createCloudInboxReader(store){return {
 async list({actor,profile,filters={}}){
  access(actor,profile);const limit=size(filters.limit,50,100),source=filters.source||'native';if(!['native','history','all'].includes(source))throw serviceError('Invalid source.',400);
  const inbox=inboxFilters(filters),conditions=[];
  if(filters.identity !== undefined){
    if(filters.identity!=='unlinked')throw serviceError('Unknown contact filter.',400);
    conditions.push(`nullif(b->>'customerId','') IS NULL`);
  }
  if(inbox.status!=='all')conditions.push(`COALESCE(b#>>'{providerInbox,status}','unknown')=${lit(inbox.status)}`);
  if(inbox.assignment==='mine')conditions.push(`EXISTS(SELECT 1 FROM gallabox_private.staff_directory d WHERE d.id=${lit(serviceId(actor._id))} AND d.active AND d.account_id=split_part(b->>'scope',':',1) AND d.provider_id=b#>>'{providerInbox,assigneeId}' AND lower(COALESCE(b#>>'{providerInbox,assigneeType}',''))='user')`);
  else if(inbox.assignment!=='all')conditions.push(`COALESCE(b#>>'{providerInbox,assignment}','unknown')=${lit(inbox.assignment)}`);
if(filters.q){if(typeof filters.q!=='string'||filters.q.length>200)throw serviceError('Search is limited to 200 characters.',400);const q=lit(filters.q.trim().toLowerCase());conditions.push(`(position(${q} in lower(COALESCE(b->>'customerName','')))>0 OR position(${q} in lower(COALESCE(b->>'customerId','')))>0 OR position(${q} in lower(COALESCE(b->>'externalConversationId','')))>0)`);}
  try{if(!inbox.backlog&&(filters.from||filters.to)){const range=captureRange({from:filters.from||'1900-01-01',to:filters.to||'9999-12-31'});if(filters.from)conditions.push(`(b->>'lastMessageAt')::timestamptz>=${lit(range.from.toISOString())}::timestamptz`);if(filters.to)conditions.push(`(b->>'lastMessageAt')::timestamptz<${lit(range.to.toISOString())}::timestamptz`);}}catch{throw serviceError('Provide a valid Dubai date range.',400);}
  if(filters.categoryId){if(!SERVICE_CATEGORY_IDS.includes(filters.categoryId))throw serviceError('Choose a known category.',400);conditions.push(`EXISTS(SELECT 1 FROM ${table} i WHERE i.kind='serviceissues' AND i.body->>'conversationId'=ANY(ids) AND i.body->'categoryIds' ? ${lit(filters.categoryId)}) AND NOT EXISTS(SELECT 1 FROM ${table} i WHERE i.kind='serviceissues' AND i.body->>'conversationId'=ANY(ids) AND i.id IN (${blindSql(actor)}))`);}
  const matchingConditions=[...conditions];
  const boundary=decode(filters.cursor,'conversations');if(boundary)conditions.push(boundary.at===null?`(b->>'lastMessageAt' IS NULL AND b->>'_id'<${lit(boundary.id)})`:`(b->>'lastMessageAt'<${lit(boundary.at)} OR (b->>'lastMessageAt'=${lit(boundary.at)} AND b->>'_id'<${lit(boundary.id)}) OR b->>'lastMessageAt' IS NULL)`);
  const result=await store.query(`SET LOCAL jit=off; WITH ${canonicalContactIdentityCtes()}, canonical_contact_lookup AS MATERIALIZED (
 SELECT COALESCE(jsonb_object_agg(jsonb_build_array(scope,external_contact_id)::text,customer_id),'{}'::jsonb) customer_ids
 FROM canonical_contact_matches), source_groups AS (
 ${cloudInboxSourceGroupSql(source)}
 ), matched_contacts AS (
 SELECT body->>'scope' scope,body->>'externalContactId' contact,min(id) contact_id,min(body->>'customerId') customer_id
 FROM ${table} WHERE kind='servicesourcecontacts'
 GROUP BY body->>'scope',body->>'externalContactId'
 HAVING count(*)=1 AND bool_and(COALESCE(body->>'matchState','')='matched')
 ), matched_contact_lookup AS MATERIALIZED (
 SELECT COALESCE(jsonb_object_agg(jsonb_build_array(scope,contact)::text,
   jsonb_build_object('contact_id',contact_id,'customer_id',customer_id)),'{}'::jsonb) contacts
 FROM matched_contacts WHERE nullif(scope,'') IS NOT NULL AND nullif(contact,'') IS NOT NULL
 ), latest_links AS (
 SELECT DISTINCT ON (body#>>'{result,contactId}') body#>>'{result,contactId}' contact_id,body->'result' decision
 FROM ${table} WHERE kind='servicecommands' AND body->>'kind'='contact.link'
 ORDER BY body#>>'{result,contactId}',(body#>>'{result,version}')::bigint DESC
 ), latest_link_lookup AS MATERIALIZED (
 SELECT COALESCE(jsonb_object_agg(contact_id,decision),'{}'::jsonb) decisions
 FROM latest_links WHERE contact_id IS NOT NULL
 ), contact_groups AS (
 SELECT g.*,c.contacts->(jsonb_build_array(g.anchor->>'scope',g.anchor#>>'{sourceMetadata,externalContactId}')::text) matched_contact
 FROM source_groups g CROSS JOIN matched_contact_lookup c
 ), grouped AS (
 SELECT g.ids,g.anchor || jsonb_build_object('customerId',CASE
   WHEN g.anchor->>'source'='gallabox_history' THEN g.captured_id
   WHEN g.current_identity AND g.anchor->>'groupIdentityConflict'='false'
     AND g.matched_contact->>'customer_id'=g.captured_id
     AND (NOT COALESCE(l.decisions ? (g.matched_contact->>'contact_id'),false)
       OR l.decisions->(g.matched_contact->>'contact_id')->>'operation'='revert') THEN g.captured_id
   WHEN g.anchor->>'source'='gallabox' THEN recovered.customer_ids->>(jsonb_build_array(g.anchor->>'scope',g.anchor#>>'{sourceMetadata,externalContactId}')::text)
 END) b FROM contact_groups g
 CROSS JOIN latest_link_lookup l
 CROSS JOIN canonical_contact_lookup recovered
 ), matching AS(SELECT * FROM grouped ${matchingConditions.length?'WHERE '+matchingConditions.join(' AND '):''}), page AS(SELECT * FROM grouped ${conditions.length?'WHERE '+conditions.join(' AND '):''} ORDER BY b->>'lastMessageAt' DESC NULLS LAST,b->>'_id' DESC LIMIT ${limit+1}), selected AS(SELECT * FROM page LIMIT ${limit}), threads AS(SELECT unnest(ids) id FROM selected)
 SELECT jsonb_build_object('matchedCount',(SELECT count(*) FROM matching),'mineIdentityAvailable',${inbox.assignment==='mine'?`EXISTS(SELECT 1 FROM gallabox_private.staff_directory WHERE id=${lit(serviceId(actor._id))} AND active)`:'null'},'groups',${array('SELECT b || jsonb_build_object(\'threadIds\',ids) FROM page')},'issues',${array(`SELECT body FROM ${table} WHERE kind='serviceissues' AND body->>'conversationId' IN (SELECT id FROM threads) ORDER BY id`)},'last',${array(`SELECT DISTINCT ON (body->>'conversationId') body FROM ${table} WHERE kind='servicemessages' AND body->>'conversationId' IN (SELECT id FROM threads) AND body->>'authorType'='customer' ORDER BY body->>'conversationId',body->>'sentAt' DESC,id DESC`)},'blind',COALESCE((SELECT jsonb_agg(id) FROM (${blindSql(actor)}) r(id)),'[]'::jsonb));`);
  const blind=new Set(result.blind),hasMore=result.groups.length>limit,page=result.groups.slice(0,limit);
  return {matchedCount:result.matchedCount==null?null:Number(result.matchedCount),countBasis:'captured_contact_channel_groups',providerPopulationComplete:false,mineIdentityAvailable:result.mineIdentityAvailable??null,...(inbox.assignment==='mine'&&!result.mineIdentityAvailable?{queueUnavailableReason:'No active verified Gallabox identity is linked to this staff login.'}:{}),conversations:page.map(c=>{const members=new Set(c.threadIds),own=result.issues.filter(i=>members.has(i.conversationId)),hidden=own.some(i=>blind.has(i._id)),last=result.last.filter(m=>members.has(m.conversationId)).sort((a,b)=>Date.parse(b.sentAt)-Date.parse(a.sentAt))[0];return {...publicConversation(c),threadCount:c.threadCount,groupingUnverified:c.source==='gallabox_history',issueId:own[0]?._id||null,summary:hidden?'':own[0]?.summary||'',categoryIds:hidden?[]:[...new Set(own.flatMap(i=>i.categoryIds||[]))],independentCalibration:hidden,lastMessage:last?{_id:last._id,conversationId:last.conversationId,text:last.text,type:last.type,authorType:last.authorType,sentAt:last.sentAt}:null};}),hasMore,nextCursor:hasMore?encode('conversations',page.at(-1),'lastMessageAt'):null,storage:'supabase'};
 },
 async conversation({actor,profile,conversationId}){access(actor,profile);if(!isId(conversationId))throw serviceError('Invalid conversation ID.',400);const c=await store.record('serviceconversations',conversationId);if(!c)throw serviceError('Conversation not found.',404);return publicConversation(c);},
 async detail({actor,profile,conversationId,filters={}}){
  const caps=access(actor,profile);if(!isId(conversationId))throw serviceError('Invalid conversation ID.',400);const limit=size(filters.limit,100,200),boundary=decode(filters.cursor,`messages:${conversationId}`);
  const before=boundary?(boundary.at===null?` AND body->>'sentAt' IS NULL AND id<${lit(boundary.id)}`:` AND (body->>'sentAt'<${lit(boundary.at)} OR (body->>'sentAt'=${lit(boundary.at)} AND id<${lit(boundary.id)}))`):'';
  const result=await store.query(`WITH anchor AS(SELECT body b FROM ${table} WHERE kind='serviceconversations' AND id=${lit(conversationId)}), threads AS(SELECT id,body FROM ${table},anchor WHERE kind='serviceconversations' AND (id=${lit(conversationId)} OR (b->>'source'='gallabox' AND body->>'source'=b->>'source' AND body->>'scope'=b->>'scope' AND body#>>'{sourceMetadata,externalContactId}'=b#>>'{sourceMetadata,externalContactId}'))), issues AS(SELECT id,body FROM ${table} WHERE kind='serviceissues' AND body->>'conversationId' IN (SELECT id FROM threads))
 SELECT jsonb_build_object('anchor',(SELECT b FROM anchor),'threads',${array('SELECT body FROM threads ORDER BY id')},'messages',${array(`SELECT body FROM ${table} WHERE kind='servicemessages' AND body->>'conversationId' IN (SELECT id FROM threads) ${before} ORDER BY body->>'sentAt' DESC,id DESC LIMIT ${limit+1}`)},'issues',${array('SELECT body FROM issues ORDER BY id')},'actions',${array(`SELECT body FROM ${table} WHERE kind='serviceactions' AND body->>'issueId' IN (SELECT id FROM issues) ${caps.supervise?'':`AND body->>'ownerId'=${lit(serviceId(actor._id))}`} ORDER BY body->>'createdAt',id`)},'reviews',${array(`SELECT jsonb_build_object('issueId',body->>'issueId','blind',body->>'sampleType'='calibration' AND COALESCE(jsonb_array_length(body->'revisions'),0)=0) FROM ${table} WHERE kind='servicereviews' AND body->>'issueId' IN (SELECT id FROM issues) AND body->>'reviewerId'=${lit(serviceId(actor._id))}`)});`);
  if(!result.anchor)throw serviceError('Conversation not found.',404);const blind=result.reviews.some(r=>r.blind),actions=blind?[]:result.actions,owned=new Set([...result.reviews.map(r=>r.issueId),...actions.filter(a=>a.ownerId===serviceId(actor._id)).map(a=>a.issueId)]),page=result.messages.slice(0,limit),hasMore=result.messages.length>limit;
  const hasRecovery=await store.query("SELECT to_jsonb(to_regclass('gallabox_private.worker_job') IS NOT NULL);");
  if(hasRecovery&&page.length){const captures=await store.query(`SELECT COALESCE(jsonb_agg(x),'[]') FROM (SELECT scope,external_id,min(first_captured_at) AS captured_at FROM gallabox_private.provider_message WHERE (scope,external_id) IN (${page.filter(m=>m.scope&&m.externalMessageId).map(m=>'('+lit(m.scope)+','+lit(m.externalMessageId)+')').join(',')||"('','')"}) GROUP BY scope,external_id) x;`);const byId=new Map(captures.map(c=>[c.scope+'|'+c.external_id,c.captured_at]));for(const m of page)m.firstCapturedAt=byId.get(m.scope+'|'+m.externalMessageId)||null;}
  const recovery=hasRecovery&&result.anchor.source==='gallabox'&&result.anchor.sourceMetadata?.externalContactId?await store.query(`SELECT jsonb_build_object('pending',pending,'page',page,'lastSuccessAt',last_success_at,'hasError',error IS NOT NULL) FROM gallabox_private.worker_job WHERE lane='history' AND scope=${lit(result.anchor.scope)} AND contact_id=${lit(result.anchor.sourceMetadata.externalContactId)};`):null;
  const navigation=await conversationNavigationLink(store,result.anchor);
  const identity=await verifiedSourceAccount({store,conversation:result.anchor,threads:result.threads});
  const resolvedAnchor=identity?{...result.anchor,customerId:identity.customerId}:result.anchor;
  const historyIssues=await withConversationHistory(result.issues,{store});
  const sessions=await conversationSessions(result.threads,historyIssues,{store});
  return {sessions,conversation:{...navigation,sourceAccountMatched:Boolean(identity),...(identity?{navigationCustomerId:identity.customerId,identityConversationId:identity.identityConversationId,...(identity.identityBasis?{identityBasis:identity.identityBasis,directoryObservedAt:identity.directoryObservedAt,contactObservedAt:identity.contactObservedAt}:{} )}:{}),historyRecovery:recovery,...publicConversation({...resolvedAnchor,providerInbox:currentProviderInbox(result.threads),groupCustomerIds:result.threads.map(t=>t.customerId),groupIdentityConflict:result.threads.some(t=>t.sourceMetadata?.captureIdentityConflict)}),threadCount:result.threads.length,historyAnchorId:result.threads[0]._id},messages:page.reverse().map(publicMessage),issues:historyIssues.map(i=>({...blind?{_id:i._id,conversationId:i.conversationId,customerId:i.customerId,customerName:i.customerName,sourceRevision:i.sourceRevision,version:i.version,summary:'',categoryIds:[],outcome:'unknown',independentCalibration:true}:Object.fromEntries(Object.entries(i).filter(([k])=>k!=='sourceMetadata')),conversationHistory:i.conversationHistory,canCreateAction:!blind&&(caps.supervise||owned.has(i._id))})),actions,independentCalibration:blind,hasMore,nextCursor:hasMore?encode(`messages:${conversationId}`,page[0],'sentAt'):null,storage:'supabase'};
 }
};}

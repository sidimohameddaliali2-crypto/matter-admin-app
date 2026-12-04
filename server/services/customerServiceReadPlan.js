const types=new Set(['Result','ProjectSet','Append','Merge Append','Recursive Union','BitmapAnd','BitmapOr','Nested Loop','Merge Join','Hash Join','Seq Scan','Sample Scan','Gather','Gather Merge','Index Scan','Index Only Scan','Bitmap Index Scan','Bitmap Heap Scan','Tid Scan','Tid Range Scan','Subquery Scan','Function Scan','Table Function Scan','Values Scan','CTE Scan','Named Tuplestore Scan','WorkTable Scan','Foreign Scan','Custom Scan','Materialize','Memoize','Sort','Incremental Sort','Group','Aggregate','WindowAgg','Unique','SetOp','LockRows','Limit','Hash','Other']);
const joins=new Set(['Inner','Left','Right','Full','Semi','Anti','Right Semi','Right Anti']);
const ctes=new Set(['account_directory','account_roster','account_roster_complete','account_matching_roster','account_profiles','account_identifiers','account_contacts','account_contact_identifiers','account_identifier_owners','account_identifier_matches','account_latest_links','account_identifier_lookup','account_contact_evidence','account_link_lookup','canonical_contact_matches','canonical_contact_lookup','source_groups','matched_contacts','matched_contact_lookup','latest_links','latest_link_lookup','contact_groups','grouped','matching','page','selected','threads','anchor','issues','contacts','links','assigned','candidates','native_groups','source_threads','source_contacts','recovered','scoped','customer_scoped']);
const indexes=new Set(['inbox_record_pkey','inbox_record_thread','inbox_record_contact','inbox_record_issue','inbox_record_message_time','inbox_record_message_source','inbox_native_conversation','inbox_native_contact','inbox_native_message','inbox_message_date','inbox_hosted_capture_latency','gallabox_review_sample','gallabox_one_active_review','gallabox_workflow_request','gallabox_staff_membership','gallabox_issue_episode','gallabox_review_owner','gallabox_action_owner','gallabox_action_issue','gallabox_request_origin','gallabox_request_queue','gallabox_request_origin_issue','gallabox_issue_list_order','staff_directory_pkey','staff_login_pkey']);
const relations=new Set(['inbox_record','staff_directory','staff_login']);
export const populationFields=Object.freeze(['servicecustomers','servicesourcecontacts','serviceconversations','servicecommands','servicemessages','serviceissues','servicereviews','serviceactions','servicerequests','servicecustomerdirectorystates','servicestaffprofiles','profileObservationElements','deliveryProfileElements']);

export function compactReadPlan(nodes){
  const plan=[];let bytes=2;
  if(!Array.isArray(nodes))return {plan,planTruncated:false};
  for(const input of nodes){
    if(plan.length>=128||!input||!Number.isInteger(input.parent)||(plan.length===0?input.parent!==-1:input.parent<0||input.parent>=plan.length))break;
    const node={parent:input.parent,type:types.has(input.type)?input.type:'Other'};
    for(const field of ['rows','cost'])if(Number.isFinite(input[field])&&input[field]>=0)node[field]=input[field];
    if(joins.has(input.join))node.join=input.join;
    if(typeof input.innerUnique==='boolean')node.innerUnique=input.innerUnique;
    if(ctes.has(input.cte))node.cte=input.cte;
    if(indexes.has(input.index))node.index=input.index;
    if(relations.has(input.relation))node.relation=input.relation;
    if(typeof input.subplan==='string'&&input.subplan.startsWith('CTE ')&&ctes.has(input.subplan.slice(4)))node.subplan=input.subplan;
    const length=JSON.stringify(node).length+(plan.length?1:0);
    if(bytes+length>8000)break;
    plan.push(node);bytes+=length;
  }
  return {plan,planTruncated:plan.length<nodes.length};
}

export function compactReadPopulation(value){
  if(!value||typeof value!=='object')return null;
  const result={};
  for(const name of populationFields){if(!Number.isSafeInteger(value[name])||value[name]<0)return null;result[name]=value[name];}
  return result;
}

export function compactReadComponents(value){
  if(!Array.isArray(value))return [];
  const result=[],seen=new Set(),number=x=>Number.isSafeInteger(x)&&x>=0;
  for(const input of value){
    if(result.length===2)break;
    if(!input||!['canonical_contact_matches','source_groups'].includes(input.name)||seen.has(input.name)
      ||!['complete','timed_out','unavailable'].includes(input.status)||!number(input.elapsedMs)
      ||!number(input.budgetMs)||input.budgetMs<1||input.budgetMs>3000)continue;
    const fields=input.name==='canonical_contact_matches'?['count']:['count','bodyBytes','threadCount'];
    if(input.status==='complete'&&!fields.every(name=>number(input[name])))continue;
    const component={name:input.name,status:input.status,elapsedMs:input.elapsedMs,budgetMs:input.budgetMs};
    if(input.status==='complete'){
      for(const name of fields)component[name]=input[name];
      if(input.name==='canonical_contact_matches'&&typeof input.manifestComplete==='boolean')component.manifestComplete=input.manifestComplete;
    }
    if(/^[A-Z0-9]{5}$/.test(input.databaseCode||''))component.databaseCode=input.databaseCode;
    seen.add(input.name);result.push(component);
  }
  return result;
}

import {createHash} from 'node:crypto';
import {cloudInbox, configureCloudInbox} from './customerServiceCloudStore.js';
import {createCloudInboxReader,cloudInboxSourceGroupSql} from './customerServiceCloudInbox.js';
import {cloudCustomerDirectory} from './customerServiceCloudDirectory.js';
import {canonicalContactIdentityCtes} from './customerServiceContactIdentityRead.js';
import {getServiceCapabilities} from './customerServicePolicy.js';
import {compactReadPlan,compactReadComponents} from './customerServiceReadPlan.js';

const budgetMs = 15000;
const diagnosticBudgetMs = 3000;
const componentQueries=()=>[
  {name:'canonical_contact_matches',fields:['count'],sql:`WITH ${canonicalContactIdentityCtes()}
    SELECT jsonb_build_object('count',count(*),'manifestComplete',EXISTS(SELECT 1 FROM account_roster_complete)) FROM canonical_contact_matches;`},
  {name:'source_groups',fields:['count','bodyBytes','threadCount'],sql:`WITH source_groups AS MATERIALIZED (${cloudInboxSourceGroupSql('native')})
    SELECT jsonb_build_object('count',count(*),'bodyBytes',coalesce(sum(pg_column_size(anchor)),0),
      'threadCount',coalesce(sum(cardinality(ids)),0)) FROM source_groups;`},
];

export async function explainReadFailure({store,sql,now=Date.now}) {
  const started=now(),result={querySha256:createHash('sha256').update(sql).digest('hex'),available:false,budgetMs:diagnosticBudgetMs};
  const prefix=/^\s*SET LOCAL jit=off;\s*/.exec(sql),statement=sql.slice(prefix?.[0].length||0).trim().replace(/;\s*$/,'');
  if(!/^(SELECT|WITH)\s/i.test(statement)||statement.includes(';'))return {...result,elapsedMs:Math.max(0,now()-started)};
  let timer;
  try {
    const output=await Promise.race([
      store.query(`SET LOCAL statement_timeout=${diagnosticBudgetMs}; ${prefix?'SET LOCAL jit=off; ':''}EXPLAIN (FORMAT JSON, SETTINGS TRUE) ${statement};`,{write:false,timeoutMs:diagnosticBudgetMs,maxBytes:262144}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Diagnostic budget exceeded.')),diagnosticBudgetMs);}),
    ]);
    if(now()-started>=diagnosticBudgetMs)throw new Error('Diagnostic budget exceeded.');
    const document=Array.isArray(output)&&output.length===1?output[0]:null;
    if(!document?.Plan||typeof document.Plan!=='object')throw new Error('Diagnostic plan unavailable.');
    const counts={nodeCount:0,nestedLoopCount:0,seqScanCount:0,indexScanCount:0,cteScanCount:0,hashJoinCount:0},pending=[{node:document.Plan,parent:-1}],nodes=[];
    let maxPlanRows=0;
    while(pending.length){
      const {node,parent}=pending.pop();if(!node||typeof node!=='object'||++counts.nodeCount>4096)throw new Error('Diagnostic plan unavailable.');
      const index=nodes.length;
      nodes.push({parent,type:node['Node Type'],rows:node['Plan Rows'],cost:node['Total Cost'],join:node['Join Type'],innerUnique:node['Inner Unique'],cte:node['CTE Name'],index:node['Index Name'],relation:node['Relation Name'],subplan:node['Subplan Name']});
      if(Number.isFinite(node['Plan Rows'])&&node['Plan Rows']>=0)maxPlanRows=Math.max(maxPlanRows,node['Plan Rows']);
      if(node['Node Type']==='Nested Loop')counts.nestedLoopCount++;
      if(node['Node Type']==='Seq Scan')counts.seqScanCount++;
      if(['Index Scan','Index Only Scan','Bitmap Index Scan'].includes(node['Node Type']))counts.indexScanCount++;
      if(node['Node Type']==='CTE Scan')counts.cteScanCount++;
      if(node['Node Type']==='Hash Join')counts.hashJoinCount++;
      if(Array.isArray(node.Plans))for(const child of [...node.Plans].reverse())pending.push({node:child,parent:index});
    }
    const metrics={};
    for(const [key,name] of [['Total Cost','totalCost'],['Plan Rows','planRows']])if(Number.isFinite(document.Plan[key])&&document.Plan[key]>=0)metrics[name]=document.Plan[key];
    Object.assign(result,{available:true,...metrics,maxPlanRows,...counts,...compactReadPlan(nodes),jitPresent:Boolean(document.JIT&&typeof document.JIT==='object')});
    if(['on','off'].includes(document.Settings?.jit))result.jitSettingOff=document.Settings.jit==='off';
    clearTimeout(timer);
    const components=[];
    for(const probe of componentQueries()){
      const remaining=Math.min(diagnosticBudgetMs,Math.floor(diagnosticBudgetMs-(now()-started)));
      if(remaining<=0)break;
      const componentStarted=now(),component={name:probe.name,status:'unavailable',elapsedMs:0,budgetMs:remaining};
      try{
        const value=await Promise.race([
          store.query(`SET LOCAL statement_timeout=${remaining}; SET LOCAL jit=off; ${probe.sql}`,{write:false,timeoutMs:remaining,maxBytes:8192}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error('Diagnostic budget exceeded.'),{readCode:'READ_BUDGET_EXCEEDED'})),remaining);}),
        ]);
        if(now()-started>=diagnosticBudgetMs)component.status='timed_out';
        else if(value&&probe.fields.every(field=>Number.isSafeInteger(value[field])&&value[field]>=0)
          &&(probe.name!=='canonical_contact_matches'||typeof value.manifestComplete==='boolean')){
          component.status='complete';
          for(const field of probe.fields)component[field]=value[field];
          if(probe.name==='canonical_contact_matches')component.manifestComplete=value.manifestComplete;
        }
      }catch(error){
        const code=error.databaseCode||error.code;
        if(/^[A-Z0-9]{5}$/.test(code||''))component.databaseCode=code;
        if(code==='57014'||error.readCode==='READ_BUDGET_EXCEEDED'||now()-started>=diagnosticBudgetMs)component.status='timed_out';
      }finally{clearTimeout(timer);component.elapsedMs=Math.max(0,now()-componentStarted);}
      components.push(component);
    }
    result.components=compactReadComponents(components);
  }catch(error){
    const code=error.databaseCode||error.code;if(/^[A-Z0-9]{5}$/.test(code||''))result.databaseCode=code;
  }finally{clearTimeout(timer);}
  return {...result,elapsedMs:Math.max(0,now()-started)};
}

export async function verifyCanonicalCustomerServiceReads({store, now = Date.now}) {
  let deadline = now() + budgetMs;
  let currentQuery;
  const checks = [];
  const timedOut = () => Object.assign(new Error('Read verification timed out.'), {readCode:'READ_BUDGET_EXCEEDED'});
  const runCheck = async (phase, run) => {
    const started = now();
    deadline = started + budgetMs;
    currentQuery = null;
    let timer;
    try {
      const data = await Promise.race([
        run(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(timedOut()), budgetMs); }),
      ]);
      if (now() >= deadline) throw timedOut();
      return data;
    } catch (error) {
      const databaseCode = /^[A-Z0-9]{5}$/.test(error.databaseCode || error.code || '') ? error.databaseCode || error.code : null;
      const code = error.readCode === 'READ_BUDGET_EXCEEDED' ? 'READ_BUDGET_EXCEEDED' : phase === 'staff_context' ? 'STAFF_CONTEXT_UNAVAILABLE' : 'READ_FAILED';
      const failure = new Error(phase === 'staff_context' ? 'Customer-service read verification requires an existing active linked staff membership.' : `Customer-service canonical read verification failed: ${phase}${databaseCode ? ` (${databaseCode})` : ''}.`);
      if (databaseCode) failure.databaseCode = databaseCode;
      failure.customerServiceReadFailure = {phase,code,elapsedMs:Math.max(0,now()-started),budgetMs,checks:[...checks],...(databaseCode?{databaseCode}:{})};
      deadline = 0;
      if(currentQuery&&phase!=='staff_context')failure.customerServiceReadFailure.diagnostic=await explainReadFailure({store,sql:currentQuery,now});
      throw failure;
    } finally { clearTimeout(timer); }
  };
  const readStore = {
    query(sql, options = {}) {
      if (options.write) throw new Error('Customer-service read verification requires read-only queries.');
      if (now() >= deadline) throw timedOut();
      currentQuery = sql;
      return store.query(sql, {...options, write: false, timeoutMs: budgetMs});
    },
  };
  const context = await runCheck('staff_context',async () => {
    const value = await readStore.query(`SELECT jsonb_build_object(
    'actor',jsonb_build_object('_id',d.id,'isActive',d.active,'role','viewer'),
    'profile',p.body)
    FROM gallabox_private.staff_directory d
    JOIN gallabox_private.inbox_record p ON p.kind='servicestaffprofiles' AND p.body->>'userId'=d.id
    WHERE d.active AND p.body->>'enabled'='true' AND p.body->>'mode' IN ('reviewer','supervisor')
      AND EXISTS(SELECT 1 FROM gallabox_private.staff_login l WHERE l.staff_id=d.id
        AND l.active AND l.provider IN ('matter','supabase') AND nullif(l.subject,'') IS NOT NULL)
    ORDER BY (p.body->>'mode'='supervisor') DESC,d.id LIMIT 1;`);
    if (!value || !getServiceCapabilities(value.actor, value.profile).view) throw new Error('Existing linked membership unavailable.');
    return value;
  });

  const previous = cloudInbox();
  const reader = createCloudInboxReader(readStore);
  configureCloudInbox({store: readStore, workflow: true});
  try {
    for (const [name, run] of [
      ['inbox_open', () => reader.list({...context, filters: {q: '', status: 'open', assignment: 'all', source: 'native', limit: 50}})],
      ['inbox_unlinked', () => reader.list({...context, filters: {q: '', status: 'open', assignment: 'all', source: 'native', identity: 'unlinked', limit: 50}})],
      ['customer_directory', () => cloudCustomerDirectory({store: readStore, ...context, page: 1, pageSize: 50})],
    ]) {
      const started = now();
      const result = await runCheck(name,async () => {
        const data = await run();
        if (now() >= deadline) throw timedOut();
        const returned = data.conversations?.length ?? data.records?.length;
        const count = data.matchedCount ?? data.total;
        if (!Number.isSafeInteger(returned) || !Number.isSafeInteger(Number(count)) || Number(count) < 0)
          throw new Error('Read verification returned an invalid result.');
        return {count:Number(count),returned};
      });
      checks.push({name, elapsedMs: Math.max(0, now() - started), ...result});
    }
    return {canonicalReadChecksReady: true, perReadBudgetMs: budgetMs, checks};
  } finally {
    deadline = 0;
    configureCloudInbox(previous);
  }
}

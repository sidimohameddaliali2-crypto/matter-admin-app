import {cloudInbox, configureCloudInbox} from './customerServiceCloudStore.js';
import {createCloudInboxReader} from './customerServiceCloudInbox.js';
import {cloudCustomerDirectory} from './customerServiceCloudDirectory.js';
import {getServiceCapabilities} from './customerServicePolicy.js';

const budgetMs = 15000;

export async function verifyCanonicalCustomerServiceReads({store, now = Date.now}) {
  let deadline = now() + budgetMs;
  const checks = [];
  const timedOut = () => Object.assign(new Error('Read verification timed out.'), {readCode:'READ_BUDGET_EXCEEDED'});
  const runCheck = async (phase, run) => {
    const started = now();
    deadline = started + budgetMs;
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
      throw failure;
    } finally { clearTimeout(timer); }
  };
  const readStore = {
    query(sql, options = {}) {
      if (options.write) throw new Error('Customer-service read verification requires read-only queries.');
      if (now() >= deadline) throw timedOut();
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

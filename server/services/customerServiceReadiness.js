import {cloudInbox, configureCloudInbox} from './customerServiceCloudStore.js';
import {createCloudInboxReader} from './customerServiceCloudInbox.js';
import {cloudCustomerDirectory} from './customerServiceCloudDirectory.js';
import {getServiceCapabilities} from './customerServicePolicy.js';

const budgetMs = 15000;

// This is a private deployment check. It resolves an existing linked membership,
// executes the normal read paths, and returns no customer or staff identifiers.
export async function verifyCanonicalCustomerServiceReads({store, now = Date.now}) {
  let deadline = now() + budgetMs;
  const readStore = {
    query(sql, options = {}) {
      if (options.write || now() >= deadline)
        throw new Error('Customer-service read verification exceeded its read-only budget.');
      return store.query(sql, {...options, write: false, timeoutMs: budgetMs});
    },
  };
  const context = await readStore.query(`SELECT jsonb_build_object(
    'actor',jsonb_build_object('_id',d.id,'isActive',d.active,'role','viewer'),
    'profile',p.body)
    FROM gallabox_private.staff_directory d
    JOIN gallabox_private.inbox_record p ON p.kind='servicestaffprofiles' AND p.body->>'userId'=d.id
    WHERE d.active AND p.body->>'enabled'='true' AND p.body->>'mode' IN ('reviewer','supervisor')
      AND EXISTS(SELECT 1 FROM gallabox_private.staff_login l WHERE l.staff_id=d.id
        AND l.active AND l.provider IN ('matter','supabase') AND nullif(l.subject,'') IS NOT NULL)
    ORDER BY (p.body->>'mode'='supervisor') DESC,d.id LIMIT 1;`);
  if (!context || !getServiceCapabilities(context.actor, context.profile).view)
    throw new Error('Customer-service read verification requires an existing active linked staff membership.');

  const previous = cloudInbox();
  const reader = createCloudInboxReader(readStore);
  const checks = [];
  // Bind only the read adapter used by existing workflow models. No runtime,
  // publisher, worker, page grant, login or operational command is started.
  configureCloudInbox({store: readStore, workflow: true});
  try {
    for (const [name, run] of [
      ['inbox_open', () => reader.list({...context, filters: {q: '', status: 'open', assignment: 'all', source: 'native', limit: 50}})],
      ['inbox_unlinked', () => reader.list({...context, filters: {q: '', status: 'open', assignment: 'all', source: 'native', identity: 'unlinked', limit: 50}})],
      ['customer_directory', () => cloudCustomerDirectory({store: readStore, ...context, page: 1, pageSize: 50})],
    ]) {
      const started = now();
      deadline = started + budgetMs;
      let timer;
      try {
        const data = await Promise.race([
          run(),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Read verification timed out.')), budgetMs); }),
        ]);
        if (now() >= deadline) throw new Error('Read verification timed out.');
        const returned = data.conversations?.length ?? data.records?.length;
        const count = data.matchedCount ?? data.total;
        if (!Number.isSafeInteger(returned) || !Number.isSafeInteger(Number(count)) || Number(count) < 0)
          throw new Error('Read verification returned an invalid result.');
        checks.push({name, elapsedMs: Math.max(0, now() - started), count: Number(count), returned});
      } catch (error) {
        const code = /^[A-Z0-9]{5}$/.test(error.databaseCode || error.code || '') ? error.databaseCode || error.code : null;
        const failure = new Error(`Customer-service canonical read verification failed: ${name}${code ? ` (${code})` : ''}.`);
        if (code) failure.databaseCode = code;
        throw failure;
      } finally {
        clearTimeout(timer);
      }
    }
    return {canonicalReadChecksReady: true, perReadBudgetMs: budgetMs, checks};
  } finally {
    // Prevent any later phase of an already timed-out read from issuing queries.
    deadline = 0;
    configureCloudInbox(previous);
  }
}

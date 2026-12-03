import mongoose from 'mongoose';
import {randomUUID,createHash} from 'node:crypto';
import {decodeCloudRecord, encodeCloudRecord, cloudSqlText as lit} from './customerServiceCloudStore.js';
import {reconcileDirectorySources} from './customerServiceDirectoryPublication.js';
import {compactCustomerSourceReport} from './customerServiceMatterDirectoryRefresh.js';

const privateTable = 'gallabox_private.inbox_record';
const stateKind = 'servicecustomerdirectorystates';
const customerKind = 'servicecustomers';
const manifestFilter = "kind='servicecustomerdirectorystates' AND body->>'key'='matter_customer_directory'";

async function savedDirectory(store) {
  const rows = await store.query(`SELECT coalesce(json_agg(r),'[]') FROM
    (SELECT kind,id,payload,sha256 FROM ${privateTable} WHERE ${manifestFilter}) r`);
  if (rows.length !== 1) throw Error('Expected one canonical directory manifest.');
  const manifest = decodeCloudRecord(rows[0]);
  const previous = [];
  let cursor = '';
  for (;;) {
    const page = await store.archivePage(customerKind, cursor, 250);
    if (!page.length) break;
    for (const row of page) previous.push(decodeCloudRecord(row));
    cursor = page.at(-1).id;
  }
  return {manifest, previous};
}

export async function publishDirectory({store, mysql, api, apply = false, clock = () => new Date()}) {
  const {manifest, previous} = await savedDirectory(store);
  const now = clock();
  const result = reconcileDirectorySources({mysql, api, previous, manifest, now});
  const receipt = {customers: result.counts.customers, verifiedUsers: mysql.customers.length,
    subscriptions: api.report.sourceSubscriptionTotal, observedAt: result.observedAt, generation: result.generation};
  if (!apply || result.duplicate) return {...receipt, applied: false, duplicate: result.duplicate};
  const compact = compactCustomerSourceReport(result.report);
  const rows = result.rows.map(doc => encodeCloudRecord(customerKind, {
    ...doc, _id: doc._id || new mongoose.Types.ObjectId(), createdAt: doc.createdAt || now, updatedAt: now,
    sourceReport: doc.sourceStates?.nutritionDatabase?.state === 'available' ? compact : doc.sourceReport
  }));
  rows.push(encodeCloudRecord(stateKind, {...manifest, activeGeneration: result.generation, sourceObservedAt: result.observedAt,
    status: 'ready', error: '', lastAttemptAt: now, lastSuccessfulAt: now, updatedAt: now, counts: result.counts, report: result.report}));
  const run = randomUUID();
  try {
    for (let offset = 0; offset < rows.length; offset += 75) await store.stage(run, rows.slice(offset, offset + 75));
    for (const snapshot of [mysql,api]) {
      const payload = JSON.stringify(snapshot);
      // Splitting by code point keeps Unicode intact across SQL and JSON boundaries.
      const parts = payload.match(/[\s\S]{1,100000}/gu);
      for (let offset = 0; offset < parts.length; offset += 5) {
        const batch = parts.slice(offset,offset+5).map((part,index) => ({kind:'directory_source_part',
          id:snapshot.report.source+':'+String(offset+index).padStart(5,'0'),body:{source:snapshot.report.source},
          payload:part,sha256:createHash('sha256').update(part).digest('hex')}));
        await store.stage(run,batch);
      }
    }
    await store.query(directoryCommitSql({run,manifest,result,rows:rows.length,receipt,now}));
  } catch (error) {
    // A lost acknowledgment may follow a successful commit. Settle under the
    // same lock before cleaning up or reporting a failure.
    const settled = await store.query(`WITH locked AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtext('gallabox_private.inbox')))
      SELECT EXISTS(SELECT 1 FROM gallabox_private.inbox_commit WHERE run_id=${lit(run)}) FROM locked`);
    if (!settled) {
      await store.query(`DELETE FROM gallabox_private.inbox_staging WHERE run_id=${lit(run)}`);
      throw error;
    }
  }
  const saved = await store.query(`SELECT body->>'activeGeneration' FROM ${privateTable} WHERE ${manifestFilter}`);
  if (saved !== result.generation) throw Error('Post-commit generation verification failed.');
  return {...receipt, applied: true};
}

function directoryCommitSql({run,manifest,result,rows,receipt,now}) {
  const id = lit(run);
  const mirrors = [
    ['nutrition_mysql_customers',result.report.inputDigests.nutrition,receipt.verifiedUsers,result.report.nutritionDatabaseObservedAt],
    ['matter_api_subscriptions',result.report.inputDigests.subscriptions,result.report.apiCustomers,result.report.apiObservedAt]
  ];
  return `DO $directory$
    DECLARE current_revision bigint; snapshot text;
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('gallabox_private.inbox'));
      IF (SELECT body->>'activeGeneration' FROM ${privateTable} WHERE ${manifestFilter} FOR UPDATE)
        IS DISTINCT FROM ${lit(manifest.activeGeneration)} THEN RAISE EXCEPTION 'Directory generation changed'; END IF;
      IF (SELECT count(*) FROM gallabox_private.inbox_staging WHERE run_id=${id} AND kind IN ('servicecustomers','servicecustomerdirectorystates')) <> ${rows}
        OR EXISTS(SELECT 1 FROM gallabox_private.inbox_staging WHERE run_id=${id} AND sha256<>encode(sha256(convert_to(payload,'UTF8')),'hex'))
        THEN RAISE EXCEPTION 'Incomplete or invalid staged directory'; END IF;
      ${mirrors.map(([source,hash,count,at]) => `
        SELECT string_agg(payload,'' ORDER BY id) INTO snapshot FROM gallabox_private.inbox_staging
          WHERE run_id=${id} AND kind='directory_source_part' AND body->>'source'=${lit(source)};
        IF encode(sha256(convert_to(snapshot,'UTF8')),'hex') IS DISTINCT FROM ${lit(hash)}
          THEN RAISE EXCEPTION 'Source integrity check failed'; END IF;
        INSERT INTO customer_service_private.live_source(source,generation,observed_at,customer_count,payload)
          VALUES(${lit(source)},${lit(hash)},${lit(at)},${count},snapshot)
          ON CONFLICT(source) DO UPDATE SET generation=excluded.generation,observed_at=excluded.observed_at,
          persisted_at=now(),customer_count=excluded.customer_count,payload=excluded.payload
          WHERE live_source.observed_at<excluded.observed_at OR (live_source.observed_at=excluded.observed_at AND live_source.generation=excluded.generation);
        IF NOT FOUND THEN RAISE EXCEPTION 'Source has advanced'; END IF;`).join('')}
      UPDATE gallabox_private.inbox_head SET revision=revision+1,committed_at=now() WHERE singleton RETURNING revision INTO STRICT current_revision;
      INSERT INTO ${privateTable}(kind,id,body,payload,sha256,revision)
        SELECT kind,id,body,payload,sha256,current_revision FROM gallabox_private.inbox_staging
        WHERE run_id=${id} AND kind IN ('servicecustomers','servicecustomerdirectorystates')
        ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body,payload=excluded.payload,sha256=excluded.sha256,revision=excluded.revision;
      IF (SELECT ROW(count(*),count(*) FILTER(WHERE body#>>'{sourceStates,nutritionDatabase,state}'='available'),
            coalesce(sum(jsonb_array_length(body->'subscriptions')) FILTER(WHERE body#>>'{sourceStates,nutritionDatabase,state}'='available'),0))
          FROM ${privateTable} WHERE kind='servicecustomers' AND body->>'active'='true' AND body->>'generation'=${lit(result.generation)})
        IS DISTINCT FROM ROW(${receipt.customers}::bigint,${receipt.verifiedUsers}::bigint,${receipt.subscriptions}::bigint)
        THEN RAISE EXCEPTION 'Saved directory failed reconciliation'; END IF;
      INSERT INTO gallabox_private.inbox_commit(run_id,revision,records,captured_at) VALUES(${id},current_revision,${rows},${lit(now.toISOString())});
      DELETE FROM gallabox_private.inbox_staging WHERE run_id=${id};
    END $directory$;`;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {customerSourceQueries,normalizeLocalCustomerExport} from './customerServiceLocalDirectorySource.js';

function input() {
  return {queries:{...customerSourceQueries},results:{session:[['REPEATABLE-READ','1','2026-12-03 17:00:00.000','0']],
    tls:[['Ssl_cipher','TLS_AES_256_GCM_SHA384']],engines:[['users','InnoDB'],['subscription','InnoDB'],['offline_customer_imports','InnoDB']],
    before:[['1','1','0']],after:[['1','1','0']],
    users:[['4','Synthetic user','','','','','',null,null,'2026-01-01 00:00:00','2026-12-03 06:00:00']],
    subscription:[['8','4','','',null,null]],offline_customer_imports:[]}};
}
test('local source read preserves the upstream clock and exact subscription owner', () => {
  const directory = normalizeLocalCustomerExport(input());
  assert.equal(directory.report.observedAt,'2026-12-03T17:00:00.000Z');
  assert.deepEqual(directory.report.subscriptionCustomerLinks,[{subscriptionId:'8',matterCustomerId:'4'}]);
  assert.equal(directory.customers[0].customerId,'matter:4');
});
test('unqualified sessions, changed projections and truncated exports cannot publish', () => {
  for (const edit of [
    d => {d.results.session[0][0]='READ-COMMITTED';},
    d => {d.results.tls=[];},
    d => {d.results.engines.pop();},
    d => {d.results.after[0][0]='2';},
    d => {d.queries.users='SELECT * FROM users';},
    d => {d.results.users[0][0]='bad-id';}
  ]) {const d=input();edit(d);assert.throws(() => normalizeLocalCustomerExport(d));}
});

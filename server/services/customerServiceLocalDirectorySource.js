import {normalizeMysqlRows} from './customerServiceMysqlRows.js';

const fields = {
  users: 'id,name,first_name,last_name,telephone,whatsapp_number,email,deleted_at,anonymized_at,created_at,updated_at',
  subscription: 'id,user_id,telephone,whatsapp_number,created_at,updated_at',
  offline_customer_imports: 'id,name,phone,email,created_user_id,created_subscription_id,processed_at,created_at,updated_at'
};
const counts = 'SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM subscription),(SELECT COUNT(*) FROM offline_customer_imports)';
export const customerSourceQueries = Object.freeze({
  session: "SELECT @@transaction_isolation,@@global.read_only,UTC_TIMESTAMP(3),TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW())",
  tls: "SHOW SESSION STATUS LIKE 'Ssl_cipher'",
  engines: "SELECT TABLE_NAME,ENGINE FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('users','subscription','offline_customer_imports')",
  before: counts,
  ...Object.fromEntries(Object.entries(fields).map(([table,columns]) => [table,`SELECT ${columns} FROM ${table} ORDER BY id`])),
  after: counts
});

export function normalizeLocalCustomerExport(data) {
  const r = data?.results;
  if (!r || Object.entries(customerSourceQueries).some(([key,sql]) => data.queries?.[key] !== sql)) throw Error('Unexpected source queries.');
  const [isolation, readOnly, observed, offset] = r.session?.[0] || [];
  if (isolation !== 'REPEATABLE-READ' || String(readOnly) !== '1' || Number(offset) !== 0 ||
      !r.tls?.[0]?.[1] || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/.test(observed)) throw Error('Source session did not meet the read contract.');
  const engines = new Map(r.engines);
  if (Object.keys(fields).some(table => engines.get(table) !== 'InnoDB')) throw Error('Expected transactional source tables.');
  const expected = r.before?.[0]?.map(Number);
  if (!expected || expected.length !== 3 || expected.some((n,i) => !Number.isSafeInteger(n) || n < 0 || n > (i === 0 ? 10000 : 25000) || n !== Number(r.after?.[0]?.[i]))) throw Error('Source count mismatch.');
  const tables = Object.entries(fields).map(([table,columns],index) => {
    const keys = columns.split(',');
    if (!Array.isArray(r[table]) || r[table].length !== expected[index]) throw Error('Incomplete table export.');
    let previous = 0n;
    const raw = r[table].map(values => {
      if (!Array.isArray(values) || values.length !== keys.length || !/^[1-9]\d{0,19}$/.test(values[0]) || BigInt(values[0]) <= previous)
        throw Error('Malformed or duplicate source row.');
      previous = BigInt(values[0]);
      return Object.fromEntries(keys.map((key,i) => [key, values[i]]));
    });
    return {raw,count:raw.length,ids:new Set(raw.map(row => String(row.id)))};
  });
  const [users,subscriptions,imports] = tables;
  return normalizeMysqlRows({...users,subscriptions,imports,pagesRead:3,observedAt:new Date(observed.replace(' ','T')+'Z').toISOString()});
}

import { PERMISSION_KEYS, getDefaultPermissions } from '../../models/User.js';

const arrayOf = (path) => `CASE WHEN jsonb_typeof(${path}) = 'array' THEN ${path} ELSE '[]'::jsonb END`;
const missingUser = (collection, field) => `SELECT count(*) FROM mongo_raw.${collection} x
  WHERE x.doc ? '${field}' AND jsonb_typeof(x.doc->'${field}') <> 'null'
    AND NOT EXISTS (SELECT 1 FROM mongo_raw.users u WHERE mongo_raw.oid(u.doc->'_id') = mongo_raw.oid(x.doc->'${field}'))`;

export const LOAD_DEFINITIONS = Object.freeze({
  'people-fleet': {
    sqlFile: 'people-fleet.sql',
    async prepare(client) {
      await client.query('CREATE TEMP TABLE role_permission_defaults (role text, key text, granted boolean) ON COMMIT DROP');
      const { rows } = await client.query(`SELECT DISTINCT coalesce(doc->>'role', 'viewer') AS role FROM mongo_raw.users`);
      const entries = rows.flatMap(({ role }) => {
        const defaults = getDefaultPermissions(role);
        return PERMISSION_KEYS.map((key) => [role, key, defaults[key]]);
      });
      await client.query('INSERT INTO role_permission_defaults SELECT * FROM unnest($1::text[], $2::text[], $3::boolean[])',
        [entries.map((e) => e[0]), entries.map((e) => e[1]), entries.map((e) => e[2])]);
    },
    collections: ['users', 'employees', 'leaverequests', 'vehicles', 'fuellogs', 'incidents'],
    tables: ['users', 'driver_profiles', 'user_push_tokens', 'employees', 'employee_deductions',
      'leave_requests', 'vehicles', 'fuel_logs', 'incidents'],
    checks: [
      { name: 'users', source: 'SELECT count(*) FROM mongo_raw.users', target: 'SELECT count(*) FROM users' },
      {
        name: 'push tokens (one per user and token)',
        source: `SELECT count(DISTINCT (mongo_raw.oid(u.doc->'_id'), t.value->>'token')) FROM mongo_raw.users u
          CROSS JOIN LATERAL jsonb_array_elements(${arrayOf("u.doc->'pushTokens'")}) t
          WHERE mongo_raw.txt(t.value->'token') IS NOT NULL`,
        target: 'SELECT count(*) FROM user_push_tokens',
      },
      {
        name: 'employees (records plus users with pay or leave data)',
        source: `SELECT (SELECT count(*) FROM mongo_raw.employees)
          + (SELECT count(*) FROM hr_users h WHERE NOT EXISTS (
              SELECT 1 FROM mongo_raw.employees e WHERE mongo_raw.oid(e.doc->'userId') = h.id))`,
        target: 'SELECT count(*) FROM employees',
      },
      {
        name: 'employee deductions',
        source: `SELECT count(*) FROM mongo_raw.users u
          CROSS JOIN LATERAL jsonb_array_elements(${arrayOf("u.doc->'profile'->'deductions'")}) d`,
        target: 'SELECT count(*) FROM employee_deductions',
      },
      {
        name: 'leave requests (records plus logged vacations)',
        source: `SELECT (SELECT count(*) FROM mongo_raw.leaverequests) + (SELECT count(*) FROM mongo_raw.users u
          CROSS JOIN LATERAL jsonb_array_elements(${arrayOf("u.doc->'profile'->'vacation'->'history'")}) h)`,
        target: 'SELECT count(*) FROM leave_requests',
      },
      { name: 'vehicles', source: 'SELECT count(*) FROM mongo_raw.vehicles', target: 'SELECT count(*) FROM vehicles' },
      { name: 'fuel logs', source: 'SELECT count(*) FROM mongo_raw.fuellogs', target: 'SELECT count(*) FROM fuel_logs' },
      {
        name: 'fuel spend total',
        source: "SELECT coalesce(sum(round(mongo_raw.num(doc->'amount'), 2)), 0) FROM mongo_raw.fuellogs",
        target: 'SELECT coalesce(sum(amount), 0) FROM fuel_logs',
      },
      { name: 'incidents', source: 'SELECT count(*) FROM mongo_raw.incidents', target: 'SELECT count(*) FROM incidents' },
    ],
    notes: [
      { name: 'users whose creator no longer exists (creator left empty)', sql: missingUser('users', 'createdBy') },
      { name: 'vehicles whose driver no longer exists (driver left empty)', sql: missingUser('vehicles', 'assignedDriver') },
      { name: 'fuel logs whose author no longer exists (author left empty)', sql: missingUser('fuellogs', 'createdBy') },
      { name: 'incidents whose reporter no longer exists (reporter left empty)', sql: missingUser('incidents', 'reportedBy') },
    ],
  },
});

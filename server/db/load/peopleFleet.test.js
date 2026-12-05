import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { migrate } from '../migrate.js';
import { createDatabase, skipWithoutPostgres } from '../testDatabase.js';
import { effectivePermissions, getDefaultPermissions } from '../../models/User.js';
import { loadModule } from './load.js';

const oid = (n) => ({ $oid: n.toString(16).padStart(24, '0') });
const hex = (n) => oid(n).$oid;
const date = (iso) => ({ $date: { $numberLong: String(Date.parse(iso)) } });
const int = (n) => ({ $numberInt: String(n) });
const dbl = (n) => ({ $numberDouble: String(n) });

const ADMIN = 1, DRIVER = 2, CLERK = 3, KEEPER = 4, GONE = 99, EMPLOYEE_DOC = 50, VAN = 70, BIKE = 71;

const users = [
  {
    _id: oid(ADMIN), email: 'Boss@Example.test', password: '$2a$12$fixturehashfixturehashfixturehashfixturehashfixtur',
    role: 'admin', permissionsConfigured: true,
    permissions: { dashboard: true, fleet: true, users: false },
    profile: { firstName: 'Ada', lastName: 'Admin', status: 'offline', colorCode: '#000000', contractType: 'full_time',
      vacation: { allowanceDays: int(30), usedDays: int(0), history: [] }, deductions: [] },
    dashboardLayout: { widgets: [{ id: 'deliveries', w: int(4), since: date('2026-11-01T00:00:00Z') }] },
    pushTokens: [], isActive: true, createdBy: oid(GONE),
    createdAt: date('2025-11-03T08:00:00Z'), updatedAt: date('2026-11-17T08:00:00Z'), __v: int(0),
  },
  {
    _id: oid(DRIVER), email: 'driver@example.test', password: 'hash-d', role: 'driver', permissionsConfigured: false,
    permissions: { dashboard: true, deliveries: true },
    profile: { firstName: ' Dee ', lastName: 'Driver', phone: '+971500000000', status: 'online', colorCode: '#ff0000',
      licenseNumber: 'L-1', licenseExpiry: date('2027-03-31T20:00:00Z'), vehicleType: 'van', truckoomVehicleNo: 'T-9',
      stopCapacity: int(25), contractType: 'full_time', baseSalary: int(4000), joiningDate: date('2026-01-10T00:00:00Z'),
      vacation: { allowanceDays: int(30), usedDays: int(3), history: [
        { _id: oid(300), startDate: date('2026-06-01T00:00:00Z'), endDate: date('2026-06-03T00:00:00Z'), days: int(3), reason: 'Trip', loggedAt: date('2026-05-20T00:00:00Z') },
      ] },
      deductions: [
        { _id: oid(200), reason: 'Scratch', category: 'damage', amount: dbl(150.5), date: date('2026-10-01T21:00:00Z') },
        { _id: oid(201), reason: 'Late', amount: int(50), date: date('2026-10-05T08:00:00Z') },
      ] },
    location: { latitude: dbl(25.2), longitude: dbl(55.3), recordedAt: date('2026-12-05T07:00:00Z'), address: 'Dubai' },
    pushTokens: [
      { _id: oid(400), token: 'ExponentPushToken[a]', platform: 'android', addedAt: date('2026-11-01T00:00:00Z') },
      { _id: oid(401), token: 'ExponentPushToken[a]', platform: 'android', addedAt: date('2026-11-02T00:00:00Z') },
      { _id: oid(402), token: 'ExponentPushToken[b]', platform: 'ios', addedAt: date('2026-11-03T00:00:00Z') },
    ],
    isActive: true, createdBy: oid(ADMIN), createdAt: date('2026-01-10T00:00:00Z'), updatedAt: date('2026-12-05T07:00:00Z'),
  },
  {
    _id: oid(CLERK), email: 'clerk@example.test', password: 'hash-c', role: 'kitchen', isActive: false,
    profile: { firstName: 'Cy', contractType: 'part_time' }, dashboardLayout: null,
    createdAt: date('2026-02-01T00:00:00Z'), updatedAt: date('2026-02-01T00:00:00Z'),
  },
  {
    _id: oid(KEEPER), email: 'keeper@example.test', password: 'hash-k', role: 'store_keeper',
    profile: { firstName: 'Kay', lastName: 'Keeper', contractType: 'full_time',
      vacation: { allowanceDays: int(25), usedDays: int(0), history: [] }, deductions: [] },
    createdAt: date('2026-03-01T00:00:00Z'), updatedAt: date('2026-03-01T00:00:00Z'),
  },
];

const employees = [{
  _id: oid(EMPLOYEE_DOC), firstName: 'Cy', lastName: 'Clerk', email: 'CLERK@example.test', userId: oid(CLERK),
  hireDate: date('2026-02-01T00:00:00Z'), status: 'active', balanceYear: int(2026),
  leaveBalances: { vacation: { allocatedDays: int(21), usedDays: int(2) }, publicHoliday: { allocatedDays: int(24), usedDays: int(0) },
    sick: { allocatedDays: int(10), usedDays: int(1) } },
  createdBy: oid(ADMIN), createdAt: date('2026-08-03T00:00:00Z'), updatedAt: date('2026-08-03T00:00:00Z'),
}];

const leaverequests = [{
  _id: oid(500), employee: oid(EMPLOYEE_DOC), type: 'sick', startDate: date('2026-09-01T00:00:00Z'),
  endDate: date('2026-09-01T00:00:00Z'), days: int(1), status: 'approved', requestedBy: oid(CLERK), approvedBy: oid(ADMIN),
  approvedAt: date('2026-09-01T10:00:00Z'), createdAt: date('2026-09-01T06:00:00Z'), updatedAt: date('2026-09-01T10:00:00Z'),
}];

const vehicles = [
  { _id: oid(VAN), vehicleId: 'VAN-01', type: 'van', plateNumber: 'DXB 1234', assignedDriver: oid(DRIVER), status: 'active',
    fuelLevel: int(80), notes: '', createdAt: date('2026-08-28T00:00:00Z'), updatedAt: date('2026-11-09T00:00:00Z') },
  { _id: oid(BIKE), vehicleId: 'BIKE-01', type: 'bike', plateNumber: 'B 1', assignedDriver: oid(GONE), status: 'idle',
    fuelLevel: int(100), notes: 'Spare', createdAt: date('2026-08-28T00:00:00Z'), updatedAt: date('2026-08-28T00:00:00Z') },
];

const fuellogs = [
  { _id: oid(600), vehicle: oid(VAN), date: date('2026-12-04T05:00:00Z'), amount: dbl(120.75), currency: 'aed', liters: dbl(40.5),
    odometer: null, createdBy: oid(DRIVER), createdAt: date('2026-12-04T05:01:00Z'), updatedAt: date('2026-12-04T05:01:00Z') },
  { _id: oid(601), vehicle: oid(BIKE), date: date('2026-12-03T05:00:00Z'), amount: int(30), currency: 'AED', liters: null,
    odometer: null, createdBy: oid(GONE), createdAt: date('2026-12-03T05:01:00Z'), updatedAt: date('2026-12-03T05:01:00Z') },
];

const incidents = [{
  _id: oid(700), date: date('2026-08-28T09:00:00Z'), vehicleType: 'van', incidentType: 'accident', description: 'Minor',
  status: 'resolved', reportedBy: oid(DRIVER), createdAt: date('2026-08-28T09:05:00Z'), updatedAt: date('2026-08-29T09:05:00Z'),
}];

const collections = { users, employees, leaverequests, vehicles, fuellogs, incidents };

let source;
let target;
let report;

before(async () => {
  if (skipWithoutPostgres) return;
  source = await createDatabase('load_source');
  target = await createDatabase('load_target');
  for (const [name, docs] of Object.entries(collections)) {
    await source.client.query(`CREATE TABLE ${name} (id text PRIMARY KEY, doc jsonb NOT NULL, copied_at timestamptz DEFAULT now())`);
    for (const doc of docs) {
      await source.client.query(`INSERT INTO ${name} (id, doc) VALUES ($1, $2)`, [doc._id.$oid, JSON.stringify(doc)]);
    }
  }
  await migrate(target.client);
  report = await loadModule({ source: source.client, target: target.client, module: 'people-fleet' });
});

after(async () => {
  if (skipWithoutPostgres) return;
  await Promise.all([source.drop(), target.drop()]);
});

const one = async (sql, params) => (await target.client.query(sql, params)).rows[0];

test('every check passes and dangling references are reported', { skip: skipWithoutPostgres }, () => {
  assert.ok(report.checks.every((check) => check.ok), JSON.stringify(report.checks));
  const notes = Object.fromEntries(report.notes.map((note) => [note.name.split(' ')[0], note.count]));
  assert.deepEqual(notes, { users: '1', vehicles: '1', fuel: '1', incidents: '0' });
});

test('users keep their id, sign-in data and permission choices', { skip: skipWithoutPostgres }, async () => {
  const admin = await one('SELECT * FROM users WHERE id = $1', [hex(ADMIN)]);
  assert.equal(admin.email, 'boss@example.test');
  assert.equal(admin.password_hash, users[0].password);
  const adminDefaults = Object.keys(getDefaultPermissions('admin')).filter((key) => getDefaultPermissions('admin')[key]);
  assert.deepEqual(admin.permissions, adminDefaults.filter((key) => key !== 'users').sort());
  assert.ok(admin.permissions.includes('deliveries'));
  assert.equal(admin.created_by, null);
  assert.equal(admin.created_at.toISOString(), '2025-11-03T08:00:00.000Z');
  assert.deepEqual(admin.dashboard_layout, { widgets: [{ id: 'deliveries', w: 4, since: '2026-11-01T00:00:00.000Z' }] });
  const driver = await one('SELECT * FROM users WHERE id = $1', [hex(DRIVER)]);
  assert.equal(driver.permissions, null);
  assert.equal(driver.first_name, 'Dee');
  assert.equal(driver.created_by, hex(ADMIN));
  const clerk = await one('SELECT is_active, dashboard_layout FROM users WHERE id = $1', [hex(CLERK)]);
  assert.deepEqual(clerk, { is_active: false, dashboard_layout: null });
});

test('every user keeps exactly the access they have today', { skip: skipWithoutPostgres }, async () => {
  const { rows } = await target.client.query('SELECT id, role, permissions FROM users ORDER BY id');
  for (const row of rows) {
    const source = users.find((user) => user._id.$oid === row.id);
    const before = effectivePermissions({ role: source.role, permissionsConfigured: source.permissionsConfigured, permissions: source.permissions });
    const granted = row.permissions ?? Object.keys(getDefaultPermissions(row.role)).filter((key) => getDefaultPermissions(row.role)[key]);
    const after = Object.fromEntries(Object.keys(before).map((key) => [key, granted.includes(key)]));
    assert.deepEqual(after, before, row.id);
  }
});

test('drivers get a profile with their last known location', { skip: skipWithoutPostgres }, async () => {
  const profiles = await target.client.query('SELECT user_id FROM driver_profiles');
  assert.deepEqual(profiles.rows.map((row) => row.user_id), [hex(DRIVER)]);
  const profile = await one("SELECT *, license_expiry::text AS expiry FROM driver_profiles");
  assert.equal(profile.expiry, '2027-04-01');
  assert.equal(profile.stop_capacity, 25);
  assert.equal(profile.vehicle_type, 'van');
  assert.equal(profile.last_lat, 25.2);
  assert.equal(profile.last_location_at.toISOString(), '2026-12-05T07:00:00.000Z');
});

test('duplicate push tokens collapse to the newest', { skip: skipWithoutPostgres }, async () => {
  const { rows } = await target.client.query('SELECT id, token FROM user_push_tokens ORDER BY token');
  assert.deepEqual(rows, [{ id: hex(401), token: 'ExponentPushToken[a]' }, { id: hex(402), token: 'ExponentPushToken[b]' }]);
});

test('pay and leave merge into one employee record per person', { skip: skipWithoutPostgres }, async () => {
  const { rows } = await target.client.query('SELECT id, user_id, first_name, last_name, base_salary, contract_type, hire_date::text, vacation_allocated, vacation_used, sick_used, status FROM employees ORDER BY id');
  assert.deepEqual(rows, [
    { id: hex(DRIVER), user_id: hex(DRIVER), first_name: 'Dee', last_name: 'Driver', base_salary: '4000.00', contract_type: 'full_time',
      hire_date: '2026-01-10', vacation_allocated: '30.0', vacation_used: '3.0', sick_used: '0.0', status: 'active' },
    { id: hex(KEEPER), user_id: hex(KEEPER), first_name: 'Kay', last_name: 'Keeper', base_salary: null, contract_type: 'full_time',
      hire_date: null, vacation_allocated: '25.0', vacation_used: '0.0', sick_used: '0.0', status: 'active' },
    { id: hex(EMPLOYEE_DOC), user_id: hex(CLERK), first_name: 'Cy', last_name: 'Clerk', base_salary: null, contract_type: 'part_time',
      hire_date: '2026-02-01', vacation_allocated: '21.0', vacation_used: '2.0', sick_used: '1.0', status: 'active' },
  ]);
  const deductions = await target.client.query('SELECT id, category, amount, deducted_on::text FROM employee_deductions ORDER BY id');
  assert.deepEqual(deductions.rows, [
    { id: hex(200), category: 'damage', amount: '150.50', deducted_on: '2026-10-02' },
    { id: hex(201), category: 'other', amount: '50.00', deducted_on: '2026-10-05' },
  ]);
  const leave = await target.client.query('SELECT id, employee_id, type, status, days FROM leave_requests ORDER BY id');
  assert.deepEqual(leave.rows, [
    { id: hex(300), employee_id: hex(DRIVER), type: 'vacation', status: 'approved', days: '3.0' },
    { id: hex(500), employee_id: hex(EMPLOYEE_DOC), type: 'sick', status: 'approved', days: '1.0' },
  ]);
});

test('fleet records keep their links and amounts', { skip: skipWithoutPostgres }, async () => {
  const { rows } = await target.client.query('SELECT id, vehicle_code, plate_number, assigned_driver_id, fuel_level, notes FROM vehicles ORDER BY id');
  assert.deepEqual(rows, [
    { id: hex(VAN), vehicle_code: 'VAN-01', plate_number: 'DXB 1234', assigned_driver_id: hex(DRIVER), fuel_level: 80, notes: null },
    { id: hex(BIKE), vehicle_code: 'BIKE-01', plate_number: 'B 1', assigned_driver_id: null, fuel_level: 100, notes: 'Spare' },
  ]);
  const fuel = await target.client.query('SELECT id, vehicle_id, amount, currency, liters, created_by FROM fuel_logs ORDER BY id');
  assert.deepEqual(fuel.rows, [
    { id: hex(600), vehicle_id: hex(VAN), amount: '120.75', currency: 'AED', liters: '40.50', created_by: hex(DRIVER) },
    { id: hex(601), vehicle_id: hex(BIKE), amount: '30.00', currency: 'AED', liters: null, created_by: null },
  ]);
  const incident = await one('SELECT reported_by, status FROM incidents');
  assert.deepEqual(incident, { reported_by: hex(DRIVER), status: 'resolved' });
});

test('a second load into a database that already has the data is refused', { skip: skipWithoutPostgres }, async () => {
  await assert.rejects(loadModule({ source: source.client, target: target.client, module: 'people-fleet' }), /already has 4 rows/);
});

test('a fuel log for an unknown vehicle stops the whole load and leaves nothing behind', { skip: skipWithoutPostgres }, async () => {
  const badSource = await createDatabase('load_bad_source');
  const badTarget = await createDatabase('load_bad_target');
  try {
    for (const [name, docs] of Object.entries(collections)) {
      await badSource.client.query(`CREATE TABLE ${name} (id text PRIMARY KEY, doc jsonb NOT NULL)`);
      const rows = name === 'fuellogs' ? [...docs, { ...docs[0], _id: oid(602), vehicle: oid(GONE) }] : docs;
      for (const doc of rows) {
        await badSource.client.query(`INSERT INTO ${name} (id, doc) VALUES ($1, $2)`, [doc._id.$oid, JSON.stringify(doc)]);
      }
    }
    await migrate(badTarget.client);
    await assert.rejects(loadModule({ source: badSource.client, target: badTarget.client, module: 'people-fleet' }), /fuel_logs_vehicle_id_fkey/);
    const { rows } = await badTarget.client.query('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM vehicles) AS n');
    assert.equal(rows[0].n, '0');
  } finally {
    await Promise.all([badSource.drop(), badTarget.drop()]);
  }
});

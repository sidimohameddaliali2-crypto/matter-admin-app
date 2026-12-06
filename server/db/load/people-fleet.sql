CREATE TEMP TABLE raw_users ON COMMIT DROP AS
SELECT mongo_raw.oid(doc->'_id') AS id, doc, coalesce(doc->'profile', '{}'::jsonb) AS p
FROM mongo_raw.users;

INSERT INTO users (id, email, password_hash, role, permissions, first_name, last_name, phone, picture_url,
                   department, position, dashboard_layout, is_active, last_login_at, created_by, created_at, updated_at)
SELECT u.id,
       lower(btrim(u.doc->>'email')),
       u.doc->>'password',
       coalesce(mongo_raw.txt(u.doc->'role'), 'viewer'),
       CASE WHEN coalesce(mongo_raw.bool(u.doc->'permissionsConfigured'), false) AND u.doc->>'role' IS DISTINCT FROM 'super_admin'
            THEN ARRAY(SELECT d.key FROM role_permission_defaults d
                       WHERE d.role = coalesce(mongo_raw.txt(u.doc->'role'), 'viewer')
                         AND coalesce(mongo_raw.bool(u.doc->'permissions'->d.key), d.granted)
                       ORDER BY d.key) END,
       mongo_raw.txt(u.p->'firstName'),
       mongo_raw.txt(u.p->'lastName'),
       mongo_raw.txt(u.p->'phone'),
       mongo_raw.txt(u.p->'picture'),
       mongo_raw.txt(u.p->'department'),
       mongo_raw.txt(u.p->'position'),
       CASE WHEN jsonb_typeof(u.doc->'dashboardLayout') IN ('object', 'array') THEN mongo_raw.plain(u.doc->'dashboardLayout') END,
       coalesce(mongo_raw.bool(u.doc->'isActive'), true),
       mongo_raw.ts(u.doc->'lastLogin'),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(u.doc->'createdBy')),
       coalesce(mongo_raw.ts(u.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(u.doc->'updatedAt'), mongo_raw.ts(u.doc->'createdAt'), now())
FROM raw_users u;

INSERT INTO driver_profiles (user_id, status, color_code, license_number, license_expiry, national_id, assigned_zone,
                             shift_timing, vehicle_type, truckoom_vehicle_no, stop_capacity, vehicle_paper_url,
                             last_lat, last_lng, last_location_at, last_location_address)
SELECT u.id,
       coalesce(mongo_raw.txt(u.p->'status'), 'offline'),
       coalesce(mongo_raw.txt(u.p->'colorCode'), '#000000'),
       mongo_raw.txt(u.p->'licenseNumber'),
       mongo_raw.day(u.p->'licenseExpiry'),
       mongo_raw.txt(u.p->'nationalId'),
       mongo_raw.txt(u.p->'assignedZone'),
       mongo_raw.txt(u.p->'shiftTiming'),
       mongo_raw.txt(u.p->'vehicleType'),
       mongo_raw.txt(u.p->'truckoomVehicleNo'),
       mongo_raw.num(u.p->'stopCapacity')::integer,
       mongo_raw.txt(u.p->'vehiclePaper'),
       mongo_raw.num(u.doc->'location'->'latitude')::double precision,
       mongo_raw.num(u.doc->'location'->'longitude')::double precision,
       coalesce(mongo_raw.ts(u.doc->'location'->'recordedAt'), mongo_raw.ts(u.doc->'location'->'lastUpdated')),
       mongo_raw.txt(u.doc->'location'->'address')
FROM raw_users u
WHERE u.doc->>'role' = 'driver'
   OR mongo_raw.txt(u.p->'licenseNumber') IS NOT NULL
   OR mongo_raw.txt(u.p->'truckoomVehicleNo') IS NOT NULL
   OR mongo_raw.txt(u.p->'vehicleType') IS NOT NULL
   OR mongo_raw.num(u.doc->'location'->'latitude') IS NOT NULL;

INSERT INTO user_push_tokens (id, user_id, token, platform, added_at)
SELECT DISTINCT ON (u.id, t.value->>'token')
       coalesce(mongo_raw.oid(t.value->'_id'), new_object_id()),
       u.id,
       t.value->>'token',
       mongo_raw.txt(t.value->'platform'),
       coalesce(mongo_raw.ts(t.value->'addedAt'), mongo_raw.ts(u.doc->'updatedAt'), now())
FROM raw_users u
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u.doc->'pushTokens') = 'array'
                                             THEN u.doc->'pushTokens' ELSE '[]'::jsonb END) AS t
WHERE mongo_raw.txt(t.value->'token') IS NOT NULL
ORDER BY u.id, t.value->>'token', mongo_raw.ts(t.value->'addedAt') DESC NULLS LAST;

CREATE TEMP TABLE hr_users ON COMMIT DROP AS
SELECT u.*
FROM raw_users u
WHERE mongo_raw.num(u.p->'baseSalary') IS NOT NULL
   OR mongo_raw.ts(u.p->'joiningDate') IS NOT NULL
   OR coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(u.p->'deductions') = 'array' THEN u.p->'deductions' END), 0) > 0
   OR coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(u.p->'vacation'->'history') = 'array' THEN u.p->'vacation'->'history' END), 0) > 0
   OR coalesce(mongo_raw.num(u.p->'vacation'->'usedDays'), 0) > 0
   OR coalesce(mongo_raw.num(u.p->'vacation'->'allowanceDays'), 30) <> 30
   OR coalesce(mongo_raw.txt(u.p->'contractType'), 'full_time') <> 'full_time';

INSERT INTO employees (id, user_id, first_name, last_name, email, phone, position, department, hire_date, status,
                       base_salary, contract_type, balance_year, vacation_allocated, vacation_used,
                       public_holiday_allocated, public_holiday_used, sick_allocated, sick_used,
                       created_by, created_at, updated_at)
SELECT mongo_raw.oid(e.doc->'_id'),
       linked.id,
       btrim(e.doc->>'firstName'),
       btrim(e.doc->>'lastName'),
       lower(mongo_raw.txt(e.doc->'email')),
       mongo_raw.txt(e.doc->'phone'),
       mongo_raw.txt(e.doc->'position'),
       mongo_raw.txt(e.doc->'department'),
       coalesce(mongo_raw.day(e.doc->'hireDate'), mongo_raw.day(linked.p->'joiningDate')),
       coalesce(mongo_raw.txt(e.doc->'status'), 'active'),
       mongo_raw.num(linked.p->'baseSalary'),
       mongo_raw.txt(linked.p->'contractType'),
       coalesce(mongo_raw.num(e.doc->'balanceYear')::integer, extract(year FROM now() AT TIME ZONE 'Asia/Dubai')::integer),
       coalesce(mongo_raw.num(e.doc->'leaveBalances'->'vacation'->'allocatedDays'), 21),
       coalesce(mongo_raw.num(e.doc->'leaveBalances'->'vacation'->'usedDays'), 0),
       coalesce(mongo_raw.num(e.doc->'leaveBalances'->'publicHoliday'->'allocatedDays'), 24),
       coalesce(mongo_raw.num(e.doc->'leaveBalances'->'publicHoliday'->'usedDays'), 0),
       coalesce(mongo_raw.num(e.doc->'leaveBalances'->'sick'->'allocatedDays'), 10),
       coalesce(mongo_raw.num(e.doc->'leaveBalances'->'sick'->'usedDays'), 0),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(e.doc->'createdBy')),
       coalesce(mongo_raw.ts(e.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(e.doc->'updatedAt'), mongo_raw.ts(e.doc->'createdAt'), now())
FROM mongo_raw.employees e
LEFT JOIN raw_users linked ON linked.id = mongo_raw.oid(e.doc->'userId');

INSERT INTO employees (id, user_id, first_name, last_name, email, phone, position, department, hire_date, status,
                       base_salary, contract_type, balance_year, vacation_allocated, vacation_used,
                       created_by, created_at, updated_at)
SELECT u.id,
       u.id,
       coalesce(mongo_raw.txt(u.p->'firstName'), split_part(u.doc->>'email', '@', 1)),
       coalesce(mongo_raw.txt(u.p->'lastName'), ''),
       lower(btrim(u.doc->>'email')),
       mongo_raw.txt(u.p->'phone'),
       mongo_raw.txt(u.p->'position'),
       mongo_raw.txt(u.p->'department'),
       mongo_raw.day(u.p->'joiningDate'),
       CASE WHEN coalesce(mongo_raw.bool(u.doc->'isActive'), true) THEN 'active' ELSE 'inactive' END,
       mongo_raw.num(u.p->'baseSalary'),
       mongo_raw.txt(u.p->'contractType'),
       extract(year FROM now() AT TIME ZONE 'Asia/Dubai')::integer,
       coalesce(mongo_raw.num(u.p->'vacation'->'allowanceDays'), 30),
       coalesce(mongo_raw.num(u.p->'vacation'->'usedDays'), 0),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(u.doc->'createdBy')),
       coalesce(mongo_raw.ts(u.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(u.doc->'updatedAt'), mongo_raw.ts(u.doc->'createdAt'), now())
FROM hr_users u
WHERE NOT EXISTS (SELECT 1 FROM employees e WHERE e.user_id = u.id);

INSERT INTO employee_deductions (id, employee_id, category, amount, reason, deducted_on)
SELECT coalesce(mongo_raw.oid(d.value->'_id'), new_object_id()),
       e.id,
       coalesce(mongo_raw.txt(d.value->'category'), 'other'),
       coalesce(mongo_raw.num(d.value->'amount'), 0),
       mongo_raw.txt(d.value->'reason'),
       coalesce(mongo_raw.day(d.value->'date'), mongo_raw.day(u.doc->'updatedAt'), (now() AT TIME ZONE 'Asia/Dubai')::date)
FROM hr_users u
JOIN employees e ON e.user_id = u.id
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u.p->'deductions') = 'array'
                                             THEN u.p->'deductions' ELSE '[]'::jsonb END) AS d;

INSERT INTO leave_requests (id, employee_id, type, start_date, end_date, days, status, reason, rejection_reason,
                            requested_by, approved_by, approved_at, created_at, updated_at)
SELECT mongo_raw.oid(l.doc->'_id'),
       mongo_raw.oid(l.doc->'employee'),
       l.doc->>'type',
       mongo_raw.day(l.doc->'startDate'),
       mongo_raw.day(l.doc->'endDate'),
       mongo_raw.num(l.doc->'days'),
       coalesce(mongo_raw.txt(l.doc->'status'), 'pending'),
       mongo_raw.txt(l.doc->'reason'),
       mongo_raw.txt(l.doc->'rejectionReason'),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(l.doc->'requestedBy')),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(l.doc->'approvedBy')),
       mongo_raw.ts(l.doc->'approvedAt'),
       coalesce(mongo_raw.ts(l.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(l.doc->'updatedAt'), mongo_raw.ts(l.doc->'createdAt'), now())
FROM mongo_raw.leaverequests l;

INSERT INTO leave_requests (id, employee_id, type, start_date, end_date, days, status, reason, created_at, updated_at)
SELECT coalesce(mongo_raw.oid(h.value->'_id'), new_object_id()),
       e.id,
       'vacation',
       mongo_raw.day(h.value->'startDate'),
       mongo_raw.day(h.value->'endDate'),
       mongo_raw.num(h.value->'days'),
       'approved',
       mongo_raw.txt(h.value->'reason'),
       coalesce(mongo_raw.ts(h.value->'loggedAt'), now()),
       coalesce(mongo_raw.ts(h.value->'loggedAt'), now())
FROM hr_users u
JOIN employees e ON e.user_id = u.id
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u.p->'vacation'->'history') = 'array'
                                             THEN u.p->'vacation'->'history' ELSE '[]'::jsonb END) AS h;

INSERT INTO vehicles (id, vehicle_code, type, plate_number, assigned_driver_id, status, fuel_level, notes, created_at, updated_at)
SELECT mongo_raw.oid(v.doc->'_id'),
       upper(btrim(v.doc->>'vehicleId')),
       v.doc->>'type',
       upper(btrim(v.doc->>'plateNumber')),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(v.doc->'assignedDriver')),
       coalesce(mongo_raw.txt(v.doc->'status'), 'idle'),
       coalesce(mongo_raw.num(v.doc->'fuelLevel'), 100)::smallint,
       mongo_raw.txt(v.doc->'notes'),
       coalesce(mongo_raw.ts(v.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(v.doc->'updatedAt'), mongo_raw.ts(v.doc->'createdAt'), now())
FROM mongo_raw.vehicles v;

INSERT INTO fuel_logs (id, vehicle_id, logged_on, amount, currency, liters, odometer, station, notes, created_by, created_at, updated_at)
SELECT mongo_raw.oid(f.doc->'_id'),
       mongo_raw.oid(f.doc->'vehicle'),
       coalesce(mongo_raw.ts(f.doc->'date'), mongo_raw.ts(f.doc->'createdAt'), now()),
       mongo_raw.num(f.doc->'amount'),
       upper(coalesce(mongo_raw.txt(f.doc->'currency'), 'AED')),
       mongo_raw.num(f.doc->'liters'),
       mongo_raw.num(f.doc->'odometer')::integer,
       mongo_raw.txt(f.doc->'station'),
       mongo_raw.txt(f.doc->'notes'),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(f.doc->'createdBy')),
       coalesce(mongo_raw.ts(f.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(f.doc->'updatedAt'), mongo_raw.ts(f.doc->'createdAt'), now())
FROM mongo_raw.fuellogs f;

INSERT INTO incidents (id, occurred_on, vehicle_type, incident_type, description, status, reported_by, created_at, updated_at)
SELECT mongo_raw.oid(i.doc->'_id'),
       mongo_raw.ts(i.doc->'date'),
       i.doc->>'vehicleType',
       i.doc->>'incidentType',
       mongo_raw.txt(i.doc->'description'),
       coalesce(mongo_raw.txt(i.doc->'status'), 'open'),
       (SELECT r.id FROM raw_users r WHERE r.id = mongo_raw.oid(i.doc->'reportedBy')),
       coalesce(mongo_raw.ts(i.doc->'createdAt'), now()),
       coalesce(mongo_raw.ts(i.doc->'updatedAt'), mongo_raw.ts(i.doc->'createdAt'), now())
FROM mongo_raw.incidents i;

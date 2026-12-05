CREATE EXTENSION IF NOT EXISTS citext;

CREATE DOMAIN object_id AS text CHECK (VALUE ~ '^[0-9a-f]{24}$');

CREATE FUNCTION new_object_id() RETURNS object_id LANGUAGE sql VOLATILE AS $$
  SELECT (lpad(to_hex(floor(extract(epoch FROM clock_timestamp()))::bigint), 8, '0')
          || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16))::object_id
$$;

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE TABLE meal_plans (code text PRIMARY KEY);
INSERT INTO meal_plans VALUES ('Standard'),('Customized'),('Premium'),('Vegan'),('Keto'),('Paleo'),
  ('Bodybuilder'),('Lean 2 Meal'),('Lean 3 Meal'),('Thrive 2 Meal'),('Thrive 3 Meal'),('Perform 2 Meal'),('Perform 3 Meal');

CREATE TABLE users (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  email                  citext NOT NULL UNIQUE,
  password_hash          text NOT NULL,
  role                   text NOT NULL DEFAULT 'viewer' CHECK (role IN
    ('super_admin','admin','manager','dispatcher','driver','store_keeper','viewer','yellowblock_user','kitchen')),
  permissions            text[],
  first_name             text,
  last_name              text,
  phone                  text,
  picture_url            text,
  department             text,
  position               text,
  dashboard_layout       jsonb,
  is_active              boolean NOT NULL DEFAULT true,
  last_login_at          timestamptz,
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_role_idx ON users (role) WHERE is_active;

CREATE TABLE driver_profiles (
  user_id                object_id PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status                 text NOT NULL DEFAULT 'offline',
  color_code             text NOT NULL DEFAULT '#000000',
  license_number         text,
  license_expiry         date,
  national_id            text,
  assigned_zone          text,
  shift_timing           text,
  vehicle_type           text CHECK (vehicle_type IN ('bike','van','car')),
  truckoom_vehicle_no    text,
  stop_capacity          integer CHECK (stop_capacity >= 0),
  vehicle_paper_url      text,
  last_lat               double precision,
  last_lng               double precision,
  last_location_at       timestamptz,
  last_location_address  text
);

CREATE TABLE user_push_tokens (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  user_id                object_id NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token                  text NOT NULL,
  platform               text CHECK (platform IN ('ios','android')),
  added_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

CREATE TABLE employees (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  user_id                object_id UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  first_name             text NOT NULL,
  last_name              text NOT NULL,
  email                  citext,
  phone                  text,
  position               text,
  department             text,
  hire_date              date,
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  base_salary            numeric(12,2),
  contract_type          text CHECK (contract_type IN ('full_time','part_time','contract','temporary')),
  balance_year           integer NOT NULL,
  vacation_allocated     numeric(5,1) NOT NULL DEFAULT 21,
  vacation_used          numeric(5,1) NOT NULL DEFAULT 0,
  public_holiday_allocated numeric(5,1) NOT NULL DEFAULT 24,
  public_holiday_used    numeric(5,1) NOT NULL DEFAULT 0,
  sick_allocated         numeric(5,1) NOT NULL DEFAULT 10,
  sick_used              numeric(5,1) NOT NULL DEFAULT 0,
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX employees_department_idx ON employees (department);

CREATE TABLE leave_requests (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  employee_id            object_id NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  type                   text NOT NULL CHECK (type IN ('vacation','publicHoliday','sick')),
  start_date             date NOT NULL,
  end_date               date NOT NULL,
  days                   numeric(5,1) NOT NULL CHECK (days > 0),
  status                 text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reason                 text,
  rejection_reason       text,
  requested_by           object_id REFERENCES users(id) ON DELETE SET NULL,
  approved_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  approved_at            timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX leave_requests_employee_idx ON leave_requests (employee_id, start_date DESC);

CREATE TABLE employee_deductions (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  employee_id            object_id NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category               text NOT NULL DEFAULT 'other' CHECK (category IN ('fine','damage','other')),
  amount                 numeric(12,2) NOT NULL DEFAULT 0,
  reason                 text,
  deducted_on            date NOT NULL
);
CREATE INDEX employee_deductions_employee_idx ON employee_deductions (employee_id);

CREATE TABLE vehicles (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  vehicle_code           text NOT NULL UNIQUE CHECK (vehicle_code = upper(btrim(vehicle_code))),
  type                   text NOT NULL CHECK (type IN ('truck','van','car','bike')),
  plate_number           text NOT NULL CHECK (plate_number = upper(btrim(plate_number))),
  assigned_driver_id     object_id REFERENCES users(id) ON DELETE SET NULL,
  status                 text NOT NULL DEFAULT 'idle' CHECK (status IN ('active','maintenance','idle','inactive')),
  fuel_level             smallint NOT NULL DEFAULT 100 CHECK (fuel_level BETWEEN 0 AND 100),
  notes                  text CHECK (length(notes) <= 500),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vehicles_driver_idx ON vehicles (assigned_driver_id);

CREATE TABLE fuel_logs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  vehicle_id             object_id NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  logged_on              timestamptz NOT NULL DEFAULT now(),
  amount                 numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency               char(3) NOT NULL DEFAULT 'AED',
  liters                 numeric(8,2) CHECK (liters >= 0),
  odometer               integer CHECK (odometer >= 0),
  station                text CHECK (length(station) <= 120),
  notes                  text CHECK (length(notes) <= 500),
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fuel_logs_vehicle_idx ON fuel_logs (vehicle_id, logged_on DESC);

CREATE TABLE incidents (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  occurred_on            timestamptz NOT NULL,
  vehicle_type           text NOT NULL CHECK (vehicle_type IN ('bike','van')),
  incident_type          text NOT NULL CHECK (incident_type IN ('accident','not_working')),
  description            text CHECK (length(description) <= 500),
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  reported_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vehicle_location_points (
  id                     object_id PRIMARY KEY,
  vehicle_no             text NOT NULL,
  driver_id              object_id REFERENCES users(id) ON DELETE SET NULL,
  lat                    double precision,
  lng                    double precision,
  recorded_at            timestamptz NOT NULL,
  gps_time               timestamptz,
  tracker_server_time    timestamptz,
  speed_kph              real,
  ignition               text,
  tracker_status         text,
  location_source        text,
  fix_age_ms             bigint,
  quality_flags          text[],
  driver_mapping_state   text,
  capture_batch_id       text,
  capture_row            integer
);
CREATE INDEX vehicle_location_points_vehicle_idx ON vehicle_location_points (vehicle_no, recorded_at);
CREATE INDEX vehicle_location_points_driver_idx  ON vehicle_location_points (driver_id, recorded_at);
CREATE INDEX vehicle_location_points_recorded_idx ON vehicle_location_points USING brin (recorded_at);

CREATE TABLE vehicle_daily_routes (
  vehicle_no             text NOT NULL,
  business_date          date NOT NULL,
  driver_ids             object_id[] NOT NULL DEFAULT '{}',
  first_point_at         timestamptz NOT NULL,
  last_point_at          timestamptz NOT NULL,
  point_count            integer NOT NULL CHECK (point_count > 0),
  distance_km            numeric(8,2) NOT NULL CHECK (distance_km >= 0),
  moving_minutes         integer,
  route_polyline         text,
  archive_object_key     text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vehicle_no, business_date),
  CHECK (last_point_at >= first_point_at)
);

CREATE TABLE driver_location_points (
  id                     text PRIMARY KEY,
  driver_id              object_id NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id              text NOT NULL,
  run_id                 text NOT NULL,
  lat                    double precision,
  lng                    double precision,
  accuracy               real,
  speed                  real,
  heading                real,
  recorded_at            timestamptz NOT NULL,
  received_at            timestamptz NOT NULL,
  fingerprint            text NOT NULL
);
CREATE INDEX driver_location_points_driver_idx ON driver_location_points (driver_id, recorded_at);

CREATE TABLE partners (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  business_name          text NOT NULL,
  account_category       text NOT NULL DEFAULT 'partner' CHECK (account_category IN ('retail','member','partner')),
  business_type          text NOT NULL CHECK (business_type IN ('cafe','gym','restaurant','other')),
  contact_name           text NOT NULL,
  email                  citext NOT NULL UNIQUE,
  password_hash          text NOT NULL,
  phone                  text NOT NULL DEFAULT '',
  address                text NOT NULL DEFAULT '',
  minimum_order          numeric(12,2) NOT NULL DEFAULT 0 CHECK (minimum_order >= 0),
  default_delivery_time  text,
  profile_picture_url    text,
  member_invite_token    text UNIQUE,
  menu_selection_enabled boolean NOT NULL DEFAULT false,
  preset_c               numeric(6,1) NOT NULL DEFAULT 0,
  preset_p               numeric(6,1) NOT NULL DEFAULT 0,
  preset_f               numeric(6,1) NOT NULL DEFAULT 0,
  is_active              boolean NOT NULL DEFAULT true,
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  last_login_at          timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE partner_contacts (
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  role                   text NOT NULL CHECK (role IN ('point_of_contact','finance','owner')),
  full_name              text NOT NULL DEFAULT '',
  email                  citext CHECK (email = '' OR email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  phone                  text NOT NULL DEFAULT '',
  PRIMARY KEY (partner_id, role)
);

CREATE TABLE partner_menu_items (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  name                   text NOT NULL,
  meal_type              text NOT NULL CHECK (meal_type IN ('breakfast','main','snack','bowl','wraps-buns','oats')),
  description            text NOT NULL DEFAULT '',
  price                  numeric(12,2) NOT NULL CHECK (price >= 0),
  selling_price          numeric(12,2) CHECK (selling_price >= 0),
  is_available           boolean NOT NULL DEFAULT true,
  available_from         date,
  available_to           date,
  category               text NOT NULL DEFAULT '',
  ingredients            text[] NOT NULL DEFAULT '{}',
  sort_order             integer NOT NULL DEFAULT 0,
  source                 text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','menu-selection')),
  breakfast_sync_key     text,
  breakfast_schedule_revision integer NOT NULL DEFAULT 0,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_menu_items_type_idx ON partner_menu_items (meal_type, sort_order);
CREATE UNIQUE INDEX partner_menu_items_breakfast_sync_uq ON partner_menu_items (breakfast_sync_key)
  WHERE source = 'menu-selection' AND meal_type = 'breakfast' AND breakfast_sync_key IS NOT NULL;

CREATE TABLE partner_menu_item_dates (
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE CASCADE,
  available_on           date NOT NULL,
  weekly_menu_id         object_id,
  UNIQUE NULLS NOT DISTINCT (menu_item_id, available_on, weekly_menu_id)
);

CREATE TABLE space_menu_items (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE CASCADE,
  is_active              boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, menu_item_id)
);

CREATE TABLE space_prices (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE CASCADE,
  price                  numeric(12,2) NOT NULL CHECK (price >= 0),
  effective_from         timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX space_prices_lookup_idx ON space_prices (partner_id, menu_item_id, effective_from DESC);

CREATE TABLE item_costs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE CASCADE,
  cost                   numeric(12,2) NOT NULL CHECK (cost >= 0),
  effective_from         timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX item_costs_lookup_idx ON item_costs (menu_item_id, effective_from DESC);

CREATE TABLE space_orders (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  delivery_date          date NOT NULL,
  delivery_time          text,
  status                 text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','locked','cancelled')),
  order_type             text NOT NULL DEFAULT 'single' CHECK (order_type IN ('single','weekly')),
  week_group_id          text,
  notes                  text NOT NULL DEFAULT '',
  created_by_partner_id  object_id REFERENCES partners(id) ON DELETE SET NULL,
  submitted_at           timestamptz,
  acknowledged_at        timestamptz,
  locked_at              timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX space_orders_partner_date_idx ON space_orders (partner_id, delivery_date);
CREATE INDEX space_orders_status_date_idx  ON space_orders (status, delivery_date);

CREATE TABLE space_order_lines (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  order_id               object_id NOT NULL REFERENCES space_orders(id) ON DELETE CASCADE,
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE RESTRICT,
  quantity               integer NOT NULL CHECK (quantity >= 0),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, menu_item_id)
);
CREATE INDEX space_order_lines_item_idx ON space_order_lines (menu_item_id);

CREATE TABLE invoices (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  archived_at            timestamptz,
  order_id               object_id NOT NULL REFERENCES space_orders(id) ON DELETE RESTRICT,
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  type                   text NOT NULL CHECK (type IN ('partner','matter')),
  status                 text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','locked')),
  invoice_number         text NOT NULL UNIQUE,
  total_revenue          numeric(12,2) NOT NULL DEFAULT 0,
  total_cost             numeric(12,2) NOT NULL DEFAULT 0,
  total_margin           numeric(12,2) NOT NULL DEFAULT 0,
  locked_at              timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, type)
);
CREATE INDEX invoices_partner_idx ON invoices (partner_id, type, created_at DESC);
CREATE SEQUENCE invoice_number_seq;

CREATE TABLE invoice_lines (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  invoice_id             object_id NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  menu_item_id           object_id REFERENCES partner_menu_items(id) ON DELETE SET NULL,
  item_name              text NOT NULL,
  quantity               integer NOT NULL,
  unit_price             numeric(12,2) NOT NULL,
  unit_cost              numeric(12,2) NOT NULL DEFAULT 0,
  line_revenue           numeric(12,2) NOT NULL,
  line_cost              numeric(12,2) NOT NULL DEFAULT 0,
  line_margin            numeric(12,2) NOT NULL DEFAULT 0,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_lines_invoice_idx ON invoice_lines (invoice_id);

CREATE TABLE waste_logs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  delivery_date          date NOT NULL,
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE RESTRICT,
  item_name              text NOT NULL,
  quantity               integer NOT NULL CHECK (quantity >= 0),
  party                  text NOT NULL CHECK (party IN ('partner','matter')),
  reason                 text NOT NULL CHECK (reason IN ('over-order','spoilage','returns','prep-error')),
  note                   text NOT NULL DEFAULT '',
  created_by_user_id     object_id REFERENCES users(id) ON DELETE SET NULL,
  created_by_partner_id  object_id REFERENCES partners(id) ON DELETE SET NULL,
  logged_at              timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(created_by_user_id, created_by_partner_id) <= 1)
);
CREATE INDEX waste_logs_partner_date_idx ON waste_logs (partner_id, delivery_date DESC);

CREATE TABLE members (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  name                   text NOT NULL,
  email                  citext NOT NULL,
  dietary_exclusions     text NOT NULL DEFAULT '',
  is_active              boolean NOT NULL DEFAULT true,
  last_login_at          timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, email)
);

CREATE TABLE member_orders (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  member_id              object_id NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  partner_id             object_id NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  delivery_date          date NOT NULL,
  delivery_time          text,
  status                 text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','locked','cancelled')),
  notes                  text NOT NULL DEFAULT '',
  submitted_at           timestamptz,
  locked_at              timestamptz,
  cancelled_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_orders_member_date_idx ON member_orders (member_id, delivery_date);
CREATE INDEX member_orders_partner_idx ON member_orders (partner_id, delivery_date);

CREATE TABLE member_order_lines (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  order_id               object_id NOT NULL REFERENCES member_orders(id) ON DELETE CASCADE,
  menu_item_id           object_id NOT NULL REFERENCES partner_menu_items(id) ON DELETE RESTRICT,
  quantity               integer NOT NULL CHECK (quantity >= 0),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, menu_item_id)
);

CREATE TABLE customers (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  archived_at            timestamptz,
  customer_code          text NOT NULL UNIQUE,
  email                  citext UNIQUE CHECK (email <> ''),
  cpf                    text,
  first_name             text,
  last_name              text,
  phone                  text,
  company                text,
  address                text,
  matter_user_id         text UNIQUE CHECK (matter_user_id ~ '^[1-9][0-9]*$'),
  identity_source        text NOT NULL DEFAULT 'matter'
                           CHECK (identity_source IN ('matter','legacy','manual')),
  matter_metadata        jsonb,
  matter_fetched_at      timestamptz,
  partner_id             object_id REFERENCES partners(id) ON DELETE SET NULL,
  meal_exclusion         text NOT NULL DEFAULT '',
  allergies              text[] NOT NULL DEFAULT '{}',
  dietary_restrictions   text[] NOT NULL DEFAULT '{}',
  preferences            text,
  gps_lat                double precision,
  gps_lng                double precision,
  gps_address_id         text,
  gps_source             text,
  gps_address            text,
  geocoded_at            timestamptz,
  data_source            text NOT NULL DEFAULT 'WebData',
  athleat_id             text,
  athleat_mod_id         text,
  athleat_uuid           text,
  athleat_synced_at      timestamptz,
  is_active              boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((gps_lat IS NULL) = (gps_lng IS NULL)),
  CHECK (matter_user_id IS NOT NULL OR identity_source <> 'matter'),
  UNIQUE (id, matter_user_id)
);

CREATE TABLE customer_addresses (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  upstream_address_id    text,
  label                  text,
  category               text,
  city                   text,
  area                   text,
  street                 text,
  building               text,
  floor                  text,
  apartment              text,
  details                text,
  full_text              text NOT NULL,
  lat                    double precision,
  lng                    double precision,
  created_at             timestamptz NOT NULL DEFAULT now(),
  archived_at            timestamptz,
  CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE INDEX customer_addresses_customer_idx ON customer_addresses (customer_id);
CREATE INDEX customer_addresses_upstream_idx ON customer_addresses (upstream_address_id) WHERE upstream_address_id IS NOT NULL;

CREATE TABLE subscriptions (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  matter_subscription_id text UNIQUE CHECK (matter_subscription_id ~ '^[1-9][0-9]*$'),
  matter_user_id         text,
  source                 text NOT NULL DEFAULT 'matter' CHECK (source IN ('matter','manual','legacy')),
  replaces_matter_subscription_id text REFERENCES subscriptions(matter_subscription_id) ON UPDATE CASCADE,
  status                 text NOT NULL CHECK (status IN ('scheduled','active','paused','ended','terminated')),
  renews                 boolean NOT NULL DEFAULT true,
  non_renewal_requested_at timestamptz,
  plan_name              text NOT NULL,
  preset_plan_name       text,
  plan_length_days       smallint CHECK (plan_length_days > 0),
  days_per_week          smallint CHECK (days_per_week BETWEEN 1 AND 7),
  meals_per_day          smallint CHECK (meals_per_day BETWEEN 0 AND 10),
  breakfast_included     boolean,
  snacks_per_day         smallint CHECK (snacks_per_day >= 0),
  total_calories         integer CHECK (total_calories >= 0),
  macro_protein_g        numeric(6,1),
  macro_carbs_g          numeric(6,1),
  macro_fat_g            numeric(6,1),
  weekend_enabled        boolean,
  delivery_window        text,
  start_date             date NOT NULL,
  cycle_end_date         date,
  renewal_due_date       date,
  terminated_at          timestamptz,
  amount_paid            numeric(12,2) CHECK (amount_paid >= 0),
  vat_amount             numeric(12,2) CHECK (vat_amount >= 0),
  bag_deposit            numeric(12,2) CHECK (bag_deposit >= 0),
  currency               char(3),
  discount_percent       numeric(5,2) CHECK (discount_percent BETWEEN 0 AND 100),
  source_updated_at      timestamptz,
  fetched_at             timestamptz,
  sync_state             text NOT NULL DEFAULT 'ok' CHECK (sync_state IN ('ok','missing_upstream','conflict')),
  last_seen_upstream_at  timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'terminated' OR terminated_at IS NOT NULL),
  CHECK (source <> 'matter' OR (matter_subscription_id IS NOT NULL AND matter_user_id IS NOT NULL)),
  CHECK (replaces_matter_subscription_id IS NULL OR replaces_matter_subscription_id <> matter_subscription_id),
  CHECK (cycle_end_date IS NULL OR cycle_end_date >= start_date),
  UNIQUE (customer_id, matter_subscription_id),
  FOREIGN KEY (customer_id, matter_user_id) REFERENCES customers(id, matter_user_id) ON UPDATE CASCADE
);
CREATE INDEX subscriptions_customer_idx ON subscriptions (customer_id, start_date DESC);
CREATE INDEX subscriptions_status_idx   ON subscriptions (status) WHERE status IN ('active','paused','scheduled');

CREATE TABLE subscription_days (
  subscription_id        object_id NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  day                    date NOT NULL,
  status                 text NOT NULL CHECK (status IN ('active','paused','skipped','cancelled')),
  double_delivery        boolean NOT NULL DEFAULT false,
  changed_by_source      text NOT NULL DEFAULT 'upstream' CHECK (changed_by_source IN ('upstream','staff','customer')),
  changed_by_user_id     object_id REFERENCES users(id) ON DELETE SET NULL,
  upstream_admin_name    text,
  changed_at             timestamptz,
  PRIMARY KEY (subscription_id, day)
);
CREATE INDEX subscription_days_day_idx ON subscription_days (day, status);

CREATE TABLE subscription_address_periods (
  subscription_id        object_id NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  effective_from         date NOT NULL,
  address_id             object_id NOT NULL REFERENCES customer_addresses(id) ON DELETE RESTRICT,
  recorded_by_user_id    object_id REFERENCES users(id) ON DELETE SET NULL,
  recorded_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, effective_from)
);

CREATE TABLE subscription_events (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subscription_id        object_id NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  kind                   text NOT NULL CHECK (kind IN ('created','renewed','pause','resume','skip',
                           'non_renewal','terminate','reactivate','plan_change','address_change','sync_missing','sync_conflict')),
  phase                  text NOT NULL CHECK (phase IN ('requested','effective','failed')),
  effective_date         date,
  source                 text NOT NULL CHECK (source IN ('upstream','staff','customer','system')),
  actor_user_id          object_id REFERENCES users(id) ON DELETE SET NULL,
  detail                 jsonb,
  occurred_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscription_events_sub_idx ON subscription_events (subscription_id, occurred_at);

CREATE TABLE subscription_exclusions (
  subscription_id        object_id NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  kind                   text NOT NULL CHECK (kind IN ('exclusion','allergen')),
  value                  text NOT NULL,
  PRIMARY KEY (subscription_id, kind, value)
);
CREATE INDEX customers_partner_idx ON customers (partner_id) WHERE partner_id IS NOT NULL;
CREATE INDEX customers_cpf_idx ON customers (cpf) WHERE cpf IS NOT NULL;
CREATE INDEX customers_athleat_idx ON customers (athleat_id) WHERE athleat_id IS NOT NULL;
CREATE INDEX customers_phone_idx ON customers (phone) WHERE phone IS NOT NULL;
CREATE SEQUENCE customer_code_seq;

CREATE TABLE customer_geofences (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  key                    text NOT NULL UNIQUE,
  name                   text NOT NULL,
  customer_id            object_id REFERENCES customers(id) ON DELETE SET NULL,
  lat                    double precision,
  lng                    double precision,
  radius_metres          integer NOT NULL,
  truckoom_id            text,
  business_date          date,
  deleted_at             timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_geofences_date_idx ON customer_geofences (business_date);

CREATE TABLE communications (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  type                   text NOT NULL CHECK (type IN ('renewal','renewal_outside','new_customer','new_customer_outside')),
  customer_code          text,
  customer_name          text,
  title                  text,
  message                text,
  form                   jsonb NOT NULL DEFAULT '{}',
  mentions               text[] NOT NULL DEFAULT '{}',
  slack_text             text,
  sent_to_slack          boolean NOT NULL DEFAULT false,
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX communications_type_idx ON communications (type, created_at DESC);

CREATE TABLE menu_items (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  athleat_id             text,
  item_date              date,
  meal_type              text NOT NULL CHECK (meal_type IN ('breakfast','main','snack')),
  meal_name              text NOT NULL,
  meal_plan              text NOT NULL DEFAULT 'Standard' REFERENCES meal_plans(code),
  description            text,
  ingredients            text,
  protein_source         text NOT NULL DEFAULT '',
  category               text NOT NULL DEFAULT '' CHECK (category IN ('WARM','COLD','')),
  intolerances           text NOT NULL DEFAULT '',
  garnish                text NOT NULL DEFAULT '',
  veg                    text,
  sauce                  text,
  carb_name              text,
  portion_type           text NOT NULL DEFAULT '' CHECK (portion_type IN ('chicken','beef','fish','')),
  rotation_category      text NOT NULL DEFAULT '' CHECK (rotation_category IN ('main','sub','')),
  used_for_core_plan     boolean NOT NULL DEFAULT false,
  instructions           text,
  image_url              text,
  calories               numeric(7,1) NOT NULL DEFAULT 0,
  protein_g              numeric(6,1) NOT NULL DEFAULT 0,
  fat_g                  numeric(6,1) NOT NULL DEFAULT 0,
  fiber_g                numeric(6,1) NOT NULL DEFAULT 0,
  allergens              text[] NOT NULL DEFAULT '{}',
  is_vegan               boolean NOT NULL DEFAULT false,
  is_gluten_free         boolean NOT NULL DEFAULT false,
  cycle_meal             jsonb,
  is_available           boolean NOT NULL DEFAULT true,
  price                  numeric(12,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX menu_items_date_type_idx ON menu_items (item_date, meal_type);

CREATE TABLE menu_item_ingredients (
  menu_item_id           object_id NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  component              text NOT NULL CHECK (component IN ('portion','carb','veg','sauce')),
  position               smallint NOT NULL,
  name                   text NOT NULL,
  visible                boolean NOT NULL DEFAULT true,
  PRIMARY KEY (menu_item_id, component, position)
);

CREATE TABLE weekly_menus (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  title                  text NOT NULL,
  description            text,
  start_date             date NOT NULL,
  end_date               date NOT NULL,
  meal_plans             text[] NOT NULL DEFAULT '{}',
  share_token            text UNIQUE,
  share_short_token      text UNIQUE,
  share_created_at       timestamptz,
  share_expires_at       timestamptz,
  share_is_active        boolean NOT NULL DEFAULT true,
  is_published           boolean NOT NULL DEFAULT false,
  is_active              boolean NOT NULL DEFAULT true,
  enable_completion_message boolean NOT NULL DEFAULT false,
  completion_message     text NOT NULL DEFAULT 'Your meal selections have been saved successfully.',
  selection_deadlines    jsonb NOT NULL,
  view_count             integer NOT NULL DEFAULT 0,
  selection_count        integer NOT NULL DEFAULT 0,
  partner_breakfast_sync_revision integer NOT NULL DEFAULT 0,
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX weekly_menus_range_idx ON weekly_menus (start_date, end_date);
ALTER TABLE partner_menu_item_dates ADD FOREIGN KEY (weekly_menu_id) REFERENCES weekly_menus(id) ON DELETE CASCADE;

CREATE TABLE weekly_menu_items (
  weekly_menu_id         object_id NOT NULL REFERENCES weekly_menus(id) ON DELETE CASCADE,
  menu_date              date NOT NULL,
  meal_type              text NOT NULL CHECK (meal_type IN ('breakfast','main','snack')),
  menu_item_id           object_id NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  PRIMARY KEY (weekly_menu_id, menu_date, meal_type, menu_item_id)
);
CREATE INDEX weekly_menu_items_item_idx ON weekly_menu_items (menu_item_id);

CREATE TABLE weekly_menu_day_options (
  weekly_menu_id         object_id NOT NULL REFERENCES weekly_menus(id) ON DELETE CASCADE,
  option_date            date NOT NULL,
  kind                   text NOT NULL CHECK (kind IN ('snack_first','snack_second','main','sub','breakfast','matter_core')),
  position               smallint NOT NULL,
  name                   text NOT NULL,
  protein_type           text CHECK (protein_type IN ('chicken','beef','fish')),
  c                      numeric(6,1),
  p                      numeric(6,1),
  f                      numeric(6,1),
  exclusions             text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (weekly_menu_id, option_date, kind, position),
  CHECK (kind NOT IN ('main','sub') OR protein_type IS NOT NULL)
);

CREATE TABLE breakfast_presets (
  weekly_menu_id         object_id REFERENCES weekly_menus(id) ON DELETE CASCADE,
  name_key               text NOT NULL,
  breakfast_name         text NOT NULL DEFAULT '',
  c                      numeric(6,1) NOT NULL DEFAULT 0,
  p                      numeric(6,1) NOT NULL DEFAULT 0,
  f                      numeric(6,1) NOT NULL DEFAULT 0,
  v                      numeric(6,1) NOT NULL DEFAULT 80,
  is_large               boolean NOT NULL DEFAULT false,
  UNIQUE NULLS NOT DISTINCT (weekly_menu_id, name_key)
);

CREATE TABLE snack_presets (
  name_key               text PRIMARY KEY,
  snack_name             text NOT NULL DEFAULT '',
  c                      numeric(6,1) NOT NULL DEFAULT 0,
  p                      numeric(6,1) NOT NULL DEFAULT 0,
  f                      numeric(6,1) NOT NULL DEFAULT 0
);

CREATE TABLE menu_selections (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  weekly_menu_id         object_id NOT NULL REFERENCES weekly_menus(id) ON DELETE RESTRICT,
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  email                  citext NOT NULL,
  matter_email           citext,
  matter_user_id         text REFERENCES customers(matter_user_id) ON UPDATE CASCADE,
  matter_subscription_id text REFERENCES subscriptions(matter_subscription_id) ON UPDATE CASCADE,
  first_name             text,
  last_name              text,
  meal_exclusion         text,
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  kitchen_edit_revision  integer NOT NULL DEFAULT 0,
  kitchen_last_edit      jsonb,
  macros                 jsonb,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (weekly_menu_id, customer_id),
  FOREIGN KEY (customer_id, matter_user_id) REFERENCES customers(id, matter_user_id) ON UPDATE CASCADE,
  FOREIGN KEY (customer_id, matter_subscription_id) REFERENCES subscriptions(customer_id, matter_subscription_id) ON UPDATE CASCADE
);
CREATE INDEX menu_selections_customer_idx ON menu_selections (customer_id);

CREATE TABLE menu_selection_meals (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  selection_id           object_id NOT NULL REFERENCES menu_selections(id) ON DELETE CASCADE,
  meal_date              date NOT NULL,
  meal_type              text NOT NULL CHECK (meal_type IN ('breakfast','main','snack')),
  slot_number            smallint,
  menu_item_id           object_id REFERENCES menu_items(id) ON DELETE SET NULL,
  meal_name              text,
  description            text,
  matter_subscription_id text,
  is_upcoming_plan       boolean NOT NULL DEFAULT false,
  quantity               smallint NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  protein_choice         text,
  veg_choice             text,
  carb_choice            text,
  sauce_choice           text,
  manual_protein_type    text NOT NULL DEFAULT '' CHECK (manual_protein_type IN ('','chicken','beef','fish')),
  carb_veg_preference    text CHECK (carb_veg_preference IN ('kept','replace')),
  carb_veg_action        text CHECK (carb_veg_action IN ('kept','replace')),
  needs_sauce_change     boolean NOT NULL DEFAULT false,
  needs_garnish_change   boolean NOT NULL DEFAULT false,
  conflicts              jsonb,
  snack_c                numeric(6,1),
  snack_p                numeric(6,1),
  snack_f                numeric(6,1),
  fallback_snack_recipe_id text,
  fallback_snack_recipe_version text,
  is_auto_assigned       boolean NOT NULL DEFAULT false,
  core_delivery_food_day smallint CHECK (core_delivery_food_day IN (1,2)),
  core_delivery_snack_slot smallint CHECK (core_delivery_snack_slot >= 0),
  remark                 text NOT NULL DEFAULT ''
);
CREATE INDEX menu_selection_meals_selection_idx ON menu_selection_meals (selection_id, meal_date);
CREATE INDEX menu_selection_meals_item_idx ON menu_selection_meals (menu_item_id);

CREATE TABLE menu_selection_days (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  selection_id           object_id NOT NULL REFERENCES menu_selections(id) ON DELETE CASCADE,
  kind                   text NOT NULL CHECK (kind IN ('note','skip','unpause','auto_hold')),
  day                    date NOT NULL,
  note                   text,
  subscription_id        text,
  pause_status           text CHECK (pause_status IN ('pending','success','already_paused','failed','declined')),
  resume_date            date,
  error                  text,
  actor_id               text,
  actor_name             text,
  occurred_at            timestamptz
);
CREATE INDEX menu_selection_days_selection_idx ON menu_selection_days (selection_id, kind, day);

CREATE TABLE kitchen_meal_edits (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  weekly_menu_id         object_id NOT NULL REFERENCES weekly_menus(id) ON DELETE CASCADE,
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  meal_date              date NOT NULL,
  action                 text NOT NULL,
  actor_id               text,
  actor_name             text,
  quantity               integer,
  reason                 text,
  summary                text,
  before                 jsonb,
  after                  jsonb,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_meal_edits_lookup_idx ON kitchen_meal_edits (weekly_menu_id, customer_id, created_at DESC);

CREATE TABLE handoffs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  type                   text NOT NULL DEFAULT 'van_handoff' CHECK (type IN ('van_handoff','kitchen_return')),
  van_driver_id          object_id REFERENCES users(id) ON DELETE SET NULL,
  bike_driver_id         object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  handoff_date           date NOT NULL,
  meeting_lat            double precision NOT NULL,
  meeting_lng            double precision NOT NULL,
  meeting_name           text,
  meeting_poi_type       text,
  meeting_osm_id         text,
  plan                   jsonb,
  status                 text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','van_arrived','bike_arrived','completed','cancelled')),
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX handoffs_bike_idx ON handoffs (bike_driver_id, handoff_date);
CREATE INDEX handoffs_van_idx ON handoffs (van_driver_id, handoff_date);

CREATE TABLE deliveries (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  type                   text NOT NULL DEFAULT 'Delivery' CHECK (type IN ('Delivery','Task','Collection')),
  task_type              text CHECK (task_type IN ('Bag Collection','Purchase','Inspection')),
  status                 text NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending','assigned','on_route','picked_up','delivered','failed','completed','collected','cancelled')),
  customer_id            object_id REFERENCES customers(id) ON DELETE RESTRICT,
  customer_code          text NOT NULL,
  customer_name          text NOT NULL,
  customer_phone         text NOT NULL DEFAULT '',
  matter_user_id         text REFERENCES customers(matter_user_id) ON UPDATE CASCADE,
  matter_subscription_id text REFERENCES subscriptions(matter_subscription_id) ON UPDATE CASCADE,
  scheduled_time         timestamptz NOT NULL,
  delivered_time         timestamptz,
  completed_at           timestamptz,
  driver_id              object_id REFERENCES users(id) ON DELETE SET NULL,
  route_order            integer,
  route_optimized_at     timestamptz,
  handoff_id             object_id REFERENCES handoffs(id) ON DELETE SET NULL,
  company                text NOT NULL DEFAULT 'Matter' CHECK (length(company) <= 100),
  other_company          text,
  zone                   text,
  address                text,
  address_id             text,
  address_label          text,
  address_city           text,
  address_area           text,
  address_street         text,
  address_building       text,
  address_floor          text,
  address_apartment      text,
  address_unit           text,
  address_details        text,
  address_category       text,
  address_source_category text,
  address_status         text,
  location_type          text CHECK (location_type IN ('Villa','Apartment')),
  lat                    double precision,
  lng                    double precision,
  map_link               text,
  notes                  text,
  delivery_timing        text NOT NULL DEFAULT 'on-time' CHECK (delivery_timing IN ('early','on-time','late')),
  late_minutes           integer NOT NULL DEFAULT 0,
  early_minutes          integer NOT NULL DEFAULT 0,
  service_date           date,
  slot                   smallint NOT NULL DEFAULT 1 CHECK (slot BETWEEN 1 AND 3),
  address_ref_id         object_id REFERENCES customer_addresses(id) ON DELETE RESTRICT,
  version                integer NOT NULL DEFAULT 1,
  matter_import_key      text,
  matter_import_customer_key text,
  matter_import_source_customer_key text,
  change_flag_active     boolean NOT NULL DEFAULT false,
  change_flag_changed_at timestamptz,
  change_flag_fields     text[],
  change_flag_note       text,
  change_flag_ack_at     timestamptz,
  change_flag_ack_by     object_id REFERENCES users(id) ON DELETE SET NULL,
  archived_at            timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((lat IS NULL) = (lng IS NULL)),
  CHECK (task_type IS NULL OR type = 'Task' OR (type = 'Collection' AND task_type = 'Bag Collection')),
  CHECK (customer_id IS NOT NULL OR lower(company) <> 'matter'),
  FOREIGN KEY (customer_id, matter_user_id) REFERENCES customers(id, matter_user_id) ON UPDATE CASCADE,
  FOREIGN KEY (customer_id, matter_subscription_id) REFERENCES subscriptions(customer_id, matter_subscription_id) ON UPDATE CASCADE
);
CREATE INDEX deliveries_scheduled_idx        ON deliveries (scheduled_time);
CREATE INDEX deliveries_status_scheduled_idx ON deliveries (status, scheduled_time);
CREATE INDEX deliveries_driver_scheduled_idx ON deliveries (driver_id, scheduled_time);
CREATE INDEX deliveries_customer_idx         ON deliveries (customer_id, scheduled_time);
CREATE INDEX deliveries_customer_code_idx    ON deliveries (customer_code);
CREATE INDEX deliveries_type_scheduled_idx   ON deliveries (type, scheduled_time DESC);
CREATE INDEX deliveries_company_zone_idx     ON deliveries (company, zone);
CREATE INDEX deliveries_matter_sub_idx       ON deliveries (matter_subscription_id) WHERE matter_subscription_id IS NOT NULL;
CREATE INDEX deliveries_matter_user_idx      ON deliveries (matter_user_id) WHERE matter_user_id IS NOT NULL;
CREATE UNIQUE INDEX deliveries_sub_day_slot_uq ON deliveries (matter_subscription_id, service_date, slot)
  WHERE matter_subscription_id IS NOT NULL AND service_date IS NOT NULL AND status <> 'cancelled' AND archived_at IS NULL;
CREATE INDEX deliveries_address_ref_idx      ON deliveries (address_ref_id) WHERE address_ref_id IS NOT NULL;
CREATE INDEX deliveries_handoff_idx          ON deliveries (handoff_id) WHERE handoff_id IS NOT NULL;
CREATE UNIQUE INDEX deliveries_import_key_uq          ON deliveries (matter_import_key) WHERE matter_import_key IS NOT NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX deliveries_import_customer_key_uq ON deliveries (matter_import_customer_key) WHERE matter_import_customer_key IS NOT NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX deliveries_import_source_key_uq   ON deliveries (matter_import_source_customer_key) WHERE matter_import_source_customer_key IS NOT NULL AND archived_at IS NULL;

CREATE TABLE delivery_events (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  delivery_id            object_id NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  status                 text,
  occurred_at            timestamptz NOT NULL,
  timestamp_meaning      text,
  notes                  text,
  actor_id               text,
  actor_name             text,
  operation_id           text,
  changed_fields         text[],
  old_values             jsonb,
  new_values             jsonb,
  delivery_change_id     object_id
);
CREATE INDEX delivery_events_delivery_idx ON delivery_events (delivery_id, occurred_at);

CREATE TABLE delivery_proofs (
  delivery_id            object_id PRIMARY KEY REFERENCES deliveries(id) ON DELETE CASCADE,
  photo_url              text,
  image_urls             text[] NOT NULL DEFAULT '{}',
  signature              text,
  proof_type             text,
  delivery_method        text,
  photo_source           text CHECK (photo_source IN ('camera','upload','unknown')),
  photo_captured_at      timestamptz,
  captured_at            timestamptz,
  received_at            timestamptz,
  lat                    double precision,
  lng                    double precision,
  address                text,
  notes                  text,
  verified               boolean,
  qr_skipped             boolean,
  bag_event_id           text,
  fleet_receipt          jsonb
);

CREATE TABLE delivery_bags (
  delivery_id            object_id NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  bag_code               text NOT NULL,
  role                   text NOT NULL CHECK (role IN ('assigned','delivered','scanned','returned','collected')),
  bag_id                 object_id,
  method                 text CHECK (method IN ('qr','manual')),
  occurred_at            timestamptz,
  event_id               text,
  actor_id               object_id REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (delivery_id, role, bag_code)
);
CREATE INDEX delivery_bags_bag_idx ON delivery_bags (bag_code);

CREATE TABLE delivery_collections (
  delivery_id            object_id PRIMARY KEY REFERENCES deliveries(id) ON DELETE CASCADE,
  attempted_at           timestamptz,
  collected_at           timestamptz,
  collected_photo_url    text,
  reported_quantity      smallint CHECK (reported_quantity BETWEEN 0 AND 100),
  expected_quantity      smallint CHECK (expected_quantity BETWEEN 0 AND 100),
  expected_quantity_source text,
  validated_label_count  smallint,
  no_bags_available      boolean NOT NULL DEFAULT false,
  incomplete_identification boolean,
  partial_return         boolean,
  previous_attempt_id    object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  follow_up_id           object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  assigned_service_dates date[],
  cohort_tracked         boolean,
  customer_source        text CHECK (customer_source IN ('internal','manual')),
  phone                  text,
  deposit_already_refunded boolean,
  refund_requested_after_collection boolean,
  duplicate_reason       text,
  recorded_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  recorded_at            timestamptz,
  manual_report_identity text UNIQUE,
  manual_report          jsonb,
  completion_receipt     jsonb,
  sync_review            jsonb,
  archived_at            timestamptz,
  archived_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  archive_reason         text,
  archive_previous_status text
);
CREATE INDEX delivery_collections_no_bags_idx ON delivery_collections (delivery_id) WHERE no_bags_available;
CREATE INDEX delivery_collections_prev_idx ON delivery_collections (previous_attempt_id) WHERE previous_attempt_id IS NOT NULL;

CREATE TABLE delivery_refunds (
  delivery_id            object_id PRIMARY KEY REFERENCES deliveries(id) ON DELETE CASCADE,
  status                 text CHECK (status IN ('pending','not_refunded','refunded')),
  deposit_key            text UNIQUE,
  owner_id               object_id REFERENCES users(id) ON DELETE SET NULL,
  due_date               date,
  method                 text CHECK (method IN ('card','bank_account')),
  reference              text,
  note                   text,
  version                integer NOT NULL DEFAULT 0,
  updated_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  updated_at             timestamptz
);
CREATE INDEX delivery_refunds_status_idx ON delivery_refunds (status, due_date);

CREATE TABLE delivery_refund_events (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  delivery_id            object_id NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  kind                   text NOT NULL CHECK (kind IN ('status','assignment','request_edit')),
  event_id               text,
  status                 text,
  reference              text,
  method                 text,
  owner_id               object_id REFERENCES users(id) ON DELETE SET NULL,
  due_date               date,
  refund_requested       boolean,
  note                   text,
  actor_id               object_id REFERENCES users(id) ON DELETE SET NULL,
  actor_name             text,
  actor_type             text,
  occurred_at            timestamptz NOT NULL
);
CREATE INDEX delivery_refund_events_delivery_idx ON delivery_refund_events (delivery_id, occurred_at);

CREATE TABLE delivery_evidence (
  delivery_id            object_id PRIMARY KEY REFERENCES deliveries(id) ON DELETE CASCADE,
  tracker_visit          jsonb,
  tracker_visit_gps_baseline jsonb,
  completion_failure     jsonb,
  bag_movement_exceptions jsonb,
  matter_source          jsonb,
  matter_revenue         jsonb,
  matter_booking_observations jsonb,
  matter_booking_lineage jsonb,
  route_plan_noop_ids    text[],
  reporting_version      integer
);

CREATE TABLE delivery_complaints (
  delivery_id            object_id PRIMARY KEY REFERENCES deliveries(id) ON DELETE CASCADE,
  complaint_type         text,
  details                text,
  remarks                text,
  resolved               boolean NOT NULL DEFAULT false,
  reported_at            timestamptz,
  compensation_type      text CHECK (compensation_type IN ('refund','extra_day')),
  compensation_amount    numeric(12,2),
  compensation_days      integer
);

CREATE TABLE delivery_changes (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  customer_id            object_id REFERENCES customers(id) ON DELETE RESTRICT,
  customer_code          text NOT NULL,
  customer_name          text NOT NULL,
  customer_phone         text,
  scheduled_date         date NOT NULL,
  changes                jsonb NOT NULL DEFAULT '{}',
  status                 text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','applied','failed','cancelled')),
  applied_at             timestamptz,
  applied_to_delivery_id object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  applied_values         jsonb,
  reason                 text,
  uploaded_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  file_reference         text,
  match_confidence       integer NOT NULL DEFAULT 0,
  matching_fields        text[] NOT NULL DEFAULT '{}',
  range_batch_id         text,
  range_start_date       date,
  range_end_date         date,
  range_sequence         integer,
  range_count            integer,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX delivery_changes_date_status_idx ON delivery_changes (scheduled_date, status);
CREATE INDEX delivery_changes_customer_idx ON delivery_changes (customer_id, scheduled_date);
CREATE INDEX delivery_changes_batch_idx ON delivery_changes (range_batch_id, scheduled_date) WHERE range_batch_id IS NOT NULL;
CREATE INDEX delivery_changes_applied_idx ON delivery_changes (applied_to_delivery_id, status);
ALTER TABLE delivery_events ADD FOREIGN KEY (delivery_change_id) REFERENCES delivery_changes(id) ON DELETE SET NULL;

CREATE TABLE delivery_change_applied_orders (
  delivery_change_id     object_id NOT NULL REFERENCES delivery_changes(id) ON DELETE CASCADE,
  delivery_id            object_id NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
  PRIMARY KEY (delivery_change_id, delivery_id)
);
CREATE INDEX delivery_change_applied_orders_delivery_idx ON delivery_change_applied_orders (delivery_id);

CREATE TABLE delivery_issues (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  customer_id            object_id REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name          text NOT NULL,
  issue_type             text NOT NULL CHECK (issue_type IN ('wrong_item','missing_item','late_delivery','damaged','not_delivered','other')),
  description            text NOT NULL CHECK (length(description) <= 2000),
  photo_url              text,
  priority               text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_at            timestamptz,
  resolved_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  resolved_notes         text CHECK (length(resolved_notes) <= 1000),
  reported_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX delivery_issues_customer_idx ON delivery_issues (customer_id);
CREATE INDEX delivery_issues_status_idx ON delivery_issues (status, created_at DESC);

CREATE TABLE delivery_photo_uploads (
  id                     text PRIMARY KEY,
  actor_id               object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_id              text NOT NULL,
  delivery_id            object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  content_hash           text NOT NULL,
  content_type           text NOT NULL,
  size_bytes             integer NOT NULL CHECK (size_bytes > 0),
  storage_key            text NOT NULL,
  storage_bucket         text NOT NULL,
  storage_base           text NOT NULL,
  url                    text,
  created_at             timestamptz NOT NULL,
  confirmed_at           timestamptz
);
CREATE INDEX delivery_photo_uploads_delivery_idx ON delivery_photo_uploads (delivery_id);

CREATE TABLE third_party_delivery_companies (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  name                   text NOT NULL CHECK (length(name) <= 120),
  logo_url               text NOT NULL,
  whatsapp_number        text NOT NULL DEFAULT '',
  created_by             object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE third_party_delivery_assignments (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  shopify_order_id       text NOT NULL UNIQUE,
  order_number           text NOT NULL DEFAULT '',
  customer_name          text NOT NULL DEFAULT '',
  customer_phone         text NOT NULL DEFAULT '',
  city                   text NOT NULL DEFAULT '',
  address_line1          text NOT NULL DEFAULT '',
  items                  jsonb NOT NULL DEFAULT '[]',
  company_id             object_id NOT NULL REFERENCES third_party_delivery_companies(id) ON DELETE RESTRICT,
  assigned_by            object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at            timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX third_party_assignments_company_idx ON third_party_delivery_assignments (company_id);

CREATE TABLE bags (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  archived_at            timestamptz,
  bag_code               text NOT NULL UNIQUE CHECK (bag_code = upper(btrim(bag_code))),
  qr_code                text,
  bag_type               text NOT NULL DEFAULT 'standard' CHECK (bag_type IN ('standard','on_time_use')),
  status                 text NOT NULL DEFAULT 'available' CHECK (status IN ('available','assigned','in_use','maintenance','retired')),
  lifecycle_state        text CHECK (lifecycle_state IN ('ready','packed','outbound','with_customer','collected','received','cleaning','quarantined','retired')),
  location               text NOT NULL DEFAULT 'warehouse' CHECK (location IN ('warehouse','driver','customer')),
  condition              text NOT NULL DEFAULT 'good' CHECK (condition IN ('excellent','good','fair','poor')),
  quantity               integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  custody_version        integer,
  verified_at            timestamptz,
  assigned_driver_id     object_id REFERENCES users(id) ON DELETE SET NULL,
  assigned_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  assigned_customer_id   object_id REFERENCES customers(id) ON DELETE SET NULL,
  assigned_at            timestamptz,
  expected_return_at     timestamptz,
  current_delivery_id    object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  last_customer_id       object_id REFERENCES customers(id) ON DELETE SET NULL,
  pending_handover       jsonb,
  damage_evidence        jsonb,
  returned_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  returned_at            timestamptz,
  return_lat             double precision,
  return_lng             double precision,
  return_accuracy        real,
  is_flagged             boolean NOT NULL DEFAULT false,
  flag_reason            text,
  flagged_at             timestamptz,
  last_maintenance_at    timestamptz,
  maintenance_notes      text,
  purchase_date          date,
  expected_lifespan      integer,
  notes                  text,
  is_active              boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bags_assigned_customer_idx ON bags (assigned_customer_id) WHERE assigned_customer_id IS NOT NULL;
CREATE INDEX bags_status_idx ON bags (status) WHERE is_active;
CREATE INDEX bags_location_idx ON bags (location);
CREATE INDEX bags_driver_idx ON bags (assigned_driver_id) WHERE assigned_driver_id IS NOT NULL;
CREATE INDEX bags_current_delivery_idx ON bags (current_delivery_id) WHERE current_delivery_id IS NOT NULL;
ALTER TABLE delivery_bags ADD FOREIGN KEY (bag_id) REFERENCES bags(id) ON DELETE SET NULL;

CREATE TABLE bag_events (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  bag_id                 object_id NOT NULL REFERENCES bags(id) ON DELETE CASCADE,
  occurred_at            timestamptz NOT NULL,
  occurred_at_source     text CHECK (occurred_at_source IN ('qr_scan','manual_entry','queue_submission','reported_time','server_received')),
  event_type             text,
  event_id               text UNIQUE,
  fingerprint            text,
  status                 text,
  lifecycle_state        text,
  location               text,
  delivery_id            object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  driver_id              object_id REFERENCES users(id) ON DELETE SET NULL,
  customer_code          text,
  actor_id               object_id REFERENCES users(id) ON DELETE SET NULL,
  actor_name             text,
  scan_code              text,
  acquisition            text CHECK (acquisition IN ('qr','manual')),
  physical_scan          boolean,
  registered_from_scan   boolean,
  scanned_at             timestamptz,
  proof_photo_url        text,
  old_quantity           integer,
  new_quantity           integer,
  reason                 text,
  notes                  text,
  before                 jsonb,
  reassignment           jsonb
);
CREATE INDEX bag_events_bag_idx ON bag_events (bag_id, occurred_at);
CREATE INDEX bag_events_delivery_idx ON bag_events (delivery_id) WHERE delivery_id IS NOT NULL;

CREATE TABLE bag_notes (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  bag_code               text,
  note_date              date NOT NULL,
  note                   text NOT NULL CHECK (length(note) <= 1000),
  created_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bag_notes_customer_idx ON bag_notes (customer_id, note_date);

CREATE TABLE bag_followups (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  customer_id            object_id NOT NULL UNIQUE REFERENCES customers(id) ON DELETE RESTRICT,
  cycle_key              text NOT NULL,
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open','contacted','awaiting_collection','escalated')),
  owner_id               object_id REFERENCES users(id) ON DELETE SET NULL,
  next_due_at            timestamptz,
  last_contact_at        timestamptz,
  note                   text,
  version                integer NOT NULL DEFAULT 1,
  history                jsonb NOT NULL DEFAULT '[]',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bag_refund_cases (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  request_id             text NOT NULL UNIQUE,
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  subscription_reference text,
  end_evidence           text NOT NULL,
  currency               char(3) NOT NULL DEFAULT 'AED' CHECK (currency = 'AED'),
  amount_minor           integer NOT NULL DEFAULT 15500 CHECK (amount_minor = 15500),
  active                 boolean NOT NULL DEFAULT true,
  status                 text NOT NULL DEFAULT 'review' CHECK (status IN ('review','approved','completed','not_due')),
  version                integer NOT NULL DEFAULT 1,
  approval               jsonb,
  completion             jsonb,
  history                jsonb NOT NULL DEFAULT '[]',
  created_by             object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bag_refund_cases_one_active_uq ON bag_refund_cases (customer_id) WHERE active;

CREATE TABLE bag_refund_case_bags (
  case_id                object_id NOT NULL REFERENCES bag_refund_cases(id) ON DELETE CASCADE,
  bag_id                 object_id NOT NULL REFERENCES bags(id) ON DELETE RESTRICT,
  return_key             text NOT NULL UNIQUE,
  inspection_outcome     text CHECK (inspection_outcome IN ('good','damaged')),
  inspection_note        text,
  receipt_event_id       text,
  damage_event_id        text,
  inspected_by           object_id REFERENCES users(id) ON DELETE SET NULL,
  inspected_at           timestamptz,
  PRIMARY KEY (case_id, bag_id)
);

CREATE TABLE bag_review_cases (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  subject_key            text NOT NULL UNIQUE,
  bag_code               text,
  kind                   text CHECK (kind IN ('movement_exception')),
  attempt                jsonb NOT NULL,
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','awaiting_evidence','ready_for_correction')),
  assigned_to            object_id REFERENCES users(id) ON DELETE SET NULL,
  note                   text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  version                integer NOT NULL DEFAULT 1,
  history                jsonb NOT NULL DEFAULT '[]',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bag_stock_counts (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  request_id             text NOT NULL UNIQUE,
  submitted_by           object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  captured_at            timestamptz NOT NULL,
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  note                   text CHECK (length(note) <= 2000),
  scanned_codes          text[] NOT NULL DEFAULT '{}',
  expected_codes         text[] NOT NULL DEFAULT '{}',
  missing_codes          text[] NOT NULL DEFAULT '{}',
  unexpected_codes       text[] NOT NULL DEFAULT '{}',
  duplicate_scans        integer,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE store_keeper_scans (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  bag_code               text NOT NULL,
  action                 text NOT NULL CHECK (action IN ('assign_scan','return_scan','status_check','scan')),
  result                 text,
  detail                 text,
  source                 text NOT NULL DEFAULT 'store_keeper',
  scanned_at             timestamptz NOT NULL DEFAULT now(),
  scanned_by             object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_keeper_scans_day_idx ON store_keeper_scans (source, scanned_at DESC);
CREATE INDEX store_keeper_scans_bag_idx ON store_keeper_scans (bag_code);

CREATE TABLE refund_messages (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  kind                   text NOT NULL CHECK (kind IN ('refund_link','escalation','daily_digest')),
  delivery_id            object_id REFERENCES deliveries(id) ON DELETE CASCADE,
  stage                  text,
  date_key               date,
  recipient              text,
  message_key            text NOT NULL,
  token_hash             text UNIQUE,
  token_nonce            text,
  expires_at             timestamptz,
  used_at                timestamptz,
  pending_at             timestamptz,
  due_at                 timestamptz,
  state                  text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','uncertain','failed','needs_review','cancelled')),
  attempts               integer NOT NULL DEFAULT 0,
  first_attempt_at       timestamptz,
  next_attempt_at        timestamptz,
  lease_until            timestamptz,
  sent_at                timestamptz,
  message_id             text,
  error_code             text,
  item_count             integer,
  events                 jsonb NOT NULL DEFAULT '[]',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX refund_messages_link_uq ON refund_messages (delivery_id) WHERE kind = 'refund_link';
CREATE UNIQUE INDEX refund_messages_escalation_uq ON refund_messages (delivery_id, stage) WHERE kind = 'escalation';
CREATE UNIQUE INDEX refund_messages_digest_uq ON refund_messages (stage, date_key) WHERE kind = 'daily_digest';
CREATE INDEX refund_messages_queue_idx ON refund_messages (state, next_attempt_at, lease_until);

CREATE TABLE events (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  event_name             text NOT NULL,
  company_user_id        object_id REFERENCES users(id) ON DELETE SET NULL,
  company_name           text NOT NULL,
  company_logo_url       text,
  event_date             timestamptz NOT NULL,
  arrival_time           text NOT NULL,
  emirate                text NOT NULL CHECK (emirate IN ('Dubai','Abu Dhabi','Sharjah','Ajman','Umm Al Quwain','Ras Al Khaimah','Fujairah')),
  venue_type             text NOT NULL,
  venue_address          text NOT NULL,
  venue_area             text NOT NULL DEFAULT '',
  venue_map_link         text,
  venue_lat              double precision,
  venue_lng              double precision,
  contact_none           boolean NOT NULL DEFAULT false,
  contact_name           text NOT NULL DEFAULT '',
  contact_phone          text NOT NULL DEFAULT '',
  contact_email          text NOT NULL DEFAULT '',
  flower_shop_location   text NOT NULL DEFAULT '',
  flower_count           integer NOT NULL DEFAULT 1,
  flower_picture_url     text NOT NULL DEFAULT '',
  logistics_none         boolean NOT NULL DEFAULT false,
  people_count           integer NOT NULL DEFAULT 1,
  staff_names            text[] NOT NULL DEFAULT '{}',
  special_requests       text NOT NULL DEFAULT '',
  assets_checked_out     boolean NOT NULL DEFAULT false,
  disassembly_required   boolean NOT NULL DEFAULT false,
  disassembly_date       date,
  disassembly_arrival_time text,
  disassembly_time       text,
  disassembly_notes      text,
  driver_provider        text NOT NULL DEFAULT 'yellow_block' CHECK (driver_provider IN ('yellow_block','matter')),
  assigned_driver_id     object_id REFERENCES users(id) ON DELETE SET NULL,
  status                 text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','assigned','in_progress','completed','cancelled')),
  notes                  text NOT NULL DEFAULT '',
  is_paid                boolean NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_date_idx ON events (event_date);
CREATE INDEX events_driver_idx ON events (assigned_driver_id) WHERE assigned_driver_id IS NOT NULL;

CREATE TABLE event_items (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  event_id               object_id NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind                   text NOT NULL CHECK (kind IN ('equipment','food')),
  name                   text,
  dimensions             text,
  description            text,
  quantity               integer
);
CREATE INDEX event_items_event_idx ON event_items (event_id);

CREATE TABLE event_attachments (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  event_id               object_id NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  url                    text NOT NULL,
  file_name              text,
  uploaded_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE event_option_catalogs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  company                text NOT NULL UNIQUE,
  equipment              jsonb NOT NULL DEFAULT '[]',
  food                   jsonb NOT NULL DEFAULT '[]',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE yellowblock_assets (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  item_type              text NOT NULL,
  item_name              text NOT NULL DEFAULT '',
  dimension              text NOT NULL DEFAULT '',
  material               text NOT NULL DEFAULT '',
  image_url              text NOT NULL DEFAULT '',
  unit_price             numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_count_available  integer NOT NULL DEFAULT 0 CHECK (total_count_available >= 0),
  place_of_storage       text NOT NULL DEFAULT '',
  company_name           text NOT NULL DEFAULT 'Yellow Block',
  is_active              boolean NOT NULL DEFAULT true,
  created_by             object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX yellowblock_assets_type_idx ON yellowblock_assets (item_type, company_name) WHERE is_active;

CREATE TABLE yellowblock_asset_usages (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  asset_id               object_id NOT NULL REFERENCES yellowblock_assets(id) ON DELETE RESTRICT,
  event_id               object_id REFERENCES events(id) ON DELETE SET NULL,
  event_name             text NOT NULL DEFAULT '',
  quantity_used          integer NOT NULL CHECK (quantity_used >= 1),
  used_at                timestamptz NOT NULL DEFAULT now(),
  used_by                object_id REFERENCES users(id) ON DELETE SET NULL,
  note                   text NOT NULL DEFAULT '',
  unit_price_snapshot    numeric(12,2) NOT NULL DEFAULT 0,
  unit_snapshot          text NOT NULL DEFAULT '',
  material_snapshot      text NOT NULL DEFAULT '',
  storage_snapshot       text NOT NULL DEFAULT '',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX yellowblock_asset_usages_asset_idx ON yellowblock_asset_usages (asset_id, used_at DESC);
CREATE INDEX yellowblock_asset_usages_event_idx ON yellowblock_asset_usages (event_id);

CREATE TABLE activity_audit_events (
  id                     text PRIMARY KEY,
  occurred_at            timestamptz NOT NULL,
  actor_kind             text NOT NULL CHECK (actor_kind IN ('staff','partner','member','anonymous')),
  actor_id               text,
  actor_name             text,
  stage                  text NOT NULL CHECK (stage IN ('record_saved','record_not_saved','record_batch_result','action_response','form_validation_failed')),
  area                   text NOT NULL,
  action                 text NOT NULL,
  summary                text NOT NULL,
  outcome                text NOT NULL,
  record_type            text,
  record_id              text,
  request_id             text NOT NULL,
  operation_id           text,
  trace_id               text,
  changes                jsonb NOT NULL DEFAULT '[]',
  detail                 jsonb
);
CREATE INDEX activity_audit_events_record_idx ON activity_audit_events (record_type, record_id, occurred_at DESC);
CREATE INDEX activity_audit_events_actor_idx ON activity_audit_events (actor_id, occurred_at DESC);
CREATE INDEX activity_audit_events_time_idx ON activity_audit_events (occurred_at DESC);

CREATE TABLE slack_logs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  type                   text NOT NULL,
  text                   text NOT NULL,
  payload                jsonb,
  channel                text,
  ts                     text,
  response_status        integer,
  response_error         text,
  communication_id       object_id REFERENCES communications(id) ON DELETE SET NULL,
  delivery_id            object_id REFERENCES deliveries(id) ON DELETE SET NULL,
  partner_id             object_id REFERENCES partners(id) ON DELETE SET NULL,
  space_order_id         object_id REFERENCES space_orders(id) ON DELETE SET NULL,
  customer_code          text,
  customer_name          text,
  bag_codes              text[],
  user_id                object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX slack_logs_type_idx ON slack_logs (type, created_at DESC);
CREATE INDEX slack_logs_customer_idx ON slack_logs (customer_code, created_at DESC);

CREATE TABLE webhook_events (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  source                 text NOT NULL DEFAULT 'external-customer-portal',
  event_type             text NOT NULL DEFAULT 'unknown',
  customer_identifier    jsonb NOT NULL DEFAULT '{}',
  raw_payload            jsonb NOT NULL,
  received_at            timestamptz NOT NULL DEFAULT now(),
  processed              boolean NOT NULL DEFAULT false
);
CREATE INDEX webhook_events_type_idx ON webhook_events (event_type, received_at DESC);

CREATE TABLE flagged_alerts (
  key                    text PRIMARY KEY,
  customer_code          text,
  customer_name          text,
  last_sent_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE matter_core_pdfs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  file_key               text,
  file_url               text,
  original_name          text,
  size_bytes             integer,
  share_token            text UNIQUE,
  view_count             integer NOT NULL DEFAULT 0,
  uploaded_by            object_id REFERENCES users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE matter_import_jobs (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  service_date           date NOT NULL,
  kind                   text NOT NULL DEFAULT 'import' CHECK (kind IN ('import','review')),
  scope                  text NOT NULL DEFAULT 'date' CHECK (scope IN ('date','all_future')),
  schedule_key           text UNIQUE,
  active_key             text UNIQUE,
  status                 text NOT NULL CHECK (status IN ('queued','running','completed','incomplete','failed')),
  requested_by           object_id REFERENCES users(id) ON DELETE SET NULL,
  owner                  text,
  lease_until            timestamptz,
  started_at             timestamptz,
  finished_at            timestamptz,
  progress               jsonb,
  result                 jsonb,
  message                text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX matter_import_jobs_queue_idx ON matter_import_jobs (status, lease_until);
CREATE INDEX matter_import_jobs_date_idx ON matter_import_jobs (service_date, created_at DESC);

CREATE TABLE integration_tokens (
  provider               text NOT NULL,
  key                    text NOT NULL DEFAULT 'default',
  tenant_id              text NOT NULL,
  tenant_name            text,
  access_token           text NOT NULL,
  refresh_token          text NOT NULL,
  expires_at             timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, key)
);

CREATE TABLE app_state (
  key                    text PRIMARY KEY,
  revision               integer NOT NULL DEFAULT 0,
  value                  jsonb NOT NULL,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE operation_receipts (
  id                     text PRIMARY KEY,
  kind                   text NOT NULL,
  fingerprint            text NOT NULL,
  outcome                jsonb NOT NULL,
  recorded_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE leases (
  name                   text PRIMARY KEY,
  owner                  text NOT NULL,
  expires_at             timestamptz NOT NULL
);

CREATE TABLE cache_entries (
  namespace              text NOT NULL,
  key                    text NOT NULL,
  value                  jsonb NOT NULL,
  expires_at             timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (namespace, key)
);
CREATE INDEX cache_entries_expiry_idx ON cache_entries (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE reporting_outbox (
  source_version         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type             text NOT NULL CHECK (event_type IN ('delivery.changed','delivery.removed','gps.batch-committed','fleet.assignment-changed')),
  subject_id             text NOT NULL,
  occurred_at            timestamptz NOT NULL,
  attempts               integer NOT NULL DEFAULT 0,
  next_attempt_at        timestamptz NOT NULL DEFAULT 'epoch',
  delivered_at           timestamptz,
  lease_id               text,
  lease_until            timestamptz
);
CREATE INDEX reporting_outbox_pending_idx ON reporting_outbox (next_attempt_at, source_version) WHERE delivered_at IS NULL;

CREATE TABLE fleet_assignment_receipts (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  operation_id           text NOT NULL UNIQUE,
  source_version         bigint NOT NULL UNIQUE,
  previous_receipt_id    object_id REFERENCES fleet_assignment_receipts(id),
  actor_id               text NOT NULL,
  request_hash           text NOT NULL,
  kind                   text NOT NULL CHECK (kind IN ('assign','swap','end')),
  effective_at           timestamptz NOT NULL
);
CREATE TABLE fleet_assignment_changes (
  receipt_id             object_id NOT NULL REFERENCES fleet_assignment_receipts(id) ON DELETE RESTRICT,
  position               smallint NOT NULL,
  source_vehicle_id      text NOT NULL,
  vehicle_class          text NOT NULL CHECK (vehicle_class IN ('bike','van','car','truck')),
  tracker_alias          text,
  previous_driver_id     text,
  driver_id              text,
  PRIMARY KEY (receipt_id, position)
);
CREATE INDEX fleet_assignment_changes_vehicle_idx ON fleet_assignment_changes (source_vehicle_id);
CREATE INDEX fleet_assignment_changes_driver_idx ON fleet_assignment_changes (driver_id);
CREATE INDEX fleet_assignment_changes_prev_driver_idx ON fleet_assignment_changes (previous_driver_id);

CREATE TABLE gps_capture_batches (
  id                     text PRIMARY KEY,
  tick_at                timestamptz NOT NULL,
  state                  text NOT NULL CHECK (state IN ('collecting','pending','complete','failed')),
  owner                  text,
  fence                  bigint NOT NULL,
  lease_until            timestamptz,
  attempts               integer NOT NULL DEFAULT 1,
  payload                jsonb,
  payload_sha256         text,
  completed_at           timestamptz,
  failure_code           text,
  created_at             timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL
);
CREATE INDEX gps_capture_batches_queue_idx ON gps_capture_batches (state, lease_until, tick_at);

CREATE TABLE provider_receipts (
  id                     text PRIMARY KEY,
  provider               text NOT NULL DEFAULT 'truckoom',
  kind                   text NOT NULL CHECK (kind IN ('live','history','track')),
  scope                  jsonb NOT NULL,
  request_started_at     timestamptz,
  response_received_at   timestamptz NOT NULL,
  payload_sha256         text NOT NULL,
  payload_bytes          integer NOT NULL,
  encoding               text NOT NULL DEFAULT 'gzip-json-v1',
  payload                bytea NOT NULL
);
CREATE INDEX provider_receipts_kind_idx ON provider_receipts (kind, response_received_at);

CREATE TABLE tracker_geofence_events (
  id                     text PRIMARY KEY,
  name                   text NOT NULL,
  vehicle_no             text NOT NULL,
  flag                   text NOT NULL CHECK (flag IN ('entry','exit')),
  at                     timestamptz NOT NULL,
  source                 text,
  vendor_timestamp       text
);
CREATE INDEX tracker_geofence_events_name_idx ON tracker_geofence_events (name, at);

CREATE TABLE dispatcher_location_reviews (
  id                     object_id PRIMARY KEY DEFAULT new_object_id(),
  request_id             text NOT NULL UNIQUE,
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  subscription_id        text NOT NULL,
  actor_id               object_id NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_name             text NOT NULL,
  action                 text NOT NULL CHECK (action IN ('confirm','feedback')),
  category               text NOT NULL DEFAULT '' CHECK (category IN ('','location_incorrect','missing_information','gps_wrong')),
  issue                  text NOT NULL DEFAULT '' CHECK (length(issue) <= 2000),
  revision               text NOT NULL,
  snapshot               jsonb NOT NULL,
  reviewed_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dispatcher_location_reviews_customer_idx ON dispatcher_location_reviews (customer_id);

CREATE TABLE accounts_refund_portals (
  mailbox                text PRIMARY KEY,
  token_hash             text NOT NULL UNIQUE,
  token_nonce            text NOT NULL,
  expires_at             timestamptz NOT NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mcp_oauth_records (
  kind                   text NOT NULL CHECK (kind IN ('client','pending','code','grant')),
  key                    text NOT NULL,
  payload                jsonb NOT NULL,
  access_hash            text,
  refresh_hash           text,
  expires_at             timestamptz,
  PRIMARY KEY (kind, key),
  CHECK (kind = 'client' OR expires_at IS NOT NULL)
);
CREATE INDEX mcp_oauth_records_access_idx ON mcp_oauth_records (access_hash) WHERE access_hash IS NOT NULL;
CREATE INDEX mcp_oauth_records_refresh_idx ON mcp_oauth_records (refresh_hash) WHERE refresh_hash IS NOT NULL;
CREATE INDEX mcp_oauth_records_expiry_idx ON mcp_oauth_records (expires_at) WHERE expires_at IS NOT NULL;

DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name = 'updated_at'
  LOOP EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t || '_touch', t);
  END LOOP;
END $$;

CREATE FUNCTION forbid_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are never deleted; set archived_at instead', TG_TABLE_NAME;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','deliveries','bags','invoices'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_delete()', t || '_no_delete', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION forbid_delete()', t || '_no_truncate', t);
  END LOOP;
END $$;

CREATE TABLE upstream_inbox (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source                 text NOT NULL CHECK (source IN ('matter_api','matter_mysql_roster','matter_webhook')),
  object_type            text NOT NULL CHECK (object_type IN ('user','subscription','subscription_days','address','event')),
  object_id              text NOT NULL,
  dedupe_key             text NOT NULL UNIQUE,
  source_updated_at      timestamptz,
  payload                jsonb NOT NULL,
  received_at            timestamptz NOT NULL DEFAULT now(),
  processed_at           timestamptz,
  outcome                text CHECK (outcome IN ('applied','stale','unresolved','rejected')),
  error                  text
);
CREATE INDEX upstream_inbox_pending_idx ON upstream_inbox (received_at) WHERE processed_at IS NULL;
CREATE INDEX upstream_inbox_object_idx  ON upstream_inbox (object_type, object_id, received_at DESC);

CREATE TABLE bag_deposit_ledger (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id            object_id NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  subscription_id        object_id REFERENCES subscriptions(id) ON DELETE RESTRICT,
  bag_id                 object_id REFERENCES bags(id) ON DELETE RESTRICT,
  kind                   text NOT NULL CHECK (kind IN ('charge','refund','forfeit','adjustment')),
  amount                 numeric(12,2) NOT NULL CHECK (amount <> 0),
  currency               char(3) NOT NULL DEFAULT 'AED',
  reference              text,
  recorded_by_user_id    object_id REFERENCES users(id) ON DELETE SET NULL,
  recorded_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'charge' AND amount > 0) OR (kind IN ('refund','forfeit') AND amount < 0) OR kind = 'adjustment')
);
CREATE INDEX bag_deposit_ledger_customer_idx ON bag_deposit_ledger (customer_id, recorded_at);

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER subscription_events_append_only BEFORE UPDATE OR DELETE ON subscription_events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER bag_deposit_ledger_append_only BEFORE UPDATE OR DELETE ON bag_deposit_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER subscription_events_no_truncate BEFORE TRUNCATE ON subscription_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER bag_deposit_ledger_no_truncate BEFORE TRUNCATE ON bag_deposit_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

CREATE FUNCTION keep_delivery_lineage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('delivered','completed','collected')
     AND (NEW.matter_subscription_id IS DISTINCT FROM OLD.matter_subscription_id
          OR NEW.service_date IS DISTINCT FROM OLD.service_date) THEN
    RAISE EXCEPTION 'delivery % is done; its subscription and service date cannot change', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER deliveries_keep_lineage BEFORE UPDATE ON deliveries
  FOR EACH ROW EXECUTE FUNCTION keep_delivery_lineage();

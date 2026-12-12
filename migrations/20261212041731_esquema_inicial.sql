-- Esquema inicial: clubs, instalaciones, niveles, agenda, evolución y planes.
--
-- Las claves foráneas llevan club_id para que la base rechace enlazar datos de
-- dos clubs distintos. RLS queda activado y sin políticas: el navegador no
-- puede leer estas tablas, solo la API.
--
-- Las marcadas `deferrable` impiden borrar por error algo en uso (una piscina con
-- clases). Para eliminar un club entero:
--   begin; set constraints all deferred; delete from clubs where id = '...'; commit;

create extension if not exists "btree_gist" with schema extensions cascade;

create type member_role as enum ('admin', 'coach', 'swimmer');
create type session_status as enum ('scheduled', 'cancelled');
create type attendance_status as enum ('present', 'absent', 'excused');
create type stroke as enum ('freestyle', 'backstroke', 'breaststroke', 'butterfly', 'medley');

-- Club y personas ----------------------------------------------------------

create table clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  timezone text not null default 'America/Santiago',
  created_at timestamptz not null default now()
);

create table levels (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  position smallint not null,
  unique (club_id, id),
  unique (club_id, name)
);

-- user_id es opcional: un niño puede tener ficha sin cuenta propia.
create table members (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs (id) on delete cascade,
  user_id text references auth."user" (id) on delete set null,
  role member_role not null,
  full_name text not null check (length(trim(full_name)) > 0),
  level_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (club_id, id),
  unique (club_id, user_id),
  foreign key (club_id, level_id) references levels (club_id, id) on delete set null (level_id)
);
create index members_user_idx on members (user_id);

create table skills (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  level_id uuid not null,
  name text not null check (length(trim(name)) > 0),
  position smallint not null,
  unique (club_id, id),
  unique (level_id, name),
  foreign key (club_id, level_id) references levels (club_id, id) on delete cascade
);

create table member_skills (
  club_id uuid not null,
  member_id uuid not null,
  skill_id uuid not null,
  achieved_on date not null,
  assessed_by uuid,
  primary key (member_id, skill_id),
  foreign key (club_id, member_id) references members (club_id, id) on delete cascade,
  foreign key (club_id, skill_id) references skills (club_id, id) on delete cascade,
  foreign key (club_id, assessed_by) references members (club_id, id) on delete set null (assessed_by)
);

create table level_changes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  member_id uuid not null,
  level_id uuid not null,
  changed_on date not null,
  changed_by uuid,
  foreign key (club_id, member_id) references members (club_id, id) on delete cascade,
  foreign key (club_id, level_id) references levels (club_id, id) on delete cascade,
  foreign key (club_id, changed_by) references members (club_id, id) on delete set null (changed_by)
);
create index level_changes_member_idx on level_changes (member_id, changed_on);

-- Instalaciones ------------------------------------------------------------

create table pools (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  length_m smallint not null check (length_m between 10 and 50),
  opens_at time not null,
  closes_at time not null,
  unique (club_id, id),
  unique (club_id, name),
  check (closes_at > opens_at)
);

create table lanes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  pool_id uuid not null,
  number smallint not null check (number > 0),
  unique (pool_id, number),
  unique (club_id, pool_id, id),
  foreign key (club_id, pool_id) references pools (club_id, id) on delete cascade
);

-- Agenda -------------------------------------------------------------------

-- Serie semanal. weekdays usa ISO: 1 = lunes ... 7 = domingo.
create table classes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  level_id uuid,
  pool_id uuid not null,
  coach_id uuid not null,
  weekdays smallint[] not null
    check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  start_time time not null,
  duration_min smallint not null check (duration_min between 15 and 240),
  starts_on date not null,
  ends_on date not null,
  capacity smallint not null check (capacity > 0),
  created_at timestamptz not null default now(),
  unique (club_id, id),
  unique (club_id, pool_id, id),
  check (ends_on between starts_on and starts_on + 366),
  foreign key (club_id, level_id) references levels (club_id, id) on delete set null (level_id),
  foreign key (club_id, pool_id) references pools (club_id, id) deferrable,
  foreign key (club_id, coach_id) references members (club_id, id) deferrable
);

-- pool_id obliga a que las pistas sean de la piscina de la clase.
create table class_lanes (
  club_id uuid not null,
  pool_id uuid not null,
  class_id uuid not null,
  lane_id uuid not null,
  primary key (class_id, lane_id),
  foreign key (club_id, pool_id, class_id) references classes (club_id, pool_id, id) on delete cascade,
  foreign key (club_id, pool_id, lane_id) references lanes (club_id, pool_id, id) deferrable
);

create table class_sessions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  class_id uuid not null,
  coach_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status session_status not null default 'scheduled',
  check (ends_at > starts_at),
  unique (club_id, id),
  unique (club_id, id, starts_at, ends_at),
  unique (class_id, starts_at),
  foreign key (club_id, class_id) references classes (club_id, id) on delete cascade,
  foreign key (club_id, coach_id) references members (club_id, id) deferrable,
  constraint coach_no_overlap exclude using gist (
    coach_id extensions.gist_uuid_ops with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status = 'scheduled')
);
create index class_sessions_club_time_idx on class_sessions (club_id, starts_at);

-- Una fila por pista ocupada. Cancelar una sesión borra sus filas y libera las
-- pistas; mover el horario se propaga por la clave foránea.
create table lane_bookings (
  club_id uuid not null,
  session_id uuid not null,
  pool_id uuid not null,
  lane_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary key (session_id, lane_id),
  foreign key (club_id, session_id, starts_at, ends_at)
    references class_sessions (club_id, id, starts_at, ends_at)
    on update cascade on delete cascade,
  foreign key (club_id, pool_id, lane_id) references lanes (club_id, pool_id, id) deferrable,
  constraint lane_no_overlap exclude using gist (
    lane_id extensions.gist_uuid_ops with =,
    tstzrange(starts_at, ends_at) with &&
  )
);

create table enrollments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  class_id uuid not null,
  member_id uuid not null,
  starts_on date not null,
  ends_on date,
  foreign key (club_id, class_id) references classes (club_id, id) on delete cascade,
  foreign key (club_id, member_id) references members (club_id, id) on delete cascade
);
create unique index enrollments_active_idx on enrollments (class_id, member_id) where ends_on is null;
create index enrollments_member_idx on enrollments (member_id);

-- Planes de entrenamiento --------------------------------------------------

create table training_plans (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs (id) on delete cascade,
  level_id uuid,
  name text not null check (length(trim(name)) > 0),
  goal text,
  unique (club_id, id),
  foreign key (club_id, level_id) references levels (club_id, id) on delete set null (level_id)
);

create table plan_workouts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  plan_id uuid not null,
  week smallint not null check (week between 1 and 52),
  day smallint not null check (day between 1 and 7),
  title text not null check (length(trim(title)) > 0),
  description text,
  distance_m integer not null check (distance_m between 0 and 20000),
  unique (club_id, id),
  unique (plan_id, week, day),
  foreign key (club_id, plan_id) references training_plans (club_id, id) on delete cascade
);

create table plan_assignments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  plan_id uuid not null,
  member_id uuid not null,
  starts_on date not null,
  ended_on date,
  assigned_by uuid,
  foreign key (club_id, plan_id) references training_plans (club_id, id) on delete cascade,
  foreign key (club_id, member_id) references members (club_id, id) on delete cascade,
  foreign key (club_id, assigned_by) references members (club_id, id) on delete set null (assigned_by)
);
create unique index plan_assignments_active_idx on plan_assignments (member_id) where ended_on is null;

-- Evolución ----------------------------------------------------------------

create table attendance (
  club_id uuid not null,
  session_id uuid not null,
  member_id uuid not null,
  status attendance_status not null,
  distance_m integer check (distance_m between 0 and 20000),
  effort smallint check (effort between 1 and 10),
  notes text,
  plan_workout_id uuid,
  recorded_by uuid,
  recorded_at timestamptz not null default now(),
  primary key (session_id, member_id),
  check (status = 'present' or (distance_m is null and effort is null and plan_workout_id is null)),
  foreign key (club_id, session_id) references class_sessions (club_id, id) on delete cascade,
  foreign key (club_id, member_id) references members (club_id, id) on delete cascade,
  foreign key (club_id, plan_workout_id) references plan_workouts (club_id, id) deferrable,
  foreign key (club_id, recorded_by) references members (club_id, id) on delete set null (recorded_by)
);
create index attendance_member_idx on attendance (member_id);

-- Las marcas de 25 m y 50 m no son comparables: se guarda el largo de piscina.
create table time_trials (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  member_id uuid not null,
  stroke stroke not null,
  distance_m smallint not null check (distance_m between 25 and 1500),
  pool_length_m smallint not null check (pool_length_m between 10 and 50),
  time_ms integer not null check (time_ms between 5000 and 7200000),
  swum_on date not null,
  recorded_by uuid,
  foreign key (club_id, member_id) references members (club_id, id) on delete cascade,
  foreign key (club_id, recorded_by) references members (club_id, id) on delete set null (recorded_by)
);
create index time_trials_member_idx on time_trials (member_id, stroke, distance_m, pool_length_m, swum_on);

-- Club de demostración. Personas y marcas inventadas.
-- Se puede repetir: borra el club de demo y lo crea de nuevo con fechas actuales.
-- Las cuentas (admin, coach y nadador @demo.example) las crea scripts/seed-demo.sh.
-- Se ejecuta en una sola transacción (psql --single-transaction).

set constraints all deferred;
delete from clubs where id = md5('demo-club')::uuid;
select setseed(0.42);

insert into clubs (id, name) values (md5('demo-club')::uuid, 'Club Natación Demo');

insert into levels (id, club_id, name, position)
select md5('demo-level-' || n)::uuid, md5('demo-club')::uuid, name, n
from (values (1, 'Iniciación'), (2, 'Intermedio'), (3, 'Avanzado'), (4, 'Competición')) v (n, name);

insert into skills (club_id, level_id, name, position)
select md5('demo-club')::uuid, md5('demo-level-' || lvl)::uuid, name, pos
from (values
  (1, 1, 'Flotación y deslizamiento'), (1, 2, 'Respiración lateral'), (1, 3, '25 m crol sin parar'), (1, 4, 'Patada de espalda'),
  (2, 1, 'Respiración bilateral'), (2, 2, '100 m crol continuos'), (2, 3, 'Coordinación de pecho'), (2, 4, 'Viraje simple'),
  (3, 1, 'Viraje con voltereta'), (3, 2, '400 m crol continuos'), (3, 3, '50 m mariposa'), (3, 4, 'Salida desde partidor'),
  (4, 1, '200 m combinado'), (4, 2, 'Control de ritmo en 800 m'), (4, 3, 'Nado subacuático de 15 m'), (4, 4, 'Estrategia de prueba')
) v (lvl, pos, name);

-- Instalaciones
insert into pools (id, club_id, name, length_m, opens_at, closes_at) values
  (md5('demo-pool-1')::uuid, md5('demo-club')::uuid, 'Piscina Olímpica', 50, '06:00', '22:00'),
  (md5('demo-pool-2')::uuid, md5('demo-club')::uuid, 'Piscina Temperada', 25, '07:00', '21:00');
insert into lanes (id, club_id, pool_id, number)
select md5('demo-lane-' || p || '-' || n)::uuid, md5('demo-club')::uuid, md5('demo-pool-' || p)::uuid, n
from (values (1, 8), (2, 5)) v (p, total), generate_series(1, total) n;

-- Personas
insert into members (id, club_id, user_id, role, full_name)
select md5('demo-staff-' || n)::uuid, md5('demo-club')::uuid,
       (select id from auth.users u where u.email = v.email), role::member_role, name
from (values
  (0, 'admin', 'Marcela Pinto', 'admin@demo.example'),
  (1, 'coach', 'Camila Rojas', 'coach@demo.example'),
  (2, 'coach', 'Diego Fuentes', null),
  (3, 'coach', 'Valentina Soto', null)
) v (n, role, name, email);

insert into members (id, club_id, user_id, role, full_name, level_id)
select md5('demo-swimmer-' || n)::uuid, md5('demo-club')::uuid,
       case when n = 11 then (select id from auth.users where email = 'nadador@demo.example') end,
       'swimmer', name, md5('demo-level-' || (n - 1) / 5 + 1)::uuid
from unnest(array[
  'Agustín Vera', 'Emilia Castro', 'Benjamín Lagos', 'Isidora Muñoz', 'Tomás Araya',
  'Florencia Díaz', 'Vicente Morales', 'Josefa Reyes', 'Martín Tapia', 'Antonia Silva',
  'Lucas Herrera', 'Catalina Vargas', 'Matías Bravo', 'Amanda Núñez', 'Joaquín Salas',
  'Trinidad Campos', 'Cristóbal Vidal', 'Maite Olivares', 'Gabriel Parra', 'Rafaela Cortés'
]) with ordinality v (name, n);

create temporary table swimmer on commit drop as
select m.id, m.level_id, l.position as lvl, row_number() over (order by l.position, m.full_name) as n
from members m join levels l on l.id = m.level_id
where m.club_id = md5('demo-club')::uuid;

-- Agenda: ocho semanas hacia atrás y ocho hacia delante
insert into classes (id, club_id, name, level_id, pool_id, coach_id, weekdays, start_time, duration_min, starts_on, ends_on, capacity)
select md5('demo-class-' || n)::uuid, md5('demo-club')::uuid, name, md5('demo-level-' || lvl)::uuid,
       md5('demo-pool-' || pool)::uuid, md5('demo-staff-' || coach)::uuid, days::smallint[], start::time, mins,
       date_trunc('week', current_date)::date - 56, date_trunc('week', current_date)::date + 62, cap
from (values
  (1, 'Iniciación tarde', 1, 2, 1, '{1,3}', '17:00', 45, 8),
  (2, 'Intermedio tarde', 2, 2, 1, '{1,3}', '18:00', 60, 8),
  (3, 'Avanzado', 3, 1, 2, '{2,4}', '19:00', 75, 10),
  (4, 'Competición mañana', 4, 1, 3, '{1,2,3,4,5}', '06:30', 90, 12),
  (5, 'Competición sábado', 4, 1, 3, '{6}', '09:00', 120, 12),
  (6, 'Iniciación sábado', 1, 2, 1, '{6}', '10:00', 45, 10)
) v (n, name, lvl, pool, coach, days, start, mins, cap);

insert into class_lanes (club_id, pool_id, class_id, lane_id)
select md5('demo-club')::uuid, md5('demo-pool-' || pool)::uuid, md5('demo-class-' || cls)::uuid,
       md5('demo-lane-' || pool || '-' || lane)::uuid
from (values (1, 2, 1, 2), (2, 2, 3, 4), (3, 1, 1, 2), (4, 1, 1, 4), (5, 1, 1, 4), (6, 2, 1, 3)) v (cls, pool, first, last),
     generate_series(first, last) lane;

insert into class_sessions (club_id, class_id, coach_id, starts_at, ends_at)
select c.club_id, c.id, c.coach_id, (d::date + c.start_time) at time zone 'America/Santiago',
       (d::date + c.start_time) at time zone 'America/Santiago' + make_interval(mins => c.duration_min)
from classes c, generate_series(c.starts_on::timestamp, c.ends_on::timestamp, interval '1 day') d
where c.club_id = md5('demo-club')::uuid and extract(isodow from d)::smallint = any (c.weekdays);

insert into lane_bookings (club_id, session_id, pool_id, lane_id, starts_at, ends_at)
select s.club_id, s.id, l.pool_id, l.lane_id, s.starts_at, s.ends_at
from class_sessions s join class_lanes l on l.class_id = s.class_id
where s.club_id = md5('demo-club')::uuid;

insert into enrollments (club_id, class_id, member_id, starts_on)
select c.club_id, c.id, m.id, c.starts_on
from classes c join members m on m.club_id = c.club_id and m.level_id = c.level_id
where c.club_id = md5('demo-club')::uuid;

-- Planes: ocho semanas, dos entrenamientos por semana
insert into training_plans (id, club_id, level_id, name, goal)
select md5('demo-plan-' || lvl)::uuid, md5('demo-club')::uuid, md5('demo-level-' || lvl)::uuid, name, goal
from (values
  (1, 'Primeros 25 metros', 'Nadar 25 m de crol sin parar'),
  (2, 'Base de resistencia', 'Completar 400 m continuos'),
  (3, 'Técnica y ritmo', 'Bajar el tiempo de 100 m crol'),
  (4, 'Preparación de torneo', 'Llegar a punto al próximo campeonato')
) v (lvl, name, goal);
insert into plan_workouts (club_id, plan_id, week, day, title, description, distance_m)
select md5('demo-club')::uuid, md5('demo-plan-' || lvl)::uuid, week, day,
       case day when 1 then 'Técnica' else 'Resistencia' end,
       case day when 1 then 'Calentamiento, ejercicios de técnica con tabla y 4 series suaves.'
                else 'Calentamiento, bloque principal a ritmo constante y vuelta a la calma.' end,
       (array[400, 1000, 2000, 3200])[lvl] + week * (array[25, 50, 100, 150])[lvl] + (day - 1) * 50
from generate_series(1, 4) lvl, generate_series(1, 8) week, unnest(array[1, 3]) day;
insert into plan_assignments (club_id, plan_id, member_id, starts_on, assigned_by)
select md5('demo-club')::uuid, md5('demo-plan-' || lvl)::uuid, id,
       date_trunc('week', current_date)::date - 28, md5('demo-staff-1')::uuid
from swimmer;

-- Asistencia de las clases ya dadas, con metros que suben poco a poco
with done as (
  select s.id as session_id, s.coach_id, e.member_id, w.lvl, s.starts_at, random() as luck,
         (s.starts_at at time zone 'America/Santiago')::date as on_day
  from class_sessions s
  join enrollments e on e.class_id = s.class_id
  join swimmer w on w.id = e.member_id
  where s.ends_at < now()
), marked as (
  select *, case when luck < 0.84 then 'present' when luck < 0.94 then 'absent' else 'excused' end as status from done
), counted as (
  select *, count(*) filter (where status = 'present' and on_day >= date_trunc('week', current_date)::date - 28)
              over (partition by member_id order by starts_at) as nth
  from marked
)
insert into attendance (club_id, session_id, member_id, status, distance_m, effort, notes, plan_workout_id, recorded_by, recorded_at)
select md5('demo-club')::uuid, k.session_id, k.member_id, k.status::attendance_status,
       case when k.status = 'present' then
         round((array[400, 1000, 2000, 3200])[k.lvl]
           * (1 + 0.25 * (56 - (current_date - k.on_day)) / 56.0 + 0.15 * random()) / 50) * 50 end,
       case when k.status = 'present' then 4 + floor(random() * 5)::int end,
       case when k.status = 'present' and random() < 0.08
         then (array['Mejora la posición de la cabeza', 'Respira siempre al mismo lado', 'Buen ritmo en las series', 'Cuidar el viraje'])[1 + floor(random() * 4)::int] end,
       pw.id, k.coach_id, k.starts_at + interval '1 hour'
from counted k
left join lateral (
  select w.id from plan_workouts w where w.plan_id = md5('demo-plan-' || k.lvl)::uuid
  order by w.week, w.day offset greatest(k.nth - 1, 0) limit 1
) pw on k.status = 'present' and k.nth > 0;

-- Tiempos quincenales de 50 y 100 m crol desde nivel intermedio
insert into time_trials (club_id, member_id, stroke, distance_m, pool_length_m, time_ms, swum_on, recorded_by)
select md5('demo-club')::uuid, w.id, 'freestyle', dist, case when w.lvl = 2 then 25 else 50 end,
       round((array[0, 52000, 38000, 30000])[w.lvl] * (case dist when 50 then 1 else 2.18 end)
         * (1 + (w.n % 5) * 0.02) * (1.07 - 0.015 * k + 0.012 * random()) / 10) * 10,
       current_date - 58 + k * 14, md5('demo-staff-1')::uuid
from swimmer w, unnest(array[50, 100]) dist, generate_series(0, 4) k
where w.lvl > 1;

-- Objetivos: todos los de niveles anteriores y parte del actual
insert into member_skills (club_id, member_id, skill_id, achieved_on, assessed_by)
select md5('demo-club')::uuid, w.id, k.id, current_date - (7 + (random() * 40)::int) - (w.lvl - l.position) * 150, md5('demo-staff-1')::uuid
from swimmer w join levels l on l.club_id = md5('demo-club')::uuid and l.position <= w.lvl
join skills k on k.level_id = l.id
where l.position < w.lvl or k.position <= 1 + w.n % 3;

insert into level_changes (club_id, member_id, level_id, changed_on, changed_by)
select md5('demo-club')::uuid, w.id, l.id, current_date - 60 - (w.lvl - l.position) * 150, md5('demo-staff-0')::uuid
from swimmer w join levels l on l.club_id = md5('demo-club')::uuid and l.position <= w.lvl;

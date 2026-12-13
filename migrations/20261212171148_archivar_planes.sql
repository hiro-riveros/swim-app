-- Archivar planes: un plan con entrenamientos hechos no se borra, se guarda aparte.
alter table training_plans add column archived boolean not null default false;

-- Comprobar la semana y el día al final de cada orden permite intercambiar dos
-- entrenamientos en un solo guardado.
alter table plan_workouts drop constraint plan_workouts_plan_id_week_day_key;
alter table plan_workouts add constraint plan_workouts_plan_id_week_day_key
  unique (plan_id, week, day) deferrable initially immediate;

-- Acceso: cuentas, sesiones y enlaces para fijar la clave. Lo gestiona la API
-- en Go (internal/auth); va primero porque members.user_id apunta a auth.users.

create schema if not exists extensions;
create schema if not exists auth;

-- password_hash vacío: la cuenta existe, pero la persona aún no ha fijado su
-- clave desde el enlace del correo.
create table auth.users (
  id text primary key default gen_random_uuid()::text,
  email text not null check (email = lower(email) and email like '_%@_%'),
  name text not null,
  password_hash text,
  created_at timestamptz not null default now()
);
create unique index users_email_idx on auth.users (email);

-- Solo se guarda el hash SHA-256 del token: quien lea la base no puede entrar
-- con él.
create table auth.sessions (
  token_hash bytea primary key,
  user_id text not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_idx on auth.sessions (user_id);

create table auth.password_resets (
  token_hash bytea primary key,
  user_id text not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index password_resets_user_idx on auth.password_resets (user_id);

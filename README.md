# Swim-App

Prototipo para clubs de natación: agenda de pistas, clases por nivel, asistencia, tiempos y planes de entrenamiento.

React y Next.js 16 en el navegador, API en Node.js (Hono) y PostgreSQL 17, todo en AWS Amplify Gen 3.

## Arrancar en local

Necesitas [mise](https://mise.jdx.dev) y Docker en marcha. No hace falta una cuenta de AWS.

```sh
mise install        # Node 24 y AWS CLI, solo para este proyecto
npm install
npm run local       # base de datos, login y web en http://localhost:3000
npm run seed        # en otra terminal: club de demostración
```

Cuentas de la demo: `admin@demo.example`, `coach@demo.example` y `nadador@demo.example`. La clave es la misma para
las tres y está en `.secrets/demo_password`.

Los correos no salen de tu equipo: se leen en la dirección `mail` que muestra `aws amplifygen3 local status`.
Para parar: Ctrl+C y `aws amplifygen3 local stop`.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm test` | Tests de la API contra la base local |
| `npm run test:e2e` | Recarga la demo y recorre la web con Chrome |
| `npm run capturas` | Fotografía las pantallas con la demo y las guarda en `capturas/`, por fase (fuera de git) |
| `npm run typecheck`, `npm run lint` | Tipos y estilo |
| `npm run db:types` | Regenera los tipos tras cambiar el esquema |

## Cambiar la base de datos

El esquema se cambia solo con SQL, en `migrations/`:

```sh
aws amplifygen3 local migration create --description "lo que cambia"
aws amplifygen3 local migration apply
npm run db:types
```

No edites una migración que ya se haya desplegado: crea otra. No uses `drizzle-kit push`.

## Cómo está organizado

- `src/server/`: la API. No depende de Next.js; `src/app/api/` solo la monta.
- `src/shared/schemas.ts`: reglas de los datos de entrada, comunes a la API y los formularios.
- `src/app/(club)/`: las pantallas. `src/components/pool-board.tsx` es la agenda.

Tres reglas que conviene no romper:

1. **Los permisos viven en la API.** El navegador no tiene acceso a las tablas. La conexión del servidor se salta las
   políticas de PostgreSQL, así que toda consulta debe filtrar por club. Si añades una ruta, añádela también a la lista
   de `tests/permisos.test.ts`.
2. **Los choques de pista y de entrenador los impide la base de datos** (`lane_no_overlap` y `coach_no_overlap`), también
   con dos reservas simultáneas.
3. **Las horas se guardan como instantes y se calculan en la zona horaria del club,** para que las 19:00 sigan siendo las
   19:00 tras un cambio de hora.

Editar una clase solo cambia las sesiones que aún no empiezan y no tienen lista. Por eso la agenda muestra las pistas
reservadas por cada sesión (`lane_bookings`) y no las de la clase, que pueden haber cambiado después.

## Desplegar

```sh
aws login
aws amplifygen3 deploy                    # entorno de prueba (preview)
npm run seed -- preview                   # demo en ese entorno
aws amplifygen3 deploy --env production
```

El primer despliegue tiene que ser desde la terminal: crea la base de datos. Cada entorno tiene la suya.

El primer club real y su administradora se dan de alta desde la terminal. Quien administra un club puede crear los demás
en la pantalla **Clubs**.

```sh
aws amplifygen3 backend user create --env production --email ana@miclub.cl --name "Ana Soto" --email-verified
aws amplifygen3 db query --env production "with c as (insert into clubs (name) values ('Mi Club') returning id)
  insert into members (club_id, user_id, role, full_name)
  select c.id, u.id, 'admin', u.name from c, auth.\"user\" u where u.email = 'ana@miclub.cl'"
```

Eliminar un club entero, con todo su historial, también es solo desde la terminal:

```sh
aws amplifygen3 db query --env production \
  "begin; set constraints all deferred; delete from clubs where id = '...'; commit;"
```

### Plan gratuito (Basic)

- Tras 7 días sin uso, la base se pausa. Conserva los datos. Antes de una demo:
  `aws amplifygen3 backend resume --app swim-app`.
- No permite restaurar la base a un momento anterior. Haz copias:
  `aws amplifygen3 db dump --env production --output-file copia.sql`. No incluyen las cuentas de acceso.
- Envía hasta 100 correos de acceso al día, uno por minuto y dirección, y ninguno a direcciones `.example`.

## Antes de usar datos reales

La Ley 21.719 de protección de datos exige consentimiento del apoderado para menores de 14 años. Haz una revisión legal
antes de cargar personas reales. Si alguien pide que se borren sus datos, «Eliminar ficha» en Personas quita su historial
y su cuenta. La app no pide RUT, fecha de nacimiento ni datos de salud: las notas del equipo técnico
tampoco deberían incluirlos.

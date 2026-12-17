# Swim-App

**Las pistas, las clases y el progreso de tu club de natación, en un solo lugar.**

[![Adelanto del video: la agenda de pistas, el aviso cuando dos clases chocan, pasar lista desde el teléfono y la nueva marca de un nadador](capturas/video/adelanto.gif)](capturas/video/swim-app-recorrido.mp4)

**[▶ Ver el video completo](capturas/video/swim-app-recorrido.mp4)** (2 minutos, sin sonido)

- **Administración:** ve cada pista hora por hora y crea las clases. Si una choca con otra, la app dice con cuál y cuándo,
  y no guarda nada.
- **Entrenadores:** pasan lista desde el teléfono, con los metros que tocan según el plan de cada nadador, y anotan
  tiempos.
- **Nadadores:** ven sus marcas, los metros de cada semana, lo que les falta para subir de nivel y sus próximas clases.

Es un prototipo. El club, las personas y las marcas del video y de las [capturas](capturas/README.md) son inventados.

## Cómo está hecho

```
backend/    API en Go y PostgreSQL
frontend/   Web en React y Next.js 16
```

Todo corre en tu equipo con Docker. No hace falta ninguna cuenta en la nube.

## Arrancar

Con Docker en marcha:

```sh
docker compose up --build -d
./backend/scripts/seed-demo.sh     # club de demostración
```

| Dirección | Qué es |
|---|---|
| http://localhost:8090 | La app |
| http://localhost:8035 | Los correos que envía la app. Ninguno sale de tu equipo |
| `localhost:5435` | PostgreSQL (usuario, clave y base: `swim`) |

Cuentas de la demo: `admin@demo.example`, `coach@demo.example` y `nadador@demo.example`. La clave es la misma para
las tres y está en `.secrets/demo_password`.

Para compilar sin arrancar, un solo comando hace el front y el back: la web compilada queda dentro del binario de Go, en
una única imagen.

```sh
docker compose build
```

`docker compose down` para todo y conserva los datos. `docker compose down -v` los borra.

## Desarrollar

Necesitas [mise](https://mise.jdx.dev), que instala las versiones de Go y Node de este proyecto:

```sh
mise install
docker compose stop app                 # libera el puerto 8090
docker compose up -d db mail
(cd backend && go run ./cmd/swim serve) # la API, en el 8090
(cd frontend && npm install && npm run dev)  # en otra terminal: la web, en http://localhost:3000
```

La web de desarrollo reenvía `/api` a Go. En la imagen de Docker no hay Node: la web se compila a archivos estáticos que
sirve el propio servidor.

| Dónde | Comando | Qué hace |
|---|---|---|
| `backend/` | `go test ./...` | Pruebas internas: claves, sesiones, límites y errores |
| `backend/tests/` | `npm install`, `npm test` | Pruebas de la API por HTTP. Compilan y arrancan su propio servidor |
| `frontend/` | `npm run test:e2e` | Recarga la demo y recorre con Chrome la app de Docker |
| `frontend/` | `npm run typecheck`, `npm run lint` | Tipos y estilo de la web |
| `frontend/` | `npm run api:types` | Regenera los tipos tras cambiar la API en Go. `typecheck` también lo hace |
| `frontend/` | `npm run capturas` | Fotografía las pantallas con la demo en `capturas/`, por fase |
| `frontend/` | `npm run video` | Graba en `capturas/video/` el video y el adelanto de esta página. Necesita ffmpeg y vuelve a cargar la demo al terminar |

Para probar la imagen de Docker en vez del código actual: `API_URL=http://localhost:8090 npm test`.

## Cómo está organizado

```
backend/
  cmd/swim/        el programa: serve, migrate, user create, openapi
  internal/api/    rutas, permisos y consultas, un archivo por módulo
  internal/auth/   claves, sesiones, enlaces de clave y límite de intentos
  internal/db/     conexión y migraciones
  internal/web/    sirve la web compilada
  migrations/      esquema de la base, en SQL
  seeds/           datos de demostración
  tests/           pruebas de la API
frontend/
  src/app/(club)/  las pantallas
  src/components/  piezas comunes; pool-board.tsx es la agenda
  src/lib/         cliente de la API, sesión, formatos y reglas de los formularios
  e2e/             recorridos con Chrome
```

La descripción de la API está en http://localhost:8090/api/openapi.json.

Tres reglas que conviene no romper:

1. **Los permisos viven en la API.** Toda consulta debe filtrar por club. Si añades una ruta, añádela también a la lista
   de `backend/tests/permisos.test.ts`: si falta, la prueba falla.
2. **Los choques de pista y de entrenador los impide la base de datos** (`lane_no_overlap` y `coach_no_overlap`), también
   con dos reservas simultáneas.
3. **Las horas se guardan como instantes y se calculan en la zona horaria del club,** para que las 19:00 sigan siendo las
   19:00 tras un cambio de hora.

Editar una clase solo cambia las sesiones que aún no empiezan y no tienen lista. Por eso la agenda muestra las pistas
reservadas por cada sesión (`lane_bookings`) y no las de la clase, que pueden haber cambiado después.

## Cambiar la base de datos

Añade un archivo SQL a `backend/migrations/` con la fecha delante, como los que hay. Se aplica solo al arrancar. No edites
una migración que ya se haya aplicado en una base con datos reales: crea otra.

## Primer club real

Se da de alta desde la terminal. Quien administra un club puede crear los demás en la pantalla **Clubs**.

```sh
read -rs CLAVE     # al menos 10 caracteres; no queda en el historial
printf %s "$CLAVE" | docker compose exec -T app /swim user create --email ana@miclub.cl --name "Ana Soto"
docker compose exec -T db psql -U swim -d swim -c "with c as (insert into clubs (name) values ('Mi Club') returning id)
  insert into members (club_id, user_id, role, full_name)
  select c.id, u.id, 'admin', u.name from c, auth.users u where u.email = 'ana@miclub.cl'"
```

Eliminar un club entero, con todo su historial, también es solo desde la terminal:

```sh
docker compose exec -T db psql -U swim -d swim \
  -c "begin; set constraints all deferred; delete from clubs where id = '...'; commit;"
```

## Antes de usar datos reales

La Ley 21.719 de protección de datos exige consentimiento del apoderado para menores de 14 años. Haz una revisión legal
antes de cargar personas reales. Si alguien pide que se borren sus datos, «Eliminar ficha» en Personas quita su historial
y su cuenta. La app no pide RUT, fecha de nacimiento ni datos de salud: las notas del equipo técnico
tampoco deberían incluirlos.

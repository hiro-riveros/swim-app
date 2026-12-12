#!/bin/sh
# Regenera src/server/db/schema.ts a partir de la base local.
# Uso: npm run db:types (con `npm run dev` en marcha y las migraciones aplicadas).
set -eu
LOCAL_DB_URL=$(aws amplifygen3 local db token --output text --query data.uri)
export LOCAL_DB_URL
rm -rf .drizzle
npx drizzle-kit pull >/dev/null
{
  echo '// Archivo generado por `npm run db:types`. No editar a mano.'
  echo '/* eslint-disable @typescript-eslint/no-unused-vars */'
  echo 'import { user } from "./auth-schema"'
  # Las columnas con zona horaria llegan como Date y salen en JSON como ISO 8601.
  sed "s/withTimezone: true, mode: 'string'/withTimezone: true, mode: 'date'/" .drizzle/schema.ts
} > src/server/db/schema.ts
rm -rf .drizzle
echo "src/server/db/schema.ts actualizado"

#!/bin/sh
# Carga el club de demostración y tres cuentas, una por rol, en la base local
# de docker compose. Se puede repetir: las cuentas que ya existen conservan su
# clave, y el club se borra y se crea de nuevo con fechas actuales.
#
# La clave es la misma para las tres. Se toma de DEMO_PASSWORD o, si no existe,
# se genera y se guarda en .secrets/demo_password (fuera de git).
set -eu
cd "$(dirname "$0")/../.."

if [ -z "${DEMO_PASSWORD:-}" ]; then
  [ -s .secrets/demo_password ] || (umask 077 && mkdir -p .secrets && openssl rand -hex 8 >.secrets/demo_password)
  DEMO_PASSWORD=$(cat .secrets/demo_password)
fi

# Con la app en marcha en Docker se usa su binario; si no, se compila con Go.
if [ -n "$(docker compose ps -q --status running app 2>/dev/null)" ]; then
  swim() { docker compose exec -T app /swim "$@"; }
else
  bin=$(mktemp -d)/swim
  trap 'rm -rf "$(dirname "$bin")"' EXIT
  go -C backend build -o "$bin" ./cmd/swim
  swim() { "$bin" "$@"; }
fi

account() {
  if out=$(printf %s "$DEMO_PASSWORD" | swim user create --email "$1" --name "$2" 2>&1); then
    echo "Cuenta creada: $1"
  elif echo "$out" | grep -q 'Ya existe'; then
    echo "La cuenta ya existía (conserva su clave): $1"
  else
    echo "$out" >&2
    exit 1
  fi
}

account admin@demo.example "Marcela Pinto"
account coach@demo.example "Camila Rojas"
account nadador@demo.example "Lucas Herrera"
docker compose exec -T db psql -U swim -d swim -q -v ON_ERROR_STOP=1 --single-transaction <backend/seeds/demo.sql >/dev/null
echo "Datos de demostración cargados"

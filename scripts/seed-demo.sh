#!/bin/sh
# Carga el club de demostración y tres cuentas, una por rol.
#   npm run seed                  -> backend local
#   npm run seed -- preview       -> entorno de Amplify (pide credenciales de AWS)
# La clave es la misma para las tres. Se toma de DEMO_PASSWORD o, si no existe,
# se genera y se guarda en .secrets/demo_password (fuera de git).
set -eu
TARGET=${1:-local}

if [ -z "${DEMO_PASSWORD:-}" ]; then
  [ -s .secrets/demo_password ] || (umask 077 && mkdir -p .secrets && openssl rand -hex 8 >.secrets/demo_password)
  DEMO_PASSWORD=$(cat .secrets/demo_password)
fi

run() { # run <grupo de comandos de backend> <argumentos...>
  if [ "$TARGET" = local ]; then aws amplifygen3 local backend "$@"; else aws amplifygen3 backend "$@" --env "$TARGET"; fi
}

account() {
  if out=$(printf %s "$DEMO_PASSWORD" | run user create --email "$1" --name "$2" --email-verified 2>&1); then
    echo "Cuenta creada: $1"
  elif echo "$out" | grep -qi 'exist\|taken\|already'; then
    echo "La cuenta ya existía (conserva su clave): $1"
  else
    echo "$out" >&2
    exit 1
  fi
}

account admin@demo.example "Marcela Pinto"
account coach@demo.example "Camila Rojas"
account nadador@demo.example "Lucas Herrera"
run seed --file seeds/demo.sql >/dev/null
echo "Datos de demostración cargados en: $TARGET"

#!/usr/bin/env bash
# Runs the migration + RLS tests on a throwaway local PostgreSQL (needs postgres binaries; no Supabase account).
# Usage: supabase/tests/run-local.sh            (uses a temp cluster)
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
DIR=$(mktemp -d); chown postgres "$DIR" 2>/dev/null || true
RUN() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
RUN "$PGBIN/initdb -D $DIR/data -A trust >/dev/null && $PGBIN/pg_ctl -D $DIR/data -o '-p 54399 -k $DIR' -l $DIR/log -w start >/dev/null"
trap 'RUN "$PGBIN/pg_ctl -D $DIR/data -m immediate stop >/dev/null" || true; rm -rf "$DIR"' EXIT
PSQL="$PGBIN/psql -h $DIR -p 54399 -U postgres -v ON_ERROR_STOP=1 -q -X"
RUN "$PSQL -d postgres -c 'create database verdant_test'"
for f in supabase/tests/stub_supabase.sql supabase/migrations/20261219000000_profiles.sql supabase/migrations/20261219000000_profiles.sql supabase/tests/profiles_rls.test.sql; do
  echo "--> $f"; RUN "$PSQL -d verdant_test -f $PWD/$f"
done

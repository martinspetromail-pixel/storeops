#!/bin/bash
# Loads setup/new-station/*.sql (made with make_setup.py and test values) into a fresh test database and stops at the first error.
set -e
cd "$(dirname "$0")"
REPO="$(cd ../.. && pwd)"
pg_isready -h /tmp/pg -p 5499 >/dev/null 2>&1 || { rm -f /tmp/pg/data/postmaster.pid; su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pg/data -o '-k /tmp/pg -p 5499' -l /tmp/pg/log start" >/dev/null; sleep 2; }
P="psql -h /tmp/pg -p 5499 -U postgres -q -v ON_ERROR_STOP=1"
OUT=/tmp/newstation_test && rm -rf $OUT && mkdir -p $OUT
python3 "$REPO/setup/new-station/make_setup.py" --ref testref000000000000 --store "Test Station" --number 2001 --out $OUT >/dev/null
$P -c "drop database if exists newstation" -c "create database newstation" >/dev/null
$P -d newstation -f supabase_stub.sql >/dev/null
# pg_net and pg_cron aren't in plain Postgres 16; the stub stands in for them.
grep -v "create extension if not exists pg_net;\|create extension if not exists pg_cron;" $OUT/01_schema.sql > $OUT/01_local.sql
$P -d newstation -f $OUT/01_local.sql >/dev/null
$P -d newstation -f $OUT/02_starter_data.sql >/dev/null
echo "setup files loaded without errors"

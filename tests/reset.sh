#!/bin/bash
# Restart Postgres if needed and rebuild the e2e database with all migrations.
pg_isready -h /tmp/pg -p 5499 >/dev/null 2>&1 || { rm -f /tmp/pg/data/postmaster.pid; su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pg/data -o '-k /tmp/pg -p 5499' -l /tmp/pg/log start" >/dev/null; sleep 2; }
pkill -f fake-supabase.js
cd /home/claude/tests/e2e
P="psql -h /tmp/pg -p 5499 -U postgres -q"
$P -c "drop database if exists e2e" -c "create database e2e" >/dev/null
for f in base.sql invoice_fns.sql /home/claude/build/database/storeops_v44*.sql; do $P -d e2e -f $f 2>&1 | grep -i "error" | head -3; done
# The owner's daily planner pop-up would cover pages in the other suites: mark today (and the next two days) as already answered. run_planner.py clears these.
$P -d e2e -c "insert into planner_days(owner_id,day) select id,d::date from profiles, generate_series(current_date-1,current_date+2,'1 day') d where role='owner' on conflict do nothing" >/dev/null

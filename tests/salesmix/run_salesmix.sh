#!/bin/bash
# Daily Sales Mix upload: the real edge function code + SQL (harness) and the collector's Python tests.
# Needs deno (DENO=/path/to/deno) and the e2e database (bash tests/reset.sh first).
set -e
cd "$(dirname "$0")/../.."
DENO=${DENO:-deno}
PORT=${PORT:-8765}
$DENO run -A tests/salesmix/harness.ts $PORT > /tmp/salesmix_harness.log 2>&1 &
HPID=$!
trap "kill $HPID 2>/dev/null" EXIT
for i in $(seq 1 60); do curl -s -o /dev/null -X POST localhost:$PORT/__files && break; sleep 1; done
cd collector/pricebook
HARNESS=http://127.0.0.1:$PORT python3 -B -m unittest -v test_storeops_upload test_app_upload test_recovery tests test_grid test_storepick 2>&1

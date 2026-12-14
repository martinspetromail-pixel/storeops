#!/bin/bash
# One-time test setup. Run from inside the unzipped package: bash setup_test_env.sh
# It copies build/, tests/, tools/ into /home/claude (the paths the tests use), then sets up Postgres, node packages and test inputs.
set -e
SRC="$(cd "$(dirname "$0")" && pwd)"
mkdir -p /home/claude && cd /home/claude
for d in build tests tools; do mkdir -p $d; cp -r "$SRC/$d/." $d/; done
(cd tools && npm install --silent)
mkdir -p deploy && cp -r "$SRC/baseline/deploy/." deploy/   # baseline for run_e2e_base.py
mkdir -p /tmp/pb_in /tmp/pb2 /tmp/pt inputs roy
cp "$SRC"/fixtures/tmp/pb_in/* /tmp/pb_in/; cp "$SRC"/fixtures/tmp/pb2/* /tmp/pb2/; cp "$SRC"/fixtures/tmp/pt/* /tmp/pt/; cp "$SRC"/fixtures/tmp/invoice_a.pdf /tmp/
mkdir -p /tmp/pe_in && cp "$SRC"/fixtures/tmp/pe_in/pe.pdf /tmp/pe_in/ && cp "$SRC"/fixtures/tmp/kc_alias.json /tmp/   # Alcohol / Tobacco Profit tests
cp -n "$SRC"/fixtures/home/inputs/* inputs/; cp -n "$SRC"/fixtures/home/roy/* roy/
(cd tests/cam && python3 make_videos.py && python3 make_speckled.py && python3 make_colored.py && python3 make_hands.py) || echo "Camera videos not made (needs ffmpeg/numpy); only run_batchscan needs them."
if [ ! -d /tmp/pg/data ]; then mkdir -p /tmp/pg && chown postgres /tmp/pg && su postgres -c "/usr/lib/postgresql/16/bin/initdb -D /tmp/pg/data -A trust -U postgres" >/dev/null; fi
python3 -c "import playwright" 2>/dev/null || pip install --break-system-packages -q playwright
bash tests/reset.sh && echo "Test database ready. Example: cd /home/claude/tests/e2e && python3 run_grocery.py"

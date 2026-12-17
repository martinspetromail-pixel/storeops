#!/bin/bash
# Build StoreOpsSalesMix_V16.zip for the work PC: this repo's collector source + the Windows runtime folder
# from the V15 zip (python 3.12, pypdf, pywin32; not kept in git).
#   bash collector/build_zip.sh /path/to/V15.zip-or-unzipped-folder [out.zip]
set -e
SRC="$(cd "$(dirname "$0")" && pwd)"
V15="$1"; OUT="${2:-$PWD/StoreOpsSalesMix_V16.zip}"
[ -n "$V15" ] || { echo "Give the V15 zip or folder (it holds pricebook/runtime)"; exit 1; }
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
if [ -d "$V15" ]; then RT=$(find "$V15" -type d -path '*pricebook/runtime' | head -1); else unzip -q "$V15" -d "$WORK/v15"; RT=$(find "$WORK/v15" -type d -path '*pricebook/runtime' | head -1); fi
[ -f "$RT/python.exe" ] || { echo "No pricebook/runtime/python.exe found in $V15"; exit 1; }
mkdir -p "$WORK/StoreOpsSalesMix_V16/pricebook"
cp "$SRC"/pricebook/*.py "$SRC"/pricebook/Start.cmd "$WORK/StoreOpsSalesMix_V16/pricebook/"
cp -r "$RT" "$WORK/StoreOpsSalesMix_V16/pricebook/runtime"
cp "$SRC/README.md" "$WORK/StoreOpsSalesMix_V16/README.md"
# Start.cmd must keep Windows line endings
sed -i 's/\r\?$/\r/' "$WORK/StoreOpsSalesMix_V16/pricebook/Start.cmd"
rm -f "$OUT"; (cd "$WORK" && zip -qr "$OUT" StoreOpsSalesMix_V16)
echo "Built $OUT"

#!/usr/bin/env bash
# Builds the Samsung TV package from the committed web files: build/rafeeq-radio-<version>.wgt
# Run: bash scripts/package-tizen.sh
# The result is NOT signed. Tizen Studio signs it with your Samsung certificate:
#   tizen package -t wgt -s <profile> -- build/tizen
set -euo pipefail
cd "$(dirname "$0")/.."
version="$(sed -n 's/.*id="[^"]*" version="\([^"]*\)".*/\1/p' config.xml)"
[[ -n "$version" ]] || { echo "No version in config.xml" >&2; exit 1; }
out="build/rafeeq-radio-$version.wgt"
rm -rf build/tizen "$out"; mkdir -p build/tizen
# The globe is hidden on TV, so its data file is left out.
git archive HEAD config.xml index.html manifest.json assets css js | tar x -C build/tizen
(cd build/tizen && zip -qr "../../$out" .)
echo "$out ($(du -h "$out" | cut -f1)), unsigned"

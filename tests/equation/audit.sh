#!/bin/sh
# Run from the project root. This reads the archived GPU samples and recomputes the CPU references.
set -eu
check() {
  echo "Checking $*"
  node "$@" > /dev/null
}
check tests/equation/roots.mjs --audit
check tests/equation/portable.mjs --audit evidence/equation/portable.json
check tests/equation/search.mjs --audit evidence/equation/previous.json --previous
check tests/equation/search.mjs --audit
check tests/equation/search.mjs --audit evidence/equation/refine.json --refine
check tests/equation/rounding.mjs --audit
check tests/equation/field.mjs --audit evidence/equation/field 320 1280 1920 3840
check tests/equation/peers.mjs --audit
check tests/equation-orbit/report.mjs
check tests/equation/isolation/compiled.mjs --audit
check tests/equation/isolation/run.mjs --audit
echo 'Evidence checks passed.'

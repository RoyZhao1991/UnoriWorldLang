#!/bin/sh
# Run from the project root. This reads the archived GPU samples and recomputes the CPU references.
set -eu
if [ "${1:-}" != --paired ]; then
  node --input-type=module -e "import {replay} from './tests/equation/paired.mjs'; replay('sh',['tests/equation/audit.sh','--paired'])"
  exec sh tests/triptych-frame/audit.sh
fi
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
check tests/equation/isolation/compiled.mjs --audit
check tests/equation/isolation/run.mjs --audit
check tests/equation/inverse-band.mjs --audit
# Runs the frame and compute audits before deriving external ratios.
check tests/equation/industry.mjs
check tests/triptych-frame/counterexamples.mjs
check tests/triptych-frame/receiver.mjs --audit
check tests/triptych-frame/energy.mjs --audit
check --test tests/equation-refine.test.mjs tests/equation-pool.test.mjs tests/equation-transform.test.mjs
check tests/equation/receiver.mjs --audit
check tests/equation/moving.mjs --audit
check tests/triptych-frame/run.mjs --solved --audit evidence/triptych-solved/paired
check tests/triptych-peers/run.mjs --audit evidence/triptych-peers/paired 1920 3840
echo 'Evidence checks passed.'

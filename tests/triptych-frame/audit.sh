#!/bin/sh
# Run from the project root. Reconstruct every input from the source tree.
set -eu
check() {
  echo "Checking $*"
  node "$@" >/dev/null
}
check --test tests/equation-view.test.mjs tests/solar-response.test.mjs tests/triptych-aperture.test.mjs tests/compute-batch.test.mjs
check tests/triptych-frame/aperture.mjs
check tests/triptych-frame/run.mjs --solved --audit evidence/triptych-solved
check tests/triptych-frame/counterexamples.mjs evidence/triptych-solved
check tests/triptych-peers/run.mjs --verify evidence/triptych-peers 320
check tests/triptych-peers/run.mjs --audit evidence/triptych-peers 1920 3840
check tests/triptych-peers/counterexamples.mjs evidence/triptych-peers 320 1920 3840
check tests/triptych-peers/optics.mjs evidence/triptych-peers 320 1920 3840
check tests/triptych-peers/multi.mjs --audit evidence/triptych-peers 320 1920 3840
check tests/triptych-frame/layout.mjs
check tests/triptych-frame/energy.mjs --audit evidence/triptych-solved
echo 'Reflected solar and external receiver checks passed.'

#!/bin/sh
# Two reusable optimizations on top of the fixed 04:09 snapshot versus
# the original engine. No control override, warmup trace or prior cut.
set -eu
unset WL_GLYPH_CANDIDATE WL_GLYPH_CONTROL
export WL_ROUNDS=4
stage=${2:-all}
case "$stage" in
  all|prepare) mkdir "${1:?use a fresh directory}";;
  quality|measure|cost|audit) test -d "$1";;
  *) exit 2;;
esac
WL_GLYPH_DIR=$(cd "$1" && pwd)
WL_GLYPH_LOGS="$WL_GLYPH_DIR/result"
export WL_GLYPH_DIR WL_GLYPH_LOGS
d="$PWD/tests/optimization-24h/glyph"
if [ "$stage" = all ] || [ "$stage" = prepare ];then
  node "$d/setup.mjs" --gated
  (cd "$WL_GLYPH_DIR/next" && git apply "$d/fusion.patch")
  mkdir "$WL_GLYPH_LOGS"
  node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {fingerprint} from './tests/optimization-24h/glyph/integrated-source.mjs';
assert.equal(fingerprint(process.env.WL_GLYPH_DIR+'/next'),
 '76da8a513967b9883fc42b9f5add6c62958d7159271ae4cf350f389151242948');
JS
  node "$d/fusion-guards.mjs"
  node "$d/ordinary.mjs" "$WL_GLYPH_LOGS/ordinary.json.gz" --same-app
fi
if [ "$stage" = all ] || [ "$stage" = quality ];then
  node "$d/integrated.mjs" --images
fi
if [ "$stage" = all ] || [ "$stage" = measure ];then
  node "$d/integrated.mjs" --measure
fi
if [ "$stage" = all ] || [ "$stage" = cost ];then
  node "$d/cost.mjs" "$WL_GLYPH_LOGS/cost.json.gz" --digits
fi
if [ "$stage" = all ] || [ "$stage" = audit ];then
  node "$d/integrated.mjs" --audit
  node "$d/cost-audit.mjs" --digits --recorded
fi

#!/bin/sh
# Compare scheduling strategies on two fresh copies of the same recorded
# engine. All modes execute the baseline scene's identical application Wasm.
set -eu
d="$PWD/tests/optimization-24h"
stage=${2:-all}
unset WL_GLYPH_CANDIDATE
export WL_GLYPH_CONTROL=1
case "$stage" in
  all|prepare|guard) mkdir "${1:?use a fresh directory}";;
  images|time|audit) test -d "$1";;
  *) exit 2;;
esac
WL_GLYPH_DIR=$(cd "$1" && pwd)
export WL_GLYPH_DIR
out="$WL_GLYPH_DIR/result"
export WL_GLYPH_LOGS="$out"
if [ "$stage" = prepare ] || [ "$stage" = all ] || [ "$stage" = guard ];then
  node "$d/glyph/setup.mjs" --gated
  mkdir "$out"
  cd "$WL_GLYPH_DIR"
  cp -R next control
  if [ "$stage" = guard ];then
    (cd next && git apply "$d/contour/prime-guard.patch")
  else
    (cd next && git apply "$d/contour/prime.patch")
    node "$d/contour/prime-test.mjs"
  fi
  if [ "$stage" = prepare ];then exit 0;fi
fi
if [ "$stage" = images ] || [ "$stage" = all ] || [ "$stage" = guard ];then
  node "$d/glyph/faces.mjs" "$out/scene.json.gz" --scene
  node "$d/glyph/varied.mjs" "$out/varied.json.gz" --images
  if [ "$stage" = guard ];then
    WL_ROUNDS=3 node "$d/contour/stages.mjs" "$out/stages.json.gz"
    node "$d/contour/verify-prime.mjs" "$out" --guard
    exit 0
  fi
  WL_ROUNDS=2 node "$d/contour/stages.mjs" "$out/stages.json.gz"
  if [ "$stage" = images ];then exit 0;fi
fi
if [ "$stage" != audit ];then
  node "$d/contour/verify-prime.mjs" "$out"
  WL_IDLE=0 WL_ROUNDS=8 node "$d/glyph/face-time.mjs" "$out/repeat.json.gz" --balanced
  WL_IDLE=220 WL_ROUNDS=4 node "$d/glyph/face-time.mjs" "$out/idle.json.gz" --balanced
  node "$d/glyph/varied.mjs" "$out/rapid.json.gz"
fi
node "$d/contour/verify-prime.mjs" "$out"
node "$d/glyph/scan-audit.mjs" --standalone --idle
node "$d/glyph/varied-audit.mjs"

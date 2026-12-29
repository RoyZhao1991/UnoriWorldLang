#!/bin/sh
# Start the Worker before rasterization in single-producer builds.
# Timing markers only on the diagnostic pages.
set -eu
d="$PWD/tests/optimization-24h"
stage=${2:-all}
unset WL_GLYPH_CANDIDATE
export WL_GLYPH_CONTROL=1
case "$stage" in
  all|prepare) mkdir "${1:?use a fresh directory}";;
  audit) test -d "$1";;
  *) exit 2;;
esac
WL_GLYPH_DIR=$(cd "$1" && pwd)
export WL_GLYPH_DIR
out="$WL_GLYPH_DIR/result"
if [ "$stage" != audit ];then
  node "$d/glyph/setup.mjs" --gated
  mkdir "$out"
  cp -R "$WL_GLYPH_DIR/next" "$WL_GLYPH_DIR/control"
  (cd "$WL_GLYPH_DIR/next" && git apply "$d/contour/first-worker.patch")
  if [ "$stage" = prepare ];then exit 0;fi
  node "$d/glyph/faces.mjs" "$out/scene.json.gz" --scene
  node "$d/glyph/varied.mjs" "$out/varied.json.gz" --images
  WL_ROUNDS=1 node "$d/contour/stages.mjs" "$out/stages.json.gz"
  node "$d/contour/verify-prime.mjs" "$out"
  WL_ROUNDS=3 node "$d/contour/stages.mjs" "$out/transit.json.gz" --transit
fi
node "$d/contour/verify-prime.mjs" "$out"
node "$d/contour/transit.mjs" "$out" --all

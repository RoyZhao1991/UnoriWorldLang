#!/bin/sh
# Run from the repository root with WL_PEER_MODULES set to absolute node_modules.
# Keep the destination on disk until the archive and its independent audit pass.
set -eu
: "${WL_PEER_MODULES:?Install three@0.180.0 and @babylonjs/core@8.30.0 outside the source tree}"
case "$WL_PEER_MODULES" in /*) ;; *) echo 'WL_PEER_MODULES must be absolute' >&2;exit 1;; esac
h="$PWD/tests/optimization-24h/peers"
mkdir "${1:?supply a new capture directory}"
out=$(cd "$1" && pwd)
node "$h/snapshot.mjs" "$out/tree" "${2:-49e2d12dd58f2a5606138c0f94a3bc5f717f6255}"
cd "$out/tree"
d="$out/orbit"
date -u
node tests/equation-orbit/run.mjs cadence verify "$d/babylon" 1920 3840
node tests/industry-orbit/run.mjs --verify "$d/three" 1920 3840
date -u
node tests/equation-orbit/run.mjs cadence measure "$d/babylon" 1920 3840
node tests/industry-orbit/run.mjs --measure "$d/three" 1920 3840
node tests/industry-orbit/run.mjs --repeat "$d/three" 3840 1920
node tests/equation-orbit/run.mjs repeat measure "$d/babylon" 3840 1920
date -u
node tests/industry-orbit/current.mjs "$d"
export WL_PROFILE_CADENCE=64
node tests/relief-cold/quality.mjs record resolved "$out/relief"
node tests/relief-cold/quality.mjs require-match resolved "$out/relief"
date -u
node tests/relief-schedule/run.mjs record "$out/relief" 3 shadows,bloom,cinema,fused,telemetry
date -u
node tests/relief-schedule/run.mjs audit "$out/relief" 3 shadows,bloom,cinema,fused,telemetry
date -u
# Never time a mismatched native configuration.
node tests/mesh-relief/verify.mjs record "$out/native" ordinal 1920 3840
date -u

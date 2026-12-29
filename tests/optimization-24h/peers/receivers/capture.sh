#!/bin/sh
# Use a fresh working directory. The script never writes production files.
set -eu
: "${WL_PEER_MODULES:?Set the external Three.js and Babylon.js dependency root}"
case "$WL_PEER_MODULES" in /*) ;; *) echo 'WL_PEER_MODULES must be absolute' >&2;exit 1;; esac
h="$PWD/tests/optimization-24h/peers/receivers"
mkdir "${1:?supply a fresh directory}"
d=$(cd "$1" && pwd)
node "$h/setup.mjs" "$d"
node "$h/bounds.mjs" "$d" >"$d/bounds.log"
node "$h/check.mjs" record "$d" native
# Only a fully matched shared-lighting control can enter timed visits.
node "$h/time.mjs" quality "$d"
node "$h/time.mjs" record "$d"
node "$h/check.mjs" record "$d" moving
node "$h/check.mjs" record "$d" mixed
node "$h/audit.mjs" --pack "$d" "$d.json.gz"

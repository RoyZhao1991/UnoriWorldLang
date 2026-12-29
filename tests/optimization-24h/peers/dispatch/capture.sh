#!/bin/sh
# Only collect on an otherwise idle device. Quality and work equality
# for all four versions precede every timing. Use a fresh directory.
set -eu
: "${WL_PEER_MODULES:?Need the pinned Three and Babylon modules}"
case "$WL_PEER_MODULES" in /*) ;; *) echo 'Use absolute path for WL_PEER_MODULES';exit 1;; esac
d="$PWD/tests/optimization-24h/peers/dispatch"
dispatchMode=${3:-all}
case "$dispatchMode" in
  all|prepare) mkdir "${1:?Pass a new directory}";;
  quality|measure) test -d "$1";;
  *) exit 1;;
esac
out=$(cd "$1" && pwd)
if [ "$dispatchMode" = all ] || [ "$dispatchMode" = prepare ];then
  node "$d/pages.mjs" prepare "$out"
  node "$d/pages.mjs" probe "$out"
  if [ "$dispatchMode" = prepare ];then exit 0;fi
fi
date -u
run(){
  name=$1; peer=$2; phase=$3; shift 3
  folder=$out/$name-data/$peer
  case "$peer:$phase" in
    babylon:verify) set -- equation-orbit cadence verify "$folder" "$@";;
    babylon:measure) set -- equation-orbit cadence measure "$folder" "$@";;
    babylon:repeat) set -- equation-orbit repeat measure "$folder" "$@";;
    three:*) set -- industry-orbit "--$phase" "$folder" "$@";;
    *) exit 1;;
  esac
  (cd "$out/$name" && script="tests/$1/run.mjs" && shift && node "$script" "$@")
}
if [ "$dispatchMode" != measure ];then
for name in base split; do
  run "$name" three verify 1920 3840
  run "$name" babylon verify 3840 1920
done
fi
node "$d/audit.mjs" check "$out"
if [ "$dispatchMode" = quality ];then exit 0;fi
date -u
# Each process compares the selected page against its contemporary peer
# in ABBA and BAAB order. Reverse variant, peer and resolution order.
run base three measure 1920 3840
run split three measure 1920 3840
run split babylon measure 3840 1920
run base babylon measure 3840 1920
run split three repeat 3840 1920
run base three repeat 3840 1920
run base babylon repeat 1920 3840
run split babylon repeat 1920 3840
date -u
node "$d/audit.mjs" pack "$out" "${2:?Output .json.gz archive}"

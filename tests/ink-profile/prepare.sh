#!/bin/sh
set -eu
export TMPDIR=$PWD
clang -fmodules-cache-path="$PWD/clang-cache" -framework Foundation -framework CoreText -framework CoreGraphics -O2 "$(dirname "$0")/masks.m" -o masks
./masks STSong 形 887 887 >shape.rgba
./masks PingFangSC-Semibold 序 887 887 >order.rgba
./masks HelveticaNeue-Bold 30 887 887 >thirty.rgba
./masks HelveticaNeue-Bold 35 887 887 >digit.rgba
./masks PingFangSC-Regular 上海 1254 627 >shanghai.rgba

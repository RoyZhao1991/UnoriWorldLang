# CPU coverage profile experiment

On macOS with Node v22.22.2 and clang, run from the repository root. The temporary directory holds the five raster masks and the helper executable.

```sh
src="$PWD/tests/ink-profile"
tmp=$(mktemp -d)
(
  set -e
  cd "$tmp"
  sh "$src/prepare.sh"
  node "$src/bench.mjs" 24
  node "$src/random.mjs" 2000
  node "$src/checkers.mjs"
)
rm -rf -- "$tmp"
```

CoreText rasterizes the outlines. Cluster cells are equal-width subdivisions. The sampling loop uses the same stratified area rule as createImprint, independently of timing. The sampled positions and RGBA bytes are identical for both contenders. Bench includes allocating the result and scratch, omits rasterization and sampling, and compares output bytes after each timed run. Medians and nearest-rank P95s follow four warm-up rounds per face and 24 alternating rounds. This measures the profile kernel only. It excludes browser layout, canvas drawing, transitions, and GPU execution.

For masks within the canvas limit, put W=w+4, H=h+4. Typed-array scratch in bytes is 8WH + 4(W+H) + ceil(W/4)ceil(H/4) + 40max(W,H). The caller's mask and point input and the 16 bytes of result storage per sample are separate. The process-wide ArrayBuffer delta is a diagnostic, and can fluctuate when the collector runs.

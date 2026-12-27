# Native resource selection and spatial queries

`std/streaming` chooses levels, manages residency acknowledgements and supplies draw weights. `std/spatialindex` indexes moving spheres for range queries and camera culling. Both modules are WorldLang source compiled to Wasm. Each configured import owns independent state. Mutate that state in simulation handlers such as `on tick` and consume the results in `on view`.

## Independent programs

| Requirement | Executable WL source | Observable result | Remaining boundary |
|---|---|---|---|
| 03.04 | [Two districts](../acceptance/03/03.04.wl) | Rebase a camera thousands of metres at a time, clear and refill one 64-record procedural pool, draw 64 blocks from the selected district. | The pool is fixed Wasm memory. This measures record reuse. Meshes are precompiled and no external file is fetched. |
| 03.05 | [Coupled levels](../acceptance/03/03.05.wl) | A distance change replaces the mesh and finish, 1 particle instance with 16, and 1 light with 2. The reverse transition restores the original batch. | Particles are small moving instances. GPU cloud density and physical heap budgets require separate verification. |
| 03.06 | [Predict and reverse](../acceptance/03/03.06.wl) | Predict a district 120 m away at 300 m/s, delay incoming detail by three ticks and reverse the fade midway. The visible weights remain normalized. | Arrival latency is injected in WL. The eye changes districts discretely. Real I/O and sustained moving-camera image quality still need measurement. |
| 03.07 | [Dynamic index](../acceptance/03/03.07.wl) | Build 100,000 records, change 100 IDs per tick, query the sphere and camera, then draw the visible subset. Independent tests compare IDs to a full scan. | Capacity and coordinates are bounded. Rendering all 100,000 objects simultaneously would exceed the dynamic draw buffer. |
| 03.08 | [Cancellation and budget](../acceptance/03/03.08.wl) | A pending request retains four reservations. A stale completion is rejected and the next user of the same slot gets a different ticket. | CPU and GPU charges are author-supplied estimates. Driver allocation and retirement are outside the measurement. |

## Resource selection

```wl
use s from "std/streaming" with {TILES:64,LEVELS:3}
use p from "std/planet"
const cfg:s.Settings=s.Settings{
  limit:s.Cost{cpu:8192,gpu:4096,particles:64,lights:2},
  parallel:4,fade:0.25
}
on start{
  s.bounds(0,p.Address{local:vec3(0.0,0.0,-10.0)},1.0)
  s.level(0,0.0,s.Cost{cpu:128,gpu:64})
  s.level(0,100.0,s.Cost{cpu:1024,gpu:512})
}
on tick(dt){
  let v=s.View{eye:p.Address{},height:1080.0}
  s.update(v,s.predict(v,vec3(3.0,0.0,0.0),0.4),cfg,dt)
}
```

This fragment produces requests. [03.04](../acceptance/03/03.04.wl) includes the allocation, acknowledgement and drawing code needed to complete the cycle. The caller decides what resources a tier owns and how they render.

1. Register bounds with a stable ID in `0..TILES`. Supply a normalized `std/planet.Address` and a positive radius in metres. Use `p.move` to cross integer cell boundaries. The index and camera share the default instance of `std/planet`. Configuring a distinct `std/planet` import produces a separate nominal address type.
2. Append at most `LEVELS` tiers per ID. The first threshold is zero. Later thresholds strictly increase. The ranking uses projected sphere diameter evaluated at the near side of the sphere. It takes the larger estimate across the current and predicted views. Current visibility precedes prefetch, then larger diameters precede smaller ones, then lower IDs win exact ties. `count()` and `candidate(k)` expose that order for `0 <= k < count()`.
3. A `View` has an absolute eye, relative forward and up directions, vertical FOV in radians, height in pixels, aspect ratio, near and far distances. Use finite values and nonparallel directions. `predict` translates the eye by velocity times nonnegative lead time. Supply an independent future view for turns. `update` returns false for invalid settings or degenerate view parameters. Use finite time in seconds.
4. `visible(i)`, `pixels(i)` and `target(i)` report the current decision. A target of −1 means that the tile is outside both views or that no tier fits the planned budget. Reservation is a second check against actual held charges, including cancelled work and fading copies. A planned target can be waiting.
5. Read `page(i,l)` for a phase, ticket and weight. The phase transitions below define the protocol. A ticket belongs to the pair of tile ID and tier. Repeated polling of the same REQUEST must not launch duplicate work. Query every active page in the caller's resource ledger, including pages no longer returned by `candidate`. For small fixed tables, loop over all tiles and levels as in the examples.

| Phase | Action |
|---|---|
| `EMPTY` | No reservation, including for unknown IDs or levels returned by `page`. |
| `REQUEST` | Reserve cost and one in-flight slot. Allocate or prepare the payload. Call `complete(i,l,ticket)` on success, or `release(i,l,ticket)` on failure after returning the resource. |
| `READY` | Draw according to `weight`. A prefetch may have zero weight. Successful completion publishes a weight on the next update. Pass zero elapsed time to refresh without advancing an existing fade. |
| `CANCEL` | Cancel pending work. Dispose of a late result before calling `release`. The budget and in-flight slot remain charged until then. |
| `DROP` | Stop drawing and release the payload. Call `release` to return the reservation. |

`complete` and `release` return false for stale tickets and illegal transitions. Tickets wrap after the nonzero i32 values are exhausted. `disable(i)` stops selecting a tile and begins retirement. Re-enable it with `bounds` after all outstanding resources have been acknowledged. Tier specifications remain attached to that ID. Check the boolean result of registration and mutation when resource failures matter.

`Cost` has four independent nonnegative i32 counters for CPU, GPU, particles and lights. Unspecified values are zero. Use the same unit in the limit and each tier, such as bytes or KiB for memory. Choose KiB or larger for totals beyond 2,147,483,647 bytes. `usage()` sums held charges. `pending()` includes cancelled work awaiting acknowledgement. A reduced limit can temporarily fall below existing reservations while they drain. No new reservation can exceed any limit. A visible old tier stays available when the replacement cannot fit alongside it. Such an upgrade can wait indefinitely. Reserve space for overlap or explicitly disable, release and re-enable to accept a discontinuous switch. A tile with no affordable tier can disappear.

The planner examines registered slots through the largest ID. It orders current candidates by heap sort. Time scales with the table prefix, candidate count times its logarithm, and the number of levels visited. It does not scan an unbounded world. For larger spaces, use a bounded working set of district IDs and query moving local objects separately.

## Moving spheres

```wl
use idx from "std/spatialindex" with {CAPACITY:100000,CELL:4.0,LAYERS:12}
```

- `put(id,center,radius)` inserts or replaces a sphere. `erase(id)` removes it. `has(id)` checks membership and `count()` reports population. `bounds(id)` returns xyz and radius for a live ID. Mutations invalidate the previous results.
- `sphere(center,radius)` and `frustum(camera,aspect)` return a count, or −1 on invalid input. Use `result(k)` to retrieve IDs immediately. Every query replaces the prior set. Its order reflects insertion and traversal, so compare identities rather than positions. An out-of-range result is −1. `tested()` counts exact sphere or plane checks, excluding bucket traversal.
- IDs are zero-based slots. Coordinates use one local origin and finite magnitudes below 10¹⁵. For a large world, rebase into local coordinates before insertion. Use positive cell widths and keep all doubled layer widths finite. A camera needs positive aspect, nondegenerate forward and up vectors and a finite clipping range. Frustum selection uses conservative plane tests. It performs no occlusion test.
- Each object occupies exactly one cell in the smallest layer whose pitch reaches its radius. Cell coordinates and layer are checked after hashing. Intrusive lists allow constant-time removal. The top layer may contain larger spheres and is scanned directly. Sparse layers and very broad queries also switch to linear traversal. The worst case remains linear in live records. Tune `CELL` to common radii and keep the last layer sparse.

## Validation and measurement

```sh
node wl.mjs exec acceptance/03/03.06.wl --ticks 5
node wl.mjs verify acceptance/03/03.07.wl --json
node wl.mjs web acceptance/03/03.05.wl -o /tmp/detail.html
node --test tests/streaming-wl.test.mjs
node tests/streaming-bench.mjs
```

The benchmark alternates order and checks results before timing. It measures Wasm tick costs and separately reports initialization, compiler time and allocation sizes. For 03.07 both implementations maintain the same records and receive the same edits. The reference forces full traversal by setting `LAYERS` to 1. The test checks the sphere count and all visible IDs every tick. Other tasks compare optimized and unoptimized state hashes. These numbers cannot establish end-to-end renderer throughput.

To support external geometry and textures fully, the language still needs a typed resource handle with request, cancellation, completion and release acknowledgement. The backend must expose actual committed sizes and fence completion so the planner can reconcile estimates with physical residency.

### Recorded measurements

[Raw timings](../evidence/streaming-wl.json) were collected on Apple M4 with Node.js 22.22.2. Each row pools 8 alternating rounds of 120 ticks per variant. Times are milliseconds per tick. The ratio divides the reference median by the current median.

| Case | Reference | Median, reference → current | P95, reference → current | P99, reference → current | Median ratio |
|---|---|---:|---:|---:|---:|
| 03.04 | -O0 | 0.001042 → 0.000833 | 0.001125 → 0.001709 | 0.002084 → 0.002292 | 1.251× |
| 03.05 | -O0 | 0.000833 → 0.000667 | 0.001167 → 0.001625 | 0.002542 → 0.009375 | 1.249× |
| 03.06 | -O0 | 0.000792 → 0.000584 | 0.000834 → 0.000667 | 0.000875 → 0.000792 | 1.356× |
| 03.07 | Full traversal | 0.796708 → 0.207084 | 0.842416 → 0.225208 | 0.929458 → 0.241334 | 3.847× |
| 03.08 | -O0 | 0.000958 → 0.000708 | 0.001042 → 0.000792 | 0.001208 → 0.000875 | 1.353× |

The 03.07 last tick tested 9,460 bounds for the range query and 9,180 for the camera. This comparison isolates traversal within WorldLang. The other four workloads have sub-microsecond current medians and are sensitive to timer overhead. Both P95 and P99 regressed in 03.04 and 03.05. More extensive resource churn and larger working sets are needed to assess those tails.

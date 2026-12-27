# Selection in WorldLang

Selection is a calculation on authored data. [std/selection](../lib/selection.wl) supplies pure functions for ray intersections, point projection, polygon parity, rank comparison, refraction and generation checks. They work in simulation and compute kernels. A program decides which geometry to test, how to resolve ties, and how to display the result.

The common flow takes a pointer or input port, updates state in `on tick`, reads mirrored state in a compute kernel, and declares the return slice with `readback`. After the GPU work completes the current view and following simulation tick observe the returned state. This introduces a synchronization point. A scalar hit or small mask avoids reading the full scene. A false `when` keeps the old result and skips its transfer. It does not disable dispatch. [09.01](../acceptance/09/09.01.wl) also skips the triangle loop when inactive.

```wl
use s from "std/selection"
input active:bool=true
input cursor:vec2=vec2(0.0)
state aim:vec2=vec2(0.0)
output hit:vec4=vec4(-1.0)
storage request:[vec2;1] from aim
storage result:[vec4;1]
on tick(_dt){aim=cursor}
compute pick(i) tick -> result{
  let d=normalize(vec3(request[0],-1.0))
  return s.triangle(7,vec3(0.0,0.0,3.0),d,
    vec3(-1.0,-1.0,0.0),vec3(1.0,-1.0,0.0),vec3(0.0,1.0,0.0),0.1,100.0)
}
readback tick -> hit = result[0] when active
on view(_a){
  camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:90deg}
  let id=i32(hit.x)
  text(vec2(20.0,30.0),18.0,vec4(1.0),LEFT,"{id}")
}
```

## Coordinates and records

- Pointer coordinates use half viewport heights, positive Y up, origin at the optical axis. For a viewport of width W and height H, a top-left pixel (x,y) maps to `((2*x-W)/H,1-2*y/H)`. `std/mechanics.ray` converts this pair into a normalized world ray. `s.project` returns screen X, Y and signed forward depth. Reject depths behind the camera and apply the desired near and far tests before using XY.
- `s.triangle` tests both sides and returns (ID, distance along the ray, barycentric B, barycentric C). The weight at A is one minus the last two components. It rejects degenerate and nearly parallel triangles. Distances are world units for unit directions. Keep all compared distances in the same space.
- `s.nearest` orders valid hits by distance and then ID. The negative ID from `s.miss()` loses to a valid hit. The last two fields can carry other information. In 09.02 and 09.05 they carry a generation and a category or selection flag. Use nonnegative integer IDs and generations up to 16,777,216 for exact representation in f32.
- `s.rect` includes its edges and accepts swapped corners. `s.crossing` toggles parity for one polygon edge, counting a vertex only once. `s.matches` tests all required flag bits plus an inclusive numeric interval.
- `s.transmit` implements Snell's law for a unit incident direction, unit normal toward the source and incident-to-transmitted refractive index ratio. A zero return vector denotes total internal reflection. The caller decides whether to stop or follow a reflected path.

## Independent programs and limits

| Case | Demonstration | Remaining limit |
|---|---|---|
| [09.01](../acceptance/09/09.01.wl) | 1,048,576 translated triangle instances use the same centers for rendering and ray tests. Four GPU reductions compare 16, 64, 32 and 32 candidates per invocation. A query returns one 16-byte record including barycentric coordinates. | A linear scan of instances, with one triangle per instance. Large general meshes, unrelated scene draw calls, acceleration structures and broad scene benchmarks remain open. |
| [09.02](../acceptance/09/09.02.wl) | Click a moving particle, a data point or a translated box to receive its stable key, forward depth, generation and category. | The two points use a 0.045 half-height selection tolerance. Pixel radius varies with viewport size. The box uses an exact slab intersection. |
| [09.03](../acceptance/09/09.03.wl) | Drag a rectangle or use the lasso input to collect up to 32 polygon vertices. Select 65,536 projected centers by region, flags and data range. All matching IDs reach WL in 2,048 packed words plus count and first ID. | A bit in word `i/32` at position `i%32` represents point i. This tests point centers. The 8,200-byte return per tick is fixed even for an empty set. |
| [09.04](../acceptance/09/09.04.wl) | Trace through four unsorted panels with opacity cutoff, layer mask and optional penetration. The first interface bends the ray into a narrow panel. Filtering out a solid blocker leaves occlusion intact. | The setup is bounded to four Z-facing planes with one refractive interface. The preview uses alpha blending. Arbitrary nested media, scene depth and agreement with optically refracted pixels are open. |
| [09.05](../acceptance/09/09.05.wl) | Click once to track a moving GPU record. Matching state drives color and a projected WL line with an ID label. Slot reuse changes the generation and invalidates the lock. | The program tracks one point in a 64-slot array. It hides the label outside the viewport. It has no scene depth visibility or label collision test. |

## Validation

```sh
node --test tests/selection-wl.test.mjs
node --test tests/selection-wl.browser.test.mjs
node tests/selection-wl-bench.mjs --check
node tests/selection-wl-bench.mjs
```

The CPU suite verifies all five compiled programs and checks geometry, tie handling, flags, rays, refraction and slot reuse. It also executes the WL query bodies of 09.04 and 09.05 serially in a Wasm test fixture. The Chrome suite checks actual GPU dispatch, returned state, image changes and snapshot replay. The benchmark's `--check` mode compiles both GPU plans without collecting timings.

A full benchmark measures a WL input, one tick, four GPU kernels and a completed 16-byte readback. The reference materializes one candidate per triangle and reduces 64, 32 and 512 records per invocation. The grouped program reduces the first sixteen during intersection. Both inspect every triangle and must return identical IDs, distances and barycentric coordinates. Neither sorts the full hit set. The timing excludes rendering and display refresh. GPU selection timing alone does not establish application frame rate.

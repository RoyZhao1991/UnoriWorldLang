# Mesh sampling and transitions

A WorldLang file can declare triangle meshes, generate indexed point sets at compile time, read those sets in simulation and use them in GPU kernels. The source needs no host-side geometry calls. This example uses a smaller second set and one row per point in the larger set.

```wl
use stock from "std/stock"
use s from "std/sampling"
const a:[vec4;512]=sample_mesh(stock.Block,"volume")
const b:[vec4;321]=sample_mesh(stock.Pipe,"surface")
const links:[vec4;512]=match_samples(a,b)
state first:vec3=vec3(0.0)
on start{
  let item=s.decode(links[0])
  first=s.path(a[item.source].xyz,b[item.target].xyz,vec3(0.0),0.5)
}
on view(_alpha){
  camera{eye:vec3(1.0,2.0,5.0),look:vec3(0.0)}
  draw stock.Block with stock.Lamp at transform(first,NO_ROTATION,vec3(0.06))
}
```

## Exact triangles

```wl
use stock from "std/stock"
const corners:[vec4;36]=mesh_triangles(stock.Block)
```

For face `i`, use `corners[3*i]`, `corners[3*i+1]`, and `corners[3*i+2]`. Each record is a local-space homogeneous position with w = 1. The index buffer of the baked source mesh determines order and winding before render-time LOD selection. Imported polygons may already have been triangulated. A face number identifies a triangle of this build, and may change on reimport. The table does not include skinning, shader displacement, transforms, UVs or normals. Use the same object pose as the draw when transforming a ray. The required array length is exactly three times the face count. E0262 reports that length on mismatch. Each expanded triangle takes 48 bytes, including repeated vertices. Omit the declaration for meshes that only need to be drawn.

For signed distances and closed-surface transitions between different imported meshes, see [std/meshfield](MESHFIELD.md) and [std/isosurface](ISOSURFACE.md).

## Constant semantics

The initializer of a `const` supplies a mesh or a pair of point sets. Its declared array length supplies the requested count. `sample_mesh` produces local-space `vec4(x,y,z,1.0)` records. A single mesh, public imported mesh, or mesh array element selected with a literal integer index is valid. The compiler samples indexed triangles before display LOD selection. A procedural mesh block cannot depend on these results during its own baking stage. Dynamic meshes would require a separate runtime sampler.

| Mode | Distribution and boundary |
|---|---|
| `"surface"` | Triangle area with stratified allocation and barycentric sampling. Degenerate triangles contribute no area. |
| `"volume"` | Inside intervals from intersections along X. Odd parity supports cavities, concavities and disconnected pieces. Exactly coincident vertex positions are welded for the two-faces-per-edge check. Open meshes are rejected. This check cannot rule out self-intersections. Finite ray counts can miss very small features. |
| `"wire"` | Unique triangle edges by length, including triangulation diagonals. |
| `"outline"` | Boundary edges and edges between front and back faces for the selected direction. The optional third argument is a nonzero vector of literal floats such as `vec3(1.0,1.0,3.0)`. It defaults to `vec3(0.0,0.0,1.0)`. The direction is fixed. No camera tracking or hidden-line removal takes place. |

`match_samples(a,b)` accepts two `sample_mesh` constants, including forward declarations. The result length must be the larger input length. Each row stores the source ID, destination ID, source multiplicity and destination multiplicity, in that order. `s.decode` converts these fields to integers. The larger input retains its original order, with ties resolved in favor of the source. The compiler independently quantizes each bounding box to ten bits per axis, applies stable radix sorting to Morton codes and pairs proportional ranks. This takes linear storage. Pairing preserves coverage without guaranteeing the shortest total transport distance.

`s.mass(pair,na,nb,t)` linearly interpolates between `1/(na*sourceCopies)` and `1/(nb*targetCopies)`. Over all pairs the sum is one, up to floating-point error. `s.contribution` compensates for repeated IDs without normalizing by total count. `s.path` places a point along a bent, eased trajectory. `s.layers` returns weights for model, wire, outline and surface points.

Each array has at most 4,194,240 rows. At 16 bytes per row all sample and pair tables together may occupy up to 256 MiB. These limits keep IDs and counts exactly representable as f32. Temporary geometry, working memory and GPU storage are additional costs. Invalid modes, directions, counts and unsupported geometry produce a diagnostic. Geometry errors such as an open volume require compilation of the mesh, beyond the source-only check.

A declaration such as `storage pairs:[vec4;512] from links` mirrors a local constant into one read-only GPU buffer at device initialization. There is no per-frame upload of the table. GPU snapshots leave its slot empty. A separate writable output buffer receives new positions and colors. The Wasm file embeds all table bytes, so the transfer cost of large sampled assets matters even when HTML packaging compresses them.

## Independent programs

| Case | What the program exercises | Limit |
|---|---|---|
| [04.01](../acceptance/04/04.01.wl) | 65,536 surface and 65,536 volume samples. All positions are checked against a hollow shell and an island. | The CPU preview draws a strided subset. |
| [04.02](../acceptance/04/04.02.wl) | A model dissolves into a 16,384-point cloud and reassembles. Model weight plus all particle weights equals one. The color kernel explicitly consumes particle mass. | Additive blending, projected density and tone mapping affect screen brightness. The invariant applies to weights. |
| [04.03](../acceptance/04/04.03.wl) | Model, wire, outline and point phases with three immutable tables and 8,192 output points. | Only one contour direction is baked. |
| [04.04](../acceptance/04/04.04.wl) | A cube and toroidal mesh have different topology. GPU kernels move 16,384 points to 10,240 destinations with normalized mass. | **Partial**. This transports sampled positions. Connected triangle deformation, UV continuity and checks for cracks, flips and self-intersections remain open. |
| [04.05](../acceptance/04/04.05.wl) | 65,536 to 39,977 point matching. The program checks coverage, copy counts and compensated sums at three phases. | The match is fixed at compile time. |
| [04.06](../acceptance/04/04.06.wl) | A masked column stays anchored while other pieces rotate, disassemble and return with per-column delays. | Parts are authored individually. |
| [04.07](../acceptance/04/04.07.wl) | Adjacent quintic segments meet with matching position, velocity and acceleration. Color, roughness, metal and glow meet at the same point in time. | Material continuity covers those parameters. |

## Verification and costs

```sh
node --test tests/sampling-wl.test.mjs
node --test tests/sampling-wl.browser.test.mjs
node tests/sampling-wl-bench.mjs
COUNT=1000000 SAMPLES=5 node tests/sampling-wl-bench.mjs
```

The CPU tests cover imported OBJ triangles, invalid geometry and directions, indexed mesh selection, optimized versus unoptimized results, both count ratios, identical input tables, endpoints and continuity. The Chrome tests drive only the phase input and inspect GPU results. In a 320 × 320 run all three round trips had a reported mean absolute pixel difference of zero. The largest measured position, color or normalized weight error was below 2.01 × 10⁻⁷. Tests also compare uploaded buffers with their Wasm counterparts, check memory allocation and reject writes to immutable slots before restoring a snapshot.

The CPU benchmark compares table availability at startup. The reference instantiates a minimal program and computes the same sampling, matching and record layout using pre-parsed geometry. The baked program loads equivalent tables as Wasm data segments. All table bytes must match. Timings are reported with raw Wasm and with gzip decompression, alongside compile time and transfer sizes. Compilation runs once per variant and may share process caches. Network, Base64, GPU upload and frame rendering are outside this benchmark.

In the [65,536 to 39,977 reference run](../evidence/sampling-wl.json) the three tables matched across 2,736,784 bytes. Median raw Wasm startup fell from 4.421 ms to 0.475 ms. Including gzip decompression changed the result to 4.423 ms for the reference and 5.514 ms for the baked program. Its compressed module grew from 8,483 to 1,412,811 bytes. These measurements favor reuse of decoded tables and identify decompression as a remaining cost.

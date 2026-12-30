# GPU simulation, interaction and replay

[Reflecting a cloud](../acceptance/07/mirror-cloud.wl) uses `cinema {reflection:1.0,rayMaterials:true,rayCloud:true}` and a reachable indexed surface with automatic ray materials. The compiler shares current GPU data with the reflection pass. Up to 1,048,576 points or instanced cloud triangles are supported. Consecutive slots form spatial bounds in draw order. Keeping nearby particles together reduces work. See [orbits](../examples/orbits/main.wl) and [measurements](CLOUD-RAYS.zh-CN.md).

WorldLang can now declare compute jobs and GPU-resident arrays in the main source. `universe`, `cloud` and `cinema` are optional top-level literal records. Any of these, or a storage declaration, enables `wl.world` in an exported WebGPU page after `wl.ready`. The same page can run offline. Ordinary scenes do not load the world modules.

```wl
program "Ring" {tick_rate:60hz}
universe {pauseKey:"Space",inspect:true,pointSource:"ring",adaptive:false}
state speed:f32=0.5
storage gain:[f32;1] from speed
storage phase:[f32;1]
storage points:[vec4;4096]
compute rotate(_i,_step,dt) tick -> phase {return phase[0]+gain[0]*dt}
fn point(i:i32)->vec4 {
  let a=f32(i)*0.0015339808+phase[0]
  return vec4(cos(a),sin(a),0.3*cos(5.0*a+phase[0]),1.0)
}
compute initial(i) start -> points {return point(i)}
compute move(i) tick -> points {return point(i)}
cloud {count:4096,positions:"points",color:[0.04,0.5,0.9,0.15],radius:1.3}
on view(_alpha){camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}}
```

## Compute contract

- An invocation returns one element at its own zero-based index. Optional arguments are a zero-based dispatch clock for the stage and the step in seconds. Supported elements are i32, f32, vec2 and vec4. Per array limits are 4,194,240 elements and 64 MiB. Count both buffers against the storage budget (default 512 MiB). Device limits still apply.
- Start runs on creation, tick follows fixed-step Wasm updates, frame runs before a view, manual runs via `wl.world.compute.run(name,dt)`. Jobs in a stage run in declaration order. Each sees a consistent input view, then swaps one output. Out-of-range reads clamp. Frame outputs cannot feed a tick. Only GPU-compatible functions are allowed. An input, state or constant array can supply a matching mirror. For instance, `input t:f32=0.0` feeds `storage time:[f32;1] from t`. A CPU mirror uses `from` with matching type and length and only uploads its changed span. A CPU mirror is read-only to kernels.
- `const g=wl.world.compute`. Use `g.write('points', [x,y,z,w], index)` for an independent storage buffer and `await g.read('points',index,1)` for explicit download. Ranges count elements, vector data are flat. `g.sort('points','order',2,true)` writes descending Z indices into a separate i32 array of the same count, breaking finite ties by input index. Use finite keys. `g.buffer(name)` returns the current GPU buffer, which can change after a dispatch. In WL, read `points[i]` directly in `surface`, `displace`, `varying` or `sky`. The active slot follows dispatches, uploads and restores. Reflected materials with `rayMaterials:true` can also read the array in their vertex and shading code, including enabled media. See [Silkfall](../examples/silkfall/main.wl). The [particle light table](../acceptance/07/mirror-particle-table.wl) changes the lighting model and phase from a tick kernel. Advance one tick before sampling a change.
- For a single static layout animated by a shader, prefer `world` placement and a bounded `displace` function. This can avoid per-frame matrix uploads. Use ordinary dynamic draws where CPU transformations or draw counts change. Examples are in [the matched benchmark](../tests/compare-engines.mjs).

## Stable GPU ordering in WL

```wl
storage keys:[vec2;8193]
storage byScore:[i32;8193]
storage winners:[i32;8]
compute scores(i) tick -> keys {return vec2(f32(i), f32((i*17)%31))}
compute rank tick -> byScore = argsort(keys.y, descending)
compute take(i) tick -> winners {return byScore[i]}
```

An operator consumes a whole buffer at one point in the compute schedule. Use `argsort(values)` for scalar keys and a single component for vector keys. The default is ascending. Use finite values. Equal keys retain input order in both directions. The output must be an independent i32 storage array of the same logical length. Its entries are original indices. Subsequent kernels and surfaces can use them immediately. A frame result cannot feed a simulation tick. The compiler checks all of these constraints except finiteness of runtime data.

The compiler emits local 256-element sorting networks and global merge passes. It reserves a power-of-two backing size of at least 256 for the destination and accounts for both slots and merge parameters. Padding stays outside the logical view. Readback is optional. See the [spherical query and filter](../acceptance/01/01.06.wl) for threshold filtering with a finite sentinel. This example scans its whole input, so large sparse workloads may benefit from a spatial index.

## Cloud contract

One cloud owns 1 to 1,048,576 slots. The default is 100,000. The usual dynamic draw capacity is independent. [All literal options](../src/universe.mjs) include origin, extent, seed, lifetime, delay, stagger, velocity, drag, attraction, vortex, noise and collision diameter. Point, ring, sphere, box and area-weighted surface emitters are supported. Surface and instance mesh data use flat triangle xyz coordinates. A field names a vec4 buffer with three dimensions, trilinear lookup, origin, extent and gain. Use a trail time and one through four segments for ribbons.

`positions` and `colors` name optional vec4 buffers with at least one entry per slot. Overrides affect rendering and hit tests. Internal contacts operate on the simulated slot positions, independently of render overrides. Particle dynamics use a spatial hash with a bounded scan of 256 candidates per slot. Dense cells can omit contacts. Simultaneous insertion order and floating-point math can differ across adapters. The image comparison benchmark keeps density at one and changes no quality settings.

```js
const w=wl.world, c=w.cloud
const picked=await w.pick(160,90)
const {hits,total,truncated}=await c.query({rect:[10,10,320,180],data:[1,5000],limit:64})
if(picked) console.log(await c.track(picked.id),picked.origins)
```

Coordinates are physical viewport pixels from top left. `c.pick` queries without selecting. `w.pick` also selects, updates focus and connects the record. `c.layers(x,y,options)` returns multiple hits. Queries accept a 3–32 point polygon, depth range, flags, alpha threshold, data range, limit and through flag. Region selection uses projected centers. Depth rejection uses available scene depth. The ordinary opaque depth buffer cannot describe every refractive layer. Truncated sets represent a subset. Pair a handle with its generation to reject recycled particles. `c.write(offset,records)` replaces slots, `c.configure(patch)` adjusts the emitter, `c.annotate(id,node,options)` updates a DOM label. A click inspector is enabled by `inspect:true`. No per-point readback is required during ordinary playback. Queries, tracking, exported snapshots and explicit reads do transfer data.

## Identity and transport

Provide parents before children in `universe.records`. A root needs a unique string id and a source. A derived record needs parents and an operation. Bind a view with scene, kind, key and optional generation. The default scene is main. An omitted generation explicitly binds every reuse of a slot. Supported kinds include model, particle, instance, text, chart, node, tag and table. `wl.world.lineage` offers add, bind, unbind, split, merge, locate, resolve, origins, trace, descendants, focus, select, update and state. Rendering the chosen text, chart or model remains up to the application. [Integration examples](../tests/compute.browser.test.mjs).

```js
const w=wl.world
w.pause()
const s=await w.snapshot()
w.resume()
// Later, restore the same program and resume
w.restore(s)
w.resume()
```

For language-controlled transfers and checkpoints, see [Execution](EXECUTION.md). The snapshot covers simulation state, budget hysteresis, inputs and clock, story when present, storage, cloud, selection, records and cinema controls. The most recent matching temporal history and camera or rigid poses are restored on the same viewport. Size changes invalidate those samples. See [temporal replay](TEMPORAL-REPLAY.md). Keep snapshots in memory with the same build. Caller-owned tile resources, event handlers, external media and driver state are outside the snapshot. Pausing stops simulation, leaving the view and interaction available.

### Compatibility across instances

The same build can synchronize two independent instances by restoring a trusted in-memory snapshot, including a `structuredClone` of that snapshot. After a device rebuild, use the newly mounted `wl.world` to restore the saved progress. The device and Wasm instance may change. The snapshot ABI, build identity and original layout checks still apply. Equal titles, public ports and memory lengths alone cannot establish compatibility, since the same bytes can represent different private fields.

The [build identity](../src/build-identity.mjs) covers the full Wasm payload before optional page separation, any live inverse program code linked separately, and the snapshot ABI version. The world checks the identity on the outer snapshot, clock, stored language checkpoint and embedded story before writing state. An incompatible build must use an explicit transfer of compatible public inputs. Check each field's type, units, range and authorization before transferring it. A build identifier is compatibility metadata for trusted snapshots. It does not authenticate untrusted input.

Custom hosts should supply the same nonempty `buildIdentity` on the program and in the options passed to `createStory`. Only two untagged legacy endpoints retain the earlier structural checks. A tagged endpoint rejects untagged snapshots and vice versa. Keep legacy snapshots local to their original build. See the [cross-instance regression](../tests/build-identity.test.mjs).

## Quality and timing

World scenes use fixed quality by default. `adaptive:true` opts into gradual changes to pixel scale, LOD threshold and particle density. A fixed viewport or `?quality=native` suppresses adaptation. Do not mix adaptive runs with native-quality comparisons. An automatic device rebuild remounts the world. Its local `w.metrics().ticks` counter starts at zero, while the host simulation clock and Wasm state continue. Explicitly restoring a compatible world snapshot also reinstates the saved tick count. For a tested sequence with both operations see [solar recovery](../tests/solar-chart.browser.test.mjs).

`w.metrics()` reports CPU submission time, frame intervals and rolling p95 in real-time playback. Stage shares use CPU encoding cost. The render timestamp covers rendering only. With `observe`, [independent tick and frame measurements](TELEMETRY.md) are reported separately where supported. Direct rendering samples GPU time every eight drawn frames for worlds and live adaptive playback. Other fixed-quality direct programs sample every 64 drawn frames. Explicit frame readbacks still request a sample, subject to available query slots. Set `wl.renderer.gpuSampleInterval=1` in a development page to profile every drawn frame. Estimated GPU bytes include known targets, geometry, cinema, cloud and declared arrays. They exclude driver overhead and some ancillary resources.

- [Coordinates, streaming, shape and camera](SPATIAL.md) · [Optics and lighting](CINEMA.md) · [Shader studies](SHADERS.md)
- Build with `node wl.mjs web examples/flux/main.wl --verify --gpu-check --release -o flux.html`. Run `npm test` with Node 22+ and a WebGPU Chrome installation.
- Run `node tests/bench-world-examples.mjs` for the two 1080p scenes. Run `node tests/bench-cloud.mjs` (add `--reference` for the six-vertex untagged baseline), `node tests/bench-spatial.mjs` and `node tests/bench-world.mjs`. Pass additional bench-world reports to compare across machines. Software fallback on a single machine does not establish cross-device performance.
- The optional engine test uses `npm install --prefix ../speed-ref --ignore-scripts three@0.180.0 @babylonjs/core@8.30.0` outside the repository. Run `node tests/compare-engines.mjs ../speed-ref/node_modules` for one round or `node tests/engine-series.mjs ../speed-ref/node_modules` for six balanced rounds. Each captures and compares three animated frames. Pixel differences, blank frames and static captures fail the test. Timings include single-frame queue completion, CPU submission and 16-frame throughput. The latter two answer different questions. Each engine has separate CPU and GPU motion paths. MIN_SPEEDUP can require a minimum speed ratio against the fastest peer for both paths, the median and p95, and both latency and throughput.

# Continuous coordinates, shape conversion and camera constraints

The three WorldLang modules work independently. The host-side companion is `wl.world.spatial` for scenes opting into `universe {}`, or `createSpatial()` from [runtime/spatial.js](../runtime/spatial.js) in Node. It needs no network or DOM.

## 03 · Space and streaming

- [std/planet](../lib/planet.wl) stores integer 3D cell coordinates and a local metre offset. `move` canonicalizes after a short step. `offset` subtracts cells before converting to f32. Keep the active eye as origin. `nested`, `placeAt`, `local` and `resolve` compose rotations and local units. `units` interpolates positive scale and `detail` evaluates four independent LOD weights.
- For double precision global positions call `const w=new World(1024)`, `w.shift(eye)` and `w.pack(flatXYZ)` before uploading local positions. An f32 input already rounded at a continental origin cannot be repaired later.
- `new Index(step)` stores stable IDs in a multilevel spatial hash. Use `set(id,center,radius,data)` for insertion and relocation, `delete`, `query`, `visible`, swept `cast` and `avoid`. Supply enclosing spheres, not just point centers. Avoidance returns a resolved flag so blocked poses can be handled explicitly.
- `new Tiles({load,drop,cpu,gpu,particles,lights,lead,fade,parallel})` takes caller-owned loaders. Register `add({id,center,radius,levels})` with levels coarse to fine, first pixels threshold zero, each with cost in CPU/GPU bytes and counts for lights/particles. `update({eye,look,fov,aspect,range,height},{dt,velocity,future})` returns weighted draws and accounting. FOV is vertical in radians. Render the returned asset with its weight. The planner retains both levels during a fade, reserves in-flight costs, predicts motion and cancels stale loads. It cannot estimate hidden costs of an arbitrary loader. Example loaders, cancellation and disposal are in [tests](../tests/spatial.test.mjs).

## 04 · Transitions

```js
const {sample, morph} = wl.world.spatial
const a = sample(meshA, 131072, 'surface')
const b = sample(meshB, 65000, 'outline', {eye:[0,0,6]})
const path = morph(a, b)
const {positions, weights} = path.evaluate(0.4)
```

A mesh has flat xyz positions and triangle indices. Other modes are wire and volume. Interior sampling expects a closed watertight mesh. Outline uses adjacent triangle facing, not hidden line removal. `match` pairs Morton ranks in linear radix passes and returns original indices and multiplicities. This is a local heuristic, not an optimal transport solver. `morph` accepts mask, delay, bend and rgbaA/rgbaB arrays. Evaluation reuses output buffers. Use `upload(compute,...)` for GPU transitions as in [the browser test](../tests/spatial.browser.test.mjs). [std/change](../lib/change.wl) exposes endpoint velocity and acceleration, quintic interpolation, reverse, finish and layer weights.

For direct mesh morphs [morphRig](../src/reform.mjs) subdivides the coarser triangle set and matches faces to emit a wlrig-1 asset, up to 87,381 triangles. Animate shape from zero to one and use the turn channel for opposing normals. Geometric endpoints preserve the original surfaces. Intermediate states can have seams or intersect; UV and material correspondence are separate inputs. For radically different manifolds use the point path when temporary openings are unacceptable.

## 06 · Camera

[std/rigcam](../lib/rigcam.wl) supplies 3D spline/path distance, acceleration prediction, damped following, frame and group constraints, target handoff, rotation transport with roll, sweep, avoidance, focal length and axial focus. `frame` takes uv in normalized screen coordinates, origin top left, and height coverage. `group` encloses a ball in the shorter screen direction. `sweep` and `avoid` take conservative sphere bounds. Use the spatial index for sets of obstacles. An enclosed camera may have no valid solution. See [Flux](../examples/flux/main.wl).

Run `node --test tests/spatial.test.mjs tests/spatial.browser.test.mjs` and `node tests/bench-spatial.mjs`. [Recorded benchmark](../evidence/spatial.json) reports matching, movement and culling separately.

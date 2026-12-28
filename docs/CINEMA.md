# HDR materials, illumination and motion

[Color management and extended output](OUTPUT.md) · [Secondary geometry from draw and place](RAY-INSTANCES.md) · [History and restore](TEMPORAL-REPLAY.md)

```wl
cinema {gi:0.4,reflection:0.6,contact:0.7,oit:true,scatter:0.000003,
  taa:0.74,shutter:0.4,focus:5.0,aperture:3.5,flare:0.08,exposure:-0.3}
```

The declaration opts into extra geometry and full-screen WebGPU passes. A program omitting it retains the stock renderer. See [the complete sample](../examples/cinema/main.wl), [controls](../src/universe.mjs) and [Chrome pixel tests](../tests/cinema.browser.test.mjs). The browser API below is part of release builds.

## 07 · Materials and lighting

[std/layers](../lib/layers.wl) blends two physical finishes, combines coat and liquid films and derives absorption from transmission at a given thickness. A medium uses the existing scene refraction path. Weighted transparency affects blend materials and non-additive point clouds. It accumulates weighted radiance and optical thickness separately. This is order-independent at the precision of the attachments. It approximates layered transmission. A refracting glass medium continues to use explicit optical interfaces.

Indirect lighting performs two diffuse iterations over visible surfaces. Enable `cinema {gi:1.0,rayMaterials:true}` for two diffuse segments through offscreen rigid surfaces. With reflection enabled the same option reconstructs fragment arguments at secondary intersections. See [native material support and limits](RAY-INSTANCES.md). By default, reflections use the depth buffer and a roughness-dependent filter. Missing screen data can fall back to a separate triangle hierarchy. Author these objects through `place` and `draw` in WL. Only programs without a WL-owned ray table can populate `wl.world.cinema.geometry(list)` from the host. Each entry supplies flat xyz positions, triangle indices, optional translation and linear RGB radiance. The runtime builds a stackless bounding volume hierarchy and uses nearest triangle intersection for reflection and shadow rays. The default capacity is 8,192 triangles. `rayTriangles` permits 0–131,072. These proxies use the supplied radiance, without reconstructing arbitrary off-camera procedural shading.

```js
const c = wl.world.cinema
c.geometry([{positions:[-2,0,8, 2,0,8, 0,2,8], indices:[0,1,2], radiance:[2,.4,.1]}])
c.lights([{position:[1,2,0], radius:6, color:[3,1,.3]}])
c.set({focus:4.8, aperture:4, shutter:.35, exposure:-.4})
```

Use `cinema {lights:"lamps",lightCount:"used"}` to bind a WL array of up to 4,096 additional diffuse point lights and its active count. Each light uses two consecutive `vec4` values for position and radius, then RGB and padding. See [the moving lattice](../acceptance/07/light-field.wl) and [dense light validation](DENSE-LIGHTS.md). The host `c.lights` method applies to scenes without a WL light table. A 32×32 pixel tile has eight depth slices. Each cluster stores its first 48 indices inline and recovers more entries through intersecting axis masks. `stats.peakCandidates` includes overflow. Large overlapping lights can still require thousands of shading evaluations per pixel.

Screen-space contact shadows cover visible geometry, with triangle fallbacks for registered meshes. Height extinction, molecular and aerosol phase terms end at visible surface depth. Use the stock local volume controls for bounded fog and light shafts. Pixel footprint helpers are documented in [SHADERS](SHADERS.md).

### Fixed quality in a world

Use `universe {adaptive:false}` in WL to disable adaptive budget changes explicitly. A program using `cinema` already has a world budget, which only adapts when enabled. The switch does not specify viewport dimensions. For comparisons record the physical canvas size and check the render scale. See `node wl.mjs catalog adaptive`.

### Mirror paths in WorldLang

```wl
cinema {reflection:1.0,rayMaterials:true,rayTriangles:128,
        reflectionBounces:3,reflectionLayers:4}
```

Set mirror path limits in the main module with unitless integer literals. They specialize the compiled shader and cannot be changed through runtime controls. The initial `reflection` strength may be zero. A positive strength is needed to see reflected geometry.

| Option | Values | When omitted | What counts |
|---|---|---|---|
| `reflectionBounces` | 1–8 | 1 | Reflection segments starting at the visible surface |
| `reflectionLayers` | 1–16 | Disabled | Combined `blend` and enabled `medium` hits along each segment, with the count reset at each reflection |
| `rayOriginSolids` | 1–32 | Start in air | Maximum candidate placements along the initial mirror probe. Requires `rayMediumDepth`. |
| `rayOverlap` | boolean | false | Use the most recently entered live solid for overlapping volumes. Requires `rayMediumDepth` from 2 to 8. |
| `rayMediumDepth` | 1–8 | Sheet model | Maximum number of closed media containing a reflected ray at the same time |
| `rayScatterSteps` | 1–32 | Extinction only | Midpoints per interval inside a closed medium. Requires `rayMediumDepth`. |
| `reflectionBranches` | 1–128 | Only the main path can split | Total extra glass reflections per path sample |
| `rayRoughSamples` | 2–64 | Single direction | Path samples per eligible pixel for rough reflection and refraction |

With `rayMedia:true`, finite glass and holes in [deep water](DEEP.zh-CN.md) use the layer budget. The option defaults to false and requires an explicit positive layer count.

More than one segment, or any explicit layer limit, requires `rayMaterials:true` and positive `rayTriangles` capacity. Omitting `rayTriangles` uses 8,192. The limit applies to the total number of registered triangles across all instances. A hit reuses the same geometry. The compiler reports `E0260` at an invalid count or configuration value. Use `2` for a two-segment reflection. Floating-point values like `2.0`, physical quantities like `2s` and computed expressions are invalid here.

In the [three-segment example](../acceptance/07/mirror-chain.wl), the camera sees the front mirror, the first reflected ray hits the first folding mirror, the second reaches the next mirror and the third reaches the light source. The camera-to-front-mirror segment does not consume the budget. The optional path queries registered geometry first. A miss on the first query allows the existing screen-space trace. A later miss or an exhausted budget retains the local radiance of the last opaque surface for any unfilled weight. A surface with explicit `radiance` terminates the reflected path.

The [layer example](../acceptance/07/mirror-layers.wl) uses a separate budget for transparent hits. With `reflectionLayers:2`, a segment can pass through two sheets and then reach an opaque backing. A third sheet stops the segment. Remaining weight uses the last opaque surface's local radiance. Coincident faces at the same hit distance count once. Each distinct accepted sheet consumes one hit even when its opacity is zero.

- `material Film blend` is visible from the front. Add `two_sided` for both faces. A closed two-sided shell can use two hits.
- Layers use front-to-back straight alpha. Each layer contributes its lit color times `Surface.opacity` times the remaining weight. It passes the unabsorbed fraction straight through. Transparent sheets do not launch extra reflected or refracted branches. On a secondary sun, local light or light array shadow ray, each accepted sheet multiplies the incoming light by one minus its opacity. Light arrays also apply the contact strength. Sheets beyond the same per-ray limit are skipped but opaque blockers still stop light. The diffuse bounce query ignores the sheets. Primary raster shadow maps remain opaque-only.
- Explicit `radiance vec3(...)` on a placement overrides its material for these rays and behaves as an opaque hit. Without a layer budget, automatic secondary `blend` shading is rejected. Finite refracting interfaces also require `rayMedia:true`.
- Without secondary media, at most `reflectionBounces × (reflectionLayers + 1)` path intersections are queried per sample, counting the opaque backing and treating omitted layers as zero. Shading, texture filtering and light visibility have additional costs.

Use `node wl.mjs catalog reflectionBounces` and `node wl.mjs catalog reflectionLayers` for the syntax. [Compiler tests](../tests/reflection-options.test.mjs) check types, limits and preserved release metadata.

### Rough reflections and frosted glass

```wl
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,rayRoughSamples:8}
material Satin {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.9),metal:1.0,rough:0.28}}
}
```

`rayRoughSamples` accepts a unitless integer literal from 2 to 64. Enable `rayMaterials:true` and set either `reflectionBounces` to 2–8 or `reflectionLayers` to 1–16. A scene containing only opaque mirrors can use the first form above. The second form also works with a single reflection segment.

`Surface.rough` controls the spread of local reflections at the visible surface and at later opaque mirrors. For [frosted glass seen in a mirror](../acceptance/07/mirror-frost.wl), add `rayMedia:true` and a layer budget. Set `Medium.rough` on the glass to spread its secondary reflected and refracted rays. Use `rough:0.0` to retain the smooth direction at a particular hit. The same option supports a sheet and a closed solid with `rayMediumDepth`. Direct visibility toward a light still follows the straight connection.

The sample count controls the number of paths. The material controls their angular spread. Each sample starts with independent segment, layer, medium depth and branch budgets. For a conservative per-pixel bound, multiply the per-sample traversal bounds below by `rayRoughSamples`. Omitting the option retains the original single direction for local geometry. See `node wl.mjs catalog rayRoughSamples` and the [compiler tests](../tests/rough-samples.test.mjs).

## 08 · Lens and history

The auxiliary pass reconstructs the previous position from the previous camera and rigid instance transform. Preserve draw slot order across adjacent frames. Skinning, changing topology and a rapidly recycled slot cannot recover exact per-vertex history from rigid transforms. The final pipeline uses motion vectors, depth rejection and neighborhood bounds, jittered history, a signed defocus circle and multiple aperture samples, highlights and a flare term. Exposure is in stops. Color stays linear HDR before the existing output curve. Use [extended output](OUTPUT.md) to request a floating-point canvas with additional headroom.

Use `c.set({...})` for numeric controls, `c.reset()` after a camera cut or a discontinuous edit. OIT, triangle capacity and mirror path limits are fixed at compile time. World restore reloads settings, lights and mesh data. Compatible checkpoints can restore temporal history at matching dimensions. See [history conditions](TEMPORAL-REPLAY.md). High-motion and translucent scenes should be checked at the final output size. `stats` counts history frames, passes and memory. Standard render-target estimates count auxiliary textures once.

### Secondary media

```wl
cinema {reflection:1.0,rayMaterials:true,reflectionLayers:2,rayMedia:true,reflectionBounces:2}
material Pane medium {
  surface(f){
    return Medium{normal:f.normal,ior:1.5,rough:0.0,thickness:0.95,
                  absorption:vec3(0.52,0.18,0.035)}
  }
}
```

Use the same material on geometry behind the eye. [An independent program](../acceptance/07/mirror-medium.wl) and [an interactive fluted lens](../examples/solstice/main.wl) show both paths. Explicit placement radiance replaces the material and blocks transmission. A finite interface and a straight blend sheet each consume one layer on that segment. Omit `rayMedia` to keep the default path.

The default sheet model starts in air. It applies Snell refraction and unpolarized Fresnel power at entry, followed by channel-wise extinction along the actual interior distance. Positive thickness sets a parallel exit. The path tests the interior for hits first, then resumes the incident direction at the displaced exit without a second Fresnel loss. Zero thickness continues to the next surface. A straight visibility ray from a secondary hit to a light uses RGB attenuation clipped to the source. Open sheets keep straight solar visibility. Filtering uses angular and positional offsets with a locally constant interface normal.

With one segment, only the transmitted fraction contributes at the glass. With a remaining segment, the main path can also trace a reflected child, weighted by Fresnel and reflection strength. Each child gets a fresh layer counter and the remaining segment budget. With the branch count omitted, this child cannot split again. It can transmit through glass or bounce off a mirror. Its background defaults to black. For B segments and L layers a path takes at most B × (2L + 1) intersection queries including possible exits. With no explicit branch limit the main path can launch up to (B − 1) × L children. Light visibility and texture work are additional.

For [finite glass with holes](PERFORATION.zh-CN.md), set `Medium.coverage`. An entry decides which of four samples stay inside a solid until its matching exit. For [optically deep water](../acceptance/07/mirror-deep.wl), use `material Water medium deep`. Covered samples terminate transmission even with zero extinction. Foam affects their shading. Enable `rayEnvironment:true` for a sky probe. W0307 identifies explicit settings that are inactive on the finite path, including dispersion, foam and, when `rayRoughSamples` is omitted, rough refraction. Sheets use `Medium.scattering` only for extinction. Closed media do the same unless you enable [single scattering](#single-scattering-in-a-mirror). The primary view retains its settings. See [measurements and limits](PRISM.zh-CN.md).

### Closed media in a mirror

Set `caustics:1.0` on a smooth `Medium` with `boundary:true` to solve a solar connection to a lit reflected surface. Use `medium two_sided`, `rough:0.0`, `reflectionLayers` of at least 2 and `rayMediumDepth` of at least 1. [Try this program](../acceptance/07/mirror-focus.wl). The value blends straight and refracted direct sunlight. The default is zero. Regular paths start and end in air. Local lights, volume scattering, partially covered glass and rough interfaces retain straight visibility.

The compiler differentiates supported smooth material expressions directly. Inspect `rayPlan.features.solarDifferentials` to check eligibility. Unsupported materials and nonsmooth crossings retain finite angular probes. No source edits are needed for this optimization.

For [multiple refracted paths](../acceptance/07/mirror-fold.wl), `cinema.raySunPaths` bounds connection attempts per direction at each lit reflected point, including the central attempt. The default is one. An explicit value must be an integer literal from 1 to 16 with `reflectionLayers` of at least 2 and `rayMediumDepth` of at least 1. `reflection:"scene"` infers medium and material access. The budget does not enable focusing by itself.

```wl
cinema {reflection:"scene",rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,raySunPaths:9}
```

For a collimated source and a differentiable pair of smooth interfaces with a spatially varying normal, a budget of at least 9 can enable `rayPlan.features.solarSearch = "guided"`. The solver derives search directions from the central ray. Each candidate must pass its own convergence and visibility checks. Fixed normals and unavailable or locally unchanged central maps retain angular coverage. See the [interactive lens](../acceptance/07/refraction/caustic.wl) and [physical reference and limits](FOLD-FLUX.zh-CN.md).

Set `source_angle:0.53deg` in the `sun` declaration for a [finite solar disk](../acceptance/07/mirror-disk.wl). The input is the full angular diameter in radians or degrees with the `deg` suffix. The default zero uses the directional solution. Positive values use 16 directions on a uniform radiance cap and keep axial irradiance fixed. Read `rayPlan.features.solarDiskSamples` for the compiled sample count when this path is reachable. With the budget above, a surface point may require 144 connection attempts. A local approximation treats light near a fold. [See measured errors](SOLAR-DISK.zh-CN.md) near sharp boundaries and partial occlusions.

For each direction, the central attempt blends straight and refracted sunlight once. Each additional, distinct converged connection uses its own direction, BRDF, visibility, attenuation and caustics weight. The budget counts attempts, including misses and repeated roots. Increasing it can change the search directions. An angular search with finite precision can miss roots, merge nearby ones or become ill-conditioned near a fold. It offers no completeness guarantee. See [physics checks and limits](SUNPATH.zh-CN.md).

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,reflectionBounces:2,rayMediumDepth:2}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,ior:1.5,rough:0.0,
                  absorption:vec3(0.12,0.04,0.01)}
  }
}
```

Use [the closed-volume example](../acceptance/07/mirror-volumes.wl) to trace glass behind the eye. Set `rayMediumDepth` to a unitless integer literal from 1 to 8. The option requires `rayMedia:true` with its usual material, layer and triangle settings. A single reflection segment is valid. `reflectionBranches` is optional. Omitting the depth keeps the original sheet model.

Apply `medium two_sided` with `boundary:true` to closed geometry with outward winding and normals. On secondary mirror paths the triangle winding, corrected for negative scales, distinguishes entry from exit. A smoothed normal steers the optics unless a ray would depart on the wrong side of the face. Each crossing refracts between the incident and destination indices. The actual distance between boundary hits determines extinction inside each medium. The geometry supplies the thickness. Ordinary sheets retain their existing `thickness` behavior. Visibility rays toward lights stay straight and accumulate extinction along the intervals they traverse.

To place a [mirror inside glass](../acceptance/07/mirror-origin.wl), set `rayOriginSolids` to a unitless integer literal from 1 to 32. It requires `rayMediumDepth`. Omit it to start in air. From the biased mirror point a probe goes straight through the eye, continuing behind opaque objects and the camera up to the secondary ray limit. Each intersected placement whose material can have a solid boundary counts once, including exterior and dynamically disabled candidates. The nearest crossing of each candidate determines containment. For a hit close to an edge a single small deterministic angular offset retries the probe. Keep the biased origin clear of the boundary and use consistent outward winding and boundary flags throughout a closed shell.

The probe samples index, extinction and any enabled scattering and phase terms at the view-side entry. Order the containing solids from far to near along the view, then apply the usual stack or overlap rule. All rough lanes share that seed. Candidate or depth overflow blocks the path. The probe consumes no `reflectionLayers` and leaves primary camera transparency unchanged. See [Gyre](../examples/gyre/main.wl) and [verification](ORIGIN.zh-CN.md).

Two nested shells need depth 2. A segment that enters both and exits both needs four `reflectionLayers` slots. A transparent blend sheet on the same segment adds one more. Two disjoint shells in sequence also take four slots but only need depth 1. Total internal reflection stays in the current medium and consumes one reflection segment without using a branch slot.

By default, use separated or properly nested solids. An exit that does not match the current medium stops that path. For [crossing solids](../acceptance/07/mirror-overlap.wl), enable `rayOverlap:true` and set `rayMediumDepth` to 2–8. The last solid entered that still contains the ray controls the refractive index, extinction and any enabled scattering and phase terms. Each placement has its own identity, including repeated draws with identical materials. A buried exit consumes a layer slot and removes that placement without changing direction, Fresnel power or texture derivatives. Each reflected branch retains its own incident medium history. Straight shadow connections use the same priority rule. This is a path-dependent convention, so reverse travel can give a different priority. There is no blending of two bulk media. Avoid coincident boundaries. Exceeding depth or exiting an unknown owner terminates the path. Query `node wl.mjs catalog rayMediumDepth` for the declaration and [CPU checks](../tests/medium-depth.test.mjs) for its compile-time constraints.

### Single scattering in a mirror

This mirror faces a box of mist behind the camera. A spotlight crosses the box. The two layer slots cover entry and exit on a single reflected segment.

```wl
use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,
        rayMediumDepth:1,rayScatterSteps:8}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Mist medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,ior:1.0,rough:0.0,
      absorption:vec3(0.04,0.05,0.07),scattering:vec3(0.3,0.32,0.35),phase:0.15}
  }
}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(4.0)) radiance vec3(0.0)
  place s.Block with Mist at transform(vec3(0.0,0.0,5.0),NO_ROTATION,vec3(5.0,3.5,1.25))
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.54}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  light{at:vec3(-2.45,1.29,5.3),color:vec3(96.0,26.0,3.0),radius:7.0,
        axis:vec3(1.0,-0.55,-0.12),cone:9deg}
}
```

Set `rayScatterSteps` to a unitless integer literal from 1 to 32. Omit it to disable in-scattering. The compiler requires `rayMediumDepth` and its dependencies. Use a closed boundary and leave placement `radiance` off the mist. The renderer reads RGB absorption, scattering and phase at entry and treats the interior as homogeneous. Both coefficients contribute to extinction. Only scattering redirects direct light toward the viewer. Phase is clamped to [−0.95, 0.95]. Zero is isotropic, positive favors forward scattering and negative favors backscattering.

For each finite interior interval, the sun and the `cinema.lights` point-light table share evenly spaced midpoints. Each individual `light` gets its own set within its radius, narrowed to the spot cone when the intersection is stable. Each cell integrates view attenuation and samples lighting at its midpoint. Straight connections to lights account for blockers, RGB extinction and interface transmission. Environment probes, multiple scattering and refracted caustics are excluded. Changing `rayScatterSteps` leaves the primary view and its `cinema.scatter` setting unchanged.

More steps add visibility work per light, interval and path sample. Compare 8, 16 and 32 on narrow beams or sharp shadows. In [Light Shafts](../acceptance/07/mirror-scatter.wl), press Space to replace scattering with absorption at fixed extinction, then restore scattering and press B to block the beam. See the [verification report](SCATTER.zh-CN.md).

### Repeated splits and secondary environment lighting

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayEnvironment:true,
        reflectionBounces:3,reflectionLayers:1,reflectionBranches:2}
```

In this configuration two successive glass reflections can resolve three independent targets. `reflectionBranches` is a literal integer from 1 to 128. It requires `rayMedia:true` and at least two segments. It limits the total number of extra reflected glass paths within each sample. Trace the nearest positive reflection first, then resume its transmission. Zero-power children cost no branch. A mirror turn consumes a segment, a transparent hit consumes a layer, and neither resets the branch budget. After exhaustion the transmitted power remains weighted by Fresnel. The stack holds at most min(K, B − 1) pending transmissions for K branches and B segments. A conservative traversal bound is (K + 1) × B × (2L + 1) queries per sample before shading and visibility. See the [three targets](../acceptance/07/mirror-branches.wl) and [integrated scene](../examples/syzygy/main.wl).

`rayEnvironment:true` uses the existing environment probe, integrated GGX table and optional irradiance and transfer volumes for secondary surfaces. It requires material rays but does not require glass. Glass paths that miss sample the lighting sky in their outgoing direction. In an unbounded medium, channels with positive extinction have zero transmittance at infinity. A layer cutoff is distinct from a miss. This option needs two additional image bindings plus one per baked volume. The compiler reports W0305 if more than 16 simultaneous image slots are required. See the [direct and unfolded views](../acceptance/07/mirror-environment.wl). The sky filter is independent of `rayRoughSamples`. With the sample count omitted, local geometry retains a single specular direction.

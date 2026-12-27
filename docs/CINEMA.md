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

Set either limit independently in the main module. Both use unitless integer literals. They specialize the compiled shader and cannot be changed through runtime controls. The initial `reflection` strength may be zero. A positive strength is needed to see reflected geometry.

| Option | Values | When omitted | What counts |
|---|---|---|---|
| `reflectionBounces` | 1–8 | 1 | Reflection segments starting at the visible surface |
| `reflectionLayers` | 1–16 | Disabled | Thin `blend` hits along each segment, with the count reset at each reflection |

More than one segment, or any explicit layer limit, requires `rayMaterials:true` and positive `rayTriangles` capacity. Omitting `rayTriangles` uses 8,192. The limit applies to the total number of registered triangles across all instances. A hit reuses the same geometry. The compiler reports `E0260` at an invalid count or configuration value. Use `2` for a two-segment reflection. Floating-point values like `2.0`, physical quantities like `2s` and computed expressions are invalid here.

In the [three-segment example](../acceptance/07/mirror-chain.wl), the camera sees the front mirror, the first reflected ray hits the first folding mirror, the second reaches the next mirror and the third reaches the light source. The camera-to-front-mirror segment does not consume the budget. The optional path queries registered geometry first. A miss on the first query allows the existing screen-space trace. A later miss or an exhausted budget retains the local radiance of the last opaque surface for any unfilled weight. A surface with explicit `radiance` terminates the reflected path.

The [layer example](../acceptance/07/mirror-layers.wl) uses a separate budget for transparent hits. With `reflectionLayers:2`, a segment can pass through two sheets and then reach an opaque backing. A third sheet stops the segment. Remaining weight uses the last opaque surface's local radiance. Coincident faces at the same hit distance count once. Each distinct accepted sheet consumes one hit even when its opacity is zero.

- `material Film blend` is visible from the front. Add `two_sided` for both faces. A closed two-sided shell can use two hits.
- Layers use front-to-back straight alpha. Each layer contributes its lit color times `Surface.opacity` times the remaining weight. It passes the unabsorbed fraction straight through. Transparent sheets do not launch extra reflected or refracted branches. On a secondary sun, local light or light array shadow ray, each accepted sheet multiplies the incoming light by one minus its opacity. Light arrays also apply the contact strength. Sheets beyond the same per-ray limit are skipped but opaque blockers still stop light. The diffuse bounce query ignores the sheets. Primary raster shadow maps remain opaque-only.
- Explicit `radiance vec3(...)` on a placement overrides its material for these rays and behaves as an opaque hit. Without a layer budget, automatic secondary `blend` shading is rejected. Refracting `medium` materials still need their separate rendering path.
- At most `reflectionBounces × (reflectionLayers + 1)` path intersections are queried per eligible pixel, counting the opaque backing and treating omitted layers as zero. Shading, texture filtering and light visibility have additional costs.

Use `node wl.mjs catalog reflectionBounces` and `node wl.mjs catalog reflectionLayers` for the syntax. [Compiler tests](../tests/reflection-options.test.mjs) check types, limits and preserved release metadata.

## 08 · Lens and history

The auxiliary pass reconstructs the previous position from the previous camera and rigid instance transform. Preserve draw slot order across adjacent frames. Skinning, changing topology and a rapidly recycled slot cannot recover exact per-vertex history from rigid transforms. The final pipeline uses motion vectors, depth rejection and neighborhood bounds, jittered history, a signed defocus circle and multiple aperture samples, highlights and a flare term. Exposure is in stops. Color stays linear HDR before the existing output curve. Use [extended output](OUTPUT.md) to request a floating-point canvas with additional headroom.

Use `c.set({...})` for numeric controls, `c.reset()` after a camera cut or a discontinuous edit. OIT, triangle capacity and the two mirror path limits are fixed at compile time. World restore reloads settings, lights and mesh data. Compatible checkpoints can restore temporal history at matching dimensions. See [history conditions](TEMPORAL-REPLAY.md). High-motion and translucent scenes should be checked at the final output size. `stats` counts history frames, passes and memory. Standard render-target estimates count auxiliary textures once.

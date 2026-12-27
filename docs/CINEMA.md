# HDR materials, illumination and motion

[Color management and extended output](OUTPUT.md) · [Secondary geometry from draw and place](RAY-INSTANCES.md) · [History and restore](TEMPORAL-REPLAY.md)

```wl
cinema {gi:0.4,reflection:0.6,contact:0.7,oit:true,scatter:0.000003,
  taa:0.74,shutter:0.4,focus:5.0,aperture:3.5,flare:0.08,exposure:-0.3}
```

The declaration opts into extra geometry and full-screen WebGPU passes. A program omitting it retains the stock renderer. See [the complete sample](../examples/cinema/main.wl), [controls](../src/universe.mjs) and [Chrome pixel tests](../tests/cinema.browser.test.mjs). The browser API below is part of release builds.

## 07 · Materials and lighting

[std/layers](../lib/layers.wl) blends two physical finishes, combines coat and liquid films and derives absorption from transmission at a given thickness. A medium uses the existing scene refraction path. Weighted transparency affects blend materials and non-additive point clouds. It accumulates weighted radiance and optical thickness separately. This is order-independent at the precision of the attachments. It approximates layered transmission. A refracting glass medium continues to use explicit optical interfaces.

Indirect lighting performs two diffuse iterations over visible surfaces. Enable `cinema {gi:1.0,rayMaterials:true}` for two diffuse segments through offscreen rigid surfaces. With reflection enabled the same option reconstructs fragment arguments at secondary intersections. See [native material support and limits](RAY-INSTANCES.md). Reflections use the depth buffer and a roughness-dependent filter. Missing screen data can fall back to a separate triangle hierarchy. Author these objects through `place` and `draw` in WL. Only programs without a WL-owned ray table can populate `wl.world.cinema.geometry(list)` from the host. Each entry supplies flat xyz positions, triangle indices, optional translation and linear RGB radiance. The runtime builds a stackless bounding volume hierarchy and uses nearest triangle intersection for reflection and shadow rays. The default capacity is 8,192 triangles. `rayTriangles` permits 0–131,072. These proxies use the supplied radiance, without reconstructing arbitrary off-camera procedural shading.

```js
const c = wl.world.cinema
c.geometry([{positions:[-2,0,8, 2,0,8, 0,2,8], indices:[0,1,2], radiance:[2,.4,.1]}])
c.lights([{position:[1,2,0], radius:6, color:[3,1,.3]}])
c.set({focus:4.8, aperture:4, shutter:.35, exposure:-.4})
```

Use `cinema {lights:"lamps",lightCount:"used"}` to bind a WL array of up to 4,096 additional diffuse point lights and its active count. Each light uses two consecutive `vec4` values for position and radius, then RGB and padding. See [the moving lattice](../acceptance/07/light-field.wl) and [dense light validation](DENSE-LIGHTS.md). The host `c.lights` method applies to scenes without a WL light table. A 32×32 pixel tile has eight depth slices. Each cluster stores its first 48 indices inline and recovers more entries through intersecting axis masks. `stats.peakCandidates` includes overflow. Large overlapping lights can still require thousands of shading evaluations per pixel.

Screen-space contact shadows cover visible geometry, with triangle fallbacks for registered meshes. Height extinction, molecular and aerosol phase terms end at visible surface depth. Use the stock local volume controls for bounded fog and light shafts. Pixel footprint helpers are documented in [SHADERS](SHADERS.md).

## 08 · Lens and history

The auxiliary pass reconstructs the previous position from the previous camera and rigid instance transform. Preserve draw slot order across adjacent frames. Skinning, changing topology and a rapidly recycled slot cannot recover exact per-vertex history from rigid transforms. The final pipeline uses motion vectors, depth rejection and neighborhood bounds, jittered history, a signed defocus circle and multiple aperture samples, highlights and a flare term. Exposure is in stops. Color stays linear HDR before the existing output curve. Use [extended output](OUTPUT.md) to request a floating-point canvas with additional headroom.

Use `c.set({...})` for numeric controls, `c.reset()` after a camera cut or a discontinuous edit. OIT and the ray capacity are fixed at compile time. World restore reloads settings, lights and mesh data. Compatible checkpoints can restore temporal history at matching dimensions. See [history conditions](TEMPORAL-REPLAY.md). High-motion and translucent scenes should be checked at the final output size. `stats` counts history frames, passes and memory. Standard render-target estimates count auxiliary textures once.

# WorldLang shader reference and reuse notes

Long-term source of examples: [Shadertoy](https://www.shadertoy.com/). Discover by algorithm and by [MIT-filtered popularity](https://www.shadertoy.com/results?query=&sort=popular&view=2&license=10). Track algorithms with tests and a reproducible WorldLang example. Keep external links here rather than loading anything at application runtime.

| Study | Look for | Local implementation / verification |
|---|---|---|
| [Filtering procedurals](https://www.shadertoy.com/view/MdjGR1) | Filter the procedural detail on the projected footprint | [std/shading](../lib/shading.wl), [the Flux floor](../examples/flux/main.wl) and [coverage regression](../tests/universe.test.mjs) |
| [Grid City](https://www.shadertoy.com/view/lXcyDl), [author's notes](https://noahgunther.com/web/gridcity/index.html) | Bind a moving local cache to stable world coordinates | [World and Tiles](SPATIAL.md), view-dependent loading |
| [Morning city](https://www.shadertoy.com/view/XsBSRG) | Derive detail from building and cell IDs | windows takes a seed independent of screen position |
| [Paint streams](https://www.shadertoy.com/view/WtfyDj), [reintegration](https://michaelmoroz.github.io/Reintegration-Tracking/) | Aggregate density and momentum on a grid, preserve individual identity separately | [storage feedback](UNIVERSE.md) and cloud fields. A full reintegration fluid solver remains an independent research topic |
| [Indexed particles](https://www.shadertoy.com/view/tstSz7), [author](https://danilw.github.io/blog/Particle_interaction_on_GPU_shaders_particle_physics/) | Indexed movement; a frame number cannot uniquely identify all simultaneous births | [cloud tests](../tests/cloud.browser.test.mjs) exercise slot reuse and generation |
| [Atmosphere](https://github.com/Dimev/atmosphere-shader), [Himalayas](https://www.shadertoy.com/view/MdGfzh) | Integrate to surface depth, split temporal buffers by motion | [cinema](CINEMA.md), exponential density and reprojection |
| [Simple Path Tracer](https://www.shadertoy.com/view/4tl3z4), [Heartfelt](https://www.shadertoy.com/view/ltffzl) | Shutter, focus and refraction references | Motion, aperture and glass tests. Rain drops on a windshield are a separate possible application |
| [Multiscale MIP Fluid](https://www.shadertoy.com/view/tsKXR3) | Separate advection, vorticity and projection | [compute stages](UNIVERSE.md), curl noise in std/shading. No claim of reproducing the original fluid solver |

## Using the library

```wl
use shade from "std/shading"
material Facade {
  surface(q){
    let footprint=shade.project(q,vec3(12.0,0.0,0.0),vec3(0.0,13.0,0.0))
    let uv=q.world.xy*vec2(12.0,13.0)
    let cells=shade.windows(uv,footprint,41,vec2(0.72,0.82),0.35,3)
    return Surface{normal:q.normal,albedo:vec3(0.03),glow:vec3(0.6,0.8,1.0)*cells.x}
  }
}
```

The two basis vectors above are rows of a linear map into cell coordinates. For another wall, use its own tangent directions. `stripe` integrates a periodic pulse analytically including negative coordinates. `grid` combines filtered axes. `windows` integrates light and coverage separately, falling back to average energy when cells are unresolved on both axes. `detail` fades unresolved noise octaves. `boxDistance`, `capsuleDistance`, `joinDistance` and `curl` are pure helpers. These are original implementations built on this project's math and noise primitives.

## Intake rule for future changes

Record the author, permalink, specific revision if available, all passes and dependencies, and the license text when actually importing code. The [site terms](https://www.shadertoy.com/terms) specify a noncommercial default unless the author chooses otherwise. Check original sources even if the listing has a permissive filter. [MIT](https://opensource.org/license/mit) copies and substantial portions must retain the copyright and permission notice. Do not include noncommercial or unlicensed code in commercial builds. Recheck textures, noise data and external includes separately. This revision includes no downloaded Shadertoy shaders or footage.

For a new algorithm, compare a fixed-angle and a moving-camera case, log the input resolution and GPU cost, test invalidation on seek, and include a small fixture with a numerical or pixel-level assertion. Report the sampling reference and limitations.

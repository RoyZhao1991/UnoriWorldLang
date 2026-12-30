# UnoriWorldLang

## WorldLang v0.12.0-alpha.2 · Developer preview

[Download the SDK](https://github.com/RoyZhao1991/UnoriWorldLang/releases/download/v0.12.0-alpha.2/WorldLang-0.12.0-alpha.2-SDK.zip) · [Offline demos](https://github.com/RoyZhao1991/UnoriWorldLang/releases/download/v0.12.0-alpha.2/WorldLang-0.12.0-alpha.2.zip) · [Release notes](releases/README.md) · [Checksums](https://github.com/RoyZhao1991/UnoriWorldLang/releases/tag/v0.12.0-alpha.2)

Extract the SDK and run `node wl.mjs web examples/equation-orbit/main.wl --verify --release -o orbit.html` with Node.js 22+. To try six interactive demos without Node.js, extract the offline kit and open `index.html` in Chrome or Edge with hardware WebGPU. This preview tracks engine `a7e98f4`. Cross-device validation, multi-path caustics and consistent 4K frame times remain open.

[百万三角形拾取实测](docs/PICK-ENGINES.zh-CN.md) · [独立 WL 程序](acceptance/09/09.01.wl) · [计数诊断与修复](docs/COUNT-REPAIR.zh-CN.md)

[Grazing-angle candidate](docs/GRAZING.zh-CN.md) · [场景反射简写](examples/breakwater-intent/main.wl) · [参数推导](docs/CINEMA-INTENT.zh-CN.md) · [光路选择](docs/RAY-PLAN.zh-CN.md) · [光学公式复用](docs/SHARED-OPTICS.zh-CN.md) · [架构与同画质复核](docs/ARCHITECTURE.zh-CN.md)

[《岬灯》源码](examples/breakwater/main.wl) · [《潮线》源码](acceptance/07/mirror-deep.wl) · [镜中深水、程序诊断与实测](docs/DEEP.zh-CN.md)

[《蝶影》源码](examples/lattice/main.wl) · [《镜中光阑》源码](acceptance/07/mirror-perforated.wl) · [介质覆盖与折射接缝](docs/PERFORATION.zh-CN.md) · [《昼针》源码](acceptance/07/mirror-cache.wl) · [首交点缓存与使用代价](docs/HIT-CACHE.zh-CN.md)

[《潮汐》源码](examples/orbits/main.wl) · [镜中点云验收](acceptance/07/mirror-cloud.wl) · [GPU 点云反射与逐阶段实测](docs/CLOUD-RAYS.zh-CN.md) · [镜中粒子分组灯表](docs/MOTE-PATH.zh-CN.md) · [稀疏点云与空区剔除](docs/CLOUD-GAPS.zh-CN.md)

[《山海》源码](acceptance/07/mirror-label.wl) · [镜中题签及字形复用](docs/LABEL.zh-CN.md)

[《鳞光》源码](examples/motes/main.wl) · [镜中粒子与百周期实测](docs/PARTICLE.zh-CN.md) · [动态实例三引擎对照](docs/DYNAMIC-TINT.zh-CN.md)

[镜中裁切源码](acceptance/07/mirror-masks.wl) · [四样本覆盖与单次遍历实测](docs/MASKS.zh-CN.md)

[《绯织》源码](examples/silkfall/main.wl) · [镜中光谱](acceptance/07/mirror-storage.wl) · [镜中游标](acceptance/07/mirror-storage-motion.wl) · [GPU 直读与性能实测](docs/STORAGE.zh-CN.md) · [几何数据与绘制命令实验](docs/DIRECT-DELIVERY.zh-CN.md)

[《潮镜》源码](examples/tideglass/main.wl) · [镜中网格](acceptance/07/mirror-field.wl) · [动态网格与光束实测](docs/BEAM.zh-CN.md) · [动态四色六组优化](docs/CHROMA-PROBES.zh-CN.md)

[《灯阙》源码](examples/lantern/main.wl) · [镜中光束实验](acceptance/07/mirror-scatter.wl) · [体积散射与光束加速](docs/SCATTER.zh-CN.md) · [GPU 计时与慢帧](docs/TIMERS.zh-CN.md)

[《环流》源码](examples/gyre/main.wl) · [镜内介质实验](acceptance/07/mirror-origin.wl) · [起点介质、光路加速与逐帧诊断](docs/ORIGIN.zh-CN.md)

[交叠玻璃程序](acceptance/07/mirror-overlap.wl) · [镜中介质与编译器光照优化实测](docs/OVERLAP.zh-CN.md)

[《雾帘》源码](examples/veil/main.wl) · [磨砂光路实验](acceptance/07/mirror-frost.wl) · [粗糙反射和折射实测](docs/FROST.zh-CN.md)

[《凝光》源码](examples/lucid/main.wl) · [嵌套玻璃](acceptance/07/mirror-volumes.wl) · [临界角实验](acceptance/07/mirror-prism.wl) · [嵌套介质与全反射实测](docs/VOLUMES.zh-CN.md)

[《星仪》源码](examples/syzygy/main.wl) · [多次分光和环境光](docs/RAY-INSTANCES.md#多次分光与环境光) · [光学、性能与稳定性实测](docs/BRANCHES.zh-CN.md) · [70 项复核](docs/PROGRESS70.zh-CN.md)

[《日晷》源码](examples/solstice/main.wl) · [镜中玻璃](docs/RAY-INSTANCES.md#镜中介质) · [光学复核与延迟光照实测](docs/PRISM.zh-CN.md)

[《折光仪》源码](examples/periscope/main.wl) · [多段镜面与薄层](docs/RAY-INSTANCES.md#多段镜面与薄片) · [画面与性能实测](docs/MIRROR-RESULTS.zh-CN.md)

[《回环》运行与操作](examples/filament/README.md) · [完整 .wl 源码](examples/filament/main.wl) · [次级光线材质](docs/RAY-INSTANCES.md) · [动态骨骼反射](docs/RAY-SKIN.md) · [快照验证](docs/BUDGET-VALIDATION.md)

[原始 70 项复核](docs/PROGRESS70.zh-CN.md) · [同画质性能数据](docs/PERFORMANCE.zh-CN.md) · [AI 首稿试用](docs/AI-TRIALS.zh-CN.md) · [几何采样](docs/SAMPLING.md) · [计算与回放](docs/EXECUTION.md) · [综合示例](examples/continuum/main.wl) · [粒子性能对照](docs/CONTINUUM.zh-CN.md)

[网格驻留与预算](docs/RESIDENT.md) · [等值面](docs/ISOSURFACE.md) · [导入网格重构](docs/MESHFIELD.md) · [GPU 遥测](docs/TELEMETRY.md) · [网格拾取](docs/MESH-PICK.md) · [多层命中](docs/MESH-LAYERS.md) · [离屏几何](docs/RAY-INSTANCES.md) · [密集灯光](docs/DENSE-LIGHTS.md) · [HDR 输出](docs/OUTPUT.md) · [回放](docs/TEMPORAL-REPLAY.md)

[GPU compute and clouds](docs/UNIVERSE.md) · [Space and camera](docs/SPATIAL.md) · [Optics](docs/CINEMA.md) · [Shader studies](docs/SHADERS.md) · [70 capabilities and measurements](docs/WORLD70.zh-CN.md)

[Beijing Data Group demo](examples/beijing/index.html) · [Interactive presentations](docs/story/API.md) · [Delivery and test results](docs/story/ACCEPTANCE.md) · [Host protocol](docs/story/HOST.md)

[简体中文](README.zh-CN.md) · [Language reference](docs/LANGUAGE.md) · [Verification scope](docs/IR.md) · [Measurements](REPORT.md) · [Apache-2.0](LICENSE)

**A programming language for building interactive 3D worlds with AI.** Write the scene, materials, motion and controls in `.wl`. The compiler turns them into a single interactive HTML file using WebAssembly and WebGPU. Open it offline without a model, account, server or Unori installation.

[Download Binary Stars](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/binary/index.html) · [Read the program](examples/binary/main.wl) · [See how the compiler works](docs/LANGUAGE.md#compiler-pipeline)

Save the demo as an HTML file and open it in a browser. Drag the mass slider to see both stars change their orbits. This vector example runs without WebGPU. The 3D worlds below require WebGPU.

### Interactive material and motion preview

[Open Mira](examples/motion/index.html) · [Authoring kit](toolkits/gnm/README.md) · [Rig format](docs/LANGUAGE.md#skinned-geometry-and-sparse-shape-targets)

Save the single HTML file and open it offline in a WebGPU browser. Rotate the camera, switch actions and compare fabric with molded plastic in identical lighting. The optional body adapter uses a separately licensed [Google model](toolkits/gnm/NOTICE). The underlying pose, skin and shape controls also animate mechanical assemblies.

![Clothed animated character in the interactive material study](evidence/mira.png)

### Close-ups and moving cameras · 0.11

[Download Nightport](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [Download Signal House](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/tides/index.html) · [Before and after](docs/motion.html) · [Report in Chinese](docs/MOTION.md) · [Data](evidence/motion-11.json)

Move up to the lettering in the shop window or walk along the street. Both programs use their original 0.10 scene source. The compiler estimates which details matter at each distance and which parts of a surface can change. The runtime adjusts vector density, reuses glyphs and transitions between local mesh resolutions.

At 1080p on an M4, Nightport's mean frame-to-frame change in rendering error fell by 46% across 720 frame pairs. The live walk used 27% less CPU time per frame at about 60 fps. GPU time on that walk rose by 1.8%. In the Signal House close-up, mean pixel error fell by 55% against a supersampled reference and median GPU time dropped 14%. Open `docs/motion.html` from a local checkout to drag a divider across the same camera views.

### 2D animation on 3D objects · 0.10

[Download Signal House](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/tides/index.html) · [Transparent gauge](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/gauge/index.html) · [Source](examples/tides/main.wl) · [Measurements](docs/TARGETS.md)

![2D animation on 3D objects · 0.10](evidence/tides-10.png)

Two screens share an animated seascape behind glass. The instrument above the smaller screen has its own clock. Drag to orbit, scroll to zoom, press Space to pause, G to toggle the glass, H to hide controls and R to reset. The same dial runs as a transparent standalone widget. Both demos work offline with WebGPU.

On an M4, a moving card at 1024 × 1024 took 0.089 ms of median GPU time in the direct path versus 0.558 ms in the full scene path. Including uploads and the queue wait, median time was essentially flat. The full 3D storefront took 1.178 ms of median main GPU time at 1280 × 720.

### Regional geometry and gradual transitions · 0.9

[Six views](docs/regions.html) · [Tests, data and limits](docs/REGIONS.md) · [Offline and streamed builds](docs/WEB.md)

Large static opaque meshes can refine in separate regions. Vertices move toward their parent surface as the camera retreats. `wl web` still works offline. Use `--stream` for a server build that loads finer pages as needed.

Nightport on one M4 requested 1 of 44 fine pages at startup. The fixed-camera detail sweep reduced the largest change from 6,287 pixels to 314. Moving-camera residual P95 rose 4.8%. Median GPU time rose 2.1% and P95 fell 0.8%.

### On-demand geometry and moving lights · 0.8

[![Paint, glass and wheel highlights in Nightport](evidence/close-08.png)](docs/NEXT.md)

[Download Nightport](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [Six-view comparison](docs/next.html) · [Measurements and limits](docs/NEXT.md) · [Language reference](docs/LANGUAGE.md#resident-geometry-and-lighting--08)

The camera, shadows and reflections share on-demand mesh pages. Moving lights can bounce once off up to four fixed diffuse disks. Use `node wl.mjs catalog optic --json` for refraction, absorption and metal reflectance. Run `node wl.mjs inspect examples/nightport/main.wl` to see geometry and light-field costs.

At 1080p on an Apple M4 across 4,608 frames per build, GPU median fell 9.2% and P95 fell 6.2% from 0.7. A separate close-up test with 1,728 frames per build cut P95 by 13.4%. The storefront median rose 0.9%. Median offline navigation to first frame in Chrome fell from 524 to 482 ms. Initial indexed geometry allocation fell 55.6% at the cost of more cumulative uploads during camera changes.

### Lighting and materials · 0.7

[![Rain film, reflected lights and metalwork in Nightport](evidence/street-07.png)](docs/LIGHT.md)

[Download Nightport](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [Five views and measurement data](docs/LIGHT.md) · [Authoring guide](docs/AI-GUIDE.md)

The compiler bakes stationary emitters and blockers into a bounded 3D field. Moving objects pick up the colour of nearby windows. Clearcoat, brushed finishes, rain film and soft contact shading are available separately. Run `node wl.mjs catalog field --json` for signatures and an example.

On an Apple M4 at 1080p, 4,608 frames per version, median GPU time fell from 2.639 to 2.473 ms at the same main-view triangle count. P95 moved from 6.338 to 6.286 ms overall and rose 11.7% in the car close-up. The offline file grew by 158.6 KiB. Keeping the old scene and changing just the engine reduced median GPU time by 3.1%.

### Build by function · 0.6

[![Nightport bridge, market and port](evidence/bridge-06.png)](docs/STREET.md)

[Compare five views](docs/STREET.md) · [AI authoring guide in Chinese](docs/AI-GUIDE.md) · [Build a meter](examples/fixture/main.wl) · [Try Nightport offline](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html)

Start with `node wl.mjs catalog`. Query `node wl.mjs catalog joint --json` to load just the rigid-fit operators, their source signatures and a working example. Mount stock parts directly, design a custom frame with `std/parts` or match position, slope and curvature across two profiles. The same beam generator builds the shop canopies, footbridge and instrument handle.

### Build a world from parts · 0.5

[![A coupe beside an assembled row of lanterns and shop counters in Nightport](evidence/nightport-gt.png)](docs/ASSEMBLY.md)

Fit four copies of a wheel assembly to a chassis. Install the car on a street or take it apart on a turntable. Build the entire market by the same rules, from a lantern socket to a row of sixteen shops. Define local assemblies with `part` and attach them with `mount`. The compiler flattens fixed placements and emits WebAssembly for moving parts.

[Assembly guide and measurements](docs/ASSEMBLY.md) · [Download Sable GT](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/atelier/index.html) · [Download Vane 19](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/impeller/index.html)

Open either HTML file in a WebGPU browser. Press **E** to separate or rejoin the parts. Drag to orbit, scroll to zoom, press **Space** to toggle rotation. The car also supports **C** for paint finishes and **7 / 8 / 9** for optics, rear and wheel views.

[![Two stages of the turbine separated on the same shaft](evidence/impeller.png)](examples/impeller/main.wl)

### Nightport · Tidal Courier · 0.9

[![A luminous jellyfish above a rain-slicked neon street](evidence/bridge-09.png)](examples/nightport/main.wl)

[Download the offline game](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [Read the scene and controls](examples/nightport/main.wl) · [0.4 performance archive](docs/NIGHTPORT.md)

Reconnect three beacons in sequence. Use **WASD** to walk, drag to look, hold **Shift** to sprint and press **E** near a terminal. **H** hides the HUD, **G** shows the first terminal’s axes, **R** restarts. Use `npm run nightport` for local development.

The renderer handles text on geometry, light selection, depth and occlusion reuse. The scene combines spline sections, nested assemblies and parametric surfaces. Gameplay and art direction live in `.wl`.

### Listening to Rain · 0.3

[![A moonlit garden with a carved screen, curved roof and footbridge](evidence/courtyard.png)](examples/courtyard/main.wl)

[Download the offline 3D scene](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/courtyard/index.html) · [Compare images and timings](docs/RENDERING.md) · [Read the surface equations](examples/courtyard/main.wl)

Drag to move the camera. Press **G** for axes and a grid, **L** for lanterns, **M** for reflections, **Space** to pause, **H** for the caption and **R** to reset. Requires WebGPU. Run `npm run rain` to preview the source.

A `patch` defines a surface with two parameters. The GPU generates only the grids requested by the views and reuses them. On one M4 at 1080p, median GPU time was **5.55 ms** versus 8.11 ms for maximum detail and 5.81 ms for a fixed level chosen per shape. The simpler original scene used 5.38 ms. These figures exclude startup and presentation.

| [First Light at the Orrery](examples/orrery/main.wl) · 50-second film | [Skerry](examples/skerry/main.wl) · playable game |
| --- | --- |
| ![A mechanical solar system glows in a circle of standing stones](evidence/film-3.jpg) | ![A blue and gold ball on a grassy island](evidence/game-1.jpg) |

## Why a language?

**The compiler can catch a mistake that changes how a world behaves on a faster display.** In this complete program, the dot moves in fixed simulation steps. Space resets it. Drawing extra frames cannot speed it up.

```wl
program "Orbit" { tick_rate: 60hz, aspect: 1.7777778 }
state angle: f32 = 0.0

on tick(dt) { angle += dt }
on key "Space" down { angle = 0.0 }
on view(_alpha) {
  let p = vec2(640.0, 360.0) + vec2(cos(angle), sin(angle)) * 180.0
  circle(p, 24.0, vec4(#58c7ff, 1.0))
}
```

Save this as `orbit.wl` and run `node wl.mjs web orbit.wl --verify -o Orbit.html` from the repository root. Open `Orbit.html` in a browser.

Try adding `angle += 0.1` inside `on view`. The compiler returns `E0240` and points to the state write, even if the write is hidden behind a function call in another module. An AI authoring tool can read the exact location and repair hint through `node wl.mjs check orbit.wl --json`. [Phases and effects](docs/LANGUAGE.md#phases-and-effects)

- **Compute once where possible.** The compiler builds up to five levels of detail per mesh and a spatial index for static objects. At runtime, WebAssembly handles simulation and selects geometry for the actual camera. The JavaScript host submits draws to WebGPU. [Geometry and visibility](docs/LANGUAGE.md#geometry-detail-and-visibility)
- **Check each optimized program.** With `--verify`, an independent validator compares the intermediate code before and after optimization for simulation, culling and draw lists. A safety check stays if its removal cannot be proved. The checker runs at build time. Shaders, the browser host and the final machine code are outside the proof. [Verification scope](docs/IR.md#what-verify-checks)
- **Keep text and diagrams sharp.** Text, lines and curves use a separate SVG layer. When a device struggles, the renderer can lower the moving 3D resolution independently and restore it on a still frame. [Zoom and playback tests](docs/WEB.md)

## What got faster?

The [original 0.1 benchmark](REPORT.md#speed-this-version-against-the-first-one) compared two versions of this engine on one Apple M4 in Chrome at 1920 × 1080. Both replayed the same input with matching state, triangle counts and quality settings. Each GPU timing series contains 192 frames. Across four sampled states per scene, the largest pixel difference was one level out of 255.

| Metric | Frozen first build | Optimized build | Reduction |
| --- | ---: | ---: | ---: |
| Orrery · median GPU frame time | 10.416 ms | 9.312 ms | 10.6% |
| Skerry · median GPU frame time | 10.463 ms | 8.411 ms | 19.6% |
| Skerry · P95 GPU frame time | 16.038 ms | 11.913 ms | 25.7% |
| Skerry · GPU texture memory | 180.6 MB | 122.6 MB | 32.1% |

[Raw data](evidence/results.json) · [Separate 0.2 adaptive resolution test](docs/WEB.md). In the latter, the film went from 29.74 to 57.90 FPS in a short trial on an emulated 4K display. Its moving 3D buffer ended at 2227 × 1253. That gain came with a resolution trade-off.

UnoriWorldLang is an experimental open-source component of **Unori**, published by [Roy Zhao](https://github.com/RoyZhao1991). Point lights currently cast no shadows, and detail levels can switch visibly. The results above cover two scenes on one machine. Comparisons with other engines and tests on entry-level PCs remain open.

## Build an interactive page

Use Node.js 22 or later on the **authoring** machine. There are no package dependencies.

```sh
git clone https://github.com/RoyZhao1991/UnoriWorldLang.git
cd UnoriWorldLang
node wl.mjs web examples/binary/main.wl --verify -o Binary.html
```

Open `Binary.html` in a modern browser. In this Chinese-language demo, drag the slider to vary the mass ratio, distance or viewing angle. Drag the sky to rotate the view. Use the arrow keys to change chapters or adjust the slider, Space to pause and R to reset.

![Interactive orbital diagram with a mass slider and two stars](evidence/binary.png)

Build the film and game with the same command.

```sh
node wl.mjs web examples/orrery/main.wl --verify -o Orrery.html
node wl.mjs web examples/skerry/main.wl --verify -o Skerry.html
```

[Browser checks and limitations](docs/WEB.md) · [Vector primitives and controls](docs/LANGUAGE.md#drawing-vector-content)

## Release and sign

Use `node wl.mjs web scene.wl --release -o scene.html` to omit the inspector and internal names. Public `wl.io` ports and legal notices stay in the file. Add `--sign NAME` to authenticate the final bytes offline. A signature detects edits and does not prevent copying. Only a separately trusted public key identifies the signer.

[Create keys, publish and verify](docs/RELEASE.md) · [Signed example](evidence/release-sample/Binary.html) · [Example public key](evidence/release-sample/example.pub)

## Live development

For trusted local programs, start a preview with live recompilation on reload.

```sh
npm run film
```

Open [localhost:8420](http://localhost:8420/) to play the film. Press Ctrl+C to stop the preview server. Run `npm run game` to start the game at [localhost:8421](http://localhost:8421/).

| Example | Controls |
| --- | --- |
| Film | Press Space or click to pause and resume. Drag the bar or use the arrow keys to seek. Press R to replay. |
| Game | Roll with WASD or the arrow keys. Press Space to jump. Drag to turn, scroll to zoom, click to pulse and press R to restart. |

Try changing `GRAVITY` in [the game](examples/skerry/main.wl). Reload the browser and jump again. The preview rebuilds when compiler inputs change.

## Test and measure

| Command | What it does |
| --- | --- |
| `npm test` | Runs the language tests and runs the examples in disposable Chrome profiles. The browser tests require hardware WebGPU. Set `CHROME` to your executable if needed. |
| `npm run verify` | Checks transformations of the typed intermediate representation for all seven examples. See the [verification scope](docs/IR.md) for assumptions and exclusions. |
| `npm run bench` | Compares the current version with the frozen compiler and runtime in `baseline/`. This overwrites results in `evidence/`. Run it on an idle machine. |

## Command line

```text
node wl.mjs catalog [module or term] [--json]
node wl.mjs check   file.wl [--json]     errors and warnings only
node wl.mjs web     file.wl [-o page.html] [--verify] [--gpu-check]    offline interactive page
node wl.mjs build   file.wl [-o out.wasm] [-O0] [--verify]
node wl.mjs verify  file.wl [--json]     verify IR transformations and list checks
node wl.mjs run     file.wl [--port 8420] [-O0]
node wl.mjs exec    file.wl [--ticks 600]     run without a window and print the state
node wl.mjs inspect file.wl [--ir | --wgsl | --proofs | --meta | --parts]
```

`-O0` turns the optimizer off. `--verify` puts back any check whose removal cannot be proved.

## What is where

| Path | Contents |
|---|---|
| [docs/LANGUAGE.md](docs/LANGUAGE.md) | grammar, types, scope, events, time, effects, errors |
| [docs/IR.md](docs/IR.md) | typed IR semantics, what is verified and what is trusted |
| [REPORT.md](REPORT.md) | measurements, evidence and limits |
| `examples/binary`, `examples/orrery`, `examples/skerry` | the diagram, film and game. The two 3D programs share meshes in `examples/shared` |
| `src/` | lexer, parser, checker, IR, optimizer, WebAssembly and WGSL output, mesh detail and BVH |
| `verify/` | independent build-time validator, solver and certificate checker |
| `lib/` | standard library and the visibility code, written in UnoriWorldLang |
| `runtime/` | browser host and WebGPU renderer shared by the examples |
| `tests/` | test suites, Chrome driver, benchmark |
| `baseline/` | the first version, frozen, only for the speed comparison |

## License

Copyright 2026 Roy Zhao. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

### Commercial works and generated files

You can sell or give away your own work, keep your .wl source private and
choose terms for your original content. No WorldLang royalties or visible
credit, logo or watermark are required. The compiler includes the current
Apache license and attribution in an inert template for HTML or in a
custom section for standalone WebAssembly. Keep them intact when distributing the file. For default
offline builds a single HTML file carries the project's notices. Streaming
builds also need their resource pages.

[Apache-2.0](LICENSE) remains in force for source, forks and standalone
runtime or SDK distributions. The proposed [compiled output exception](LICENSE-EXCEPTION)
would waive Apache section 4(a)–(d) for automatically embedded, authorized
project code, including readable JavaScript and WGSL. **Pending legal review,
the exception is not in force.** No existing grant is revoked. Third-party
terms still apply. Supply additional license texts with repeated
`--notice path/to/file` options on `web` or `build`. The compiler cannot
infer permissions from an asset. See [brands](TRADEMARKS.md),
[contributions](CONTRIBUTING.md) and [scope review](docs/OUTPUT-LICENSE-REVIEW.md).

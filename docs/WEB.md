# Interactive web builds · 0.2.0

The viewer opens one local HTML file. No account, preview server, external fonts or CDN requests are required. [Download Binary Stars](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/binary/index.html) and open the file in a modern browser. Only open pages from sources you trust.

## What changed

- `wl web` packages the runtime, the compiled program and any required shaders together. The compiler leaves the original file names in diagnostics and strips their directory names. A shared program still contains any strings or assets authored into it.
- Text, rectangles, circles, lines, cubic curves and radial fills draw into a separate SVG layer. Unchanged drawing commands reuse the existing elements. A program with neither 3D mesh batches nor a custom sky runs without requesting a GPU device.
- The 3D renderer adapts internal resolution after sustained load. Full size returns on a still scene. The simulation clock and pointer coordinates are independent of the quality setting.
- `aspect` is an optional positive ratio for a stage that fits inside the available area. Existing worlds fill the viewport by default.

## Reproduction

On this build, 112 language and headless tests and 17 browser tests passed with zero skips. The IR validator accepted 50 certificates for Binary Stars, 50 for Orrery and 88 for Skerry.

Run `npm test` and `npm run verify` with Node.js 22 or newer. The new browser tests use disposable profiles without WebGPU developer features and start offline before opening any file. They compile the three examples from source. Check [the test cases](../tests/web.browser.test.mjs) for the exact input sequences and assertions.

```sh
node wl.mjs web examples/binary/main.wl --verify -o Binary.html
node wl.mjs web examples/orrery/main.wl --verify -o Orrery.html
node wl.mjs web examples/skerry/main.wl --verify -o Skerry.html
```

The two 3D programs require a browser and driver with WebGPU support. For a hosted 3D page use HTTPS or a local preview on localhost. For local playback open the generated HTML directly. File previews inside other applications can block script execution.

## Measured on one Apple M4, Chrome 159, macOS

A 3840 × 2160 display was emulated at 1920 × 1080 CSS pixels and device scale factor 2. Both film runs started from the opening. Measurements cover 7.6 seconds after 3 seconds of warm-up. Values are browser animation intervals, including display pacing. Each row is one short trial.

| Film setting | Frames | Mean FPS | Median interval | P95 interval | Final 3D buffer |
| --- | ---: | ---: | ---: | ---: | --- |
| Fixed, `?quality=native` | 226 | 29.74 | 33.3 ms | 50.0 ms | 3840 × 2160 |
| Adaptive | 440 | 57.90 | 16.7 ms | 16.8 ms | 2227 × 1253 |

The adaptive setting trades moving 3D resolution for smoother playback. After pausing, the buffer was back at 3840 × 2160 at the 1.2-second check. Use the [original measurements](../REPORT.md) for the separate 0.1 compiler comparison at matched quality.

For the text check, the same film was stepped to tick 240 in manual mode. The CSS viewport was changed from 1920 × 1080 to 960 × 540 and 480 × 270 with scale factors 2, 4 and 8. The three 880 × 125 PNG crops of the subtitle at physical coordinates (1480, 391) had identical bytes. The scene state hash remained `dada87e8`. Text rasterization varies across browsers and installed fonts.

Binary Stars was tested at 1280 × 720 with GPU acceleration disabled. At both normal CPU speed and 6× emulated CPU slowdown, the sample had 270 animation intervals over 4.5 seconds, with a median and P95 of 16.7 ms. This is a synthetic load on one Mac. Physical entry-level PCs, mobile devices, other browsers and long thermal runs still need separate measurement.

## Interaction checks

| Program | Tested offline |
| --- | --- |
| Binary Stars | Slider drag, mass ratio, chapter navigation, orbital period, pause, restart and pointer mapping after aspect changes |
| Orrery | Hardware WebGPU startup, SVG text, scale changes, pause and seek |
| Skerry | Hardware WebGPU startup, movement and reset |

## Optional fine geometry pages · 0.9

The default command still produces a self-contained page. Its base geometry can draw before the browser decodes the embedded details. To postpone the actual network transfer as well, use the second command and publish the HTML with all sibling `.wlp` files.

```sh
node wl.mjs web examples/nightport/main.wl --verify --gpu-check -o standalone.html
mkdir -p site
node wl.mjs web examples/nightport/main.wl --verify --gpu-check --stream -o site/index.html
```

Use HTTPS or localhost for WebGPU and SHA-256. Serve each hashed page as raw `application/octet-stream`. Do not label the existing compressed bytes as HTTP `Content-Encoding: gzip`. The viewer verifies the file before decompressing it. A missing, corrupted or unreachable page keeps the lower level for this run. Reload after repairing the server. Only the single-file build supports opening the entire scene offline without a prior visit.

`wl.prog.sections.detail?.stats` reports `total`, `requested`, `ready`, `bytes` (compressed pages accepted) and `failed`. For an audit, `await wl.prog.sections.detail?.all()` and check `failed`. Do not force the whole set on the startup path. Loaded pages remain available on the CPU, GPU residency is managed separately. The development server and raw Wasm builds keep their original single program. See [the measurements](REGIONS.md).

## Embedded screens and external frames · 0.10

Build the normal offline page. `examples/tides/main.wl` combines a pair of displays, a gauge, glass, physical surfaces and a screen-space HUD. `examples/gauge/main.wl` shares its dial code and can be embedded on a transparent page. Both need a WebGPU-capable browser.

```sh
node wl.mjs web examples/tides/main.wl --verify --gpu-check -o tides.html
node wl.mjs web examples/gauge/main.wl --verify --gpu-check -o gauge.html
```

The following browser calls target the loaded Tides page. The standalone example works without a host.

```js
wl.io.write({swell: 0.7})
const amplitude = wl.io.track("swell", {mode: "smooth", limit: 128})
amplitude.append([[0,0.7], [1.25,1.4], [2,0.5]])
amplitude.pause()
amplitude.seek(0.8)
amplitude.resume()
const {tide} = wl.io.read("tide")
```

`wl.io.schema` describes the declared ports. A write validates the whole batch before changing any input. A read without arguments copies all outputs. Samples use increasing, finite, nonnegative seconds relative to the start of the track. A track advances on simulation ticks while playing and populated. It clamps to endpoint values and supports `step`, `linear` (default) and `smooth`. Integers and booleans require `step`. Each append fits in the ring (default 256, allowed 2…65536). The oldest samples roll off. `clear()` drops samples, resets time and restores the initial input value. `close()` drops the track, retaining the last value and allowing writes or a new track. `pause()`, `resume()` and `seek(seconds)` control the track independently. Feed an input to an existing timeline in the program when needed. Audio and decoding remain host responsibilities.

```js
const layer = new OffscreenCanvas(960,540)
const pen = layer.getContext("2d")
pen.fillStyle = "#153346"
pen.fillRect(0,0,layer.width,layer.height)
pen.font = "64px sans-serif"
pen.fillStyle = "#ffdc99"
pen.fillText("Harbor  ·  19:02",80,280)
wl.textures.update("Feed",layer)
// Later, return to the built-in animation with wl.textures.clear("Feed").
```

One external target keeps its newest pending frame. Dimensions must match. `Uint8Array` and `Uint8ClampedArray` RGBA data are copied immediately. For a `linear` target these bytes are the only accepted source. For sRGB, `VideoFrame` is cloned and the internal clone closes on upload, replacement or teardown. Keep a supplied canvas, `OffscreenCanvas`, `ImageBitmap` or video alive until consumed. The host owns those objects and must push each new frame. Use origin-clean sources. The active render canvas cannot be used as its own input.

`wl.textures.stats` reports visible batch references, upload counts and image bytes including mip levels. Visibility is a draw-list test, not per-pixel occlusion. Image allocation persists while off-camera. A visible painted target still evaluates its commands each frame. Equal commands skip rasterization, upload and mip generation. A restart creates a fresh bank and ports. Reacquire the API handles after restart and resubmit external frames after device recovery. See the [measurements](TARGETS.md).

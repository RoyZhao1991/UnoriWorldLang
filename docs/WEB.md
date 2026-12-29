# Interactive web builds · 0.2.0

The viewer opens one local HTML file. No account, preview server, external fonts or CDN requests are required. [Download Binary Stars](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/binary/index.html) and open the file in a modern browser. Only open pages from sources you trust.

## What changed

- `wl web` packages the runtime, the compiled program and any required shaders together. The compiler leaves the original file names in diagnostics and strips their directory names. A shared program still contains any strings or assets authored into it.
- Text, rectangles, circles, lines, cubic curves and radial fills draw into a separate SVG layer. Unchanged drawing commands reuse the existing elements. A program with neither 3D mesh batches nor a custom sky runs without requesting a GPU device.
- The 3D renderer adapts internal resolution after sustained load. Full size returns on a still scene. The simulation clock and pointer coordinates are independent of the quality setting.
- `aspect` is an optional positive ratio for a stage that fits inside the available area. Existing worlds fill the viewport by default.

## Local preview input changes

When the browser requests a build, `wl run` compares source text and the bytes
of referenced textures, embedded fonts, images and media with the previous
successful build. Replacing an asset in place requires a reload of the page.
An already open tab keeps its loaded fonts and simulation until then.
The preview keeps the previous binary inputs in memory for exact comparison.
Each compilation shares one encoded copy per resolved presentation asset across
compiler passes. Embedders may supply a synchronous `readAsset(path)` returning
an ArrayBuffer or byte view for presentation assets. The `readImage` hook for
sampled textures is independent.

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

Live playback blends a late fine page from its coarser parent over 160 ms. The transition follows the current view and settles even when the camera stops. `?manual=1` leaves the clock under test control and skips this transition. `await wl.pixels()` waits for the requested pages and reads the selected detail level independently of the live blend. For a fixed full-detail reference use `?lod=0` or `wl.opts({lod:0})`. Use `wl.opts({lod:1})` to restore distance-based selection.

`wl.prog.sections.detail?.stats` reports `total`, `requested`, `ready`, `bytes` (compressed pages accepted) and `failed`. For an audit, `await wl.prog.sections.detail?.all()` and check `failed`. Do not force the whole set on the startup path. Loaded pages remain available on the CPU, GPU residency is managed separately. The development server and raw Wasm builds keep their original single program. See [the measurements](REGIONS.md).

The indexed geometry pool grows on a miss from the larger of live geometry and the previous allocation. The reserve is bounded by the packed source size, the device limit and 4 MiB above the live set at allocation (rounded to vertex alignment). A brief camera cut keeps nearby detail resident. Spending 120 consecutive frames below one third of a pool larger than 256 KiB compacts it, even when the camera has stopped. No background timer runs. Track `wl.renderer.geometry` in `tests/compare-cadence.mjs` with `route`, `orbit` or `cuts`. The counters exclude procedural grids and textures.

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

The renderer allocates images and paint targets when they first enter a draw list. An external target also needs its first frame. Empty slots share one transparent texel on demand. `wl.textures.clear(name)` drops a pending frame and releases the image and mip chain on the next flush. This counts as a visible-source update with zero bytes sent. The first frame after a clear always replaces the full image.

A changing `mipmap` paint surface rebuilds the full chain in one compute pass per changed frame. Each dispatch reads the preceding level through an sRGB view, filters in linear light and encodes RGB once. Alpha stays linear. The shader uses the actual width and height of every level, including odd dimensions. Constant paint and external frames keep the render path, which supports partial updates on large targets.

One external target keeps its newest pending frame. Dimensions must match. `Uint8Array` and `Uint8ClampedArray` RGBA data are copied immediately. For a `linear` target these bytes are the only accepted source. For sRGB, `VideoFrame` is cloned and the internal clone closes on upload, replacement or teardown. Keep a supplied canvas, `OffscreenCanvas`, `ImageBitmap` or video alive until consumed. The host owns those objects and must push each new frame. Use origin-clean sources. The active render canvas cannot be used as its own input.

For raw RGBA8, canvas and bitmap streams the optional third argument describes the pixels that changed relative to the last submitted frame. Keep supplying the complete, tightly packed image. Omit the rectangle whenever the change is unknown. Supply a complete update when switching sources. Include both the old and new positions of a moving element, with room for antialiasing, shadows and filters. Canvas pixels are read at the visible draw, so include all changes through that point.

```js
wl.textures.update("Feed", rgba) // a full snapshot
// Later, if the only change was in this part of the same image
wl.textures.update("Feed", rgba, {x: 37, y: 21, width: 94, height: 60})
```

The rectangle uses integer texels measured from the top left. Narrow RGBA regions are packed once at upload, with a shared staging buffer capped at one MiB per renderer. The backing image stays intact while a surface is hidden, so several pending patches can be merged without recopying the pixels between them on each update. The runtime starts with a complete copy, including after a clear or a change of input type. Submit separate rectangles for distant RGBA edits. Until the next visible draw the renderer keeps up to four regions, combining nearby changes and falling back to their bounding rectangle when a single write costs less. Canvas and bitmap updates use one bounding rectangle. The upload counter counts a visible refresh once, while `uploadedBytes` sums the actual RGBA regions. On large mip levels the renderer redraws the affected region, rounding out at each reduction to cover odd dimensions. Small levels and broad changes use a full pass. Video inputs always update a full frame.

`wl.textures.stats` reports draw-list visibility, updates (`uploads`), new input bytes (`uploadedBytes`), device-drawn updates (`devicePaints`), raster scale (`scale`), image bytes including mips (`bytes`) and any GPU glyph / instance storage (`auxBytes`). Counters describe logical payloads and GPU allocations, excluding transfer padding, driver memory and host staging. Visibility does not imply per-pixel occlusion. An invisible target retains its logical image, but can release magnified copies under memory pressure. The compiler checks 2D commands and their helpers for frame inputs. Constant targets run once at each allocation. Changing their scale or recovering the device paints them again. Other visible targets evaluate their commands each frame. Equal commands at equal scale skip rasterization, transfer and mip generation. An opaque panel can use rounded corners if foreground bounds stay inside its solid area. When a stroke, shape or label can overlap a translucent edge, the renderer uses native Canvas2D compositing. The device painter integrates the area of sharp rectangles and straight strokes across each pixel, including hairlines narrower than a pixel. Round caps and subpixel corners use smooth area approximations. Straight segments, rectangles and text share quad batches. Each mark uses a 64-byte instance, with no intermediate mesh upload. Changes to numbers or captions update the bounding rectangle of the new or moved glyph runs. Whole-pixel moves within the same atlas can reuse the rasterized text. The glyph atlas requests a readback-friendly Canvas2D context and geometric text precision. The browser chooses its backing store. Measure the first atlas upload as well as steady playback on your target device. A restart creates a fresh bank and ports. Reacquire the API handles after restart and resubmit external frames after device recovery. See the [measurements](TARGETS.md).

### Measuring movement

Run `node tests/compare-cadence.mjs old.html new.html zoom 1920x1080 480` on two offline builds of Signal House. For Nightport use `route` or `orbit`. The four runs use the same sequence of simulation ticks and alternate builds in ABBA order. Compare callback intervals and CPU submission time with the time from the callback to GPU queue completion. This catches texture resizes and uploads that happen before the first timed scene pass. Look at the rows with `new_textures` above zero and the next several frames. Inspect both the median and the slowest percentiles.

For a pixel comparison, run `node tests/compare-vector.mjs old.html new.html 1920x1080 4 9` with the original 0.10 Signal House as the first argument. The third render uses the original Canvas2D painter at four times the logical resolution on each axis. Append `full` to hold both builds at maximum geometry detail with culling disabled. This control separates vector sampling changes from differences in silhouettes and shadows. Use `reference` in place of `full` to draw just the reference at maximum geometry detail and measure both production settings against it. Append `supersample` to also double the reference viewport in both dimensions and average four linear-light samples per output pixel. This tests oblique detail against a finer pixel grid, including the effect of resolution-dependent postprocessing. Append `zoom` with a higher frame count to pause the animation and move the camera in both directions. Each `motion` row measures how much the signed error against the high-resolution reference changes between frames.

For an independent line-pattern test, compile `tests/fixtures/print.wl` with both compilers and run `node tests/compare-angle.mjs before.html after.html 24`. The CPU integrates 24×24 subpixel rays over each sampled pixel in linear light, independent of the rasterizer, at three distances and seven angles. Compare the error by angle to catch lost contrast in only one axis. For host updates, `node tests/compare-surfaces.mjs old.html new.html 240 1920x1080 canvas,feed,stream` compares a canvas region, a byte-array region and full frames. Its byte counts describe requested copy extents. The browser may do additional work internally.

The animation timestamp follows the browser clock. The interval between actual callback starts includes scheduler jitter. A queue fence also includes queueing and promise delivery. None of these measure physical display latency. On frames with a free query slot, `wl.renderer.gpuTimes` measures the first encoded render or compute pass through the output pass, including vector paint and mip generation. CPU rasterization, resource uploads before the first pass and presentation are outside that interval. Compare older builds with a common pass probe because they started timing after texture work.

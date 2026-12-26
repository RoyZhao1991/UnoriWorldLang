# UnoriWorldLang 0.1 · Original MVP measurements

This is the original two-program baseline. See [camera motion and texture measurements](docs/MOTION.md) for 0.11, [web verification](docs/WEB.md) for the browser build, [Nightport](docs/REGIONS.md) for regional detail, and [Signal House](docs/TARGETS.md) for the mixed rendering and regression measurements.

Measured on 2026-12-26. Raw numbers: [evidence/results.json](evidence/results.json). To reproduce: `npm test`, `npm run verify` and `npm run bench`.

## Result

**The MVP works, so it carries its final name, UnoriWorldLang.** Two different 3D programs, written only in this language, compile with one toolchain and render on a real GPU through one host. All 123 automated tests pass.

- **The reported optimizer bug is fixed.** Both programs now trap with and without optimization, and the general cause is gone.
- **Optimized code is checked, not assumed.** For both programs every removed check has a proof certificate, and a separate checker accepted all of them. The checker covers the optimizer only; what it leaves out is listed below.
- **Frames are faster at equal quality.** At 1080p, median GPU time fell by 11% in the film and 20% in the game, and no pixel differed by more than 1/255 in the states compared.
- **One frame budget is missed.** The film's p95 GPU time in the live 1080p loop is 17.6 ms against a limit of 16.6 ms. The game now meets its limit.

| Film, *First Light at the Orrery* | Game, *Skerry* |
|---|---|
| ![](evidence/film-3.jpg) | ![](evidence/game-1.jpg) |
| ![](evidence/film-5.jpg) | ![](evidence/game-3.jpg) |

Screenshots are native 1920×1080 captures from headless Chrome on the hardware adapter.

## The optimizer bug

Both reported programs were reproduced. With `a = -2147483648` and `b = -1`:

| Program | `-O0` | Optimized, before | Optimized, now |
|---|---|---|---|
| `a = (a / b) * 0` | traps | **finishes** | traps: `division overflow` at the `/` |
| `let unused = a / b` | traps | **finishes** | traps: `division overflow` at the `/` |

**Cause.** The lowering stated the check for a zero divisor but left the overflow trap hidden inside the division itself. The passes assume that an expression has no effects, so any rewrite that drops an unused value, a factor of zero or an unread result dropped the trap with it.

**Fix.** Overflow is now an explicit check (`ovf`), like the other two, so the assumption is true for every pass. The same review found the constant evaluator in the checker disagreeing with run time on overflow, and calls that recurse being dropped as if they had no effect; both are fixed.

**Regressions.** 16 trap programs run with every combination of passes in `semantics.test`; 11 of them fail on the old compiler. A generator biased toward these edges found that **63 of 427 random programs lost a trap** in the old compiler. The new one gave 0 differences and 0 refused proofs over 914 programs, 365 of them after the last change to the optimizer.

## Verification

[docs/IR.md](docs/IR.md) defines the IR: effects, order of traps, wrapping, floating-point edge cases, and what "equivalent" means. `verify/` is a separate checker, about 500 lines without dependencies, that shares no logic with the optimizer. It calls the optimizer's folder as a black box to test its rules, and the Wasm encoder to run rules on real instructions.

| | Film | Game |
|---|---|---|
| Functions compared, unoptimized against optimized | 14 | 16 |
| Certificates found by the solver and accepted by the separate checker | 50 | 88 |
| Clauses, certificate steps | 78,970, 262 | 84,101, 396 |
| Goals not proved | 0 | 0 |

| Rules, for all inputs | |
|---|---|
| Rewrites the folder performs | 28, all proved |
| Identities the checker and the noise library rely on | 28, all proved |
| How | 42 by certificate, 14 by running all 2^32 inputs |
| Folds of constants compared with exact arithmetic | 3,255, all equal |
| Deliberately wrong rules | 11, all rejected with a witness |

Some of the rejected rules:

| Rule | Witness | Before | After |
|---|---|---|---|
| `i32.mul(i32.div_s(x, y), 0) -> 0` | `x = -2147483648, y = -1` | trap | 0 |
| `the same without knowing y != 0` | `x = -715827880, y = 0` | trap | 0 |
| `select(1, 0, i32.div_s(x, y)) -> 0` | `x = -715827880, y = 0` | trap | 0 |
| `i32.div_s(x, -1) -> i32.sub(0, x)` | `x = -2147483648` | trap | -2147483648 |
| `i32.div_s(x, 2) -> i32.shr_s(x, 1)` | `x = -1` | 0 | -1 |
| `i32.gt_s(i32.add(x, 1), x) -> 1` | `x = 2147483647` | 0 | 1 |
| Drop `check x in 0..16` when only `x < 16` is known | `x = -2147483632` | 0 | 1 |
| `f32.add(x, 0.0) -> x` | `x = -0.0` | 0.0 | -0.0 |
| `f32.mul(x, 0.0) -> 0.0` | `x = -0.0` | -0.0 | 0.0 |
| `f32.eq(x, x) -> 1` | `x = NaN` | 0 | 1 |
| `f32.max(x, 0.0) -> select(f32.gt(x, 0.0), x, 0.0)` | `x = NaN` | NaN | 0.0 |

**If a proof fails**, the check stays and the program is compiled and verified again. A test plants a false proof in the optimizer to confirm this.

**Is the checker itself any good?** It is tested, not proved:

- its semantics agree with real Wasm on 917,400 operator results
- the certificate checker accepted none of the forged refutations it was given
- of 1,758 random mutations of the final optimized code, 1,748 were rejected. Of the ten accepted changes, nine had no effect and one removed a redundant check.

**Not verified:** the parser, the type checker, the lowering to IR, the Wasm encoder, the engine, everything on the GPU and the JavaScript host. A check the lowering forgets is missing on both sides and would go unnoticed. The full list is in [docs/IR.md](docs/IR.md#scope-what-is-not-verified).

### Checks in the shipped programs

| | Film | Game |
|---|---|---|
| retained | 29 | 38 |
| proved | 62 | 147 |
| eliminated | 0 | 0 |
| unreachable | 0 | 0 |

No division in either program has an unused result, so `eliminated` and `unreachable` are empty here; tests cover both. The first version retained 36 and 47: range proofs now also follow copies of an index.

### What came from Rattle

The initial review covered [anthropics/rattle](https://github.com/anthropics/rattle) at commit `3237c14`: the [README](https://github.com/anthropics/rattle/blob/main/README.md), the [threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md), and the notes on the [backend](https://github.com/anthropics/rattle/blob/main/rattle/compiler/backend/README.md) and its [refinement proofs](https://github.com/anthropics/rattle/blob/main/rattle/compiler/backend/refinement/README.md). Two further files, the README of the passes and of the fallbacks, could not be downloaded.

Taken from it: correctness as refinement (same effects, same order, same ending), stated on the IR; a proof producer that is not trusted and a small checker that is; fall back to the safe code when a proof is missing; and a written list of what is trusted. No code was copied.

The difference in strength is large. Rattle's verified backends carry a machine-checked theorem from the meaning of the IR down to a model of x86-64 and Linux. This MVP checks one program at a time, only between two versions of the IR, with a checker that is itself only tested.

## Speed: this version against the first one

`baseline/` is a frozen copy of the first version. Both compile the same sources and take turns on the same input log. State, triangles and settings are identical, which the benchmark asserts. Each cell is first version → this version.

| | Film 720p | Film 1080p | Game 720p | Game 1080p |
|---|---|---|---|---|
| **GPU frame, median ms** | 5.80 → 5.17 | 10.42 → 9.31 | 5.91 → 4.87 | 10.46 → 8.41 |
| **GPU frame, p95 ms** | 10.04 → 9.45 | 14.78 → 13.58 | 11.61 → 9.60 | 16.04 → 11.91 |
| Main-thread frame, median ms | 0.26 → 0.26 | 0.28 → 0.26 | 0.28 → 0.26 | 0.29 → 0.26 |
| Main-thread frame, p95 ms | 0.66 → 0.56 | 0.45 → 0.42 | 0.46 → 0.39 | 0.45 → 0.42 |
| GPU textures in memory, MB | 108.4 → 82.6 | 180.6 → 122.6 | 108.4 → 82.6 | 180.6 → 122.6 |
| GPU buffers, MB | 12.4 → 12.4 | 12.4 → 12.4 | 8.0 → 8.0 | 8.0 → 8.0 |
| JavaScript allocated per frame, KB | 5.9 → 3.5 | 5.9 → 3.5 | 6.4 → 2.7 | 6.4 → 2.8 |
| Render passes | 25 → 26 | 25 → 26 | 25 → 19 | 25 → 19 |
| Uploads, KB | 5, 59.0 → 5, 58.6 | 5, 60.4 → 5, 59.9 | 5, 56.6 → 5, 55.0 | 5, 56.7 → 5, 55.2 |
| Draws | 317 → 317 | 314 → 314 | 293 → 293 | 286 → 286 |
| Triangles | 651,017 → 651,017 | 731,623 → 731,623 | 1,308,909 → 1,308,909 | 1,348,919 → 1,348,919 |
| Image difference | at most 1/255, 104 dB | at most 1/255, 100 dB | at most 1/255, 94 dB | at most 1/255, 96 dB |

The one-level differences come from doing the same arithmetic in a different order on the GPU.

| GPU time by pass, median ms | Film 720p | Film 1080p | Game 720p | Game 1080p |
|---|---|---|---|---|
| sky map | 0.74 → 0.44 | 0.46 → 0.30 | 0.30 → 0.00 | 0.50 → 0.00 |
| shadows | 0.52 → 0.46 | 0.48 → 0.43 | 0.89 → 0.85 | 0.88 → 1.00 |
| main | 2.10 → 1.76 | 3.98 → 3.97 | 1.95 → 2.13 | 4.24 → 3.56 |
| depth copy | 0.00 → 0.19 | 0.00 → 0.23 | 0.00 → 0.18 | 0.00 → 0.27 |
| occlusion and shafts | 1.20 → 0.86 | 2.00 → 1.64 | 0.95 → 0.65 | 2.08 → 1.42 |
| blur | 0.09 → 0.08 | 0.17 → 0.14 | 0.16 → 0.04 | 0.14 → 0.24 |
| bloom | 0.74 → 0.99 | 1.50 → 1.15 | 0.72 → 0.79 | 0.92 → 1.48 |
| grade | 0.18 → 0.13 | 0.41 → 0.37 | 0.17 → 0.12 | 0.42 → 0.27 |

These times come from a separate run with a timer on every pass, which adds overhead, so they do not sum to the frame times above.

| Wasm, median / p95 µs | Film | Game |
|---|---|---|
| Simulation tick | 0.05 / 0.30 → 0.05 / 0.29 | 7.70 / 14.21 → 7.70 / 15.82 |
| View: culling, detail, draw lists | 214.58 / 586.96 → 215.83 / 555.92 | 219.96 / 539.83 → 225.50 / 518.33 |
| Code, bytes | 28,598 → 28,547 | 33,793 → 33,605 |
| Memory, MB | 1.50 → 1.50 | 1.32 → 1.32 |

Live, 1080p, normal frame loop with real input events:

| | GPU median / p95 ms | Main thread median / p95 ms | Timed GPU frames in one second of pause |
|---|---|---|---|
| film, first version | 10.28 / 17.39 | 0.50 / 1.00 | 29 |
| film, this version | 9.06 / 15.53 | 0.50 / 0.90 | 0 |
| game, first version | 11.40 / 18.58 | 0.50 / 0.80 | does not pause |
| game, this version | 9.44 / 11.88 | 0.50 / 0.70 | does not pause |

What was removed:

| Redundant work | Change |
|---|---|
| Ambient occlusion, shafts and upsampling read one sample in four from the multisampled depth | They share a compact copy of the view distance, which costs one small extra pass |
| Seven sky-map passes per frame | Drawn only when a uniform the sky can read changes. The compiler lists those uniforms |
| Drawing and uploading a frame identical to the last one | Skipped. The compiler reports whether any shader reads the clock |
| The multisampled colour written to memory and never read again | Kept in tile memory (`TRANSIENT_ATTACHMENT`, where the browser has it) |
| A hash product per lattice corner in the noise | One product per cell, then additions; the identity is proved for all inputs |
| Sine, cosine and three matrix rows in inner shader loops | Constant tables and one setup per pixel |
| Bind groups, views and descriptors rebuilt every frame | Built once per size |
| Culling the other views after the triangle budget is already exceeded | Stops at once; the next coarser pass starts over |
| Seven checks in the film's code and nine in the game's | Proved unnecessary and removed |

Tried and dropped, because they gained nothing measurable: skipping lights behind a surface, reordering triangles for the vertex cache (already within 5% of the bound), and skipping the film's surface detail where distance has faded it to zero. Skipping shadows while the sun is off would never happen in these two programs.

**What limits it now.** The GPU, and there the material functions: procedural noise is about 70% of the main pass. The main thread needs about 0.3 ms per frame, two thirds of it in culling. These measurements apply to the two examples on this machine.

## Quality for speed, kept separate

None of these are part of the comparison above.

| Option | State | Effect on GPU time, 1080p | Image cost |
|---|---|---|---|
| Detail levels | on, in both versions | film 11.7 → 9.0 ms, game 11.0 → 9.4 ms | 33.47–40.15 dB at 720p |
| 12 light-shaft steps instead of 24 | **not used** | 0.3 to 0.8 ms less | 52–77 dB, at most 10/255 |
| 5 ambient-occlusion taps instead of 10 | **not used** | no clear change | 49–60 dB, at most 18/255 |

## Where each requirement is shown

| Requirement | Evidence |
|---|---|
| Own syntax, semantics, compiler | [LANGUAGE.md](docs/LANGUAGE.md); `src/` has no dependencies. 50 front-end tests check exact error codes and positions |
| Logic in WebAssembly, shaders in WGSL | The output module has **zero imports**; `wl inspect --ir` and `--wgsl` show both |
| Thin host, nothing per program | `runtime/` contains no program names or behaviour. Tests edit only `.wl` source, see simulation and image change, and check that the hash of `runtime/`, `src/` and `lib/` did not |
| Film: timed cameras, pause, seek, replay | `film.browser.test`: real keys and pointer; a given film time gives identical pixels whether played, paused or sought |
| Game: unpredictable input, physics, score, reset | `game.browser.test` and `programs.test`: seeded random players, a player that steers by looking at the state, collision checks, exact reset |
| Deterministic logic | Same input log gives the same state hash in Node and Chrome, optimized or not |
| Recovery | A trap shows its source position and restarts; a destroyed GPU device is rebuilt with the program state intact |
| Mesh assets | Procedural meshes, plus one original OBJ (`finial.obj`) |
| Visibility under sudden camera changes | 60 random camera teleports per program, compared object by object with a brute-force check, in the first frame after the jump |

## Machine

Apple M4, 16 GB, macOS (Darwin 25.2.0), Chrome 159 headless in a throwaway profile. WebGPU adapter: **Apple M4, metal-3, hardware** (`isFallbackAdapter: false`). Other desktop apps were open and busy during the run (load average 8.4 at the start of the GPU part), so timings include some interference.

## Compiler optimization, on against off

Same source, same input, interleaved runs of 3,000 ticks. The final state is identical: yes, for both programs.

| | Film off | Film on | Game off | Game on |
|---|---|---|---|---|
| Safety checks left in the code | 91 | 29 | 185 | 38 |
| Simulation tick, median µs | 0.05 | 0.046 | 12.554 | 7.733 |
| Simulation tick, p95 µs | 0.221 | 0.221 | 29.617 | 21.075 |
| View (culling, detail, draw lists), median µs | 219 | 192 | 236 | 211 |
| View, p95 µs | 517 | 456 | 593 | 570 |
| Code size, bytes | 22,989 | 28,547 | 27,413 | 33,605 |
| Full compile, ms | 1,987 | 1,901 | 1,503 | 1,515 |

The game's simulation runs **1.62× faster**, and 147 of its 185 checks are proved unnecessary.

## Compile and load

| | Film | Game |
|---|---|---|
| Compile from scratch | 1,901 ms | 1,515 ms |
| of which mesh detail levels and spatial index | 1,632 ms | 1,179 ms |
| Cold load to ready, fresh browser, including compile | 2,928 ms | 1,614 ms |
| Load without the compile | 113 ms | 101 ms |
| Output size | 11.6 MB, of which 28 KB code | 7.4 MB, of which 33 KB code |
| Meshes, vertices | 219, 177,353 | 120, 107,513 |
| Static objects, BVH nodes | 8,819, 2,047 | 7,503, 1,023 |

## Frame budget

Each program declares 16.6 ms, 1.5M triangles and 900 draws per frame, counting shadow passes. "Live" is the normal frame loop with real key and mouse events. GPU time is the timestamp span from the first pass to the last.

| | Frame interval median / p95 / max ms | GPU median / p95 ms | CPU median / p95 ms | Triangles, worst | Draws, worst | Budget |
|---|---|---|---|---|---|---|
| film 1280x720 | 16.7 / 16.8 / 33.4 | 5.5 / 10.6 | 0.5 / 0.9 | 0.72M | 387 | time met, triangles met, draws met |
| film 1920x1080 | 16.7 / 16.8 / 33.4 | 9.6 / 17.6 | 0.5 / 0.9 | 0.84M | 372 | time **missed**, triangles met, draws met |
| game 1280x720 | 16.7 / 16.7 / 16.8 | 5.3 / 9.7 | 0.5 / 0.8 | 1.42M | 346 | time met, triangles met, draws met |
| game 1920x1080 | 16.7 / 16.8 / 33.4 | 9.8 / 13.0 | 0.5 / 0.8 | 1.48M | 345 | time met, triangles met, draws met |

The film misses its time budget at 1080p. An earlier run the same day gave 17.7 ms and dropped some frames; the comparison run above gave 15.5 ms. At matched states its slowest frame took 14.2 ms, and an idle-machine control was unavailable. The cause remains unconfirmed.

Headless Chrome caps the loop at 60 Hz, so the interval shows only that frames were not missed. GPU time is the useful figure.

## Visibility and detail, on against off

75 frames per program. Every configuration draws the same state and camera, back to back in rotating order.

| | Film 720p GPU median / p95 ms | Film triangles, median | Game 720p GPU median / p95 ms | Game triangles, median | Game 1080p GPU median / p95 ms |
|---|---|---|---|---|---|
| culling + detail levels | 5.4 / 9.9 | 0.67M | 5.5 / 9.1 | 1.31M | 9.4 / 15.1 |
| culling only | 7.4 / 12.7 | 2.13M | 6.8 / 10.3 | 2.63M | 11.0 / 13.5 |
| detail levels only | 5.7 / 9.8 | 1.40M | 5.5 / 9.6 | 1.23M | 9.1 / 14.4 |
| neither | 14.6 / 20.3 | 10.29M | 10.2 / 13.5 | 7.52M | 14.4 / 17.7 |

"Detail levels only" looks cheap because the triangle budget still applies: without culling, the game had to coarsen to an error of up to 10.5 pixels to fit. With culling, the game needed at most 2.6 and the film never more than 1.0.

Image cost, five matched 720p frames per program, compared with full detail:

| | PSNR, dB | Pixels off by more than 16/255 |
|---|---|---|
| Detail levels, film | 33.82–40.15 | 0.598–1.662% |
| Detail levels, game | 33.47–38.74 | 0.645–3.855% |
| Culling, film | 56.98–86.49 | 0–0.017% |
| Culling, game | 67.3–85.61 | 0–0.001% |

Culling is not perfectly lossless because it also skips objects smaller than about a pixel.

## Software fallback (not GPU performance)

The same frames were drawn by SwiftShader, Chrome's CPU renderer, at 640×360, to check correctness independently of the Apple driver.

| | Adapter | Match with the hardware image | One frame plus readback |
|---|---|---|---|
| film | **software** (swiftshader) | 41.86 dB, 0.295% of pixels off by more than 16 | 702 ms |
| game | **software** (swiftshader) | 42.54 dB, 0.456% of pixels off by more than 16 | 461 ms |

## Problems the measurements exposed, now fixed

- Detail selection ignored material displacement, so calm water and the game's hazards lost the vertices their motion needs. One game frame was only 24.8 dB from full detail; it is now 38.1 dB. The compiler now rejects a displaced mesh that states no bound.
- Grass could not be simplified by edge collapse, and one game view exceeded its triangle budget. Coarser levels now drop whole blades, and shadow casters are chosen by shadow-map resolution.
- Ambient occlusion drew horizontal bands on slanted ground, and sun shafts left stair-stepped silhouettes. Both showed only in native 1080p screenshots; a regression test now covers the bands.
- A restart left old event data in memory, so the state was not byte-identical to a fresh start.

## Limits and what was not verified

- Tested on one Mac and one Chrome version. It ran headless and was driven by scripts; nobody has played or watched it by hand yet. Safari, Firefox, Windows, Linux, phones and touch input are untested. Headless and Node runs share the V8 engine, so bit-identical results on another engine are expected but unproven.
- Live runs lasted about 8 seconds each. Long sessions, thermal throttling and an otherwise idle machine were not measured.
- On this GPU, the first one or two heavy frames after creating a device can shade a few edge pixels differently (up to 33/255; in the film, 0.3% of pixels). SwiftShader does not, so this looks like the driver. Exact pixel tests wait for it to settle.
- There is no occlusion culling, no transparency and no audio. Point lights cast no shadows. Detail levels switch without blending, so small pops are possible.
- GPU code has no trap checks; out-of-range indices there follow WGSL rules.
- Every edit recompiles the whole program; there is no incremental build. Arrays are fixed-size and there are no generics.
- UE5 was a visual reference only. No comparison with it was made or is implied.

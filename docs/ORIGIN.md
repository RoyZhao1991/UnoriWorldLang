# Floating origins and nested frames

[std/planet](../lib/planet.wl) stores an address as three signed integer cells plus one local `vec3` in metres. Configure a power-of-two cell size when possible. With a one-metre cell, `move` maintains the local components in the half-open range [−0.5, 0.5). Supply the integer cells and the local offset separately at the source. A large coordinate that was rounded to one `f32` before import has already lost detail.

## 03.01 · Move the eye, keep landmarks fixed

[The independent program](../acceptance/03/03.01.wl) starts at cells (1,500,000,000, −1,250,000,000, 601,000,000) with subcell offsets. It keeps the beacon's address fixed. The eye moves for 4,096 ticks and then retraces the same steps. Draw positions use `p.offset(beacon, eye)`, so the renderer receives short vectors. A second point follows the eye with a (1, −2, 3) micrometre displacement. The program also outputs the result obtained by collapsing the X cell and local coordinate into one float.

The independent check observes 8, 4 and 16 cell crossings on the three axes over the round trip. The reference travel uses exact binary fractions. Across all 8,193 samples the local method reproduced all three displacement components exactly. The single-float X result stayed at zero even after four metres of travel. The maximum probe error measured 1.70 × 10⁻⁸ metres, with maximum projected centre error below 0.000031 pixels at 3840 × 2160. Reverse projection matched the outbound path exactly.

## 03.02 · Nest moving frames

[The second program](../acceptance/03/03.02.wl) combines a rotated root, turning bench, right-angle tool holder and probe. A child translation uses parent coordinates. A child rotation composes with the parent rotation. A child's positive uniform unit ratio multiplies the parent scale. `p.placeAt` maps a local point to an address. `p.local` performs the inverse. `p.resolve(root,tip)` produces a `Transform` that can be passed directly to `draw`.

The bench completes one turn in 720 ticks. The tip traversed 20 changes of cell. Against independent double-precision geometry, the maximum absolute world position error was below 0.000002 metres, the local round-trip error below 0.00000074 probe units and the projected sample error below 0.0004 pixels at 3840 × 2160. The first and last projected positions coincided exactly.

## Reproduce

```sh
node wl.mjs run acceptance/03/03.01.wl
node wl.mjs run acceptance/03/03.02.wl
node --test tests/origin-wl.test.mjs
```

Run each preview separately. The [tests](../tests/origin-wl.test.mjs) use the verifier, compare simulation state hashes with `-O0` on every tick and project the actual Wasm instance centres through their camera matrices. The reported errors are numerical measurements for these trajectories. They do not include GPU pixel coverage, rendering time or cross-device precision. The programs require no host-side coordinate conversion.

Use short movement increments and normalized orientation quaternions. Keep each cell coordinate within signed `i32` range. Distant relative vectors lose low bits when converted to `f32`. The tests check the sign and coarse scale of displacements spanning billions of cells. Micrometre detail is evaluated close to the floating eye. Uniform frame scales do not represent shear or anisotropic unit conversion.

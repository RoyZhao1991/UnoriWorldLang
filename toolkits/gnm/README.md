# GNM Body authoring kit

This optional adapter turns a pinned [GNM Body 4.0 model](https://google.github.io/GNM/body/)
and a JSON description into a WorldLang rig plus named controls. The language,
browser and renderer have no dependency on GNM, Python or NumPy. The adapter is
a Python and NumPy authoring tool, separate from the native WorldLang deformation
path. It does not train a model or require a generation service.

## Rebuild the clothed example

Run from the repository root using Python 3.12+ and Node 22+. The first two
installation commands that use the network fetch NumPy and the upstream model.
You can supply a local archive of the same digest and omit the fetch command.
After setup the entire build works offline.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r toolkits/gnm/requirements.txt
.venv/bin/python toolkits/gnm/body.py --model .venv/gnm_body.npz --fetch
.venv/bin/python examples/motion/make.py .venv/gnm_body.npz
npm run motion
```

Open [the standalone page](../../examples/motion/index.html) in a WebGPU browser.
The page includes a clothed character with a rotatable camera, actions, a joint
overlay and two material choices. The same motion and lighting drive both finishes.
The authored controls and clothing live under examples/motion. No original
model archive is needed for playback.

## Generate a reusable rig

```sh
.venv/bin/python toolkits/gnm/body.py --model .venv/gnm_body.npz \
  --spec examples/motion/identity.json --out actor.wlrig
```

This writes actor.wlrig and actor.wl. Use a fresh basename. The latter is
a module of JOINT_* and SHAPE_* indices including JOINT_COUNT and SHAPE_COUNT.
Import it as in [the example](../../examples/motion/main.wl). The example's
wardrobe and staging are a separate authoring step. This command generates
underlying geometry and control data only.

The optional spec uses named coefficients from identity_names and
expression_names in the pinned archive. Use identity for resting proportions,
height_m to uniformly rescale the result, and expressions to map short
identifiers to weighted sets of expression coefficients. Omit morph and its
state when exporting zero expressions. Set pad_m large enough for the greatest
displacement from rest. Export only the expression targets you use. Unknown
names are errors. To inspect available names locally, load the NPZ with
NumPy using allow_pickle=False. Generated controls are ordered by the model
and then by the JSON expression keys.

The adapter exports 64 pose controls and 28 twist adjustments, including
corrections on four control rows. The uncorrected transform still drives children.
It uses linear blend skinning and sparse morph targets. It does not solve IK,
cloth dynamics, collisions or pose-dependent corrective shapes. Large
rotations can produce artifacts. Verify motions at their extremes.

See [NOTICE](NOTICE) for the upstream model and MIT component, and
[LICENSE](../../LICENSE) for the Apache terms. Keep the notices with
derived assets. The archive is pinned by repository revision and SHA-256
in body.py. No Google implementation or original weight archive is included.

## Coordinate frames and verification

GNM Body 4.0 accepts rotations in bone-aligned coordinates by default.
WorldLang uses parent-local deltas expressed in model-aligned rest axes.
When exchanging poses, convert GNM input with
`bone_aligned_to_world_aligned_rotations`, or use the inverse conversion
when evaluating a WorldLang pose in the reference implementation.
Passing the same numeric triples in both conventions is incorrect.

A local check used the example identity without height rescaling,
37,105 template vertices and 16 poses including rest. It compared Google
NumPy output with WorldLang's solvePose matrices and a CPU evaluation of
the weighted vertex positions, before wardrobe, UV splitting or rendering.
The maximum Euclidean difference was 1.12e-6 model units. This number does
not measure GPU image fidelity or validate every possible pose.

Each expression preset is a linear combination of 383 basis shapes.
For two presets, combining at build time reduced the dense coefficient
table from 170,534,580 to 890,520 bytes. For the same 16 mixtures, the
largest absolute coordinate difference was 6.99e-9. A local NumPy
microbenchmark used eight warm-up and forty measured calls in alternating
order. Median time was 3.835 ms for full-basis evaluation and 0.046 ms
for the two precombined targets. Both inputs were resident. This measures
one calculation on one machine. It excludes loading, skinning, drawing,
and changing the presets. A new arbitrary combination requires the basis
or another build. The browser ships sparse targets for the selected controls.

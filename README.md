# UnoriWorldLang

[简体中文](README.zh-CN.md) · [Language reference](docs/LANGUAGE.md) · [Verification scope](docs/IR.md) · [Measurements](REPORT.md) · [Apache-2.0](LICENSE)

**UnoriWorldLang** is an experimental programming language for real-time 3D animation and interactive worlds. It is an open-source component of **Unori**, published by [Roy Zhao](https://github.com/RoyZhao1991). It runs on its own without an account or the Unori client.

Write the scene, camera, simulation and controls in `.wl`. The compiler emits a WebAssembly module containing the program, WGSL shaders, meshes at several detail levels and a spatial index. The browser host handles input and submits drawing commands directly to WebGPU.

| [First Light at the Orrery](examples/orrery/main.wl) · 50-second film | [Skerry](examples/skerry/main.wl) · playable game |
| --- | --- |
| ![A mechanical solar system glows in a circle of standing stones](evidence/film-3.jpg) | ![A blue and gold ball on a grassy island](evidence/game-1.jpg) |

## Open an interactive page

[Download Binary Stars and open it offline](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/binary/index.html)

Use Node.js 22 or later on the **authoring** machine. There are no package dependencies.

```sh
git clone https://github.com/RoyZhao1991/UnoriWorldLang.git
cd UnoriWorldLang
node wl.mjs web examples/binary/main.wl --verify -o Binary.html
```

Open `Binary.html` in a modern browser, even offline. Share that one file. The viewer only needs a browser. [Binary Stars](examples/binary/main.wl) is a Chinese-language interactive orbital diagram. It works without WebGPU. Drag the slider to vary the mass ratio, distance or viewing angle. Drag the sky to rotate the view. Use the arrow keys to change chapters or adjust the slider, Space to pause and R to reset.

![Interactive orbital diagram with a mass slider and two stars](evidence/binary.png)

The two 3D examples require WebGPU. Build them the same way.

```sh
node wl.mjs web examples/orrery/main.wl --verify -o Orrery.html
node wl.mjs web examples/skerry/main.wl --verify -o Skerry.html
```

[Browser checks and limitations](docs/WEB.md) · [Vector primitives and controls](docs/LANGUAGE.md#drawing-vector-content)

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

Try changing `GRAVITY` in [the game](examples/skerry/main.wl). Reload the browser and jump again. The server recompiles the program on every page load.

## Test and measure

| Command | What it does |
| --- | --- |
| `npm test` | Runs the language tests and opens both examples in a disposable Chrome profile. The browser tests require hardware WebGPU. Set `CHROME` to your executable if needed. |
| `npm run verify` | Checks transformations of the typed intermediate representation for all three examples. See the [verification scope](docs/IR.md) for assumptions and exclusions. |
| `npm run bench` | Compares the current version with the frozen compiler and runtime in `baseline/`. This overwrites results in `evidence/`. Run it on an idle machine. |

## Command line

```text
node wl.mjs check   file.wl [--json]     errors and warnings only
node wl.mjs web     file.wl [-o page.html] [--verify]    offline interactive page
node wl.mjs build   file.wl [-o out.wasm] [-O0] [--verify]
node wl.mjs verify  file.wl [--json]     verify IR transformations and list checks
node wl.mjs run     file.wl [--port 8420] [-O0]
node wl.mjs exec    file.wl [--ticks 600]     run without a window and print the state
node wl.mjs inspect file.wl [--ir | --wgsl | --proofs | --meta]
```

`-O0` turns the optimizer off. `--verify` puts back any check whose removal cannot be proved.

## What is where

| Path | Contents |
|---|---|
| [docs/LANGUAGE.md](docs/LANGUAGE.md) | grammar, types, scope, events, time, effects, errors |
| [docs/IR.md](docs/IR.md) | typed IR semantics, what is verified and what is trusted |
| [REPORT.md](REPORT.md) | measurements, evidence and limits |
| `examples/binary`, `examples/orrery`, `examples/skerry` | the diagram, film and game; `examples/shared` is a mesh module both import |
| `src/` | lexer, parser, checker, IR, optimizer, WebAssembly and WGSL output, mesh detail and BVH |
| `verify/` | independent checker for the optimizer: exact semantics, solver, certificate checker, validator; not used by `src/` or `runtime/` |
| `lib/` | standard library and the visibility code, written in UnoriWorldLang |
| `runtime/` | browser host and WebGPU renderer; knows nothing about either program |
| `tests/` | test suites, Chrome driver, benchmark |
| `baseline/` | the first version, frozen, only for the speed comparison |

## License

Copyright 2026 Roy Zhao. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

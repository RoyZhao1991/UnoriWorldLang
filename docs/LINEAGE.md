# Identity and provenance in WorldLang

[std/lineage](../lib/lineage.wl) stores a directed acyclic graph, view bindings and interaction state in ordinary WorldLang simulation memory. A program can create, query, select and rebind records using only `.wl`. The module compiles to Wasm and works offline, including in a headless simulation without a browser or GPU.

```wl
use g from "std/lineage" with {RECORDS:32, EDGES:64, BINDINGS:16}
output sum:f32=0.0
on start {
  g.origin(101,11,12.0)
  g.origin(102,12,18.0)
  g.merge(103,101,102,1,g.get(101).value+g.get(102).value)
  g.bind(103,g.View{scene:2,kind:g.CHART,key:4})
  g.focus(103)
  let n=g.origins(g.focused())
  for i in 0..n {sum+=g.get(g.result(i)).value}
}
on view(_a){
  text(vec2(32.0,54.0),24.0,vec4(1.0),LEFT,"{g.count()} sources    sum {sum:.1}")
}
```

The two sources yield 30. Use `on start`, `on tick`, pointer, key or event handlers for mutations and graph traversals. Read the results in `on view`. Every mutating operation that returns a boolean reports success. Examples with known inputs omit some checks. For user-supplied data, handle a false return before proceeding.

## Identity, storage and lifetime

A plain `use g from "std/lineage"` shares one graph among importing modules. A configured import with `with {}` makes an independent graph. The default limits per graph are 256 records, 512 directed edges and 512 simultaneous view bindings. Set each limit with a positive integer literal. Allocate for the largest history you intend to retain. Memory use is linear in these limits. Nothing in this module allocates per query.

Records have unique, positive `i32` IDs. Zero means absent. Source and operation codes are also positive integers chosen by the program. Keep a dictionary of labels or additional data in program state as needed. `g.Record` carries `id`, `source`, `operation`, a single `f32` measurement named `value` and the number of direct `inputs`. Source is zero for a derived row. Operation is zero for a root. Use integer side data for exact money or other exact counts. Recording a transform requires the author to define its operation code and resulting value.

IDs and edges are immutable once committed. Deleted or replaced visuals can release their binding slots. A full graph rejects new records. `restart()` reinitializes simulation state and reruns `on start`. Recreate the same IDs deterministically for replay. Identifiers are local to the graph, with no automatic synchronization to the host's string-keyed `universe.records` inspector or automatic import of GPU picks. A program can store the integer ID alongside a simulation object and feed the graph a view key from its own event logic.

## Building and traversing a graph

| Operation | Meaning |
|---|---|
| `origin(id, source, value)` | Insert a root |
| `derive(id, ancestor, operation, value)` | Insert a new value with one parent |
| `inherit(id, ancestor, operation)` | Copy the parent's value and interaction state to an independent child. Focus and bindings remain with the parent |
| `split(ancestor, operation, a, x, b, y)` | Atomically create children a and b with values x and y |
| `merge(id, a, b, operation, value)` | Insert a child of two distinct existing records |
| `size()`, `has(id)`, `get(id)` | Read count, existence or a copy of a record. A missing record has ID zero |
| `parent(id, n)` | Read the nth parent in insertion order or zero |
| `trace(id)` | Visit the seed and all ancestors, returning the result count |
| `origins(id)` | Visit distinct roots, including the seed if it is a root |
| `descendants(id)` | Visit distinct descendants, excluding the seed |
| `count()`, `result(n)`, `via(id)` | Read the last query size, nth result ID, or one step from a visited record toward the seed. A miss returns zero |

For arbitrary fan-in and fan-out, call `begin(operation)`, `include(parent)` once per parent and `produce(id,value)` once per output, then `commit()`. Each output has every input as a parent. A batch with P inputs and Q outputs consumes Q records and P×Q edges. One transaction may be open per graph. At least one input and one output are required. Unknown or duplicate parents, duplicate outputs, invalid codes or capacity overflow reject the batch and discard staged rows. `cancel()` also discards it. A nested begin or convenience insertion cancels the pending batch and returns false. Pending outputs cannot be read or used as parents, so a cycle cannot be created.

Queries use a preallocated breadth-first queue and generation marks. Cost is proportional to reachable records plus traversed edges, with one full mark reset on counter wrap. Converging paths yield a single result per ID. `via` retains one shortest path, even through non-root intermediates of an origins query. Use `parent` to enumerate alternative paths. A subsequent query replaces the previous result, including on a missing seed. Edges added after a query appear when it is rerun. Numeric record lookup uses open addressing. Expected cost is constant, with a linear worst case for colliding IDs.

## Views and interaction

The tuple `g.View{scene:1,kind:g.PARTICLE,key:42,generation:3}` describes one representation. Scene and generation default to zero and must be nonnegative. Keys are signed integers. Kind is positive. Built-in kinds include `MODEL`, `PARTICLE`, `INSTANCE`, `TEXT`, `CHART`, `NODE`, `TABLE` and `TAG`.

- `bind(id,v)` associates the tuple with one record. Rebinding to the same owner succeeds. A second owner is rejected. `unbind(v)` frees the binding slot.
- `resolve(v)` checks every component, including generation. It returns the stable ID or zero. Remove the old tuple and increase the generation when recycling a slot. Two generations can coexist if both tuples remain registered.
- `locate(id,scene,n)` selects the nth view of a record in reverse registration order. Scene −1 searches all scenes. A miss has kind zero.
- `focus(id)` selects a single focus. Zero clears focus. `focused()` reads it. `select(id,active)` toggles one selection independently. Multiple selected records may coexist.
- `interaction(id)` reads a copy of `g.Interaction{selected:bool,flags:i32,data:vec4}`. `update(id,item)` replaces it. These fields remain tied to the record across unbinding, scene changes and representation replacement. The author determines their meaning and draws the view.

## Reproduce the checks

Each program exposes `ok`, which should be 1 after initialization. The chapter and selection examples also respond to input.

| Program | Demonstration |
|---|---|
| [05.01](../acceptance/05/05.01.wl) | Stable sparse IDs and rejection of a retired particle generation |
| [05.02](../acceptance/05/05.02.wl) | Left and Right move through node, bar and text chapters. R replays |
| [05.03](../acceptance/05/05.03.wl) | A mesh, particle, label and chart share an ID |
| [05.04](../acceptance/05/05.04.wl) | Split, derive, merge, inherit and update the parent independently |
| [05.05](../acceptance/05/05.05.wl) | Get affected descendants and follow source 101 through operations 1, 2 and 3 |
| [05.06](../acceptance/05/05.06.wl) | Click to select. Space replaces the representation with the same focus and controls |
| [05.07](../acceptance/05/05.07.wl) | Locate six distinct source rows in two scenes after merging seven inputs |

```sh
node wl.mjs exec acceptance/05/05.07.wl --ticks 1
node wl.mjs web acceptance/05/05.02.wl --release --verify -o chapter.html
node --test tests/lineage-wl.test.mjs
SAMPLES=101 node tests/lineage-bench.mjs
```

The tests compare optimized and unoptimized Wasm state and emitted HUD commands. They replay keys and pointer input, check mesh counts and exercise collision, rollback, capacity, invalid-input and effect boundaries. They do not compare rendered GPU pixels.

The benchmark alternates the earlier host graph and the pure WorldLang implementation. Both traverse the same balanced merge tree, resolve a generation-specific particle view for each source, count matches and sum the original measurements. Every iteration must match these results. Default input size is 512 roots. Set `ROOTS` to a power of two from 4 to 4096. The old API returns cloned snapshots, while the new code reads typed rows in place. These are warm CPU query times with different return representations. They provide no evidence about a rendering engine or frame rate.

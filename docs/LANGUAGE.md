# UnoriWorldLang reference

See [GPU arrays, compute stages, clouds and world state](UNIVERSE.md), [spatial and camera libraries](SPATIAL.md) and [cinema controls](CINEMA.md) for optional world features.

For the optional top-level presentation declaration, see the [syntax, types, defaults, units, contracts and migration guide](story/API.md) and [player protocol](story/HOST.md). Ordinary programs keep their existing entry points.

UnoriWorldLang (`.wl`) describes a real-time 3D world: its geometry, materials, simulation, input, camera work and time.
One source compiles to one self-contained WebAssembly file holding the logic, the generated WGSL shaders, mesh data, parametric surface functions, detail levels, and the spatial index.

For full-strength reflection of authored scene materials, `cinema {reflection:"scene",reflectionLayers:2}` infers the material and medium flags from reachable placements. Budgets and optional cloud and environment contributions remain explicit. Numeric `reflection` retains its previous behavior. Run `node wl.mjs catalog cinema.reflection` or see [scene reflection](CINEMA-INTENT.zh-CN.md).

## A complete program

The test suite compiles and runs this block.

```wl
program "Bouncing ball" { tick_rate: 120hz, triangles: 200000, draws: 50 }

use noise from "std/noise"

const FLOOR: f32 = 0.0
state height: f32 = 4.0
state speed: f32 = 0.0
state hits: i32 = 0
event Bounced(force: f32)

on tick(dt) {
  speed -= 9.8 * dt
  height += speed * dt
  if height < FLOOR + 0.5 && speed < 0.0 {
    height = FLOOR + 0.5
    emit Bounced(-speed)
    speed = -speed * 0.8
  }
}
on key "Space" down { speed = 6.0 }
on Bounced(force) { if force > 0.5 { hits += 1 } }

mesh Ball {
  let n = 16
  for j in 0..n + 1 { for i in 0..n + 1 {
    let a = f32(i) / f32(n) * TAU
    let b = f32(j) / f32(n) * PI
    vert(vec3(sin(b) * cos(a), cos(b), sin(b) * sin(a)) * 0.5)
  } }
  for j in 0..n { for i in 0..n { let k = j * (n + 1) + i; quad(k, k + 1, k + n + 2, k + n + 1) } }
}
mesh Slab { let a = vert(vec3(-5.0, 0.0, -5.0)); vert(vec3(-5.0, 0.0, 5.0)); vert(vec3(5.0, 0.0, 5.0)); vert(vec3(5.0, 0.0, -5.0)); quad(a, a + 1, a + 2, a + 3) }

material Paint {
  surface(f) { return Surface { albedo: f.tint.xyz * (0.7 + 0.3 * noise.value3(f.local * 9.0)), normal: f.normal, rough: 0.4 } }
}
timeline orbit: 10s { track angle: f32 linear { 0s => 0deg
    10s => 360deg } }

world { place Slab with Paint at translate(vec3(0.0)) tint vec4(#6f8f5a, 1.0) }

on view(_alpha) {
  let a = orbit.angle(now() % orbit.duration)
  camera { eye: vec3(sin(a) * 8.0, 4.0, cos(a) * 8.0), look: vec3(0.0, 1.0, 0.0), fov: 45deg }
  sun { dir: vec3(0.4, 1.0, 0.3), color: vec3(3.0, 2.8, 2.5) }
  draw Ball with Paint at translate(vec3(0.0, height, 0.0)) tint vec4(#e0663a, 1.0)
  text(vec2(24.0, 24.0), 20.0, vec4(1.0), LEFT, "Bounces {hits}")
}
```

## Phases and effects

Every block runs in one phase, and the compiler rejects anything a phase may not do. The check follows calls through functions and modules, and the error lists the call path.

| Phase | Blocks | Runs | May do |
|---|---|---|---|
| compile time and GPU | `patch` | compiler sampling and on-demand GPU grids | pure map from a pair of coordinates to a position |
| compile time | `mesh` | in the compiler | build geometry |
| compile time | `world` | in the compiler | `place` static objects |
| simulation | `on start`, `on tick`, `on key`, `on pointer …`, `on touch …`, `on <event>` | fixed steps, WebAssembly | read and write state, `emit`, `restart`, `print` |
| view | `on view` | once per displayed frame, WebAssembly | read state, set uniforms, `draw`, scene statements, HUD |
| GPU | `surface`, `displace`, `varying`, `sky` | per pixel or vertex, WGSL | read uniforms, storage and stage inputs |

| GPU compute | `compute` | `start`, `tick`, `frame` or `manual` | read storage and write one destination |
| CPU transfer | `readback` | after start or fixed tick kernels | copy explicitly selected elements into state |
| execution | `checkpoint`, `observe` | tick boundary or frame report | save and restore state or expose measured costs |

An ordinary view cannot write the simulation. A program may opt into [synchronization and performance observations](EXECUTION.md).

## Lexical rules and grammar

Comments start with `//`. A newline or `;` ends a statement. A line continues inside `( )` and `[ ]`, after an operator or comma, and before a line that starts with a binary operator or `.`.

- Integers: `12`, `0xff`, `1_000`. Floats need a dot or exponent: `1.0`, `2e-3`.
- Units produce `f32`: `2s`, `250ms` (seconds), `90deg` (radians), `60hz`, `3m`.
- Colours: `#rrggbb` is an sRGB colour converted to a linear `vec3`.
  For 2D drawing and display values, `use color from "std/color"`.
  `color.rgba(#70efe2,0.9)` converts linear RGB to display sRGB and adds
  a straight, unencoded alpha channel. Use `color.srgb(linearRGB)` and
  `color.linear(displayRGB)` for the two directions of the transfer
  function on a `vec3`. Inputs are clamped to [0,1] per component,
  including alpha. Keep HDR scene lighting in linear space. Existing
  vector constructors and drawing commands keep their component values.
- Strings: `"score {score} time {t:.1}"`. String literals can supply compile-time metadata and labels, and arguments of `text`, `print` and `key`.

```ebnf
module    = { decl } ;
decl      = uniform | [ "pub" ] ( use | typeDef | const | state | struct | fn | event | on | mesh | patch | material | sky | timeline | world | program | spline | part | texture | port | presentation | storage | compute | readback | checkpoint | observe | reside | cloud | universe | cinema ) ;
port      = "input" NAME [ ":" type ] "=" expr [ "with" properties ]
          | "output" NAME [ ":" type ] "=" expr ;
properties = "{" property { "," property } "}" ;
property   = NAME ":" literal | "choices" ":" [ NAME "." ] NAME [ "." "indices" ] ;
storage   = "storage" NAME ":" type [ "from" NAME ] ;
compute   = "compute" NAME ( names rate "->" NAME block | rate "->" NAME "=" "argsort" "(" NAME [ "." NAME ] [ "," ( "ascending" | "descending" ) ] ")" ) ;
rate      = "start" | "tick" | "frame" | "manual" ;
readback  = "readback" ( "start" | "tick" ) "->" NAME "=" NAME "[" ( INT | NAME ) "]" [ "when" NAME ] ;
checkpoint = "checkpoint" "when" NAME "restore" "when" NAME ;
observe   = "observe" NAME ;
reside    = "reside" NAME "when" NAME "->" NAME ;
use       = "use" NAME "from" STRING [ "with" "{" { NAME ":" expr sep } "}" ] ;
typeDef   = "type" NAME "=" NAME ;
const     = "const" NAME ( [ ":" type ] "=" expr | ":" "[" type [ ";" expr ] "]" "=" rows ) ;
rows      = "[" row { "," row } [ "," ] "]" ;
row       = [ ( NAME [ STRING ] | STRING ) ":" ] ( expr | "(" expr "," [ expr { "," expr } [ "," ] ] ")" ) ;
state     = "state" NAME ( [ ":" type ] "=" expr | ":" "[" type [ ";" expr ] "]" "=" rows ) ;
uniform   = [ "@view" [ "(" NAME ")" ] ] [ "pub" ] "uniform" NAME [ ":" type ] "=" expr ;
struct    = "struct" NAME "{" { NAME ":" type [ "=" expr ] sep } "}" ;
fn        = "fn" NAME "(" [ parameter { "," parameter } ] ")" [ "->" type ] block ;
parameter = NAME ":" type [ "=" expr ] ;
event     = "event" NAME "(" [ NAME ":" type { "," NAME ":" type } ] ")" ;
on        = "on" ( "start" | "tick" "(" NAME ")" | "view" "(" NAME ")" | "key" STRING ( "down" | "up" )
          | "pointer" ( "move" | "down" | "up" | "wheel" ) names
          | "touch" ( "move" | "down" | "up" | "cancel" ) names | [ NAME "." ] NAME names ) block ;
names     = "(" [ NAME { "," NAME } ] ")" ;
mesh      = "mesh" NAME ( block | "[" expr "]" "(" NAME ")" block | "from" STRING ) ;
patch     = "patch" NAME [ "[" expr "]" ] names [ "spans" "(" expr "," expr ")" ] block ;
material  = "material" NAME "{" "surface" "(" NAME ")" block [ "displace" "(" NAME ")" block ] "}" ;
sky       = "sky" "(" NAME ")" block ;
world     = "world" block ;
program   = "program" STRING "{" fields "}" ;
timeline  = "timeline" NAME ":" expr "{" { "cue" NAME "at" expr | track } "}" ;
track     = "track" NAME ":" type [ "linear" | "smooth" | "spline" | "step" ] "{" { [ "cut" ] expr "=>" expr sep } "}" ;

type      = "f32" | "i32" | "bool" | "vec2" | "vec3" | "vec4" | "quat" | [ NAME "." ] NAME | "[" type ";" expr "]" ;
block     = "{" { stmt end } "}" ;
stmt      = ( "let" | "var" ) NAME [ ":" type ] "=" expr
          | expr ( "=" | "+=" | "-=" | "*=" | "/=" ) expr
          | "if" expr block [ "else" ( block | if-stmt ) ] | "while" expr block | "for" NAME "in" expr ".." expr block
          | "break" | "continue" | "return" [ expr ] | "emit" call
          | "restore" NAME { "," NAME }
          | ( "draw" | "place" ) NAME [ "[" expr "]" ] "with" NAME "at" expr [ "tint" expr ] [ "radiance" expr ]
          | ( "camera" | "sun" | "light" | "fog" | "grade" ) "{" fields "}" | call ;
expr      = binary operators, loosest first:  ||  &&  == !=  < <= > >=  |  ^  &  << >>  + -  * / %  then unary - !
primary   = literal | NAME | "(" expr ")" | components | expr "." NAME | expr "[" expr "]" | expr "(" args ")"
          | TYPE "{" fields "}" | "if" expr "{" expr "}" "else" ( "{" expr "}" | if-expr )
          | "[" expr { "," expr } "]" | "[" expr ";" expr "]" ;
components = "(" expr "," expr { "," expr } [ "," ] ")" ;
fields    = { NAME ":" expr sep } ;   sep = "," | NEWLINE ;   end = NEWLINE | ";" ;
```

Comparisons do not chain. `material`, `mesh`, `world` and the other declaration words that are not listed as statements are contextual, so they stay usable as names.

An upper bound in a `for` loop is exclusive. A conditional can produce a value. Both branches must agree on its type.

<!-- wl lookup: for, in, let, var, if, else, return -->
```wl
fn absoluteSum(n:i32)->i32{
  var sum=0
  for i in 0..n {
    let x=i-2
    sum+=if x<0 {-x} else {x}
  }
  return sum
}
```

## Function parameter defaults

Ordinary and exported functions can give the last consecutive parameters default values. Parameters still have declared types. Omit a suffix of arguments or supply values positionally. Event payloads, parts and entry points keep their fixed signatures.

<!-- wl lookup: fn, on tick, ms -->
```wl
const base=125ms
fn travelled(speed:f32,dt:f32=base*2.0,gain:f32=1.0)->f32{
  return speed*dt*gain
}
output meters=0.0
on tick(dt){meters+=travelled(4.0,dt)}
```

Here `travelled(4.0)` returns 1.0. The compiler evaluates defaults in the declaring module, including the configured values of that module instance. Function parameters and caller locals are outside this scope. The accepted forms are finite compile-time scalar expressions, colours and vector or quaternion constructors with constant components. A default cannot read state or run user code. Invalid defaults are diagnosed even on unused functions. Omitted arguments become literals before effect analysis, differentiation and CPU/GPU lowering. Generated equation helpers inherit defaults after the first parameter. An unknown, seed or solver tolerance that appears in a helper signature is always required.

## Types and values

A top-level `const`, `state`, `uniform`, `input` or `output` can omit its type when the initializer fixes it by syntax. Integer literals infer `i32`, floating and unit literals infer `f32`, and numeric literals can have a leading minus. Booleans infer `bool`, colours infer `vec3`, and `vec2`, `vec3` and `vec4` constructors infer their named type. Parentheses preserve inference. The declared type is determined before a configured import replaces an option. Constructors still check their arguments. Local inference and function signatures retain their existing rules.

For `const` and `state`, a named record initializer also determines the type. Both `state cursor=Point{x:1.0}` and `const start=geo.Point{x:1.0}` use the exact named struct and its declared defaults. A qualified name must be public in the selected module instance. Braces on an alias for a primitive report `E0212`. An explicit type remains useful to hold the declaration fixed across edits. Ordinary calls, references to another value, conditional expressions and positional fields do not supply a top-level record type.

Other initializers, including identifiers, array expressions and calls to ordinary functions, require explicit top-level types.

`wl check file.wl --context Point` finds the written constructors, including those in functions and event handlers. An inferred type adds no separate annotation site. For compute programs with immutable buffers, changing even a type annotation can change the source identity stored in the checkpoint schema. Use a snapshot from the same build.

<!-- wl lookup: const, state, input, output, uniform -->
```wl
const interval=250ms
state show=true
input offset=vec2(0.0)
output progress=0.0
uniform accent=#6bd7c2
```

- Scalars `f32`, `i32`, `bool`. Vectors `vec2`, `vec3`, `vec4` with swizzles (`v.zyx`). `quat` rotates with `*`.
- `struct` values are copied. Fields may have defaults; a missing field without one is an error.
- Arrays `[T; N]` have a fixed length and exist only as `state` or `const`. Pass an index, not the array.
- There are **no implicit conversions**. Write `f32(i)`, `i32(x)` (truncates, saturates, NaN gives 0). Integer zero has no sign. For example, `bits(f32(i32(-0.25)))` is 0 even in a constant or a parameter default. A floating-point `-0.0` retains its sign until converted to an integer.
- `i32` arithmetic wraps modulo 2^32. `/` truncates toward zero and stops the program for a zero divisor and for `-2147483648 / -1`; `-2147483648 % -1` is 0. `f32` is IEEE single precision: no trap, division by zero gives an infinity or NaN.
- Every `const`, `state`, `uniform` and local needs an initial value. Nothing is uninitialised.
- `let` is immutable, `var` is mutable, parameters and loop variables are immutable.

Convert the result of `round` to `i32` explicitly if it is used as a count. The second function returns the fraction of the count in a positive total.

<!-- wl lookup: i32, f32 -->
```wl
fn nearest(x:f32)->i32{return i32(round(x))}
fn fraction(count:i32,total:i32)->f32{return f32(count)/f32(total)}
```

### A binding evaluated for each view

<!-- wl lookup: @view -->
```wl
state phase=0
on tick(dt){phase+=1}
@view uniform tint=vec3(level,0.2,0.6)
@view(a) uniform level:f32=(f32(phase%60)+a)/60.0
sky(d){return tint}
on view(a){print("{level}")}
```

`@view` makes the uniform read-only and gives it a defining expression. The optional name receives the same f32 interpolation fraction as an `on view` parameter. Its scope is this expression. An explicit type is required wherever normal declaration inference needs one. Scalars, vectors and quaternions use the ordinary uniform layout.

Each invocation of the view evaluates each binding once, after frame setup and before any authored view handler. Direct and indirect dependencies on other bindings determine the order, including across imports. Independent bindings enter a queue in module and declaration order. Newly ready ones join its tail. Initialization clears the slots to zero. No binding runs during scene baking, initialization or simulation. A failed evaluation traps at the ordinary source location.

Bindings can read simulation state, inputs, outputs, samples, imprint data and other `@view` uniforms. They cannot read an ordinary uniform, write state, issue drawing or print commands, or depend on a cycle. These checks follow helper calls. `E0490` identifies a cycle or a manual dependency. For conditional updates, previous-frame values, or an authored write order, keep an ordinary uniform with explicit assignments. Use `--context` for the definition and `wl inspect <file.wl> --impact name --through` for the data dependencies.

### Vector components in a known type

When a target supplies a specific `vec2`, `vec3` or `vec4`, a parenthesized list can supply one scalar per component. A trailing comma is optional. The same vector constructor is used for CPU and GPU evaluation, with each component evaluated once in order.

<!-- wl lookup: type, vec2, camera, on view -->
```wl
type Point=vec2
const anchors:[Point]=[(28,26),(72,54)]
fn shift(p:Point,delta:Point=(0,1))->Point {
  return (p.x+delta.x,p.y+delta.y)
}
on view(a){
  let target:Point=if a>0.5 {(72,54)} else {anchors[0]}
  text(shift(target),20.0,(1,1,1,a),LEFT,"Axis")
  camera{eye:(1,2,5),look:(0,0,0)}
}
```

The expected type can come from an explicit declaration, a record or scene field, a typed array element, a resolved function parameter, an assignment or a return value. Both branches of a conditional inherit it. An integer literal of magnitude at most 16,777,216 inside the list is a direct `f32` component. Unary minus preserves negative zero.

An integer expression in a component list can also supply an exact `f32` when the checker proves that every intermediate and result stays within ±16,777,216. The proof follows integer literals, immutable local bindings, conditional alternatives, unary minus, addition, subtraction and multiplication. Each operator still uses integer semantics. Only the final value is converted, exactly as in an explicit `f32(...)`. In particular an integer local holding zero converts to positive zero. The checker considers both alternatives and does not assume a relationship between independent conditions. Evaluation order and the number of evaluations stay the same.

```wl
fn point(wide:bool)->vec2{
  let start=if wide {52} else {420}
  let spacing=if wide {408} else {204}
  return (start+2*spacing,if wide {101} else {50})
}
```

Mutable locals, loop indices, inputs, parameters, calls, division, shifts and unproved results still need an explicit conversion here. Scalar argument types and explicit vector constructors keep their existing rules. In a shader, a labelled constant array may also be indexed using this proof when every possible index is in bounds. For example `let i=if positive {2} else {0}` safely selects `table[i+1]` for a four-element table. Unknown bounds still require a guard such as an explicit clamp.

Grouping `(x)` is unchanged. Use an explicit constructor where no vector type is known, for broadcasting, for concatenating vectors or to resolve a polymorphic operation. For example, write `let p=vec2(1.0,2.0)` or `let p:vec2=(1,2)`. A positional record row in a constant table keeps its declared field types. Diagnostic `E0486` locates a missing vector context, width mismatch, inexact literal or incompatible component.

Operators work on equal types, plus vector with `f32`. `quat * vec3` rotates; `quat * quat` composes.

#### Initialization dependencies

Constant arrays can read other constant arrays regardless of declaration order.
The compiler resolves the types first, then follows reads through scalar
constants, field defaults, indices, and pure functions. A use of `len` needs
only the shape. Initialization stores follow these dependencies without
changing the storage addresses of existing declarations. A variable cycle
whose absence cannot be proved is diagnosed as E0208, including the closing
reference and the participating declarations. Move feedback into a simulation
step when it depends on the previous value.

```wl
const reference:[i32;2]=[fetch(1),fetch(0)]
fn fetch(i:i32)->i32{return values[i]}
const values:[i32;2]=[11,17]
state working:[i32;2]=reference
```

Here `working` starts at `[17,11]` on each reset and has independent storage.
Functions can return an element. A function cannot return an entire array,
and a conditional expression must select individual elements. GPU constant
array initializers must expand without user function calls, including calls
in record fields and indices. A GPU use of `len(reference)` needs no values.

### Row names and mutable arrays

Every row of a `const` or `state` array can have an identifier scoped to that declaration. Use a name on every row or on none of them. Display labels are optional and independent of those names. Keep the same set of columns throughout the literal. Names and labels must each be unique. A list of values can infer its fixed length. A declared length such as `[bool;3]` also checks the count.

<!-- wl lookup: .index -->
```wl
const density:[f32]=[
  steel "钢":7850.0,
  water "水":998.0,
  glass "玻璃":2460.0,
]
state lit:[bool]=[dial:true,inner:true,outer:false]
@choices(density.labels) @keys("KeyN") @reset("KeyR")
output selected:i32=density.index.water
output reading=0.0
on key "Digit2" down {lit[lit.index.outer]=!lit[lit.index.outer]}
on tick(dt){reading=density[selected]}
```

`density.index.water` resolves to the current zero-based position at compile time. It follows the named row when a source edit moves it, and has no dependency on the displayed word. A literal index such as `density[1]` always selects by position. No runtime name lookup or extra storage is required. Use the ordinary import qualifier for public arrays. Struct fields called `index` keep their original meaning.

These names describe the source declaration. They do not turn numeric selections into durable identifiers across different program builds. A mutable array keeps ordinary indexed reads and writes, initialization, bounds checks and reset semantics. Its shape and labels are known before execution. The compiler can evaluate `len(lit)` as a constant without reading or freezing the array's values. `wl inspect file.wl --impact lit` separates static uses of this metadata from runtime state access. `E0487` identifies a duplicate or missing row name.

### Constant rows and labels

A nonempty array literal on a `const` declaration can infer its fixed length from its rows. Plain values such as `const levels:[i32]=[2,5,8,]` work without labels. Each row may also have a distinct, nonblank literal label. Label every row or none. For a labelled table you can write `[T; N]` to check a specific length.

<!-- wl lookup: struct, sky, len -->
```wl
struct Station { delay:f32, tint:vec3 }
const stops:[Station]=[
  "北港":(0.5,#6bd7c2),
  "南港":Station{delay:1.0,tint:#ffbf7d},
]
@choices(stops.labels) @keys("KeyN") state current=0
uniform shown=0
on tick(dt){print("{current.label} {stops[current].delay:.1}")}
on view(a){
  shown=current
  camera {eye:vec3(0.0,1.0,5.0),look:vec3(0.0)}
}
sky(d){return stops[clamp(shown,0,len(stops)-1)].tint}
```

- In a labelled or length-inferred literal, `(a,b)` supplies every struct field in declaration order. A single field needs `(a,)`. Parentheses without a comma group an expression. Named constructors retain their defaults. Both a row and the array may have a trailing comma.
- Row values must be finite compile-time scalars, colours, vector constructors or records of these values. Runtime calls and reads of array storage are rejected in these initializers. Ordinary `[T; N]` arrays and repetitions retain their existing rules.
- Labels are compile-time text. `@choices(stops.labels)` shares their order with the existing choice domain. Values are zero-based positions, so reordering rows changes their meaning. Bool choices use two rows and i32 choices use 2 to 256. `wl inspect file.wl --impact current` shows which source rows supplied the choices. Use `"{stops.labels[i]}"` to format a row label directly. A normal field, variable or imported array named `labels` keeps its meaning.
- Direct CPU indexing, including label lookup, traps outside `0..len(stops)-1`. The existing `"{current.label}"` domain hint retains its `?` fallback for an explicitly assigned invalid position. Inputs retain their author-declared bounds and host ownership.
- A state or output with `@choices` also exposes the names as `"{current.labels[i]}"` in formatted text. This reads the label at an explicit zero-based i32 position. A boolean declaration has positions zero and one in declaration order. Only the index expression is evaluated at runtime. The choice names are metadata, so a saved reading can show its own name while the live selection changes. A constant outside the list is a compile error and a dynamic out-of-range index traps just as for a row label. Indexed labels do not accept decimal precision or boolean alternatives.
- GPU indexing of these new arrays needs a proven bound. Accepted forms include an in-range constant, a loop bounded by the length and an explicit `clamp` with constant endpoints, also through immutable locals. The compiler inserts no clipping. Choose the desired out-of-range policy in the program.

## Scope and modules

The debug state table keeps the short module name when unique. If two imports share a basename, inspect their state by the first alias path from the entry module. For example, `east/wave.wl` and `west/wave.wl` imported as `east` and `west` in `main.wl` expose `main.east.grid` and `main.west.grid`. An existing module name takes precedence over a generated path. The compiler prefixes `@` as needed to disambiguate a generated key. The entry module keeps its original name. Plain imports of one file still share one state allocation.

Blocks nest lexically and **shadowing is an error**. Module-level names may be used before their declaration. A file is a module. `use shapes from "../shared/shapes.wl"` imports it under an alias, and only `pub` names are visible as `shapes.ball`. Import cycles are errors. State can be read elsewhere but only written by its own module.

A plain import shares its state across callers. A configured import such as `use tank from "std/basin" with {NX:81,NZ:49,DX:0.1}` creates an independent instance at compile time. Use `with {}` to instantiate defaults. A module opts in with declarations such as `@option(2) pub const NX:i32=65`. The attribute sets the inclusive lower bound, defaulting to zero. The importer supplies nonnegative i32 or f32 literals of matching type. Ordinary dependencies remain shared. See [fields and particles](FLOW.md).

Standard modules: `std/noise` (hash, value, fbm, cells) and `std/random` (a seeded generator held in state, so runs repeat).

### Read-only edit context

For a mix of syntax and calls, try `wl docs '{"lookup":["for","round","CENTER","rect","@keys",".label"]}'` or send `{"docs":{"lookup":["on key","restore","@reset"]}}` to a session. The result combines installed declarations with short checked examples from the language and equation manuals. For an example, `at` names the first line of code and `matched` lists the indexed terms it covers. The snippet may need a view when used as a standalone program. Each example appears once per query even if several terms select it.

Lookup preserves case, trims surrounding whitespace and accepts an opening parenthesis after an identifier or attribute, such as `round(` or `@keys(`. Use `@keys` for an attribute, `.keys` for a property or `on key` for the handler. The index covers selected constructs. An entry in `missing` means there is no exact indexed match. Use a literal search to read surrounding explanations or find other spellings. The same `limit`, `take` and `offset` options as API queries apply. Use a separate `api` request to restrict the module.

When you know the names, ask for declarations directly. For example, `wl docs '{"api":["line","rect","text","LEFT"]}'` returns the installed signatures and defaults without reading the current project. A session accepts `{"docs":{"api":"record","file":"std/series"}}`. Names match exactly, including case. A list is a union. The optional `file` selects one installed module or `intrinsic`.

An `implicit` declaration is visible through the default core or runtime scope. Each `import` result needs the named module, for example `use pick from "std/selection"` to call `pick.rect`. A library location gives the module and one-based line of the declared name. Declarations show the library defaults before any import options are applied. The `intrinsic` source covers `text` and `print`, whose final argument is an interpolated literal or an `if` expression choosing between formats. It also exposes math signatures from the type checker.

For example, `wl docs '{"file":"intrinsic","api":["floor","mix","cross","length","bits"]}'` reads the signatures together. Within a signature, each `T` denotes the same type, chosen from the listed alternatives. In `mix(T, T, T|f32)->T` only the last parameter may independently use a scalar weight. These are signature descriptions. Use ordinary calls in the program, such as `mix(a,b,0.5)`. Use `wl docs` search for other intrinsics, language syntax and algorithm details. The `missing` list refers only to this query's coverage.

Results use the normal `limit`, `take`, `offset`, `next` and `required` pagination rules. Each signature stays intact. Library signatures keep their own response format in compact sessions. They do not grant an editable project location.

Start with a phrase when the symbol is unknown. `wl check examples/gauge/main.wl --find height` locates lines in the checked entry and its imported source files. `wl docs tick_rate` searches the installed reference without checking a program. `wl docs` lists the available manuals. In a live `check --session` use separate lines:

```jsonl
{"find":["height","level"]}
{"context":{"at":["dial.wl",2,8]}}
{"lines":["dial.wl",1,4]}
{"docs":{"file":"LANGUAGE.md","find":"tick_rate"}}
{"docs":{"lines":["LANGUAGE.md",11,20]}}
```

The `find` and `lines` objects also work inside `context` or as one-shot `--context` JSON. Search is case-sensitive literal OR, one result per physical line in module load order. Each `at` points to the leftmost match. Lines and UTF-16 columns start at 1. Use the returned relative filename for `file` or `lines`, with both endpoint lines included. Queries see current unsaved buffers. They do not open unrelated files, the standard library or generated material code. During an error, only modules reached so far are available and `ok` stays false. Shared source has one line per match even when several instances bind differently. Use the call site to disambiguate.

Source matches show complete lines without the line ending. Manuals default to previews around all matches, keeping 64 UTF-16 code units on both sides and expanding to grapheme boundaries. To choose the margin supply `around` on a search. A clipped preview includes the first column `from` and the full line `length`. Request `lines` to read complete conditions before editing. Both interfaces accept `offset` and `limit` as described below.

The `versions` object maps each returned filename to a digest of its entire current buffer. Copy the corresponding string into the optional `version` field of a session edit with `replace` or `text`. If that file has changed the check refuses the edit without touching the buffer. Other files may have changed independently. Recheck affected bindings after an edit.

For literal or range queries, `take` limits the number of matching lines on one page. A positive `take` and the serialized `limit` both apply. `full:true` requests unabridged lines with a fresh digest and cannot be combined with `around`. Line endings are LF or CRLF. A lone CR at the end of the buffer is part of the source line.

Add `--compact` to `wl docs`, `wl check --find`, `wl check --context` or `wl check --session` to group literal and range replies by file. Each `files` entry is `[name,digest,rows]`. Symbol and position queries keep their normal format. A row has one of the following forms.

| Row | Meaning |
| --- | --- |
| `[line,text]` | One or more complete consecutive lines, separated by LF, all at column 1 |
| `[line,column,text]` | A complete line with a match at this column |
| `[line,column,text,from,length]` | Preview beginning at `from` in a line of the given length |
| `[line,column,null,required]` | Retry this offset with at least the indicated limit |

For a sequential live client, `--session --reuse-lines` adds references to previously sent complete lines. A fresh file entry is `[name,digest,rows,id]` with a numeric dictionary id. A repeat is `[name,id,rows]`. Only a string digest can guard an edit. Keep one dictionary per connection, shared by source and manual reads. Each fresh entry replaces the old dictionary for that name. The server tracks at most 32 names and 4,096 complete line numbers per name. A row `[line,count]` refers to that many consecutive cached lines at column 1. A row `[line,column,0]` refers to a single cached line. Never cache a preview or a size notice.

Decode every reply with file entries in order, including replies with `ok:false` during editing. Reject an unknown id or referenced line. After a missed reply, discard uncertain state and request the affected file again with `full:true`. Clear the entire cache on reconnect. The [independent test reader](../tests/compact-reader.mjs) shows the wire format.

A version is required when referring to a range instead of a unique string. The following edit changes the first line's initializer and wraps existing lines 3 through 5. Supply the digest from your own buffer.

```json
{"version":"VERSION","replace":[[[1,13,1,14],"2"],[[3,5],{"wrap":["  if value<9 {","  }"],"indent":"  "}]]}
```

Four numbers denote a start line and column plus an exclusive end line and column. Equal endpoints insert text. Two numbers select whole lines inclusively without the final line ending. Replacement text is literal. For a whole-line range, `wrap` inserts one line before and one after the block using the file's first line ending or LF. Optional `indent` prefixes nonblank lines with the specified spaces or tabs. Existing blank lines and line endings stay unchanged. All anchors use the same original buffer. Invalid coordinates, a split grapheme, intersecting edits and multiple insertions at one point reject the batch. A successfully applied batch remains in memory even when the subsequent check reports errors.

Ask for a binding before changing it. `wl check examples/gauge/main.wl --context dial.height` returns the authored definition and both bound calls. The output named `height` is a different symbol. With `--session` send a separate JSON line for each query or edit. For example, to expose an amplitude parameter and then undo the change in memory, send the following lines.

```jsonl
{"context":"dial.height"}
{"file":"dial.wl","replace":[["height(t:f32)","height(t:f32,amplitude:f32=0.52)"],["0.52*sin","amplitude*sin"]]}
{"context":{"at":["dial.wl",2,8]}}
{"file":"dial.wl","text":null}
```

When a signature and its callers must change together, send one `edits` request. This example renames a function in the gauge and then restores both files. Each JSON line produces one check of the entire program.

```jsonl
{"edits":[{"file":"dial.wl","replace":[["fn height(","fn sampleHeight("],["level=height(","level=sampleHeight("]]},{"replace":[["dial.height(","dial.sampleHeight("]]}]}
{"edits":[{"file":"dial.wl","text":null},{"text":null}]}
```

List each resolved path once. Each entry accepts the usual `text` or `replace` change and its own optional `version`. Omit `file` to edit the entry module. A malformed entry, duplicate path, failed anchor or stale version rejects the entire list and reports a zero-based index. All accepted buffers stay in the session even if checking the new program reports diagnostics. This lets the next edit repair the exact snapshot described by a diagnostic. Session edits never write to disk.

For a client that queries the program immediately after each change, `wl check file.wl --session --semantic-cache=checks` also retains the last successful check. The first read-only query can reuse this snapshot after comparing all source and asset reads in their original order. A changed or unreadable input forces a new check. Edits and explicit `{}` checks always run. The default retention budget is 128 reads and 2,000,000 units in total, counting text in UTF-16 code units and binary inputs in bytes. These limits govern retained inputs, not heap usage.

This mode keeps the checked program in memory between requests. Use `--semantic-cache` for typed function reuse and reuse between consecutive read-only queries without keeping the checked program after every edit. Both modes preserve the same request and response formats. The compiler API accepts `{semantic:true,contextCache:'checks'}` in `createCheckSession` or `editSession`. For a query, `incremental.contextReused === true` reports a hit.

The one-shot `--context` argument also accepts a JSON array or object. A string names a symbol, a list selects multiple independent bindings, and an object selects by `symbol` (name or list), `at` (file, line, column), or `diagnostic` (zero-based index in the current check). Paths are relative to the entry's directory. Line and UTF-16 column numbers start at one. A position can only select a site in the checked graph. Ambiguous names or positions report candidates. Qualify with the module, an imported public alias, a containing function, or `presentation.` for an inline node.

`focus` identifies the target. Position queries label the match as `definition`, `reference` or `enclosing`. The last means the position lies within a declaration or control and has no more specific binding. `sites` give exact source fragments with a role and start position. A `repeated` fragment needs more context before `replace`. Sites may overlap. Recheck after edits. A query never changes the in-memory source. On a failed check, the response shows a current diagnostic and notes. If the requested position matches no diagnostic, `match` is `first error` and the returned diagnostic can be in another file.

The response is paged by whole sites. Set `limit` on the query object to bound a serialized page in UTF-16 code units (default 2600). For another page send `next` as `offset` on the same query and source version. A site too large for an empty page reports `required` and, when it fits, a function `signature`. Repeat from that offset with the larger limit. The ordered list of sites stays the same across page sizes. A summary too large for the budget reports `minimum`. Error messages may exceed a small limit.

This local output includes original source text. Diagnostics and imports can contain absolute paths. Review the result before sharing it. It shows checked references, guards, nearby producers and direct effects. The `risks` list includes assumptions of models called in the same scope. Sharing a scope alone does not establish data flow. Review host inputs, unbound prose, outside callers and rendered results separately. For transitive influence use `inspect --impact ... --through --to ...`.

### Reading a declaration outline

In `check --session`, send `{"lines":["main.wl",1,200],"outline":true}` to see a broad source range with ordinary function bodies folded. Add `"open":[46,92]` to show the complete functions containing those original source lines. A range over a single declaration stays complete. Headers, brace lines, comments containing `//`, attributed functions and event handlers stay visible. Only authored source range queries accept this option.

Each `folds` entry is an inclusive range of omitted line numbers. `total` and `next` count visible lines. For another page, keep the same selection and send `offset` equal to `next` plus a `version` containing the source digest. A dictionary id cannot guard a read. To retrieve a gap, issue an ordinary `lines` request with that range and digest. On `stale source` or `outline unavailable`, restart the query. Programs with checking errors return `outline:false` and the original lines on the first page. Continue with ordinary range requests.

### Type parameters of modules

A type alias names one built-in type. `type Colour = vec3` defines a private alias. Use `pub type` to export it. A public alias marked `@option` also accepts a type argument at a configured import. Each instance is checked against the selected type before lowering. Aliases add no runtime tag or dynamic dispatch. Normal operations, type errors and effect restrictions still apply. A function returning the chosen type must be valid for that type.

```wl
// blend.wl
@option pub type Value=f32
pub fn midpoint(a:Value,b:Value)->Value{return mix(a,b,0.5)}
```

```wl
// main.wl
use colour from "./blend.wl" with {Value:vec3}
use number from "./blend.wl" with {}
state mid:colour.Value=vec3(0.0)
on start{mid=colour.midpoint(vec3(0.0),vec3(1.0,0.0,0.5))}
on view(a){rect(vec2(0.0),vec2(100.0),vec4(mid,number.midpoint(0.5,1.0)))}
```

Aliases can name `i32`, `f32`, `bool`, `vec2`, `vec3`, `vec4` or `quat`. They preserve the corresponding constructors, including the absence of a boolean conversion. Type arguments can use a built-in name or an unqualified alias in the importing module, including a type option forwarded to a child module. Use explicit annotations for top-level alias types. Type definitions cannot refer to another alias, user structure or array in this version. Keep the literal signature types required by generated declarations such as `@equation`.

### Bounded histories

`std/window` keeps the most recent `CAPACITY` values. `push(value)` appends a sample. `std/series` uses the same window and `record(value)` appends only on every `EVERY`-th call, starting with call number `EVERY`. Arguments are evaluated on every call. The author decides when to record, including how to handle pause, reverse, rejected steps and reset.

<!-- wl lookup: use, with, std/series, std/window -->
```wl
use signal from "std/series" with {CAPACITY:16,EVERY:6}
use trail from "std/window" with {Item:vec2,CAPACITY:120}
input running=true
input level=0.0
input p=vec2(0.0)
output latest=0.0
on tick(dt){
  if running{signal.record(level);trail.push(p)}
  latest=signal.recent(0)
}
on view(alpha){
  for i in 0..trail.size(){circle(trail.recent(i),2.0,vec4(1.0))}
}
```

For both modules, `Item` defaults to `f32` and supports `i32`, `f32` and float vectors. `CAPACITY` defaults to 32 and `EVERY` defaults to 1. Both must be positive integers. `size()` reports the current count, `recent(0)` the newest value and `recent(size()-1)` the oldest. Unavailable ages return zero. `clear()` resets the sample count and the sampling interval. The storage and time per insertion are bounded. Configured instances have independent history. The 3D nearest-point API of `std/window3` remains available. See the [complete chart program](../tests/optimization-24h/language/window/main.wl).

## Time, events and determinism

- The simulation advances in fixed steps of `1 / tick_rate`. `on tick(dt)` receives that constant. `on view(alpha)` receives the fraction of a step since the last tick, for interpolation. `now()` is simulated time.
- Input is queued by the host and delivered at the start of the next tick, in arrival order. `key("KeyW")` reads the held state. Pointer positions span −1..1 vertically, with x scaled by the aspect ratio.
- A program declaring any of `on touch down(id,p)`, `on touch move(id,p,delta)`, `on touch up(id,p)`, or `on touch cancel(id,p)` receives canvas touches through these handlers. The positive `i32` ID stays with its contact until release or cancellation. Position and per-contact motion use pointer coordinates (`vec2`). On cancellation the position is the last valid sample. Capture loss, focus loss, hiding or resizing the page and device loss cancel active contacts. Restoring a checkpoint replays its pending queue before cancelling the contacts held in that checkpoint.
- With these handlers enabled, a missing phase does nothing. A touch cannot also trigger pointer dragging or presentation pinch zoom. Mouse, pen and native wheel input still use `on pointer`. Without touch handlers, the existing pointer and presentation gestures apply. User events named `touch` still use `on touch(...)`. See the [two-hand example](../examples/two-hands/main.wl) and [input contract](TOUCH-INPUT.zh-CN.md).
- `emit E(...)` appends to a queue that is drained first-in first-out at the end of the same tick. Handlers may emit more. More than 256 in one tick stops the program with an error.
- `restart()` takes effect at the end of the tick: state returns to its initial values and `on start` runs.
- `sin`, `exp`, `pow` and the rest are written in UnoriWorldLang on top of exact WebAssembly operations, so simulation results do not depend on a host's maths library.

`timeline` tracks are pure functions of time: `film.eye(t)`. A cue is a constant, `film.sunrise`, as is `film.duration`. Keys must be in order. Before the first key and after the last, the value holds. `cut` starts a new segment at the same or a later instant, without blending. Because a track has no hidden playhead, pausing and seeking are just a change to `t`.

### Selecting bodies in a spatial network

An explicit `body` list selects the complete ordered set of participants.
With exactly one `environment` and no `body` rows, a network selects all
parameters of the law library's public object type, in parameter order.
For a steady network this is the first argument of `exposed`. With
`advance` the argument to both `properties` and `capacity` identifies the
stored object, and `properties` returns the type accepted by `exposed`.
Both object arguments to `between` must match that exposed type. A library
with only boundary transfer may omit `between` for a single body.
`reference` accepts the environment. Type identity includes the defining
module instance. Equal names or fields do not establish identity.

<!-- wl lookup: network, environment, inject, solve, std/thermal -->
```wl
use law from "std/thermal"
network heat(block:law.Cell,room:law.Bath,plate:law.Cell,p:f32){
  environment room
  inject block=p
  solve block
}
```

Here the plate participates even though only the block's temperature is
requested. Use `body block` to exclude the plate. Write an explicit list
to keep a different order, which can affect floating-point evaluation.
`wl inspect FILE --equations` shows membership and the signatures used.
`wl check FILE --context NAME` reports the selection for an inferred network.
The [spatial law contract](SPATIAL-INFERENCE.zh-CN.md) still requires the
author to supply the physical domain, boundary conditions and desired outputs.

### Transient network elimination

A [network](NETWORK.zh-CN.md) that declares `retain` can specify `@factor_reuse(auto)` or `@factor_reuse(off)` immediately before the declaration. The default is `auto`. This policy applies to the declared network only. Repeated attributes, other policy values and annotations on non-retained networks are errors.

In automatic mode the compiler can retain an independent part of the elimination when all free nodes have validated positive storage and the linear coefficient operations are safe to extract. It compares coefficient inputs by their exact bit patterns. A changed load can reuse the elimination when the coefficients stay fixed. A change to any key forces recomputation. The original arithmetic order, checks, time step and author-visible history are preserved. The cache is scratch space and has no role in the stored simulation state. `off` keeps the original elimination and leaves relation and whole-solution reuse in place.

Run `node wl.mjs inspect tests/optimization-24h/spatial/bus.wl --equations` to see the inferred equations. The compiler report exposes the plan or reason for declining reuse in `networks[].factorReuse`. See the [working example](../tests/optimization-24h/spatial/bus.wl) and [verification conditions](OPT24-SPATIAL.zh-CN.md).

### Reading a declaration in code

In a function, event, view or shader body, read a checked scalar declaration directly. This works for visible module members, including configured imports. A local or record field keeps its ordinary meaning.

<!-- wl lookup: @range, .min, .max, .step, .initial, .count -->
```wl
@range(-6,6,1) @keys("ArrowUp","ArrowDown") state gain=0
@choices("静音","独奏","合奏") @keys("KeyM") state mode=1
on tick(dt){
  let room=(gain.max-gain)/gain.step
  let change=gain-gain.initial
  print("{mode.label} {mode+1}/{mode.count}  {change} dB  ↑ {room}  min {gain.min}")
}
```

Use the same declaration for keyboard hints, a live caption and an earlier choice's caption. The saved index is updated only by the explicit handler.

<!-- wl lookup: @choices, @keys, @reset, .keys, .reset, .label, .labels -->
```wl
@choices("低","中","高") @keys("KeyP","KeyO") @reset("Digit0") state band=0
state saved=0
on key "KeyB" down {saved=band}
on tick(dt){print("{band.keys} {band.label}  {band.reset}  {band.labels[saved]}")}
```

| Property | Declaration | Type |
| --- | --- | --- |
| `min`, `max`, `step` | `@range` or the corresponding property on `input ... with` | Same as the value |
| `count` | `@choices` or a finite input choice list | `i32` |
| `initial` | A state or output with domain attributes, or an input with properties and a finite constant initial value | Same as the value |

An input choice projection of `rows.indices` also supplies the two bounds when omitted. Slider defaults, node overrides and later presentation properties do not supply fields. The compiler substitutes a typed literal. A change to the declaration invalidates the reference. `inspect --impact` reports its line under `domain` and `check --context` names the field. There is no dynamic read of the cell in `gain.max`. A write to `gain` outside its declared range is still possible and array indexing still checks bounds.

These fields are read-only. Use an independent constant for values shared by initializers, parameter defaults, type declarations or other declaration expressions. Those are checked before the domains.

In presentation text, use the usual port prefix, for example `"{outputs.gain.min}–{outputs.gain.max}"`, `"{outputs.mode.label} / {outputs.mode.count}"` or `"{values.voltage.initial}{values.voltage.unit}"`. A label list selects its entry using the live output. Bounds, steps, counts and initial values come from the declaration. Float captions use a short decimal that rounds to the stored f32. Both zero signs display as 0. For an arithmetic expression, publish a computed output. Control labels, source labels and notes, and image alternatives resolve declared hints while retaining unrelated literal braces.

### Restoring declaration values

Inside a simulation function or handler, `restore a,b` assigns each named state or output its checked declaration value, in order. It leaves every unlisted target untouched. Use it alongside ordinary writes and function calls.

<!-- wl lookup: restore, on key, on start -->
```wl
@range(0.125,1.0,0.125) @keys("ArrowUp","ArrowDown") output gain=0.5
@choices("低","高") @keys("KeyM") output high=false
state count=0
on start {gain=0.75}
on key "KeyR" down {count+=1;restore gain,high}
```

The key restores gain to 0.5, retains the updated count and leaves the simulation clock running. It does not execute `on start`, trigger another key handler or load a checkpoint. Existing `@reset` bindings continue to use the declaration value. An explicit binding on the same key still conflicts.

Use distinct, whole, writable states or outputs of the current module. The compiler accepts verified finite scalar constants, colours and constant vector constructors, including configured constants. Arrays, structures, fields, locals, inputs, uniforms and user-function initializers need explicit handling. The normal effect checks prohibit view or shader writes. Use `wl inspect file.wl --impact gain` for the target sites and the initializer locations. A function named `restore(...)`, a member or variable named `restore` and `checkpoint when ... restore when ...` retain their meaning.

## Geometry, detail and visibility

In a `mesh` block: `vert(p)`, `vert_full(p, normal, uv)` (both return the index), `tri(a, b, c)`, `quad(a, b, c, d)` with counter-clockwise fronts, `crease(angle)` for hard edges, and `seal()` to keep open borders exact so tiles meet without cracks. `mesh Rock[4](k)` builds four variants. `mesh Finial from "finial.obj"` imports a Wavefront OBJ.

A mesh drawn with a `displace` material must call `displaced(bound, lod_error)`, in mesh units: the furthest the material moves a vertex, and how much of that is lost when vertices are removed. Omitting it is error E0254, because culling and detail selection would be wrong.

The compiler builds up to five detail levels per mesh with quadric-error edge collapse. At a hard edge it checks motion against every source tangent plane so a narrow face still contributes to the error estimate. The first reduction targets half the triangle count to preserve nearby curves. Each later level targets 32% of the preceding count. Seams, locked edges and topology constraints can stop a reduction early. Projected error selects the active level for each visible region. Corners on a welded seam meet at a shared position, even when their texture coordinates and normals differ. The smallest disconnected pieces, such as grass blades, contract to a point before their triangles leave the draw list. Their texture coordinates stay within their own charts. Equal positive error bounds share one transition. A custom displacement can separate coincident positions again if it moves them by different amounts. Use a continuous displacement field at seams. It builds a bounding-volume hierarchy over everything `place`d. Each frame, code written in UnoriWorldLang (`lib/rt.wl`) culls against the camera and three shadow frustums and picks the coarsest level whose error stays below `lod_px` pixels. If the frame would exceed the program's `triangles` budget, the threshold is raised and selection repeats, up to six passes. Selection depends only on the current camera, so a sudden camera change is right in its first frame.

`program` settings: `tick_rate` (default 60hz), `frame_ms`, `triangles`, `draws` and `lod_px`. `triangles` is enforced at run time as above. `frame_ms` and `draws` are targets that the benchmark checks.

### Parametric patches

A `patch` is a pure function on the unit square returning a position in object space. `u` and `v` have type `f32`. A family such as `patch Roof[4](side,u,v)` takes a leading `i32` variant index. Instances use the same `place` and `draw` syntax as meshes. The front normal points along ∂p/∂u × ∂p/∂v. Reverse one coordinate to flip the surface. A patch has no end caps unless the program builds them.

```wl
use profile from "std/profile"
patch Shaft(u,v) {
  return profile.lathe(u,3.6*v,0.158-0.021*v)
}
patch Star(u,v) spans(10,1) {
  let q=profile.star(u,5,0.48)
  return vec3(q.x,2.0*v-1.0,q.y)
}
```

`spans(a,b)` partitions each axis into equal intervals. Both counts must be constant integers in 1…64 and default to 1. Every grid retains the partition boundaries. Both sides have their own normal at a crease. A flat-sided star prism uses ten strips even at its coarsest setting. `std/profile` also provides `polygon(turn,sides)`, `point(turn)`, `wave(turn)` and `zigzag(turn)`. Declare twice as many spans as cycles for sharp triangular waves. Use ordinary arithmetic and pure helper functions to combine profiles into a surface.

The compiler evaluates the same typed body in temporary Wasm and emits WGSL for the device. State, uniforms, drawing and other effects are forbidden in patch bodies. Move instances in `on view`. Use a regular `mesh` with `displaced` bounds for vertex displacement. Up to five grids use at most 128 intervals per axis. Curvature, bounds and projected errors are sample estimates. Very narrow features may be missed. Split high-frequency shapes into smaller domains. Separate patches do not automatically stitch their borders. The verifier checks CPU optimization, with no proof of the WGSL geometry or visual fidelity.

### Coordinate frames

The default up direction is +Y. `transform_point(t,p)` places a local point in world space. `std/space.anchor(t,p)` returns an offset frame preserving the parent orientation and scale. Give that result a name and reuse it for geometry, light and annotations. `std/space.local(t,p)` converts a world point back to local coordinates for a unit rotation and nonzero scales. Transform composition cannot represent shear.

After setting the camera in `on view`, `hud_project(world)` returns the projected HUD coordinates in `xy` and positive camera depth in `z`, or `z = -1` outside the depth range. `space.grid(frame,pitch,radius)` draws an XZ reference grid. `space.axes(frame,length)` draws local RGB directions. Both are SVG guides drawn over the scene. See [Listening to Rain](../examples/courtyard/main.wl) and press G.

## Assemblies and sections

A `part` has typed parameters and a local origin. It can place mesh leaves, mount parts and call pure helpers. Export one with `pub part`. A child transform is relative to its immediate parent. Omit `at` on a mount or on a leaf inside a part for the identity. Use ordinary functions for coordinate calculations and parts for nested placement. Cycles, state reads and calls that discard the implicit parent are rejected.

```wl
use form from "std/form"
use space from "std/space"
mesh Pin { form.rod(vec3(0.0),vec3(0.0,0.25,0.0),0.02,0.015,16) }
material Brass { surface(f){return Surface{normal:f.normal,albedo:#ad8632,metal:0.8,rough:0.22}} }
part Hanger(){place Pin with Brass}
part Rack(n:i32) {
  require(n>0 && n<=16,"rack needs one to sixteen hangers")
  for i in 0..n {
    let socket=translate(vec3(f32(i)*0.15,0.7,0.0))
    mount Hanger() at space.mate(socket,translate(vec3(0.0,0.25,0.0)))
  }
}
world {mount Rack(5)}
on view(a){camera {eye:vec3(0.3,0.6,1.9),look:vec3(0.3,0.6,0.0)}}
```

- `space.mate(socket,plug)` solves `parent * plug = socket` for translation, unit quaternion and positive uniform scale. These are the supported assembly transforms. Use nonuniform scales on leaves. A general affine shear cannot be encoded by a position, quaternion and scale. The bake checks static mount frames. Animated frames must respect the same contract.
- `world` bakes all placements. `on view` reuses the part code for dynamic instances. It may only mount graphs without build-only effects. `require(condition,"literal diagnostic")` aborts a failing mesh or world build at the call site. It checks the instances generated during baking. The optimizer proof is a separate check.
- `node wl.mjs inspect file.wl --parts` prints static mount occurrences in source traversal order. Each entry has its qualified part name, resolved world pose, number of geometry leaves in the subtree and children. Bare `place` leaves count toward their parent. There is no trace in the player and no prediction of future dynamic mounts.
- `spline profile { -1:[0.4,0.2], 0:[0.5,0.3], 1:[0.4,0.2] }` defines `profile(t:f32)->vec2`. Supply 2–128 strictly increasing f32 abscissas and one to four ordinates of consistent width. A natural cubic interpolates the knots, clamps beyond the domain and may overshoot between knots. Verify clearance where needed. Selection uses a balanced tree, with coefficients shared in meaning across geometry, Wasm and WGSL.
- `std/form` provides oriented sections, bridges, end caps, ribbons, rods and rings. `turn(prev,vec2(height,radius),samples)` connects a lathed profile about Y. Start with `-1` and keep the sample count fixed within a strip. `form.cap` expects a convex ring.
- A `material Name blend` uses straight alpha from `Surface.opacity`. A thin transparent shell follows opaque geometry and the sky, tests depth and writes no depth or shadow map. With `cinema.reflectionLayers`, thin sheets also attenuate direct light at secondary intersections. Overlapping transparent solids are order dependent. `Surface.clearcoat` adds a second reflection lobe. `sky(d,lighting)` may distinguish the reflection environment from the visible background. The original one-argument form still works.
- `wl web file.wl --verify --gpu-check` links and checks shader symbols, validates the optimized IR, then opens the exact page in an isolated Chrome profile for a device compile and draw before writing the output. Set `CHROME` when the executable is elsewhere. The GPU check is optional and hardware-specific.

## Scene statements

| Statement | Fields (defaults in `lib/core.wl`) |
|---|---|
| `camera` | `eye`, `look`, `up`, `fov`, `near`, `range` |
| `sun` | `dir`, `color`, `ambient`, `shadow_range`, `source_angle` (full angular diameter, default zero) |
| `light` | `at`, `color`, `radius`, `size` (finite highlight width, no shadow) |
| `fog` | `color`, `density`, `falloff`, `base`, `shafts`, `rain` |
| `reflection` | `height` of one horizontal plane, enabled for this frame |
| `grade` | `exposure`, `bloom`, `vignette`, `saturation`, `tint`, `fade` |

For reflected sunlight through smooth closed media, `sun.source_angle` controls the [solar disk](../acceptance/07/mirror-disk.wl). The [cinema reference](CINEMA.md) explains the interaction with `Medium.caustics` and `cinema.raySunPaths`. Query `node wl.mjs catalog source_angle --json` for the field and an example.

`surface(f)` receives a `Fragment` (`world`, `local`, `normal`, `view`, `tint`, `uv`, `time`, `dist`, `attr`, `pixelSpan`) and returns a `Surface` (`albedo`, `normal`, `rough`, `metal`, `glow`, `ao`, `mirror`, `unlit`, `clearcoat`, `opacity`, `ior`, `coat_rough`, `sheen`, `scatter`, `height`, `coat_normal`, `coat_height`, `coat_depth`, `film_weight`, `film_normal`, `film_depth`, `film_rough`, `scene_reflection`, `anisotropy`, `tangent`, `grain`). `mirror` defaults to zero. A positive value samples the reflected scene when the camera faces the reflective side of the plane. The half-resolution view clips geometry behind the plane and has no nested reflection. `displace(v)` receives a `Vertex` and returns a world-space offset. `sky(d)` returns the colour in direction `d`, and also lights the scene.

Run `node wl.mjs catalog Surface --json` for defaults, units and bounds. Hex colours decode to linear RGB. Bare conductors tint their reflections. For dielectrics, normal incidence reflectance in air is `((ior-1)/(ior+1))²`. Base and film roughness control separate highlight widths.

`height` and `coat_height` are signed scalar microrelief in world units. The renderer differentiates them against world position, leaving silhouettes, collision and shadow geometry intact. Give the clear film its own world-space `coat_normal`, or leave it at zero to follow the input normal before base relief. Keep height functions continuous and fade features smaller than `f.pixelSpan`. A nonzero world-space `tangent` defines the fibre axis. Alternatively pass a continuous scalar such as `grain:f.local.x`. Positive anisotropy stretches direct highlights along this axis and negative values across it. A degenerate axis falls back to isotropic reflection. The environment approximation uses one bent reflection direction. Diffuse wrap is an approximation to scattering.

For [reflections of a live GPU cloud](../acceptance/07/mirror-cloud.wl), enable `cinema {reflection:1.0,rayMaterials:true,rayCloud:true}`. Declare `cloud` in the main file and place at least one reachable indexed surface with automatic ray materials. Up to 1,048,576 point slots or instanced triangles share the current simulation and draw order. The opt-in pass adds one fragment storage binding. See [orbits](../examples/orbits/main.wl) for dynamic radii, color, occlusion and interaction.

For sparse interleaved point slots, [test empty space rejection](../acceptance/07/order.wl) with `cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayCloudGaps:true}`. Each node can reject a ray interval entirely inside its empty central cube, retaining slot order. Mesh clouds and trails are excluded. This option defaults to false and can cost time on spatially ordered data. [Measurements](CLOUD-GAPS.zh-CN.md) cover both layouts.

To light suspended particles on a reflected mesh, set `rayMaterials:true` and return a `Surface` with `particle:true` and a signed `phase`. Positive values favor forward scattering, zero is isotropic and negative values favor backward scattering. The phase is clamped to [−0.95, 0.95]. A `blend` material also needs `reflectionLayers`. Dynamic flags and phases can come from a [GPU array](../acceptance/07/mirror-particle-table.wl). This option shades mesh intersections. It does not insert cloud points into the ray geometry.

To reflect a perforated surface, set `rayMaterials:true` and `reflectionLayers` in `cinema`. A non-blended `material Name two_sided` uses the four nested coverage samples from `Surface.opacity`. Two aligned masks of 0.5 cover the same two samples. Two `blend` layers of 0.5 transmit one quarter of the background. A hole counts against the layer budget. Rays share one geometric intersection per direction, so this does not supersample silhouette geometry. With `rayMedia:true`, [finite media](../acceptance/07/mirror-perforated.wl) share these ranks through `Medium.coverage`. A closed volume tests coverage at entry and remembers it until exit. See [interleaved masks](../acceptance/07/mirror-masks.wl).

Use `material Name two_sided` for sheets. If present, this flag follows `display` and `blend`. It disables face culling in the main and reflected views. Opaque shadow casters already draw both sides. To face the viewer from either side use `if dot(f.normal,f.view)<0.0{-f.normal}else{f.normal}`, or use `finish.leaf` for the parametrized vanes of `kit.pinnae`. The original normal remains available for authors who need distinct front and back appearances.

The sweep frame and material frame are independent. `std/form.arcTube(origin,u,v,begin,end,r,error)` sweeps an open tube along orthogonal ellipse axes. Its chart measures accumulated chord length and distance around the section. `loopTube(origin,u,v,r,error)` closes a turn with coincident seam positions and normals and two unit-period coordinates. `std/finish.axes(uv,angle)` rotates a chart. `winding(uv,period,pitch,angle)` rounds each projected winding count to the nearest integer so periodic patterns meet at both seams. Use a separate continuous coordinate for `grain`. See [Grain](../examples/grain/main.wl).

`std/finish.layer(base,coverage,width,absorption,thickness)` sets one dielectric film over the base. It preserves the base shading channels and overwrites the previous film coverage, roughness and optical depth. `coat_depth` is RGB absorption per metre times thickness in metres. The shader uses two refracted path lengths for direct light and a representative incident cosine for diffuse ambient light. Zero depth is colourless. Thin sheet scattering remains an approximation.

`finish.glaze(base, coverage, width, transmission, thicknessRatio)` describes the same single coat using normal-incidence, one-way linear RGB transmittance through one reference thickness, excluding interface reflections. For example, `vec3(0.8,0.4,1.0)` and a ratio of `2.0` give `vec3(0.64,0.16,1.0)` for one pass. The implementation clamps input components to [0.000001,1] and uses optical depth `-log(transmission) * max(0, thicknessRatio)`. Both helpers replace the coating and keep the substrate. A rough coating also broadens the underlying specular response using an approximate slope variance.

For a physical silhouette, add `finish.ridgeOffset(p,n,axis,pitch,amplitude)` to a patch position or return it from a bounded displacement. For finer detail, `finish.ridges(base,p,axis,pitch,amplitude,pixelSpan)` filters the analytic slope and folds unresolved variance into GGX roughness. Keep lengths in one space and use a nonzero axis across the ridges. Never count the same resolved slope twice.

`finish.film(base,coverage,width,transmission,thicknessRatio)` sets a liquid interface of index 4/3 on top of bare material or varnish. Transmission uses the same one-way units as glaze. The interface introduces its own normal, absorption and specular lobe. Another call replaces the liquid only. This approximation omits multiple internal bounces and interference.

For one real reflected camera per view, use `reflection{height:0.0,normal:vec3(0.0,0.0,1.0)}` and a matching plane with `mirror:1.0,metal:1.0,rough:0.0`. The signed offset is measured along the normalized normal. Default +Y preserves horizontal planes. Point the normal toward the observer. The reflected frustum includes off-camera meshes and clips at the plane. Perturbed normals reproject at one viewing distance. Literal `mirror:1.0,rough:0.0` in a surface constructor selects a full-resolution planar target for the view. Other views with a plane use half width and height. This planar camera renders one reflection. For nested mirrors use [cinema reflection paths](CINEMA.md#mirror-paths-in-worldlang).

`scene_reflection` selects a single dominant current-frame lobe on smooth surfaces. A translucent reflector uses only the closest such layer. On a miss, the optional commands `reflection_box(center,halfExtent,radiance)` and `reflection_sphere(center,radius,radiance)` in `on view` describe up to 16 axis-aligned boxes or spheres in world coordinates, with outward linear RGB radiance. Give each positive dimensions. They are bounded proxies, do not light the scene and must be reissued each frame. The nearest eligible volume wins, then the environment. Unused programs omit the GPU volume buffer and lookups. See `examples/lamina`.

The compiler traces uniforms, instance tints and clock reads reachable from each `displace` function, including helper calls. The renderer compares their bits before reusing shadow maps and depth. When only the tint of a draw changes, its colour still updates and both passes can be reused unless a displacement reads the tint. Keep independently animated colour and position in separate uniforms. A read of one component counts as a dependency on the whole uniform. A `Fragment.time` read in `surface` alone does not animate the geometry.

Use `unlit:true` for luminous surfaces with `glow`. They skip direct and environment lighting but still participate in fog, depth, bloom and planar reflection. `light.size` is a nonnegative source radius in world units. It broadens nearby highlights with a roughness approximation. `light.radius` controls the outer cutoff. `fog.rain` in [0,1] adds two depth-tested layers of falling streaks. The defaults for these options are off or zero.

The compiler checks fog assignments across scene helpers. If `shafts` is always zero, ambient occlusion and depth share two half-float channels. Nonconstant shaft intensity keeps the additional lighting channel available, including when the initial frame is clear. The same analysis removes rain shading if all assignments are zero.

`label_mask("岸|港|TIDE", index, uv, lod)` returns coverage in [0,1] inside a material surface. Only the index, UV coordinates and mip level may be expressions. The label list is a literal with up to 64 UTF-16 code units per label. Indexing starts at zero and clamps to the list. UV (0,0) is top left and (1,1) bottom right. Level 0 samples a 256 × 128 coverage layer. Level 7 samples its last mip. A module can contain up to 128 layers with identical lists shared. Use `rayMaterials:true` to [sample the same array at secondary hits](../acceptance/07/mirror-label.wl). Each active atlas consumes one additional sampled texture and one sampler in that stage. System fonts are rasterized once per device, so glyph shapes and fallback coverage vary by OS. Use SVG `text` for sharp, accessible HUD labels that stay at screen resolution.

`std/profile.rounded(t, halfSize, radius)` traverses four circular arcs and four straight segments. Use `spans(8,1)` along t. `std/profile.conduit(u, v, a, b, c, radius)` sweeps a circle along an XY quadratic Bézier with monotone control points. `std/finish` includes grain, wet normals and edge tint functions. [Nightport](../examples/nightport/main.wl) uses these functions on lit signs, lacquered bodywork, power lines and wet pavement.


## Drawing vector content

In a presentation, `layout_fit(width / height)` returns a read-only `vec4`
with the left, top, width and height of the largest available rectangle.
The argument is a positive finite constant of type `f32`, expressed in CSS
pixel proportions. The result uses stage fractions with a top-left origin.
Zero extent indicates no available space. The browser measures the body,
excludes the intro, content and callout zones, and reuses the result until
their geometry changes. Equal ratios share a slot across modules. Each
ratio is an independent query. Use the result in `on view` or a helper
reachable only from views. See [layout geometry](IMPRINT.zh-CN.md) and
[Shore Power](../examples/shore-power/main.wl).

`on view` can draw a retained SVG overlay. Use `hud_size()` for its logical width and height. The height is 720 units. The origin is the upper left, positive y points down, and the width follows the stage. Set `aspect: 1.7777778` in `program` for a fixed 16:9 stage that fits inside the window. Without it the stage fills the viewport.

| Operation | Geometry |
|---|---|
| `text(pos, size, color, align, string)` | Text at the top edge, aligned by `LEFT`, `CENTER` or `RIGHT` |
| `rect(pos, size, color, radius = 0.0)` | Filled rectangle. Omit the fourth argument for square corners or give a rounding radius. |
| `circle(center, radius, color)` | Filled circle |
| `line(a, b, width, color)` | Stroked segment |
| `curve(a, b, c, d, width, color)` | Cubic Bézier from a to d with controls b and c |
| `radial(center, radius, inner, outer)` | Circle with a radial transition between two colours |

Positions and sizes of rectangles are `vec2`, colours are RGBA `vec4`, radii and widths are `f32`. Shapes follow drawing order. The command buffer holds 8,192 words per frame. By default text uses system fonts, so glyph selection can vary between platforms.

An entry can select one local face for its on-screen SVG labels. This also works in a 3D world without a presentation.

```wl
program "Readings" { font:"fonts/UnoriSans02-B.woff2" }
on view(_a) {
  text(vec2(48.0,56.0),28.0,vec4(1.0),LEFT,"温度变化")
}
```

Use a literal relative path with forward slashes to a single-face WOFF2, WOFF or TrueType file. The compiler reads the bytes relative to the declaring entry and embeds them. Distribute fonts only with the appropriate rights and notices (`wl web --notice`). The browser loads the face before showing the first view, with system fallback for missing glyphs. It uses the supplied cut without synthesizing a heavier weight. Presentation typography, solid glyphs, material masks and drawing into textures retain their own font settings.

Linked entries inherit the root face unless they supply their own. An identical copy is stored only once with the root. A child's native font decode failure reports `E_FONT` and leaves the previous world active. Invalid paths, nonliteral values and malformed headers report `E0496` during checking. Header checks cannot validate the entire font.

Use `wl inspect` and look for `vectorFonts`. Each record identifies its entry (root 0), inheritance, byte count, nominal font-map status and the number of distinct authored label characters. Both arms of conditional text and selectable row labels count. For known maps inspect `missing` and `uncertain`. `formatted` signals values that may add characters at runtime. This static report cannot prove shaping, fallback, clipping or actual display. Check the composited view as well as GPU pixels. See the [verification notes](VECTOR-FONT.zh-CN.md).

Pointer coordinates use the stage centre and half-height as the unit. Positive y points up. On the 16:9 stage, convert to drawing coordinates with `vec2(640.0 + p.x * 360.0, 360.0 - p.y * 360.0)`. The [binary stars example](../examples/binary/main.wl) includes a draggable slider, a projected orbit and keyboard controls.

## Running in a browser

`node wl.mjs web examples/binary/main.wl --verify -o binary.html` builds a standalone page. The program is data inside the page. The host loads it locally with WebAssembly. Larger modules use gzip and the browser's `DecompressionStream`. The standalone page needs no network request. Open only trusted programs.

A program can use just SVG and WebAssembly when it needs no mesh batch, sky, local fog or world runtime. Compute, cloud, cinema, universe, checkpoint and observe programs initialize WebGPU even with no visible meshes. A 3D program also needs WebGPU. The renderer scales 3D targets under sustained load, keeps the SVG layer separate and returns to full detail when the 3D scene stands still. Use `?quality=native` for a fixed comparison. Automatic 3D targets are capped at 4096 pixels on either edge and 8,294,400 total pixels. Manual stepping and forced-size benchmarks turn adaptation off.


Built-in functions: `abs floor ceil fract sqrt sin cos tan asin acos atan atan2 exp exp2 log log2 pow min max sign step clamp mix smoothstep dot cross length distance normalize reflect len`.

### Linked programs and explicit value transfer

The root declares each alternative entry once. Entry numbers start at 1 and 0 denotes the root. Each program declares the same ordinary scalar selector, initially `-1`. The child can also run on its own.

```wl
universe {adaptive:false,scenes:{
  select:"route",files:["analysis.wl"],carry:["rate","anchor"]
}}
output route:i32=-1
output rate:f32=1.5
output anchor:vec3=vec3(0.0)
on key "Digit1" down {route=1}
```

In `analysis.wl` use `universe {adaptive:false}`, the same public outputs and a way to select 0. File paths are relative to the root source. Each entry owns its simulation, input queue and render surface. The host observes requests at simulation boundaries, including manual steps. Holding a request does not repeat it. Selecting `-1` withdraws pending work and permits another request. A failure leaves the old scene visible. A valid candidate replaces it only after the first frame succeeds. `scenes.preload` can name a separate integer output that hints at a future entry without activating it. `scenes.budgetMB` limits resources held by the group, including the overlapping candidate.

By default every visit starts with fresh state. When present, `carry` is a nonempty list of unique public output names. All entries must provide ordinary output scalars or vectors of identical type for those names. Named output rows work across different storage layouts. Selectors, hints, input ports, controlled and derived values cannot be transferred. The compiler checks every entry. An independently built child uses its declared defaults.

The selecting step samples the listed values once, preserving their 32-bit words. The target initializes defaults, applies that sample and runs its own `on start`. Author code may override it there. Changes in the previous world while the target loads never modify this sample. Cancellation, rejection and replacement discard the corresponding sample. Restart clears it. Restoring a checkpoint restores current-entry state without replaying the transition. The transfer is in memory only. It does not persist across browser reloads.

Use `wl.scenes.report()` in the running page for the public schema, active entry and last rejection. See the [supported entry combinations and tests](../tests/scene-routing/README.zh-CN.md) before grouping programs.

## Errors

Compile errors carry a code, the exact source span, related locations and usually a fix. `wl check --json` prints them for tools.

```text
error[E0240]: `on view` cannot call `bump_score`, which writes state `score`
```

What cannot be proven at compile time is checked at run time: array indices, integer division by zero and its one overflow (`-2147483648 / -1`), `while` loops over 2^24 iterations and event overflow. A check that can fail stays even if its result is unused or multiplied by zero. `wl inspect --proofs` lists every check as *retained*, *proved* (cannot fail, removed), *eliminated* (cannot fail, and the guarded operation is gone too) or *unreachable*. A failed check stops the program, shows the source position on screen, and offers a restart. It never continues with a wrong value.

GPU code has no such checks. There, out-of-range indexing follows WGSL (some element of the array is read), and maths functions use the GPU's own precision. The results of explicit readback can affect later simulation steps. Bounds on transfer slices are checked separately. Floating point compute results can vary across devices.

## Compiler pipeline

`source → tokens → syntax tree → names, types, effects → typed scalar IR → optimizer → WebAssembly`, with materials going from the typed tree to WGSL. `mesh` and `world` blocks first compile to a throwaway WebAssembly module that the compiler runs.

The IR is structured (`if`, `for`, `loop`, no jumps into blocks). Vectors and structs are split into scalar values. Checks are explicit instructions, and an expression by itself can neither trap nor write. Inlining, constant folding, copy propagation, range proofs and dead-code removal must keep every store, trap and result in order. [IR.md](IR.md) defines that property and `wl verify` checks the IR transformations for the program at hand with proof certificates. `wl inspect --ir` prints the IR.

When a function exceeds 50,000 logical locals including parameters, the Wasm encoder can assign the same physical slot to disjoint lifetimes of the same type. This also applies to compile-time geometry and `-O0`. Parameters keep their slots. Reads without a guaranteed write still see the specified initial value. The build report from `wl inspect file.wl` includes `wasmLocals` only when this allocation runs. Each entry in `bake` or `runtime` gives the function name, module index, parameter count, logical and physical counts, budget and `fitsBudget`. The budget targets host implementations. A large set of overlapping lifetimes can still exceed it, and a host may reject the module. Independent bytecode checks cover physical allocation separately from the IR proofs.

For a direct display program, `wl inspect file.wl` includes a `direct` report. `positionOnly` names materials whose checked colour, opacity and displacement need no per-vertex normals or UVs. The compiler keeps mesh seams whenever another reachable material needs them. `visibility` describes how visible indices are produced. When one rigid batch shares enough literal transform components across all draw sites, `transformColumns` lists the variable components and `gpuBytesPerTransform` gives their combined f32 width. The runtime checks each column for changes, so the bytes actually sent can be smaller. `-O0` retains the general path. The Wasm optimizer verifier checks the lowered IR. The shader and the choice of lowering also have separate reference and pixel tests.

## Standard parts and joints · 0.6

Run `node wl.mjs catalog` for the authoring modules. Add `--json` for a stable list of module IDs, stage hints, imports and examples. Query a module, a public name or a keyword to include declarations parsed from the installed source. [Authoring guide](AI-GUIDE.md) · [working instrument](../examples/fixture/main.wl).

- `std/stock` exports ready `part` declarations, meshes and materials. `Plate` and `Neon` take half-extents. `Post` takes half-height and radius. `Strut` connects two distinct points.
- `std/parts` generates indexed meshes. `frame` is a hollow rectangle, `hub` is a stepped boss, `pipe` sweeps around a cubic path. `bow` uses a symmetric quintic spine with a horizontal tangent and zero curvature at the ends and center. `bowHeight(x,halfSpan,rise)` returns the ordinate for an attachment. Supply a positive span and an x in the closed interval from −halfSpan to +halfSpan.
- `std/joint` contains bake-time checks. `fit(socket,bore,plug,pin,limits)` returns a rigid transform, checking diametral clearance against inclusive limits. `check(a,b,gap,angle)` verifies the distance between rigid frames and their relative rotation angle in radians. `slot(i,count,span,width,gap)` returns a centered offset for a zero-based index after checking spacing. These functions check declared datums and dimensions. They cannot discover undeclared contacts.
- `std/profile.fair(t,a,b,da,db,dda,ddb)` interpolates a 3D quintic over [0,1]. Adjacent segments have C² continuity when they share endpoint data in a common parameterization. Rescale first and second derivatives by interval length and its square when converting to local parameters. Continuous mathematical profiles can still require shared edge tessellation for watertight meshes.
- `std/finish` includes `brushed` for grain and oxidation, `seam` for repetitive panel gaps and `recess` for a planar interior layer. Give `recess` a view vector in the coordinates of the pane. This approximation adds no side geometry.

## Static diffuse lighting · 0.7

`use field from "std/light"` provides three static lighting operations and the reflector described below. In `world`, call `field.volume(lo,hi,cell)` once, then populate it with `field.source(center,halfExtents,linearRGB)` and `field.wall(center,halfExtents)`. Arguments use world coordinates. The first box spans the requested bounds, with an exclusive upper edge. Sources may be points. Wall extents must be strictly positive. Completely disjoint boxes are rejected. Cells touched by walls absorb light, including on overlaps. Source energy saturates at 16 per channel.

A bounded six-neighbour solve runs at build time for 16 diffuse steps and four occlusion steps. Changing the cell pitch changes the physical reach. Count `ceil((hi-lo)/cell)+2` cells per axis including a dark border. Limits are 256 per axis, 524288 total cells, 1024 boxes and 8388608 visits while stamping them. The optional `world.light` section stores four bytes per cell. The shader samples it once per lit surface using a normal bias and trilinear filtering. Empty declarations need no grid. Walls have no visible mesh and do not shadow direct lights. They also participate in the optional diffuse transfer below. Moving objects can receive the field but do not update it.

`std/finish` adds `footprint(offset,radii)` for a soft elliptical contact factor and `waterFilm(xz,dist,t,wetness)` for a world-up normal. Clearcoat affects directional, local and environment highlights. The compiler can share shadow instance ranges between opaque surfaces with identical mesh and vertex program. Displaced surfaces with different programs retain separate draws. See [the lighting study](LIGHT.md).

## Resident geometry and lighting · 0.8

The renderer pages indexed meshes by mesh and detail level. A level is needed if at least one material has a nonempty range in any active view. The first request for a level builds a shared vertex prefix from coarse to fine. All levels of a mesh share this prefix. Index ranges point into the current GPU buffer. A miss appends data when the reserve fits, otherwise the buffer is repacked before the next draw. Large underused buffers are trimmed on sustained low demand. This keeps the complete source and remapping storage on the CPU. It does not stream a world from a server or subdivide one large triangle mesh into independently culled clusters. Formula patches keep their own generated buffers.

Inspect `wl.renderer.geometry` for original `backing` bytes, currently pinned `active` bytes, allocated `capacity` bytes, cumulative `uploaded` bytes including padding and the number of `rebuilds`. These numbers exclude textures, formula patches and driver allocations. `wl.navigationMs` measures navigation to the first completed frame, including document parsing. `wl.load` separates source loading and decoding, initialization and GPU setup. The preview server compares all compiler inputs on reload, including imports and mesh files. A changed input or option triggers a fresh build.

In `world`, `field.reflector(center,normal,radius,albedo)` describes a fixed diffuse disk inside the light grid. Supply a nonzero normal, a positive radius and a linear RGB reflectance in [0,1]. Up to four disks share one RGBA8 transfer field. Compile-time samples include the emitting cosine, a softened solid-angle term, a smooth cutoff at eight radii and sampled visibility through the declared walls. At runtime local lights use the same field in reverse to update four RGB weights. Shading looks up the receiver weights at a normal-biased position. This approximates one diffuse bounce without tracing a ray per fragment. The disks do not draw geometry. Moving blockers, multiple scattering between disks and specular transport are outside this approximation.

`Surface.ior` defaults to 1.5 and is clamped to at least 1. For dielectric reflectance at normal incidence the renderer uses `((ior-1)/(ior+1))²`. `coat_rough` defaults to 0.145 and is clamped to [0.06,1] when a clear coat is present. A coat retains its own dielectric interface. The `std/optics` library evaluates the same pure expressions in simulation and shading.

| Expression | Meaning |
|---|---|
| `optic.dielectric(n)` | Normal reflectance in air |
| `optic.conductor(eta,k)` | Per-channel `((eta-1)²+k²)/((eta+1)²+k²)` |
| `optic.path(d,c,n)` | Refracted distance through a homogeneous layer, `d/sqrt(1-(1-c²)/n²)` with a grazing guard |
| `optic.transmission(a,s)` | Linear RGB Beer–Lambert attenuation `exp(-a*s)` using reciprocal distance units for `a` |

An opaque coloured clear layer can use twice the path length for a return trip. A blended shell still uses a scalar opacity. The functions do not trace a refracted background. See [the authoring guide](AI-GUIDE.md) for a complete program.

### Geometric tolerance and regional detail (0.9)

`std/form.circleSteps(radius:f32,error:f32) -> i32` takes two positive lengths in the same units and returns a multiple of four. The inscribed circle's sagitta is `r(1−cos(π/n)) ≤ rπ²/(2n²)`. The helper rounds the sufficient segment count up to whole quadrants. A request over 16,383 quadrants fails the precondition. This controls the authored cross-section. Distance-dependent simplification is a separate, screen-space decision.

The compiler can split a large, static, opaque indexed mesh into regions. Shared welded boundaries stay pinned. At UV seams the simplifier pairs the two corners on each incident face of the collapsing edge. It rejects ambiguous pairings, including those between separate atlas regions with identical normals. Instancing, transforms and material selection use the original placements. Dynamic or alpha-blended uses keep the mesh intact. For parametric patches the compiler orders grid sizes per axis. During a detail transition each row and column converges to a parent grid line. The surviving cells use the parent diagonal, UVs and normals, including the distinct normals on either side of a declared fold. Parent normals use the same packed format as indexed meshes. At runtime each visible region can select a different detail level, and its vertices move toward the next surface before switching indices. No camera-specific mesh variants are required in source. [Authoring example](AI-GUIDE.md) · [Web delivery](WEB.md)

## Images, painted surfaces and data ports · 0.10

`texture` names a resource shared across instances. Names must be unique across linked modules. Paint and host frame targets take dimensions in 1…4096. Static PNGs have a decoded pixel budget of 8192² per file. The linker reuses texture slots across material groups. A single draw exceeding the WebGPU defaults emits W0305, a dimension exceeding 8192 emits W0306. The player requests the corresponding adapter limits without resizing or dropping inputs. The following are alternative declarations.

```text
texture Print from "label.png" srgb smooth clamp
texture Grain from "color.png" normal_gl "normal.png" orm "arm.png"
texture Layers[512,256] mipmap { rect(vec2(0.0),vec2(512.0,256.0),vec4(1.0),0.0) }
texture Live[640,360] linear nearest repeat
```

- Image files resolve relative to their declaring module. Non-interlaced 8/16-bit grayscale, RGB or RGBA PNGs are decoded at build time into RGBA8. Use an explicit color space. ICC profiles are not converted.
- `sample_pbr(Grain,f,uv,strength)` in a surface returns a `Surface`. Base color defaults to sRGB. The tangent-space normal (`normal_gl` or `normal_dx`) and ORM (R occlusion, G roughness, B metallic) stay linear. Filtering defaults to `mipmap repeat`. Opaque equal-sized inputs use two bindings for RGB + AO and tangent XY + roughness + metallic. Otherwise three bindings preserve source resolution and base alpha. Normals use the positive Z hemisphere. The explicit `tangent_normal(f,uv,rg,strength)` takes normalized encoded XY, with positive Y along increasing V. Use the same continuous coordinates as the texture lookup. Evaluate derivatives before any fragment-dependent branching. See [examples](MATERIALS.md).
- A paint block uses the same drawing commands as the HUD, in target pixels from the upper left. It reads state and draws into a transparent sRGB canvas. It cannot change simulation state, control the camera or sample a texture. This also rules out target feedback loops. Screen-space commands still belong in `on view`.
- A sized declaration without a block accepts external frames. [Web bindings](WEB.md) describe frame ownership. Sampler defaults are `srgb smooth clamp`. Other options include `linear` for byte data, `nearest`, `mipmap` for trilinear sampling with up to 2× anisotropy and `repeat`. Evaluate mipmapped samples in uniform fragment control flow for valid derivatives.
- `sample2d(Print,f.uv)` yields linear RGBA, straight alpha, with normalized UV measured from the top left of `std/stock.Panel`. The material can read one or more sources, combine them and apply its own mapping. An optional `varying(v){return vec4(v.uv,0.0,1.0)}` material stage supplies a perspective-interpolated `f.attr` vector to the fragment. It defaults to zero.
- Pick the material at each placement. Standard surfaces can sample color, roughness and emission. Existing `unlit` content remains in scene grading. `material Name display` sends clamped linear `Surface.albedo` to display output, bypassing scene lighting and grading. Add `blend` for straight `opacity`. A display can be occluded and viewed through glass. To cast light on nearby geometry add an explicit light.
- The compiler selects `direct` if all reachable placements use display materials and there is no custom sky or reflection. This allows `program "Widget" {transparent:true}`. Mixed views keep the HDR pipeline and one additional color/coverage attachment. World-space displays share the depth buffer. Ordinary scenes retain the existing path. Vector-only pages continue to use the SVG renderer.

In the main module an `input gain:f32=1.0` or `output value:f32=0.0` declaration defines a typed port with a required initial value. Supported types are `f32`, `i32`, `bool`, `vec2`, `vec3` and `vec4`. The host writes inputs. WorldLang may read them and update outputs using the normal state rules. The host can read output snapshots. See [the interactive example](../examples/tides/main.wl) and [the port and timeline tests](../tests/targets.test.mjs).

### Named output rows

An output array in the main module exports one read-only host port per named row. Its elements must be supported port types. Each row name is unique across main-module declarations and output ports. Names inherited from the host object prototype are reserved. Labels are optional. An ordinary input or output declaration continues to expose a single port.

```wl
input trim=0
@choices(gains.labels) @keys("ArrowRight","ArrowLeft") @reset("Digit0")
output band:i32=gains.index.voice
output gains:[i32]=[
  bass "低频":0,
  voice "中频":0,
  treble "高频":0,
]
on tick(dt){
  for i in 0..len(gains){gains[i]=trim+if band==i {3} else {0}}
}
```

WL code reads and writes the array. The host sees `bass`, `voice` and `treble` at their existing addresses within that array. For example, `{outputs.voice}` in a presentation and `wl.io.read("voice")` refer to the same cell as `gains[gains.index.voice]`. These public names also appear in the debugger's state listing. There is no extra host port for the whole array and no implicit variable named `voice`.

Use `--impact voice` to locate the row and inspect conservative reads and writes of its array. The dependency graph includes the individual output views and their consumers. Resolve an ambiguous short name with its module qualifier.

Snapshots are for replay within a build. A change to a port's name, order, mode, type, storage width or address invalidates the saved port layout. A build that expects a layout rejects snapshots lacking it. Matching port layouts alone do not provide state migration between different programs.

### Static lists in an inline presentation

Any list in an inline presentation can contain a finite `for i in lo..hi { ... }` record generator. Bounds are signed integer constants with an exclusive upper limit. List entries before, between and after generators retain their order. The compiler expands the records before ordinary presentation validation. Output paths still resolve live when the presentation runs.

```wl
output samples:[vec2]=[
  recent "1 min":(18,21),
  earlier "2 min":(17,20),
]
presentation {
  chapters:[{id:"compare",title:format("{len(samples)} measurements"),nodes:[
    for i in 0..len(samples){
      id:samples.names[i],kind:"text",
      rich:[{text:samples.labels[i]},{text:"  "},{text:binding(samples[i].x)}]
    }
  ]}]
}
```

In a generated record, `a.names[i]` and `a.labels[i]` select a declared name or label. `a.paths[i]` yields a live output path such as `outputs.recent`. Use `binding(a[i])` where text needs a braced reference. A single vector component such as `.y` becomes the corresponding numbered component. `binding` and `format` are also available in ordinary inline presentation fields. An ordinary quoted string keeps its existing presentation binding syntax. Only explicit `format("row{i}")` expands integer fields at compile time.

Indices and formatted integers can use the loop variable, i32 constants, `len`, named positions, unary minus and integer `+ - * / %`. A scalar constant array with a list initializer can supply numbers or booleans by index. A static expression cannot capture the current contents of a mutable array or invoke an arbitrary function. Array metadata respects module visibility.

A constant array of records may supply scalar fields in generated records. The compiler follows the declared field order, named initializers, defaults and direct constant aliases. Nested paths such as `steps[i].style.hold` must end in a finite `f32`, an `i32` or a `bool`. An unknown field, a record as the final value, or an attempt to read a live state is rejected. The usual checks for the destination field still apply. For example, [heat transfer trials](../examples/heat-contact/trials.wl) uses the same table to set several inputs together and to recognize a match after manual edits.

```wl
struct Level { power:i32, enabled:bool=true }
const levels:[Level]=[idle "Off":(0,false), normal "On":Level{power:12}]
// In a presentation nodes list
for i in 0..len(levels){
  id:levels.names[i],kind:"action",label:levels.labels[i],action:"set",
  changes:{power:levels[i].power,enabled:levels[i].enabled}
}
```

The compiler accepts one level of generators, with 1 to 4,096 records per range, up to 65,536 generated values including containers and 8,388,608 generated string code units. It reports invalid projections and out-of-bounds indices with `E0489`. Inspect `staticLists` for the output list, offset, loop range and location. See the [frequency bands](../examples/signal-gain/rows.wl) and [temperature history](../examples/thermal-history/rows.wl) examples.

### Input properties and interaction

A scalar input may supply control properties next to its initial value. Its type and current value still belong to the port. The declaration creates no visible node. Place a control or read the value wherever the work needs it.

```wl
input gain=0.5 with {label:"增益",min:0,max:1,step:0.1,unit:" dB"}
input elapsed=0.0 with {bind:"elapsed"}
presentation {
  chapters:[{id:"mix",title:"{values.gain.label}",nodes:[
    {id:"slider",kind:"control",control:"gain"},
    {id:"live",kind:"metric",label:"{values.gain.label}",path:"values.gain",unit:"{values.gain.unit}"}
  ]}]
}
```

A port can derive permitted choices from the same constant table used by
the simulation, including a public constant of an imported module.

```wl
input alloy=0 with {choices:metals.indices}
input speed=60 with {choices:rates,unit:" rpm"}
const metals:[f32]=["Steel":7850.0,"Aluminium":2700.0]
const rates:[i32]=[30,60,120]
```

- `table.indices` provides every valid zero-based index for an i32 input.
  Missing min and max are derived. Existing bounds, actions, defaults and
  any other presentation declaration are checked against the same choices.
  Use `metals.labels[alloy]` in formatted text to show the selected name.
- `choices:rates` provides the actual scalar values. Their type must match
  the port. They must be finite compile-time values, distinct in storage.
  Decimal literals preserve their original host values through constant
  aliases and negation. Arithmetic uses the resulting WorldLang value.
- Both forms require an explicit list of elements. A repeat count cannot
  generate an unbounded list of control options. `inspect --impact` reports
  the declaration, reference, projection and count. Low-level writes remain
  type checked independently. Use explicit bounds in calculations where needed.

- `label` and `unit` are strings, `readonly` a boolean. A unit also supplies the existing command check for matching units. Unit strings carry no dimensional algebra or conversion. Use `{gain.label}` or `{gain.unit}` in formatted WorldLang text. The equivalent presentation references work in binding-aware text, including rich text and metric captions. They resolve to literal strings. Explicit text and per-node labels remain local.
- `min` and `max` are inclusive. `step` is a positive control increment. A control can choose its own increment or narrower bounds. `choices` lists actual permitted scalar values. A bounded or enumerated input needs a constant initializer, checked at its stored precision. Host-facing properties preserve the entered decimals. Keyboard and reset actions remain on writable states and outputs.
- `bind` names an explicit presentation clock. Use a bool for `paused`, i32 or f32 for `index`, and f32 for `time`, `elapsed`, `simulation`, `progress` or `aspect`. The clock owns its bounds. An input name alone never implies a binding. Other properties also work without a presentation.
- Existing `presentation.controls` declarations remain available. Matching properties merge, with both sources listed under `wl inspect file.wl --impact gain`. Conflicts report both locations. `wl inspect file.wl --domains` exposes the input properties. `wl refs file.wl --id gain` finds inline references. To change the property separately from a node named gain, use `wl edit file.wl --id input.gain --field label --value '"主增益"' -o copy.wl`.
- These checks govern interaction through the presentation. Low-level port writes retain their original type checks. A control proposal, animation track, claim or clock follows the existing interaction rules. Every typed input still needs a value in the source.

## Skinned geometry and sparse shape targets

A rig is data. The same declaration can animate an articulated mechanism,
a bending plant or a character. The vertex path is shared with ordinary
draws and shadow rendering. It is omitted for programs without rigs.

```wl
state axes:[vec3;2]=[vec3(0.0);2]
state weights:[f32;1]=[0.0;1]
mesh Blade from "blade.wlrig" pose axes morph weights
```

Set axes in the simulation or via an ordinary control. Each vec3 is the
rotation axis times its angle in radians, in the parent-aligned rest frame.
Zero denotes the rest rotation. Each morph weight scales one target.
Omit the morph clause and state when there are no targets. Shape offsets
are applied before linear blend skinning. The runtime updates only changed
pose palettes. Instances of a declaration share its pose. Use separate
declarations for independent poses. A rig currently uses a single geometric
detail level. Local material coordinates follow the bind geometry and world
coordinates follow deformation. The optional browser method
`wl.renderer.joints(meshId)` returns joint positions in mesh space on demand.

A wlrig-1 file is JSON with these fields.

| Field | Data |
| --- | --- |
| format | The string `wlrig-1` |
| positions, normals, uv | Flat floating-point arrays, 3, 3 and 2 components per vertex |
| indices | Triangle indices starting at zero |
| joints | Records with unique name, earlier parent index or -1, and a three-component rest pivot in model coordinates |
| twists | Optional extra skin rows after the joints, each with follow and driver indices, a unit axis and a gain |
| weights | One list of [row, positive weight] pairs per vertex. The sum must be within 0.002 of one |
| targets | Optional named records with deltas containing [vertex, dx, dy, dz, dnx, dny, dnz] rows |
| pad | Positive conservative maximum displacement in model units used for culling |
| notices | Optional list of license and attribution strings carried to built files |

The compiler checks indices, array lengths, hierarchy order and bindings.
The author must bound displacement. See [the mechanical fixture](../tests/rig.browser.test.mjs)
and [the optional body adapter](../toolkits/gnm/README.md).

## Choosing a surface

Use `std/finish` and supply scale in the same space as your sample coordinates.
Use the projected pixel span for filtering small features. Choose `molded`
for a granular solid, `textile` for a fabric with fiber sheen, `diffuseLayer`
for soft wrapped light, `lacquer` for a coated substrate, or `rubber`,
`twill` and `pavement` for their corresponding microstructures. The renderer
does not infer a surface from an object name. Sheen and diffuse wrap are
independent controls. Wrapped diffuse lighting approximates scatter
without simulating light transport through a volume.


### Optical interfaces

`material Name medium [deep] [two_sided]` provides a `surface(f)` stage returning `Medium` in place of `Surface`. The usual vertex displacement and varying stages are available. The compiler rejects the combination with `blend` or `display`. Ordinary materials keep their existing pipeline. The optional `deep` selects the optically thick, no-background limit at compile time. A finite interface samples a single immutable opaque background before ordinary blending. It cannot recursively see another finite layer. See [media, waves and authoring examples](MEDIA.md) and `wl catalog medium --json`.

## Additional world declarations

Use `wl catalog view --json` for the fields, required arguments and defaults of all six scene statements. For a single statement, use `wl catalog view.sun`, `view.camera`, `view.light`, `view.fog`, `view.grade` or `view.reflection`. For example, `sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}` turns off direct and ambient sunlight. The direction is required even for zero intensity.

With `cinema {rayMaterials:true}`, indexed meshes and [formula patches](../acceptance/07/mirror-patch.wl) reuse their procedural surface at secondary intersections. The compiler checks unsupported dependencies. Run `wl catalog rayMaterials` for an example. A rigid `place` or `draw` can append `radiance expr` after its optional tint. A linear RGB vec3 supplies outgoing radiance to off-camera rays. A zero vector blocks those rays. See [geometry and visibility](RAY-INSTANCES.md). Use `wl catalog radiance`, `wl catalog cinema.lights`, `wl catalog hdr`, `wl catalog mesh_triangles` and `wl catalog reside` for examples of secondary geometry, dense light arrays, output, indexed faces and residency. [Time and memory observations](TELEMETRY.md) and [geometry budgets](RESIDENT.md) share the read-only `FrameStats` record.

For a reflected `patch`, the compiler collects reachable variants and the device computes their finest grids. The raster and secondary views share grid positions, texture coordinates, encoded normals and index order. Static indices select specific variants and dynamic indices may require a whole family at startup. The renderer counts all finest-level triangles per instance toward `rayTriangles` and fixed host copies toward `geometryHostBytes`. A `patch` does not accept `reside` or material vertex displacement.

[Optional secondary geometry](../acceptance/07/mirror-resident.wl) uses the existing `reside` binding. A pageable region uses its finest source level for secondary hits when a view or granted request pins that level. Otherwise it uses the next resident level. A secondary hit alone never initiates a request. Unowned meshes keep full detail. `rayTriangles` reserves full detail in either case. See [mesh residency](RESIDENT.md).

Use `universe {adaptive:false}` to keep a world's initial quality budget fixed. World budgets adjust only with `adaptive:true`. This option does not set the viewport size or bypass the player’s maximum canvas dimensions. A standalone program without world features may use the player’s separate automatic resolution controller.

Use `sample_field(data,width,uv)` to read a persistent `state data:[vec4;N]` from a GPU material. The constant integer width must divide N, with at least two rows and two columns. Data is row-major. Coordinates are clamped to [0,1] and span the first through last cell centres. The result is a bilinearly interpolated `vec4`.

With `rayMaterials:true`, secondary `Surface` and enabled `Medium` stages, `displace`, `varying` and their helpers read the same frame snapshot as the primary pass. [Fields in a mirror](../acceptance/07/mirror-field.wl) uses separate grids for absorption at a solid's entry point, sheet opacity and emission. Keep changing colours separate from displacement data to avoid unnecessary vertex work.

When a compute job already owns a GPU array, index it directly. `storage dye:[vec4;257]` makes `dye[i].xyz` available in material, vertex and sky code. A read sees the current slot, including after two successive writes to the same array. The writer still runs in `compute`. Use an explicit `readback` only if the CPU needs the values. With `rayMaterials:true` the same access works in reflected surface, enabled medium and vertex programs. The compiler binds the reachable subset of up to six shared storage inputs. `W0308` reports a device requirement above eight storage buffers in one shader stage. See [GPU-fed glass](../acceptance/07/mirror-storage.wl) and [GPU-driven vertices](../acceptance/07/mirror-storage-motion.wl).

For [deep water in mirrors](../examples/breakwater/main.wl), declare `material Water medium deep` and use `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayEnvironment:true}`. `Medium.coverage` controls holes. `foam` redistributes the light from covered samples. Deep interfaces terminate transmission even at zero extinction. A finite `medium` is required for visible submerged objects. See [optical tests](DEEP.zh-CN.md).

For [fixed cameras with changing shading](../acceptance/07/mirror-cache.wl), `cinema {reflection:1.0,rayMaterials:true,rayHitCache:true}` reuses the first triangle hit only. The cache needs one reflection segment without layers, rough samples, displacement or varying programs. It uses two extra bindings and 32 GPU bytes per pixel. The renderer traces the ray again if the cache cannot be allocated. See [cost and invalidation](HIT-CACHE.zh-CN.md).

For [nested mirrors](../acceptance/07/mirror-chain.wl) and [thin transparent layers](../acceptance/07/mirror-layers.wl), use `cinema {reflection:1.0,rayMaterials:true,reflectionBounces:3,reflectionLayers:2}`. Both counts are optional integer literals. `reflectionBounces` allows 1–8 reflected segments starting at the visible surface and defaults to 1. `reflectionLayers` allows 1–16 combined `blend` and enabled `medium` hits per segment and defaults to disabled. Multiple segments or explicit layers need `rayMaterials:true` and positive triangle capacity. For a full-coverage finite `medium`, add `rayMedia:true`. By default only the main path can split. For repeated splitting, set `reflectionBranches` to an integer literal from 1 to 128 and use at least two reflection segments. This is one budget per pixel, shared across all reflected children. The independent flag `rayEnvironment:true` reuses the scene lighting probe and any baked light grids on secondary materials. It requires `rayMaterials:true`. See [secondary media](CINEMA.md#secondary-media) and [counting and cutoff behavior](CINEMA.md#mirror-paths-in-worldlang).

For [rough local reflections and frosted glass](../acceptance/07/mirror-frost.wl) use `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayMediumDepth:1,rayRoughSamples:16}`. The 2–64 sample count is a compile-time budget. `Surface.rough` controls eligible mirrors and `Medium.rough` controls reflected interfaces. Both may vary at run time. A smooth primary mirror shares its first hit across samples. A fully smooth path is evaluated once. Direct visibility to a light follows the unperturbed straight segment. See [cost and error measurements](FROST.zh-CN.md).

For [nested solids in a mirror](../acceptance/07/mirror-volumes.wl), use `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:2,reflectionLayers:4,reflectionBounces:2}`. Set `boundary:true` in the `Medium` returned by a `medium two_sided` material. Give each closed solid its own placement with outward winding and normals. The optional `rayMediumDepth` is a unitless integer literal from 1 to 8. It limits simultaneous interiors. Each transmitted entry and exit costs one layer. [Total internal reflection](../acceptance/07/mirror-prism.wl) starts another segment in the same medium and costs no layer or branch. Reflected rays start in air unless you enable [initial containment](../acceptance/07/mirror-origin.wl) with `rayOriginSolids`, a unitless integer literal in 1..32 requiring `rayMediumDepth`. It limits the number of candidate placements hit by a separate view probe, including objects behind the eye. Exceeding either limit blocks the path. By default solids must be disjoint or strictly nested. To allow [intersections](../acceptance/07/mirror-overlap.wl) add `rayOverlap:true` with `rayMediumDepth` in 2..8. At each position, the last entered solid still containing the ray owns the interval. Every crossed face including a buried exit costs one layer. Each solid needs its own placement and an outward winding. Avoid coincident faces. Omitting the depth preserves the sheet model. The primary view is unchanged. See [closed media](CINEMA.md#closed-media-in-a-mirror).

For [light shafts in a mirror](../acceptance/07/mirror-scatter.wl), use `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayMediumDepth:1,rayScatterSteps:8}`. The optional `rayScatterSteps` takes a unitless integer literal from 1 to 32 and requires `rayMediumDepth`. It controls midpoint sampling of direct single scattering on each finite interval inside a closed `boundary:true` medium. Set `Medium.scattering` and `Medium.phase` at the boundary. Sheets always use scattering only for extinction. Closed media do so when the count is omitted. The option leaves the primary view unchanged. See the [complete example](CINEMA.md#single-scattering-in-a-mirror) and [verification report](SCATTER.zh-CN.md).

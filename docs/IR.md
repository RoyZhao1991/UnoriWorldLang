# The IR: semantics, equivalence and what is verified

This is the contract between `src/lower.mjs` (which produces the IR), `src/opt.mjs` (which rewrites it), `src/wasm.mjs` (which encodes it) and
`verify/` (which checks the rewriting). [`verify/sem.mjs`](../verify/sem.mjs) is the executable form of the operator tables below.

## Program and values

A module is a list of functions over one memory. Values are 32-bit patterns of type `i32` or `f32`. A function has typed locals; parameters come
first, all other locals are 0 **on every call**. Calls return zero or more values. Memory is 32-bit words, addressed in bytes as
`u32(a) + off` with no wrap-around at 2^32.

## Expressions: total and without effects

| node | meaning |
|---|---|
| `c t v`, `l t id` | constant, local |
| `u op a`, `b op a b` | operator, tables below |
| `sel a b c` | `a` if `c != 0`, else `b`; all three are evaluated |
| `ld t a off` | the word at `u32(a) + off` in the current memory |

**An expression never writes, never traps by itself and never fails to finish.** Whatever could fail is stated by a separate check in front of it.
An `ld`, `div_s` or `rem_s` whose check is missing has no meaning in this IR, so removing a check needs a proof while removing an unused
expression needs none. `ld` and divisions list the sites that guard them (`g`), which is how a check that lost its last user is told apart from one
that was proved.

### `i32`

| operator | result |
|---|---|
| `add sub mul` | modulo 2^32, two's complement; overflow wraps and is not an error |
| `div_s` | rounds toward zero. Outside its domain for `b = 0` and for `-2147483648 / -1` |
| `rem_s` | sign of the dividend. Outside its domain for `b = 0` only: `-2147483648 % -1 = 0` |
| `shl shr_s` | shift count modulo 32; `shr_s` copies the sign |
| `and or xor`, `min max`, `eqz eq ne lt gt le ge` (signed), `lt_u` | the usual result; comparisons give 0 or 1 |
| `trunc_sat_f32_s` | toward zero, saturating; NaN gives 0 |

### `f32`

IEEE 754 binary32, rounding to nearest, ties to even, subnormals kept, no contraction and no reassociation.

| operator | edge cases |
|---|---|
| `add sub mul div sqrt` | each rounds once; `x / 0` is an infinity or NaN and not a trap; `sqrt(-0) = -0`, `sqrt(x < 0) = NaN` |
| `min max` | NaN if either side is NaN; `-0 < +0` |
| `eq lt gt le ge` / `ne` | false / true if either side is NaN; `-0 = +0` |
| `floor ceil trunc nearest` | keep the sign of zero, infinities and NaN |
| `neg abs`, `reinterpret`, `ld`, `st`, `set`, `sel` | act on the bits and keep NaN payloads |

**The payload and sign of a NaN that arithmetic produces are unspecified**, as in Wasm. Equality of floats below is equality of bits, except that all
NaNs count as equal. A program that calls `bits()` on a computed NaN is outside the claim.

## Statements: all effects, in order

| node | effect |
|---|---|
| `set id e` | assigns a local |
| `st t a off e` | writes one word |
| `chk i n site` | traps at `site` unless `0 <= i < n` |
| `nz e site` | traps if `e = 0` (division by zero) |
| `ovf a b site` | traps if `a = -2147483648` and `b = -1` (division overflow) |
| `trap site` | traps |
| `call f args outs` | runs `f`; its effects happen here |
| `if`, `block`, `br`, `ret` | structured control |
| `loop` | repeats until a `br` leaves it |
| `for v lo hi` | `v` counts up from `lo` while `v < hi`. `hi` is evaluated again before each round. The body does not assign `v`; `v` is undefined afterwards |

**A trap** writes the site number to word 0 of memory and stops. It is final, and the first one reached wins, so two checks may not swap places with each
other or with a store. In the source, both operands of `/` are evaluated first, then division by zero is checked, then overflow.

**Resources.** A `while` loop traps at a site after 16,777,216 rounds; this is ordinary semantics. Running out of call stack is a limit of the
machine: optimized code may use less stack and get further. A call that can recurse is never treated as removable.

## Equivalence

Optimized IR **B** is correct for unoptimized IR **A** if, for every initial memory, every argument and every exported function, both perform the same stores in the
same order with equal addresses and values, return equal values, and end the same way: both return, or both trap at the same site, or both run forever.
B may omit a check only if it cannot fail when control reaches it.

This is stronger than "the same final memory", and it is what the reported bug broke: `(a / b) * 0` became `0`, so a run that had to stop went on.

## What `verify/` checks

`wl verify <file>`, or `--verify` with any other command, checks **the actual pair A, B of that one program** every time (translation validation). It neither trusts nor
reads the optimizer's labels.

1. [`validate.mjs`](../verify/validate.mjs) walks A and B side by side and expands inlined calls itself. Each pair of stores, calls, returns and conditions becomes a proof goal.
   At loops it keeps only those equalities between locals that it can show again after one round.
2. [`logic.mjs`](../verify/logic.mjs) turns a goal and the path conditions into clauses. `i32` arithmetic, comparisons, float comparisons, `neg abs min max` are exact to the bit.
   Rounding float operations and `ld` are uninterpreted: equal arguments give equal results, nothing more is assumed.
3. [`sat.mjs`](../verify/sat.mjs) looks for a refutation. It is **not trusted**. [`rup.mjs`](../verify/rup.mjs) replays the refutation, clause by clause, by unit propagation. Without an accepted
   certificate there is no "proved".
4. A failed goal yields a **witness**: concrete values which `sem.mjs` evaluates to different results. Running out of budget counts as "not proved".

**If a proof fails, the safe operation stays**: the refused check is put back, the program is compiled and checked again, and the command names the check. If anything other than
a check is refused, the unoptimized IR ships and the command exits with 1.

[`rules.mjs`](../verify/rules.mjs) checks the folding rules for **all** inputs. It feeds `foldE` every operator with variables and boundary constants and proves
whatever comes back. Integer rules use certificates. Rules over one float, and the constant multiplications behind `lib/noise.wl`, are run over all 2^32 inputs in real Wasm.
Eleven deliberately wrong rules must be rejected with a witness, the first being `(x / y) * 0 -> 0`: `x = -2147483648, y = -1`, a trap against `0`.

The four site categories of `inspect --proofs`:

| status | meaning | who confirms it |
|---|---|---|
| `retained` | at least one copy of the check is in the shipped code | the validator found it in B |
| `proved` | the check cannot fail; removed | a certificate for each removed copy |
| `eliminated` | the check cannot fail **and** the operation it guarded is gone as well | a certificate for each removed copy |
| `unreachable` | control never gets there | contradictory path conditions, or no caller left |

An unused operation whose check *can* fail is `retained`: `let unused = a / b` still divides by nothing at run time, but its two checks run.

None of this is in the shipping path. `src/` and `runtime/` do not import `verify/`, a test enforces that, and the `.wasm` is byte for byte the same with and without `--verify`.

## Scope: what is not verified

Covered: inlining, folding, copy propagation, removal of checks and dead code, unused functions, and renumbering of locals, for the simulation, culling and draw-list code of one program at a time.

**Trusted, and only tested:**

- the front end: lexer, parser, type and effect checker, and the lowering to IR. If lowering forgets a check, A and B lack it alike
- the Wasm encoder, the Wasm engine and the hardware
- `validate.mjs`, the circuits in `logic.mjs`, `rup.mjs` and `sem.mjs` themselves. There is no machine-checked proof that they are right. They are tested against real Wasm, brute force, forged certificates,
  sabotaged programs and random programs
- everything on the GPU (WGSL, drivers) and in the JavaScript host. Changes there are tested by comparing pixels, not proved

**Also not shown:** that the optimizer is right for *every* program (each program is checked by itself), that a program finishes, its timing or stack use, or that the source program does what its author wants.

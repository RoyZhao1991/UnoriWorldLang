import test from 'node:test';
import assert from 'node:assert/strict';
import {validate} from '../verify/index.mjs';
import {checkIndexMath} from '../verify/index-math.mjs';
import {SEM, bitsOf} from '../verify/sem.mjs';

const index = {o:'l', t:'i32', id:7};
const i = v => ({o:'c', t:'i32', v});
const f = v => ({o:'c', t:'f32', v:Math.fround(v)});
const unary = (op, a, t='f32') => ({o:'u', op, t, a});
const binary = (op, a, b, t='i32') => ({o:'b', op, t, a, b});
const select = (a, b, c) => ({o:'sel', t:a.t, a, b, c});
const float = a => unary('f32.convert_i32_s', a);

function record(key, n, expected) {
  const classes = new Map(), ids = new Uint16Array(n);
  for (let k = 0; k < n; k++) {
    const bits = expected(k) >>> 0;
    if (!classes.has(bits)) classes.set(bits, classes.size);
    ids[k] = classes.get(bits);
  }
  return {key, n, ids, values:Uint32Array.from(classes.keys())};
}

test('index checker agrees with the independent integer and exact rational semantics', () => {
  assert.equal(validate.indexMath, checkIndexMath);
  for (const [op, run] of Object.entries(SEM)) {
    const floatInput = op.startsWith('f32.')
      ? !['f32.convert_i32_s','f32.reinterpret_i32'].includes(op)
      : ['i32.trunc_sat_f32_s','i32.reinterpret_f32'].includes(op);
    const type = op.startsWith('i32.') || /^f32\.(eq|ne|gt|ge|lt|le)$/.test(op) ? 'i32' : 'f32';
    const a = floatInput ? float(index) : index, b = floatInput ? f(7) : i(7);
    const key = run.length === 1 ? unary(op, a, type) : binary(op, a, b, type);
    const r = record(key, 129, k => run(bitsOf(a.t, k), bitsOf(b.t, 7)));
    assert.equal(checkIndexMath([r]), true, op);
    r.values[r.ids[63]] ^= 1;
    assert.equal(checkIndexMath([r]), false, op);
  }
});

test('shared nodes round to f32 at each operation and preserve signed zero', () => {
  const x = float(binary('i32.rem_s', index, i(127)));
  const square = binary('f32.mul', x, x, 'f32');
  const total = binary('f32.add', square, f(0.75), 'f32');
  const root = unary('f32.sqrt', total);
  const key = binary('f32.div', root, f(3.2), 'f32');
  const r = record(key, 4096, k => {
    const n = SEM['f32.convert_i32_s'](k % 127);
    const s = SEM['f32.mul'](n, n);
    const y = SEM['f32.sqrt'](SEM['f32.add'](s, bitsOf('f32', 0.75)));
    return SEM['f32.div'](y, bitsOf('f32', 3.2));
  });
  const z = record(select(f(-0), f(0), index), 32, k => k ? 0x80000000 : 0);
  assert.equal(checkIndexMath([r, z]), true);
  z.values.reverse();
  assert.equal(checkIndexMath([r, z]), false);
  for (const v of [-2147483648,-8193,-65,-64,-1,63,64,8192,2147483647]) {
    const sum = binary('i32.add', index, i(v));
    assert.equal(checkIndexMath([record(sum, 17, k => k + v)]), true);
  }
});

test('a malformed table, even at the last position or in a later partition, is refused', () => {
  const r = record(binary('i32.and', index, i(1)), 4, k => k & 1);
  const reject = patch => assert.equal(checkIndexMath([r, {...r, ...patch}]), false);
  assert.equal(checkIndexMath([r]), true);
  assert.equal(checkIndexMath(null), false);
  assert.equal(checkIndexMath([null]), false);
  for (const n of [0, -1, 1.5, 5, NaN]) reject({n});
  for (const ids of [[0,1,0,1], Uint32Array.of(0,1,0,1), Uint16Array.of(0,1,0,0),
    Uint16Array.of(0,1,0,2), Uint16Array.of(0,1,0,65535)]) reject({ids});
  for (const values of [[0,1], Int32Array.of(0,1), new Uint32Array(), Uint32Array.of(0,1,2),
    Uint32Array.of(0,1,0), Uint32Array.of(0,1,2,3,4)]) reject({values});
  // A duplicated representative can be fully used and still split one class.
  reject({values:Uint32Array.of(0,1,0), ids:Uint16Array.of(0,1,2,1)});
});

test('unsupported shapes, type errors, integer traps and nonfinite intermediates fail closed', () => {
  const r = record(index, 8, k => k);
  const cycle = binary('i32.add', index, i(0));
  cycle.b = cycle;
  for (const key of [
    null, cycle, {...index, id:-1}, {...index, t:'f32'}, {...index, a:index},
    {o:'ld', a:index, off:0, t:'i32'}, {o:'call', t:'i32', args:[index]},
    binary('i32.add', index, i(0), 'f32'), binary('i32.add', index, f(0)),
    binary('i32.add', index, {...index, id:9}), binary('i32.add', index, i(1.25)),
    binary('i32.add', index), binary('constructor', index, i(0)),
    select(index, index, f(1)), binary('i32.div_s', index, i(0)),
    binary('i32.rem_s', index, i(0)), binary('i32.div_s', i(-2147483648), binary('i32.sub', index, i(1)))
  ]) assert.equal(checkIndexMath([{...r, key}]), false);
  // select evaluates both operands. A bad value in the unused operand
  // must not disappear behind the finite result observed at index zero.
  for (const a of [
    f(Infinity), f(-Infinity), f(NaN), unary('f32.reinterpret_i32', i(0x7fc00000)),
    unary('f32.sqrt', f(-1)), binary('f32.div', f(1), float(index), 'f32'),
    binary('f32.div', f(0), float(index), 'f32')
  ]) assert.equal(checkIndexMath([record(select(a, f(0), index), 1, () => 0)]), false);
});

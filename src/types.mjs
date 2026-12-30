const prim = (name, words = 1) => ({ k: name, name, words });
// Wasm i32.trunc_sat_f32_s. Clamp before converting so overflow saturates.
// ToInt32 truncates in range and maps NaN and both signed zeros to integer 0.
export const truncSatI32 = x => Math.max(-2147483648, Math.min(2147483647, x)) | 0;
// Find the first significant-digit precision which round-trips to x.
// Callers supply a stored f32. Retain signed zero and non-f32 inputs.
export function decimalF32(x){
  if(x===0||!Number.isFinite(x))return x;
  for(let digits=1;digits<=9;digits++){
    const y=Number(x.toPrecision(digits));
    if(Math.fround(y)===x)return y;
  }
  return x;
}
export const T = {
  f32: prim('f32'), i32: prim('i32'), bool: prim('bool'), void: prim('void', 0), str: prim('str', 0), err: prim('error', 0),
  vec2: { k: 'vec', n: 2, name: 'vec2', words: 2 }, vec3: { k: 'vec', n: 3, name: 'vec3', words: 3 }, vec4: { k: 'vec', n: 4, name: 'vec4', words: 4 },
  quat: { k: 'quat', n: 4, name: 'quat', words: 4 },
};
export const BUILTIN_TYPES = { f32: T.f32, i32: T.i32, bool: T.bool, vec2: T.vec2, vec3: T.vec3, vec4: T.vec4, quat: T.quat };
export const vecOf = n => [, T.f32, T.vec2, T.vec3, T.vec4][n];
export const arrayOf = (el, n) => ({ k: 'array', el, n, name: `[${el.name}; ${n}]`, words: el.words * n });
export const same = (a, b) => a === b || a === T.err || b === T.err || (a.k === 'array' && b.k === 'array' && a.n === b.n && same(a.el, b.el));
export const isNum = t => t === T.f32 || t === T.i32 || t.k === 'vec';
export const isFloaty = t => t === T.f32 || t.k === 'vec';
// every value is a flat tuple of 32-bit scalars; bool is stored as i32
export function scalars(t) {
  if (t === T.f32) return ['f32'];
  if (t === T.i32 || t === T.bool) return ['i32'];
  if (t.k === 'vec' || t.k === 'quat') return Array(t.n).fill('f32');
  if (t.k === 'struct') return t.fields.flatMap(f => scalars(f.ty));
  return [];
}
export const fieldOffset = (t, name) => { let o = 0; for (const f of t.fields) { if (f.name === name) return o; o += f.ty.words; } };

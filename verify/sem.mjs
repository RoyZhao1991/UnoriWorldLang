// Executable semantics of every IR operator (docs/IR.md), written from the definition and independent of the optimizer and of the host's
// floating point: values are 32-bit patterns, floats are exact big-integer rationals rounded once to nearest-even.
export const NAN = 0x7fc00000, MIN = 0x80000000, INF = 0x7f800000;
const P23 = 1n << 23n, P24 = 1n << 24n, len = n => BigInt(n.toString(2).length);
const u = x => x >>> 0, bool = b => b ? 1 : 0;
export const isNaN32 = b => (b & 0x7fffffff) >>> 0 > INF;
const isInf = b => u(b & 0x7fffffff) === INF, isZero = b => (b & 0x7fffffff) === 0, neg = b => b >>> 31;
const dec = b => { const e = (b >>> 23) & 255, m = BigInt(b & 0x7fffff); return e ? { m: m + P23, e: BigInt(e - 150) } : { m, e: -149n }; }; // |value| = m * 2^e
export function round(s, n, d, e) { // nearest f32 to (-1)^s * n/d * 2^e, ties to even
  if (n === 0n) return u(s << 31);
  let E = len(n) - len(d) + e - 24n; if (E < -149n) E = -149n;
  for (;;) {
    const k = e - E, N = k >= 0n ? n << k : n, D = k >= 0n ? d : d << -k; let q = N / D; const r = N % D;
    if (q >= P24) { E++; continue; } if (q < P23 && E > -149n) { E--; continue; }
    if (2n * r > D || (2n * r === D && q & 1n)) q++; if (q === P24) { q = P23; E++; }
    if (E > 104n) return u((s << 31) | INF);
    return u((s << 31) | (q < P23 ? Number(q) : (Number(E + 150n) << 23) | Number(q - P23)));
  }
}
function add(a, b) {
  if (isNaN32(a) || isNaN32(b)) return NAN; if (isInf(a)) return isInf(b) && neg(a) !== neg(b) ? NAN : a; if (isInf(b)) return b;
  if (isZero(a) && isZero(b)) return neg(a) && neg(b) ? MIN : 0; const x = dec(a), y = dec(b), e = x.e < y.e ? x.e : y.e;
  const v = (neg(a) ? -x.m : x.m) * (1n << (x.e - e)) + (neg(b) ? -y.m : y.m) * (1n << (y.e - e)); return v === 0n ? 0 : round(bool(v < 0n), v < 0n ? -v : v, 1n, e);
}
function mul(a, b) { if (isNaN32(a) || isNaN32(b)) return NAN; const s = neg(a) ^ neg(b); if (isInf(a) || isInf(b)) return isZero(a) || isZero(b) ? NAN : u((s << 31) | INF); const x = dec(a), y = dec(b); return round(s, x.m * y.m, 1n, x.e + y.e); }
function div(a, b) { if (isNaN32(a) || isNaN32(b)) return NAN; const s = neg(a) ^ neg(b); if (isInf(a)) return isInf(b) ? NAN : u((s << 31) | INF); if (isInf(b)) return u(s << 31); if (isZero(b)) return isZero(a) ? NAN : u((s << 31) | INF); const x = dec(a), y = dec(b); return round(s, x.m, y.m, x.e - y.e); }
function sqrt(a) {
  if (isNaN32(a)) return NAN; if (isZero(a)) return a; if (neg(a)) return NAN; if (isInf(a)) return a;
  let { m, e } = dec(a); if (e & 1n) { m <<= 1n; e--; } m <<= 64n; e -= 64n; let r = 1n << (len(m) / 2n + 1n); for (;;) { const n = (r + m / r) >> 1n; if (n >= r) break; r = n; }
  return round(0, 2n * r + (r * r === m ? 0n : 1n), 1n, e / 2n - 1n); // the sticky bit keeps rounding exact
}
function integral(a, mode) { // floor, ceil, trunc, nearest; the sign of zero follows the operand
  if (isNaN32(a)) return NAN; if (isInf(a) || isZero(a)) return a; const { m, e } = dec(a), s = neg(a); if (e >= 0n) return a;
  const D = 1n << -e; let q = m / D; const r = m % D; if (r && (mode === 'floor' ? s : mode === 'ceil' ? !s : mode === 'nearest' ? 2n * r > D || (2n * r === D && q & 1n) : false)) q++; return round(s, q, 1n, 0n);
}
const key = b => neg(b) ? -(b & 0x7fffffff) : b & 0x7fffffff; // orders non-NaN floats; both zeros map to 0
const cmp = f => (a, b) => bool(!isNaN32(a) && !isNaN32(b) && f(key(a), key(b)));
const minmax = max => (a, b) => isNaN32(a) || isNaN32(b) ? NAN : key(a) === key(b) ? u(max ? a & b : a | b) : (key(a) > key(b)) === max ? a : b;
const s = x => x | 0, big = x => BigInt(x | 0), wrap = n => Number(BigInt.asUintN(32, n));
export const TRAP = Symbol('trap'); // what a native division yields outside its domain
export const SEM = {
  'i32.eqz': a => bool(a === 0), 'i32.eq': (a, b) => bool(a === b), 'i32.ne': (a, b) => bool(a !== b), 'i32.lt_s': (a, b) => bool(s(a) < s(b)), 'i32.gt_s': (a, b) => bool(s(a) > s(b)), 'i32.le_s': (a, b) => bool(s(a) <= s(b)), 'i32.ge_s': (a, b) => bool(s(a) >= s(b)), 'i32.lt_u': (a, b) => bool(a < b), 'i32.ge_u': (a, b) => bool(a >= b),
  'i32.add': (a, b) => wrap(big(a) + big(b)), 'i32.sub': (a, b) => wrap(big(a) - big(b)), 'i32.mul': (a, b) => wrap(big(a) * big(b)),
  'i32.div_s': (a, b) => b === 0 || (a === MIN && s(b) === -1) ? TRAP : wrap(big(a) / big(b)), 'i32.rem_s': (a, b) => b === 0 ? TRAP : wrap(big(a) % big(b)),
  'i32.and': (a, b) => u(a & b), 'i32.or': (a, b) => u(a | b), 'i32.xor': (a, b) => u(a ^ b), 'i32.shl': (a, b) => wrap(big(a) << BigInt(b & 31)), 'i32.shr_s': (a, b) => wrap(big(a) >> BigInt(b & 31)), 'i32.min': (a, b) => s(a) < s(b) ? a : b, 'i32.max': (a, b) => s(a) > s(b) ? a : b,
  'f32.add': add, 'f32.sub': (a, b) => add(a, isNaN32(b) ? b : u(b ^ MIN)), 'f32.mul': mul, 'f32.div': div, 'f32.sqrt': sqrt, 'f32.min': minmax(false), 'f32.max': minmax(true),
  'f32.neg': a => u(a ^ MIN), 'f32.abs': a => a & 0x7fffffff, 'f32.floor': a => integral(a, 'floor'), 'f32.ceil': a => integral(a, 'ceil'), 'f32.trunc': a => integral(a, 'trunc'), 'f32.nearest': a => integral(a, 'nearest'),
  'f32.eq': cmp((a, b) => a === b), 'f32.ne': (a, b) => 1 - cmp((x, y) => x === y)(a, b), 'f32.lt': cmp((a, b) => a < b), 'f32.gt': cmp((a, b) => a > b), 'f32.le': cmp((a, b) => a <= b), 'f32.ge': cmp((a, b) => a >= b),
  'f32.convert_i32_s': a => round(bool(s(a) < 0), s(a) < 0 ? -big(a) : big(a), 1n, 0n), 'i32.reinterpret_f32': a => a, 'f32.reinterpret_i32': a => a,
  'i32.trunc_sat_f32_s': a => { if (isNaN32(a)) return 0; if (isInf(a)) return neg(a) ? MIN : 0x7fffffff; const { m, e } = dec(a), v = e >= 0n ? m << e : m >> -e, x = neg(a) ? -v : v; return x < -2147483648n ? MIN : x > 2147483647n ? 0x7fffffff : wrap(x); },
};
const view = new DataView(new ArrayBuffer(4));
export const bitsOf = (t, v) => { if (t === 'i32') return u(v); view.setFloat32(0, v); return Number.isNaN(v) ? NAN : view.getUint32(0); };
export const show = (t, b) => { if (t === 'i32') return String(b | 0); view.setUint32(0, b); const v = view.getFloat32(0); return Object.is(v, -0) ? '-0.0' : Number.isInteger(v) ? v.toFixed(1) : String(v); };
export const same = (t, a, b) => a === b || (t === 'f32' && isNaN32(a) && isNaN32(b)); // NaN payloads and signs are unspecified

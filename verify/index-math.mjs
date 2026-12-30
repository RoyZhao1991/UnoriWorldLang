// Independently evaluate a static scalar DAG on its entire index domain.
// This checks the partition, not the dynamic kernel or its loop guards.
// A private, import-free (i32) -> i32 Wasm function returns the result bits.
// In particular div and sqrt round directly to f32, without a JS f64 step.
const unary = new Map([
  ['i32.eqz', 0x45], ['i32.reinterpret_f32', 0xbc],
  ['f32.convert_i32_s', 0xb2], ['f32.reinterpret_i32', 0xbe],
  ['f32.abs', 0x8b], ['f32.neg', 0x8c], ['f32.ceil', 0x8d],
  ['f32.floor', 0x8e], ['f32.trunc', 0x8f], ['f32.nearest', 0x90], ['f32.sqrt', 0x91]
]);
const binary = new Map([
  ['i32.eq', 0x46], ['i32.ne', 0x47], ['i32.lt_s', 0x48], ['i32.lt_u', 0x49],
  ['i32.gt_s', 0x4a], ['i32.le_s', 0x4c], ['i32.ge_s', 0x4e], ['i32.ge_u', 0x4f],
  ['i32.add', 0x6a], ['i32.sub', 0x6b], ['i32.mul', 0x6c],
  ['i32.div_s', 0x6d], ['i32.rem_s', 0x6f], ['i32.and', 0x71],
  ['i32.or', 0x72], ['i32.xor', 0x73], ['i32.shl', 0x74], ['i32.shr_s', 0x75],
  ['f32.eq', 0x5b], ['f32.ne', 0x5c], ['f32.lt', 0x5d], ['f32.gt', 0x5e],
  ['f32.le', 0x5f], ['f32.ge', 0x60], ['f32.add', 0x92], ['f32.sub', 0x93],
  ['f32.mul', 0x94], ['f32.div', 0x95], ['f32.min', 0x96], ['f32.max', 0x97]
]);

function size(n) {
  const bytes = [];
  while (n >= 128) { bytes.push(128 | (n & 127)); n >>>= 7; }
  bytes.push(n);
  return bytes;
}

function evaluator(key) {
  const locals = [], code = [], slots = new Map();
  const word = new DataView(new ArrayBuffer(4));
  const get = id => code.push(0x20, ...size(id));
  function require(ok) { if (!ok) throw Error('invalid index expression'); }
  let index;
  function emit(e) {
    require(e && typeof e === 'object' && !Array.isArray(e));
    if (slots.has(e)) {
      const id = slots.get(e);
      require(id !== null); // A reference to a pending node closes a cycle.
      return id;
    }
    slots.set(e, null);
    require(e.t === 'i32' || e.t === 'f32');
    if (e.o !== 'sel') require(e.c === undefined);
    if (e.o !== 'b' && e.o !== 'sel') require(e.b === undefined);
    if (e.o === 'l' || e.o === 'c') require(e.a === undefined);
    if (e.o === 'l') {
      require(e.t === 'i32' && Number.isSafeInteger(e.id) && e.id >= 0);
      if (index === undefined) index = e.id;
      require(e.id === index);
      slots.set(e, 0);
      return 0;
    }
    if (e.o === 'c') {
      require(Number.isFinite(e.v));
      if (e.t === 'i32') {
        require((e.v | 0) === e.v);
        let n = e.v;
        code.push(0x41);
        while (n < -64 || n > 63) { code.push(128 | (n & 127)); n >>= 7; }
        code.push(n & 127);
      } else {
        word.setFloat32(0, e.v, true);
        require(Number.isFinite(word.getFloat32(0, true)));
        code.push(0x43, word.getUint8(0), word.getUint8(1), word.getUint8(2), word.getUint8(3));
      }
    } else if (e.o === 'u') {
      get(emit(e.a));
      if (e.op === 'i32.trunc_sat_f32_s') code.push(0xfc, 0);
      else { require(unary.has(e.op)); code.push(unary.get(e.op)); }
    } else {
      require(e.o === 'b' || e.o === 'sel');
      const a = emit(e.a), b = emit(e.b);
      const condition = e.o === 'sel' ? emit(e.c) : null;
      get(a); get(b);
      if (condition !== null) { get(condition); code.push(0x1b); }
      else if (e.op === 'i32.min' || e.op === 'i32.max') {
        get(a); get(b); code.push(e.op === 'i32.min' ? 0x48 : 0x4a, 0x1b);
      } else { require(binary.has(e.op)); code.push(binary.get(e.op)); }
    }
    // Wasm type-checks each operator's arguments and the claimed result
    // type via the local assignment. Reject *intermediate* nonfinite values
    // too, even those later hidden by a comparison, cast or select.
    const id = locals.push(e.t === 'f32' ? 0x7d : 0x7f);
    slots.set(e, id);
    if (e.t === 'f32' && e.o !== 'c') {
      code.push(0x22, ...size(id), 0x8b, 0x43, 0, 0, 0x80, 0x7f, 0x5d,
        0x45, 0x04, 0x40, 0x00, 0x0b); // trap unless abs(value) < infinity
    } else code.push(0x21, ...size(id));
    return id;
  }
  get(emit(key));
  require(index !== undefined);
  if (key.t === 'f32') code.push(0xbc);
  code.push(0x0b);
  const body = [...size(locals.length), ...locals.flatMap(t => [1, t]), ...code];
  const section = [1, ...size(body.length), ...body];
  const bytes = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 0x60, 1, 0x7f, 1, 0x7f,
    3, 2, 1, 0,
    7, 5, 1, 1, 107, 0, 0,
    10, ...size(section.length), ...section
  ]);
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.k;
}

export function checkIndexMath(records) {
  if (!Array.isArray(records)) return false;
  try {
    for (const {key, n, ids, values} of records) {
      if (!Number.isInteger(n) || n <= 0 || n > 0x7fffffff ||
          !(ids instanceof Uint16Array) || ids.length !== n ||
          !(values instanceof Uint32Array) || !values.length ||
          values.length > Math.min(n, 65536) || new Set(values).size !== values.length) return false;
      const run = evaluator(key), used = new Uint8Array(values.length);
      for (let i = 0; i < n; i++) {
        const group = ids[i];
        if (group >= values.length || (run(i) >>> 0) !== values[group]) return false;
        used[group] = 1;
      }
      if (used.includes(0)) return false;
    }
    return true;
  } catch {
    // Includes a malformed DAG, an invalid Wasm type, division by zero,
    // signed division overflow, and any unavailable evaluator.
    return false;
  }
}

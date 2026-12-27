// Two deterministic envelopes. Hash the exact unsigned bytes, including notices.
// No HTML parser, JavaScript evaluation, Wasm instantiation or text normalization.
import { customSectionHeader } from './wasm.mjs';

const name = 'world.signature';
const magic = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
const charset = Buffer.from('<meta charset="utf-8">');
const tag = Buffer.from('<meta name="world-signature" content="');
const end = Buffer.from('">');
export const maxToken = 1024 * 1024;

function wasmSplit(bytes) {
  let p = magic.length;
  function size() {
    let n = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const b = bytes[p++];
      if (b === undefined || (shift === 28 && b > 15)) throw Error('Invalid Wasm length');
      n += (b & 127) * 2 ** shift;
      if (b < 128) return n;
    }
    throw Error('Invalid Wasm length');
  }
  while (p < bytes.length) {
    const start = p, id = bytes[p++], n = size(), next = p + n;
    if (next > bytes.length) throw Error('Truncated section');
    if (id === 0) {
      const len = size();
      if (p + len > next) throw Error('Truncated label');
      if (len === name.length && bytes.subarray(p, p + len).equals(Buffer.from(name))) {
        p += len;
        if (next !== bytes.length || next - p > maxToken ||
            !bytes.subarray(start, p).equals(customSectionHeader(name, next - p)))
          throw Error('Expected one canonical signature at the end');
        return { format: 'wasm', body: bytes.subarray(0,start), token: bytes.subarray(p).toString('latin1') };
      }
    }
    p = next;
  }
  return { format: 'wasm', body: bytes };
}

export function split(bytes) {
  if (bytes.subarray(0, magic.length).equals(magic)) return wasmSplit(bytes);
  const startTag = bytes.indexOf(charset);
  if (startTag < 0 || startTag > 512 || !bytes.subarray(0,15).equals(Buffer.from('<!doctype html>')))
    throw Error('Unknown WorldLang format');
  const offset = startTag + charset.length;
  const at = bytes.indexOf(tag);
  if (at < 0) return { format: 'html', body: bytes, offset };
  const start = at + tag.length, stop = bytes.indexOf(end, start);
  if (at !== offset || stop < start || stop - start > maxToken || bytes.indexOf(tag, start) >= 0)
    throw Error('Expected one signature after charset');
  const body = Buffer.concat([bytes.subarray(0, offset), bytes.subarray(stop + end.length)]);
  return { format: 'html', body, token: bytes.toString('latin1', start, stop) };
}

export function embed({format, body, token, offset}, jws) {
  if (token !== undefined || jws.length > maxToken) throw Error('Signed input or excessive manifest');
  const value = Buffer.from(jws);
  if (format === 'wasm') return Buffer.concat([body, customSectionHeader(name, value.length), value]);
  return Buffer.concat([body.subarray(0,offset), tag, value, end, body.subarray(offset)]);
}

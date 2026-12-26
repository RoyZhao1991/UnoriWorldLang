import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, checkOnly, defaultRead } from '../src/compile.mjs';
import { instantiate } from '../wl.mjs';
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const FILM = resolve(ROOT, 'examples/orrery/main.wl'), GAME = resolve(ROOT, 'examples/skerry/main.wl');
// in-memory sources over the real file system: { 'main.wl': '...' }, or edits of real files: { [path]: text => text }
export const overlay = files => p => { for (const [k, v] of Object.entries(files)) if (p === resolve(ROOT, 'mem', k) || p === k) return typeof v === 'function' ? v(defaultRead(p)) : v; return defaultRead(p); };
export const mem = resolve(ROOT, 'mem/main.wl');
export const VIEW = '\non view(_a) { camera { eye: vec3(0.0, 1.0, 5.0), look: vec3(0.0) } }\n';
export const src = (code, more = {}) => ({ readFile: overlay({ 'main.wl': code, ...more }) });
export const diagnose = (code, more) => checkOnly(mem, src(code, more)).json();
export const build = (code, o = {}, more) => compile(mem, { ...src(code + VIEW, more), ...o });
export const run = (code, ticks = 1, o = {}, more) => { const p = instantiate(build(code, o, more)); p.init(); for (let i = 0; i < ticks; i++) p.tick(); return p; };
export function rng(seed) { let s = seed | 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
// an unscripted player: random keys, drags, clicks and wheel, reproducible from a seed
export function fuzzInput(p, seed, ticks, each) {
  const r = rng(seed), keys = Object.keys(p.meta?.keys ?? {});
  for (let t = 0; t < ticks; t++) {
    if (r() < 0.04 && keys.length) p.key(keys[Math.floor(r() * keys.length)], r() < 0.6 ? 1 : 0);
    if (r() < 0.05) p.pointer(1, r() * 2 - 1, r() * 2 - 1, 0, 0, 0); if (r() < 0.3) p.pointer(0, r() * 3 - 1.5, r() * 2 - 1, r() * 0.2 - 0.1, r() * 0.2 - 0.1, 0); if (r() < 0.05) p.pointer(2, r() * 2 - 1, r() * 2 - 1, 0, 0, 0); if (r() < 0.01) p.pointer(3, 0, 0, 0, r() * 4 - 2, 0);
    p.tick(); each?.(t);
  }
}

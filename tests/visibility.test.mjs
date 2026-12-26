// Asset pipeline and runtime visibility, checked against brute force.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.mjs';
import { buildLods, finish, regions, parseObj, buildBvh } from '../src/mesh.mjs';
import { fieldOffset } from '../src/types.mjs';
import { instantiate } from '../wl.mjs';
import { FILM, GAME, rng, build, mem, src } from './util.mjs';

const grid = n => { const pos = [], idx = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i, Math.sin(i * 0.4) * Math.cos(j * 0.3), j); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + n + 1, a + n + 2, a, a + n + 2, a + 1); } return { pos, idx, nrm: pos.map(() => 0), uv: new Array(pos.length / 3 * 2).fill(0) }; };
test('LODs shrink, errors grow, triangles stay valid, sealed borders stay exact', () => {
  const m = finish(grid(32), 0.7), lods = buildLods(m, true), border = l => { const s = new Set(); for (const i of l.idx) { const x = m.pos[i * 3], z = m.pos[i * 3 + 2]; if (x === 0 || z === 0 || x === 32 || z === 32) s.add(x + ',' + z); } return s.size; };
  assert.ok(lods.length >= 3); lods.forEach((l, k) => { assert.equal(border(l), 128); if (k) { assert.ok(l.idx.length < lods[k - 1].idx.length * 0.8); assert.ok(l.err >= lods[k - 1].err); } for (let i = 0; i < l.idx.length; i += 3) assert.equal(new Set(l.idx.slice(i, i + 3)).size, 3); });
});
test('measured LOD deviation stays close to the recorded error', () => { // vertical distance from original vertices to the coarser surface
  const m = finish(grid(32), 0.7), l = buildLods(m, true)[2]; let worst = 0; const P = i => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
  for (let v = 0; v < m.pos.length / 3; v++) { const [x, y, z] = P(v); let best = Infinity; for (let i = 0; i < l.idx.length; i += 3) { const [a, b, c] = [P(l.idx[i]), P(l.idx[i + 1]), P(l.idx[i + 2])], d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (!d) continue; const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) best = Math.min(best, Math.abs(u * a[1] + w * b[1] + (1 - u - w) * c[1] - y)); } worst = Math.max(worst, best); }
  assert.ok(worst < l.err * 6 && worst < 0.6, `worst ${worst}, recorded ${l.err}`);
});
test('OBJ import reports broken files', () => { assert.equal(parseObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nv 1 1 0\nf 1 2 4 3').idx.length, 6); assert.throws(() => parseObj('v 0 0 0\nf 1 2 3'), /line 2.*missing vertex/); assert.throws(() => parseObj('v 0 x 0'), /line 1/); });
test('BVH covers every instance once and every node bounds its range', () => { const r = rng(4), s = Array.from({ length: 700 }, () => [r() * 100, r() * 10, r() * 100, r() * 2]), { order, nodes } = buildBvh(s); assert.equal(new Set(order).size, 700); for (const n of nodes) for (let i = n.first; i < n.first + n.count; i++) for (let k = 0; k < 3; k++) assert.ok(s[order[i]][k] - s[order[i]][3] >= n.lo[k] && s[order[i]][k] + s[order[i]][3] <= n.hi[k]); });

for (const [name, file] of [['film', FILM], ['game', GAME]]) test(`${name}: visible set equals brute force after 60 random camera teleports`, () => {
  const c = compile(file), p = instantiate(c), L = c.meta.layout, at = n => L[n].addr >> 2, r = rng(name.length * 991), nb = c.meta.batches.length, LOD = c.meta.lodLevels; p.init(); for (let i = 0; i < 30; i++) p.tick();
  // move the program's own camera state between frames, as a sudden cut would
  const teleport = file === GAME ? () => { const e = c.meta.state['main.eye'].addr >> 2, q = c.meta.state['main.eye_prev'].addr >> 2, b = c.meta.state['main.body'].addr >> 2, v = [r() * 160 - 80, r() * 40, r() * 160 - 80], w = [r() * 160 - 80, r() * 10, r() * 160 - 80]; for (let k = 0; k < 3; k++) { p.f32[e + k] = p.f32[q + k] = v[k]; p.f32[b + k] = p.f32[b + 3 + k] = w[k]; } } : () => { p.f32[c.meta.state['main.t'].addr >> 2] = r() * 50; };
  const drawn = view => { const m = new Map(); for (let b = 0; b < nb; b++) for (let l = 0; l < LOD; l++) { const o = view * nb * LOD + b * LOD + l, f = p.i32[at('first') + o]; for (let i = 0; i < p.i32[at('count') + o]; i++) m.set(p.i32[at('visible') + f + i], [b, l]); } return m; };
  let seenTotal = 0;
  for (let n = 0; n < 60; n++) {
    teleport(); p.view(0); p.drain(); const vis = drawn(0), F = k => Array.from(p.f32.subarray(at('frame') + k * 4, at('frame') + k * 4 + 4)), [r0, r1, , r3, eye, , up] = [0, 1, 2, 3, 4, 5, 6].map(F), k = 720 / (2 * Math.hypot(up[0], up[1], up[2])), lodPx = p.f32[at('opts') + 3], total4 = [1, 5, 9, 13].reduce((a, q) => a + p.i32[at('stats') + q], 0), cam = n => p.f32[at('cam') + fieldOffset(c.prog.core.syms.get('Camera').ty, n)], range = cam('range'), near = cam('near');
    const add = (a, b, s) => a.map((x, i) => x * s + b[i]), planes = [add(r0, r3, 1), add(r0, r3, -1), add(r1, r3, 1), add(r1, r3, -1), r3, [-r3[0], -r3[1], -r3[2], range - r3[3]]].map(q => { const l = Math.hypot(q[0], q[1], q[2]); return q.map(x => x / l); });
    assert.ok(total4 <= c.meta.budget.triangles || lodPx > 10, `budget: ${total4} triangles at ${lodPx} px`); // detail only drops below 1 px to honour the budget
    const total = c.meta.nStatic + p.i32[at('n_dyn')]; let want = 0;
    for (let i = 0; i < total; i++) {
      const [x, y, z, w] = p.f32.subarray(at('bounds') + i * 4, at('bounds') + i * 4 + 4), margin = Math.min(...planes.map(q => q[0] * x + q[1] * y + q[2] * z + q[3] + w)), dist = Math.max(Math.hypot(x - eye[0], y - eye[1], z - eye[2]) - w, near), px = w * k / dist;
      if (Math.abs(margin) < 1e-2 || Math.abs(px / lodPx - 0.5) < 1e-3) continue; const should = margin > 0 && px >= 0.5 * lodPx; if (should) want++; assert.equal(vis.has(i), should, `camera ${n}, instance ${i}`);
      if (should) { const [b, l] = vis.get(i), mesh = c.meta.batches[b].mesh, err = q => p.f32[at('lod_err') + mesh * LOD + q] * px; assert.ok(l === 0 || err(l) <= lodPx * 1.001, `LOD ${l} of instance ${i} would be off by ${err(l)} px`); }
    } seenTotal += want;
  }
  assert.ok(seenTotal > 10000, `cameras saw ${seenTotal} instances`);
});
test('a frame that would exceed the triangle budget is coarsened until it fits', () => {
  const code = cap => `program "b" { triangles: ${cap} }\nuse s from "../examples/shared/shapes.wl"\nmesh B { s.ball(vec3(0.0), 1.0, 40, 0.0, 0.0) }\nmaterial M { surface(f) { return Surface { albedo: vec3(1.0), normal: f.normal } } }\nworld { for i in 0..400 { place B with M at translate(vec3(f32(i % 20) * 3.0 - 30.0, 0.0, f32(i / 20) * -3.0)) } }\nstate _u: i32 = 0`;
  const tris = cap => { const c = build(code(cap)), p = instantiate(c); p.init(); p.view(0); const s = c.meta.layout.stats.addr >> 2; return p.i32[s + 1]; }, free = tris(100000000); assert.ok(free > 30000, `uncapped ${free}`); assert.ok(tris(30000) <= 30000);
});

test('spatial regions retain every triangle, weld boundary and exact parent endpoint',()=>{
  const m=finish(grid(72),0.7);
  const parts=regions(m);
  assert.ok(parts.length>=3);
  assert.equal(parts.reduce((n,r)=>n+r.idx.length,0),m.idx.length);
  let transitions=0;
  for (const p of parts) {
    const levels=buildLods(p,true), parent=levels[0].parent;
    assert.ok(p.pins.size>0);
    for(const [i,id] of p.weld.entries())if(p.pins.has(id))assert.equal(parent[i],0);
    for(let l=1;l<levels.length;l++){
      const prev=levels[l-1].idx, next=levels[l].idx, remapped=[];
      const target=i=>(parent[i]&7)===l?parent[i]>>>3:i;
      for(let j=0;j<prev.length;j+=3) {
        const a=target(prev[j]), b=target(prev[j+1]), c=target(prev[j+2]);
        if(p.weld[a]!==p.weld[b] && p.weld[a]!==p.weld[c] && p.weld[b]!==p.weld[c])remapped.push(a,b,c);
      }
      assert.deepEqual(remapped,[...next]);
      transitions++;
    }
  }
  assert.ok(transitions>=parts.length);
});

test('the same lens distance yields the same morph in either direction',()=>{
  const c=compile(mem,src(`use s from "../examples/shared/shapes.wl"
    mesh Orb {s.ball(vec3(0.0),1.0,28,0.0,0.0)}
    material M {surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}
    world {place Orb with M at translate(vec3(0.0))}
    state z:f32=3.0
    on view(_a){camera {eye:vec3(0.0,0.0,z),look:vec3(0.0)}}`));
  const p=instantiate(c),off=k=>c.meta.layout[k].addr>>2;
  p.init();
  const sample=z=>{
    p.f32[c.meta.state['main.z'].addr>>2]=z;
    p.view(0);p.drain();
    return p.f32[off('morph')];
  };
  const a=Array.from({length:900},(_,i)=>sample(2+i*0.05));
  assert.ok(a.some(x=>x>0.1&&x<0.9));
  for(let i=a.length-1;i>=0;i--) {
    assert.equal(a[i],sample(2+i*0.05));
    if(i)assert.ok(a[i]>=a[i-1] && a[i]-a[i-1]<0.15);
  }
});

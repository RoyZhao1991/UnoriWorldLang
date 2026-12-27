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
// At unit blend every surviving triangle must reproduce the next index
// list, in order. Account for chart splits with coincident positions.
function checkEndpoints(mesh,levels){
  const parent=levels[0].parent;
  for(let level=1;level<levels.length;level++){
    const start=levels[level-1].idx,next=[];
    const map=i=>(parent[i]&7)===level?(parent[i]&0x7fffffff)>>>3:i;
    for(let t=0;t<start.length;t+=3){
      const tri=[map(start[t]),map(start[t+1]),map(start[t+2])];
      if(new Set(tri.map(i=>mesh.pos.slice(3*i,3*i+3).join())).size===3)next.push(...tri);
    }
    assert.deepEqual(next,[...levels[level].idx]);
  }
}

test('separate islands meet exactly at the switch without sweeping other charts',()=>{
  const m={pos:[],nrm:[],uv:[],idx:[]};
  const points=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]];
  for(let i=0;i<36;i++)for(const [j,face] of [[0,2,1],[0,1,3],[1,2,3],[0,3,2]].entries()){
    for(const v of face){
      const [x,y,z]=points[v];
      m.idx.push(m.pos.length/3);
      m.pos.push(x+i*2,y,z+j*1e-7);
      m.nrm.push(0,0,0);
      m.uv.push(j/4,v/4);
    }
  }
  const a=finish(m,.9),levels=buildLods(a,false);
  assert.ok(levels.length>=3);
  assert.ok(levels[0].parent.some(w=>w>>>31));
  for(let v=0;v<a.weld.length;v++){
    const i=a.weld.indexOf(a.weld[v]);
    assert.deepEqual(a.pos.slice(i*3,i*3+3),a.pos.slice(v*3,v*3+3));
  }
  checkEndpoints(a,levels);
});

test('equal positive switch distances contract directly to the final list',()=>{
  const m=grid(24);
  for(let i=1;i<m.pos.length;i+=3)m.pos[i]=0;
  const sheet=finish(m,.7),raw=buildLods(sheet,true),levels=buildLods(sheet,true,.01);
  assert.ok(raw.length>2);
  assert.equal(levels.length,2);
  assert.deepEqual(levels[1].idx,raw.at(-1).idx);
  checkEndpoints(sheet,levels);
});

test('smooth surfaces keep UV islands separate at every index level and throughout morphs', () => {
  // Two adjacent patches share positions and normals along their common edge.
  // Their atlas intervals [0, .25] and [.75, 1] must never be interpolated.
  const n=16;
  for(const reverse of [false,true]){
    const m={pos:[],nrm:[],uv:[],idx:[]};
    for(const side of (reverse?[1,0]:[0,1])){
      const base=m.pos.length/3;
      for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
        m.pos.push(side+i/n,j/n,0);
        m.nrm.push(0,0,1);
        const u=(side*3+i/n)/4;
        if(reverse)m.uv.push(j/n,u);
        else m.uv.push(u,j/n);
        if(i&&j){
          const t=base+j*(n+1)+i;
          m.idx.push(t-n-2,t-n-1,t,t-n-2,t,t-1);
        }
      }
    }
    const sheet=finish(m,.7), levels=buildLods(sheet,true);
    const island=i=>sheet.uv[2*i+Number(reverse)]>.5;
    assert.ok(levels.length>=3);
    for(const [i,p] of levels[0].parent.entries())if(p)assert.equal(island(i),island(p>>>3));
    for(const {idx} of levels)for(let i=0;i<idx.length;i+=3){
      assert.equal(island(idx[i]),island(idx[i+1]));
      assert.equal(island(idx[i]),island(idx[i+2]));
    }
  }
});
test('near parents track the analytical height field without flattening its crests',()=>{
  for(const n of [24,32,48]){
    const m=finish(grid(n),0.7),p=m.pos,levels=buildLods(m,true);
    // Sample the exact surface at triangle centroids, weighting by projected
    // area so tiny faces cannot mask a large error on a broad one.
    function rms({idx}){
      let total=0,area=0;
      for(let j=0;j<idx.length;j+=3){
        const a=idx[j]*3,b=idx[j+1]*3,c=idx[j+2]*3;
        const weight=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c]-p[a]));
        const axis=k=>(p[a+k]+p[b+k]+p[c+k])/3;
        const error=Math.sin(axis(0)*0.4)*Math.cos(axis(2)*0.3)-axis(1);
        total+=weight*error*error;
        area+=weight;
      }
      return Math.sqrt(total/area);
    }
    const [full,near,mid]=levels.map(rms);
    assert.ok(near<1/30&&mid<1/8,`height RMS at ${n}: ${[full,near,mid]}`);
    assert.ok(levels[1].idx.length<=levels[0].idx.length/2);
  }
});

test('a thin lip contributes to the projected error even when the flat face dominates area',()=>{
  // Orthographic silhouette of an annulus. Its support along every original
  // radial direction is exactly one, regardless of the profile thickness.
  for(const n of [32,48,72,96])for(const thickness of [0.001,0.04,0.12]){
    const pos=[],idx=[],uv=[],profile=[[1,thickness],[0.8,thickness],[0.8,0],[1,0]];
    const directions=Array.from({length:n},(_,i)=>[Math.cos(2*Math.PI*i/n),Math.sin(2*Math.PI*i/n)]);
    for(const [j,[x,z]] of directions.entries())for(const [k,[r,y]] of profile.entries()){
      pos.push(r*x,y,r*z);uv.push(0,0);
      const a=j*4+k,b=j*4+(k+1)%4,c=(a+4)%(4*n),d=(b+4)%(4*n);
      idx.push(a,c,d,a,d,b);
    }
    const m=finish({pos,idx,uv,nrm:pos.map(()=>0)},0.7),levels=buildLods(m,true);
    assert.ok(levels.length>1);
    for(const {idx,err} of levels.slice(1)){
      const vertices=new Set(idx);
      let worst=0;
      for(const [x,z] of directions){
        let radius=-Infinity;
        for(const i of vertices)radius=Math.max(radius,x*m.pos[3*i]+z*m.pos[3*i+2]);
        worst=Math.max(worst,1-radius);
      }
      assert.ok(worst<=2*err+1e-7,`silhouette n=${n}, t=${thickness}, loss=${worst}, estimate=${err}`);
    }
  }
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
      const offset=at('bounds')+i*4, [x,y,z,w]=p.f32.subarray(offset,offset+4);
      const j=at('half_box')+i*3, h=p.f32.subarray(j,j+3);
      // Independent support test using all eight box corners.
      const margin=Math.min(...planes.map(q=>{
        const center=q[0]*x+q[1]*y+q[2]*z+q[3];
        if(i>=c.meta.nStatic)return center+w;
        let furthest=-Infinity;
        for(let bits=0;bits<8;bits++){
          let d=center;
          for(let a=0;a<3;a++)d+=q[a]*h[a]*(bits&(1<<a)?1:-1);
          furthest=Math.max(furthest,d);
        }
        return Math.min(center+w,furthest);
      }));
      const dist=Math.max(Math.hypot(x-eye[0],y-eye[1],z-eye[2])-w,near),px=w*k/dist;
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
    checkEndpoints(p,levels);
    transitions+=levels.length-1;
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

test('baked supports enclose rotated thin panels and reject empty space inside their spheres',()=>{
  const c=compile(mem,src(`use s from "std/stock"
    material M {surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}
    world {
      place s.Panel with M at Transform{pos:vec3(0.0,0.0,-2.0),rot:yaw(30deg),scale:vec3(3.0,0.13,2.0)}
      place s.Panel with M at Transform{pos:vec3(0.0,3.0,-2.0),scale:vec3(8.0,0.1,1.0)}
    }
    on view(_a){camera{eye:vec3(0.0),look:vec3(0.0,0.0,-1.0),fov:90deg}}`));
  const o=k=>c.meta.layout[k].addr>>2, p=instantiate(c);
  p.init();p.view(0);
  assert.equal(p.i32[o('stats')],1);
  const id=p.i32[o('visible')], h=o('half_box')+id*3;
  const expected=[Math.cos(Math.PI/6)*1.5,.065,.75];
  for(let k=0;k<3;k++){
    const bound=p.f32[h+k];
    assert.ok(bound>=expected[k]&&bound<expected[k]+.0001);
  }
  p.f32[o('opts')+1]=0;p.view(0);
  assert.equal(p.i32[o('stats')],2);
});

test('reflection clips submerged static and moving objects without hiding straddlers from either view',()=>{
  const c=compile(mem,src(`use s from "std/stock"
    material M {surface(f){return Surface{albedo:vec3(0.6),normal:f.normal}}}
    world {
      place s.Panel with M at Transform{pos:vec3(0.0,0.75,0.0),scale:vec3(4.0,0.1,1.0)}
      place s.Panel with M at translate(vec3(0.0,1.0,0.0))
    }
    on view(_a){
      camera {eye:vec3(0.0,2.0,10.0),look:vec3(0.0,1.0,0.0)}
      reflection {height:1.0}
      draw s.Panel with M at translate(vec3(0.0,-1.0,0.0))
      draw s.Panel with M at translate(vec3(0.0,1.0,0.0))
    }`));
  const p=instantiate(c),o=k=>c.meta.layout[k].addr>>2;
  p.init();p.view(0);
  assert.equal(p.i32[o('stats')],4);
  assert.equal(p.i32[o('stats')+16],2);
  p.f32[o('opts')+1]=0;p.view(0);
  assert.equal(p.i32[o('stats')+16],4);
});

test('dynamic instance visibility agrees with a fresh frame through batch, bound, tint and count changes',()=>{
  const c=compile(mem,src(`use s from "std/stock"
    material M {surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}
    material N {surface(f){return Surface{albedo:vec3(0.6),normal:f.normal}}}
    state n:i32=1
    state alt:bool=false
    state x:f32=0.0
    on view(a){
      camera{eye:vec3(0.0,2.0,8.0),look:vec3(0.0)}
      reflection{height:-1.0}
      sun{dir:normalize(vec3(0.2,1.0,0.4)),color:vec3(1.0)}
      for i in 0..n {
        let tr=translate(vec3(x,f32(i),0.0))
        if alt { draw s.Panel with N at tr }
        else { draw s.Panel with M at tr tint vec4(a,1.0,1.0,1.0) }
      }
    }`));
  const p=instantiate(c),o=k=>c.meta.layout[k].addr>>2;
  p.init();
  let frame=0;
  for(const [n,alt,x] of [[1,0,0],[1,0,0],[1,1,0],[1,1,100],[1,1,0],[3,1,0],[1,1,0],[0,1,0],[1,1,0],[1,0,0]]){
    const fresh=instantiate(c);fresh.init();
    frame++;
    for(const v of [p,fresh]){
      v.i32[c.meta.state['main.n'].addr>>2]=n;
      v.i32[c.meta.state['main.alt'].addr>>2]=alt;
      v.f32[c.meta.state['main.x'].addr>>2]=x;
      v.view(frame/10);
    }
    assert.equal(p.i32[o('stats')],x===100?0:n);
    for(const k of ['n_visible','visible','morph','count','first','stats','insts','bounds']){
      const size=k==='insts'?16*n:k==='bounds'?4*n:['visible','morph'].includes(k)?fresh.i32[o('n_visible')]:c.meta.layout[k].words;
      const range=v=>v.i32.subarray(o(k),o(k)+size);
      assert.deepEqual(range(p),range(fresh),k+' at frame '+frame);
    }
  }
});

test('single direct batch compaction preserves general culling, cutoff, ordering and counts',()=>{
  const source=`use s from "std/stock"
material White display {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0)}}}
state n:i32=0
on view(a){
  camera{eye:vec3(a,0.0,8.0),look:vec3(a,0.0,0.0)}
  for i in 0..n{
    let scale=0.0002+f32(i%19)*0.004
    draw s.Block with White at Transform{pos:vec3(f32(i%73)-36.0,0.0,0.0),scale:vec3(scale)}
  }
}`;
  const make=opt=>{
    const c=compile(mem,{...src(source),opt}),p=instantiate(c);p.init();
    assert.equal(c.ir.funcs.some(f=>f.name==='rt.compact_visible'),opt);
    assert.equal(c.meta.output,'direct');assert.equal(c.prog.batches.filter(b=>b.dynamic).length,1);
    assert.equal(c.meta.meshes[0].lods.length,1);
    const o=k=>c.meta.layout[k].addr>>2;
    return (n,a,cull,px)=>{
      p.i32[c.meta.state['main.n'].addr>>2]=n;
      p.f32[o('opts')+1]=cull;p.f32[o('opts')]=px;p.view(a);
      const v=p.i32[o('n_visible')];
      const read=(key,size)=>p.i32.slice(o(key),o(key)+size);
      return [v,read('bounds',4*n),read('stats',4),read('visible',v),read('morph',v),read('count',5*c.meta.batches.length),read('first',5*c.meta.batches.length)];
    };
  };
  const fast=make(true),general=make(false);
  for(const args of [[0,0,1,1],[512,0,1,1],[512,0,1,32],[512,0,0,32],[11,-33,1,1],[4096,10,1,6],[1,55,1,1],[0,0,1,1]])
    assert.deepEqual(fast(...args),general(...args));
});

test('direct dynamic batch agrees with general visibility through oblique cuts and mixed scales',()=>{
  const source=`use s from "std/stock"
material M display {surface(f){return Surface{normal:f.normal,albedo:vec3(0.8)}}}
on view(a){
  let t=a*TAU
  camera{eye:vec3(9.0*sin(t),2.0,9.0*cos(t)),look:vec3(0.0),near:0.05,range:22.0}
  for i in 0..1024{
    let x=f32(i%16)-7.5
    let y=f32((i/16)%4)-1.5
    let z=f32(i/64)-7.5
    let h=0.0001+f32(i%13)*0.012
    draw s.Block with M at Transform{pos:vec3(x,y,z)*2.0,rot:yaw(x+t),scale:vec3(-h,h*1.3,h)}
  }
}`;
  const paths=[true,false].map(opt=>{
    const c=compile(mem,{...src(source),opt}),p=instantiate(c);p.init();
    const o=k=>c.meta.layout[k].addr>>2;
    const read=(key,size=c.meta.layout[key].words)=>p.i32.slice(o(key),o(key)+size);
    return (a,w,h,cull,px)=>{
      p.f32[o('opts')]=px;p.f32[o('opts')+1]=cull;p.view(a,w,h);
      const n=p.i32[o('n_visible')];
      return [n,read('bounds',4096),read('visible',n),read('morph',n),read('stats',4),read('count'),read('first')];
    };
  });
  for(let i=0;i<16;i++){
    const args=[i/16,i%2?400:960,i%2?800:540,i%5===0?0:1,[.25,1,8,32][i%4]];
    for(let repeat=0;repeat<2;repeat++)assert.deepEqual(paths[0](...args),paths[1](...args));
  }
});

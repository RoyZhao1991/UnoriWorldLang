import test from 'node:test';
import assert from 'node:assert/strict';
import { fitRaySlabs } from '../runtime/cinema.js';
import { topologyCache } from '../runtime/ray-geometry.js';
import { rng } from './util.mjs';

const f = Math.fround;
const sub = (a,b) => a.map((x,i) => x-b[i]);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = ([x,y,z],[u,v,w]) => [y*w-z*v,z*u-x*w,x*v-y*u];
const unit = a => a.map(x => x/Math.hypot(...a));
const dot32 = (a,b) => f(f(f(a[0]*b[0])+f(a[1]*b[1]))+f(a[2]*b[2]));

// Keep the reference leaf ranges independently of the packed escape indices.
function tree(faces,mixed=true) {
  const rows = new Float32Array(16*Math.max(1,2*faces.length));
  const order = new Uint32Array(faces.length), nodes = [];
  let used = 1;
  function write(start,end) {
    const k = 16*used++;
    if(end-start === 1) {
      order[start] = k;
      const [a,b,c] = faces[start];
      const payload = mixed && start%2 ? [5,start,-17,2] : [1,2,3,1];
      rows.set([...a,start,...b,-0,...c,-0,...payload],k);
      return;
    }
    const mid = (start+end)>>1;
    write(start,mid);
    write(mid,end);
    const points = faces.slice(start,end).flat();
    const bound = op => [0,1,2].map(i => op(...points.map(p => p[i])));
    rows.set([...bound(Math.min),used,...bound(Math.max),NaN,4,5,6,Infinity,8,9,10,0],k);
    nodes.push({k,start,end});
  }
  if(faces.length) write(0,faces.length);
  rows.set([used,1]);
  return {rows,order,nodes};
}

function verify({rows,nodes},faces) {
  const before = new Uint32Array(rows.buffer.slice(0));
  const actual = fitRaySlabs(rows);
  const fitted = [];
  for(const {k,start,end} of nodes) {
    before.fill(0,k+7,k+12);
    const group = faces.slice(start,end).map(tri => tri.map(p => p.map(f)));
    const areas = group.map(([a,b,c]) => Math.hypot(...cross(sub(b,a),sub(c,a))));
    if(group.length<3 || group.length>32 || !Math.max(...areas)) {
      assert.deepEqual(Array.from(rows.slice(k+7,k+12)),[0,0,0,0,0]);
      continue;
    }
    const n = rows.slice(k+8,k+11), lo = rows[k+7], hi = rows[k+11];
    assert.ok(Math.abs(Math.hypot(...n)-1)<1e-6);
    const points = group.flat(), extent = Math.max(1,...points.flat().map(Math.abs));
    const h = points.map(p => dot(p,n));
    for(const gap of [Math.min(...h)-lo,hi-Math.max(...h)]) {
      assert.ok(gap>=2.8e-6*extent && gap<=3.2e-6*extent,'missing or excessive projection margin');
    }
    for(const p of points) {
      const v = dot32(p,n);
      assert.ok(lo<=v && v<=hi,'rounded vertex outside slab');
    }
    fitted.push({start,end,n,lo,hi});
  }
  assert.equal(actual,fitted.length);
  const after = new Uint32Array(rows.buffer.slice(0));
  for(const {k} of nodes) after.fill(0,k+7,k+12);
  assert.deepEqual(after,before,'header, leaf, AABB, escape index or payload changed');
  return fitted;
}

const strip = count => Array.from({length:count},(_,i) => [[i,0,0],[i+1,0,0],[i,1,0]]);

test('slab capacity counts leaves inclusively on each subtree and preserves other row bits', () => {
  for(const count of [0,1,2,3,4,5,31,32,33,63,64,65]) {
    const faces = strip(count), bvh = tree(faces);
    verify(bvh,faces);
    const snapshot = bvh.rows.slice();
    verify(bvh,faces);
    assert.deepEqual(bvh.rows,snapshot);
  }
});

test('largest face chooses the normal while all endpoints, including degenerate ones, bound the slab', () => {
  const faces = [strip(1)[0],[[2,0,0],[2,10,0],[2,0,10]],[[-5,2,2],[4,2,2],[17,2,2]]];
  const [{n,lo,hi}] = verify(tree(faces),faces);
  assert.equal(Math.abs(n[0]),1);
  assert.ok(lo < -5 && hi > 17);
});

test('large translations cover cancellation in f32 dot products, including triangles rounded flat', () => {
  const point = [1e9,1,-1e9];
  const faces = [128,64,1].map(s => [point,[1e9+s,1-s,-1e9],[1e9,1-s,-1e9+s]]);
  const [{n,lo,hi}] = verify(tree(faces),faces);
  const rounded = dot32(point,n), exact = dot(point,n);
  assert.ok(Math.abs(rounded-exact)>.5);
  assert.ok(lo<Math.min(rounded,exact) && hi>Math.max(rounded,exact));
  const tiny = Array(3).fill(faces[2]);
  assert.equal(verify(tree(tiny),tiny).length,0);
});

test('rigid refit replaces the old plane, collapsed geometry clears it and invalid cache inputs fail', () => {
  const faces = strip(16), bvh = tree(faces,false);
  const {rows,order} = bvh;
  const mesh = {positions:new Float32Array(faces.flat(2)),radiance:[1,2,3],
    indices:Uint32Array.from({length:3*faces.length},(_,i) => i)};
  const cache = topologyCache([mesh],rows,null,order,true);
  verify(bvh,faces);
  assert.equal(rows[26],1);
  const moved = faces.map(tri => tri.map(([x,y,z]) => [10-y,17+z,5-x]));
  mesh.positions.set(moved.flat(2));
  assert.equal(cache.update([mesh]),true);
  verify(bvh,moved);
  assert.equal(Math.abs(rows[25]),1);
  assert.ok(rows[23]<17 && rows[27]>17);
  const saved = rows.slice();
  assert.equal(cache.update([]),false);
  assert.equal(cache.update([{...mesh,indices:mesh.indices.slice(3)}]),false);
  assert.deepEqual(rows,saved);
  const line = moved.map(tri => tri.map(([x]) => [x,x,x]));
  mesh.positions.set(line.flat(2));
  assert.equal(cache.update([mesh]),true);
  assert.equal(verify(bvh,line).length,0);
  mesh.positions[0] = NaN;
  assert.throws(() => cache.update([mesh]),RangeError);
  mesh.positions[0] = 1e7;
  line[0][0][0] = 1e7;
  assert.equal(cache.update([mesh]),true);
  verify(bvh,line);
  assert.equal(cache.update([mesh]),false,'expensive refit must force a fresh partition');
});

// Two-sided double precision Möller–Trumbore. No traversal bounds in the oracle.
const after = f(.0001);
function hit(p,d,[a,b,c]) {
  const e = sub(b,a), g = sub(c,a), h = cross(d,g), det = dot(e,h);
  if(!det) return false;
  const s = sub(p,a), q = cross(s,e);
  const u = dot(s,h)/det, v = dot(d,q)/det;
  return u>=0 && v>=0 && u+v<=1 && dot(g,q)/det>after;
}

// Model the secondary-ray rejection test with separately rounded products and sums.
function rejects(p,d,{n,lo,hi}) {
  const slope = dot32(d,n), at = f(dot32(p,n)+f(after*slope));
  const pad = f(Math.max(...p.map(Math.abs))*f(3e-6));
  return (slope>.125 && at>f(hi+pad)) || (slope<-.125 && at<f(lo-pad));
}

test('f32 slabs preserve grazing and crossing hits at small, translated and planetary scales', t => {
  const random = rng(48037);
  const vec = () => [random()-.5,random()-.5,random()-.5];
  let hits = 0, checks = 0;
  for(const [scale,offset] of [[.001,0],[1,0],[1,1e5],[1e6,1e9],[1e11,1e14]]) {
    const faces = Array.from({length:32},() => Array.from({length:3},() =>
      vec().map((x,j) => f(x*scale+(j===1 ? -offset : offset)))));
    const slabs = verify(tree(faces),faces);
    let grazing = 0, crossing = 0, culled = 0;
    for(const [i,face] of faces.entries()) {
      const [a,b,c] = face, u = sub(b,a), v = sub(c,a);
      const n = unit(cross(u,v)), tangent = unit(u);
      const ancestors = slabs.filter(s => s.start<=i && i<s.end);
      for(const angle of [.00001,.01,.12499,.12501,.7,1]) for(const sign of [-1,1]) {
        const d = n.map((x,j) => f(sign*angle*x+Math.sqrt(1-angle*angle)*tangent[j]));
        for(const weight of [1e-6,.25,random()*.5]) {
          const target = a.map((x,j) => x+u[j]*weight+v[j]*.3);
          const randomDistance = random()*2;
          const p = target.map((x,j) => f(x-d[j]*(after+scale*randomDistance)));
          if(!hit(p,d,face)) continue; // Rounding the origin may move an edge ray off the face.
          hits++;
          if(angle<.02) grazing++; else crossing++;
          for(const slab of ancestors) {
            checks++;
            assert.ok(!rejects(p,d,slab),`lost hit on face ${i} at scale ${scale}, angle ${angle}`);
            if(rejects(p,d.map(x => -x),slab)) culled++;
          }
        }
      }
    }
    assert.ok(grazing>10 && crossing>300 && culled>0,JSON.stringify({scale,offset,grazing,crossing,culled}));
  }
  t.diagnostic(`${hits} verified hits, ${checks} ancestor slab checks`);
});

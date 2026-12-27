import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {instanceRays} from '../runtime/ray-geometry.js';
import {geometryPages} from '../runtime/render.js';

// Read the same packed snorm16x2 and UV bytes supplied to vertex_base.
// No WebGPU calls are needed to exercise geometryPages' mapped allocation.
function raster(t,meta,sections){
  const old=globalThis.GPUBufferUsage;
  globalThis.GPUBufferUsage={VERTEX:1,INDEX:2,COPY_DST:4};
  t.after(()=>{if(old)globalThis.GPUBufferUsage=old;else delete globalThis.GPUBufferUsage;});
  const dev={limits:{maxBufferSize:1<<20},createBuffer({size}){
    const data=new ArrayBuffer(size);
    return {size,data,getMappedRange:()=>data,unmap(){}};
  }};
  const pool=geometryPages(dev,meta,sections,new Int32Array([1,0]));
  const {data}=pool.prepare(),slot=pool.slots[0];
  const V=new Float32Array(data),N=new Int16Array(data);
  const I=meta.indexFormat==='uint16'?new Uint16Array(data):new Uint32Array(data);
  return j=>{
    const row=12*(slot.mesh.base+I[slot.first+j]);
    const snorm=x=>Math.fround(Math.max(-1,x/32767));
    const x=snorm(N[2*row+6]),y=snorm(N[2*row+7]);
    const z=Math.fround(Math.fround(1-Math.abs(x))-Math.abs(y));
    const unfold=a=>a+(a<0?-1:1)*Math.min(0,z);
    return {local:Array.from(V.subarray(row,row+3)),uv:[V[row+4],V[row+5]],
      normal:unit([unfold(x),unfold(y),z])};
  };
}
function unit(v){
  const len=Math.hypot(...v)||1;
  return v.map(x=>x/len);
}
// An independent quaternion rotation matrix, separate from the double
// cross product in instanceRays. Input values are read back as f32.
function rotate([x,y,z,w],v){
  return [
    [1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
    [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
    [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]
  ].map(row=>row.reduce((a,c,j)=>a+c*v[j],0));
}
function close(a,b){
  assert.equal(a.length,b.length);
  for(let i=0;i<a.length;i++)assert.ok(Math.abs(a[i]-b[i])<2e-6,'component '+i+' of '+a+' vs '+b);
}

for(const Index of [Uint16Array,Uint32Array])test('LOD 0 secondary shading agrees with packed raster vertices for '+Index.name,t=>{
  const layout={insts:{addr:16},ray_colors:{addr:96}};
  const meta={layout,vertices:6,cinema:{rayTriangles:3},lodLevels:2,
    indexFormat:Index===Uint16Array?'uint16':'uint32',
    meshes:[{base:1,lods:[[3,9],[12,3]]}],batches:[{mesh:0,mat:17}]};
  const vertices=Float32Array.from([
    9,9,9, 0,0,1, 0,0,
    1,2,3, .342,.523,.108, .1,.8,
    2,4,3, -.31,.27,-.44, -3.2,1.7,
    5,-2,0, 0,0,-1, 65537.125,.012345,
    -1,2,0, .2,-.3,-.75, 1,2,
    .5,.25,.125, -.74,-.11,.89, -.125,0
  ]);
  const sections={vertices:vertices.buffer,parents:new ArrayBuffer(24),
    indices:new Index([0,0,0, 2,3,1, 0,2,3, 3,2,4, 1,4,2]).buffer};
  const read=raster(t,meta,sections),f32=new Float32Array(32),i32=new Int32Array(f32.buffer);
  f32.set([1.25,-.75,2.5,0,...unit([-.2,.68,.18,.415]),1,1,1,0,.75,.5,.25,1.5],4);
  f32.set([7,8,9,2],24);
  const q=f32.slice(8,12);
  for(const scale of [[1,1,1],[-1.25,2.75,.125],[.000001,-.000002,4],[0,-.5,1.5]]){
    f32.set(scale,12);
    const [o]=instanceRays(meta,sections,f32,i32,1);
    assert.equal(o.material,17);
    assert.deepEqual(o.tint,[.75,.5,.25,1.5]);
    assert.deepEqual(o.radiance,[0,0,0]);
    assert.ok(o.attributes instanceof Float32Array);
    assert.equal(o.attributes.length,5*8);
    assert.deepEqual(Array.from(o.indices),[2,3,1,0,2,3,3,2,4]);
    for(const [j,id] of o.indices.entries()){
      const {local,normal,uv}=read(j);
      const k=id*8,a=o.attributes;
      assert.deepEqual([...a.subarray(k,k+3)],local);
      assert.deepEqual([a[k+3],a[k+7]],uv);
      const corrected=normal.map((x,i)=>x/Math.max(1e-5,Math.abs(f32[12+i]))*Math.sign(f32[12+i]));
      close(a.subarray(k+4,k+7),unit(rotate(q,corrected)));
      const expected=rotate(q,local.map((x,i)=>x*f32[12+i])).map((x,i)=>x+f32[4+i]);
      close(o.positions.subarray(id*3,id*3+3),expected);
    }
  }
});

test('constant radiance remains compact, while a marked authored instance captures the active batch and tint',()=>{
  const file=new URL('../acceptance/07/mesh-reflection.wl',import.meta.url).pathname;
  for(const opt of [true,false]){
    const c=compile(file,{opt}),mod=new WebAssembly.Module(c.wasm),p=instantiate(c);
    const sections=Object.fromEntries(['vertices','indices'].map(k=>[k,WebAssembly.Module.customSections(mod,'world.'+k)[0]]));
    p.init();p.view(0,320,180);
    const L=c.meta.layout,n=c.meta.nStatic+p.i32[L.n_dyn.addr>>2];
    const collect=()=>instanceRays(c.meta,sections,p.f32,p.i32,n);
    const old=collect();
    assert.equal(old.length,2);
    for(const obj of old)assert.deepEqual(Object.keys(obj),['positions','indices','radiance']);
    const j=Array.from({length:n},(_,i)=>i).find(i=>p.f32[(L.ray_colors.addr>>2)+4*i+3]===1);
    assert.ok(j!==undefined);
    const k=(L.insts.addr>>2)+16*j,flag=(L.ray_colors.addr>>2)+4*j+3;
    p.f32[flag]=2;
    const [changed,constant]=collect();
    assert.deepEqual(constant,old[1]);
    assert.deepEqual(changed.positions,old[0].positions);
    assert.deepEqual(changed.indices,old[0].indices);
    assert.equal(changed.material,c.meta.batches[p.i32[k+3]].mat);
    assert.deepEqual(changed.tint,Array.from(p.f32.slice(k+12,k+16)));
    assert.equal(changed.attributes.length,changed.positions.length/3*8);
    assert.ok(changed.attributes.every(Number.isFinite));
    p.f32[k+12]+=1;
    assert.notEqual(collect()[0].tint[0],changed.tint[0]);
    p.f32[flag]=0;
    assert.deepEqual(collect(),[old[1]]);
    p.f32[flag]=2;
    assert.throws(()=>instanceRays({...c.meta,cinema:{rayTriangles:1}},sections,p.f32,p.i32,n),/rayTriangles limit 1/);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {geometryPages,diffuseBounce} from '../runtime/render.js';
import {serve} from '../wl.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,mem,src,run,build,VIEW} from './util.mjs';

test('development preview serves the complete runtime import graph and no project sources',async t=>{
  const server=await serve(mem,src('state ok:i32=0'+VIEW));
  t.after(()=>server.stop());
  const load=async(name,type)=>{
    const response=await fetch(new URL(name,server.url));
    assert.equal(response.status,200,name);
    assert.equal(response.headers.get('content-type').split(';')[0],type,name);
    const text=await response.text();
    assert.equal(text,readFileSync(join(ROOT,'runtime',name||'index.html'),'utf8'),name);
    return text;
  };
  const html=await load('','text/html');
  const modules=new Set([...html.matchAll(/<script type="module" src="([^"]+)"/g)].map(m=>m[1]));
  assert.ok(modules.has('host.js'));
  for(const name of modules){
    const source=await load(name,'text/javascript');
    for(const [,specifier] of source.matchAll(/^import\s+[^;]*?['"](\.\/[^'"]+\.js)['"]/gm)){
      const url=new URL(specifier,new URL(name,server.url));
      modules.add(url.pathname.slice(1));
    }
  }
  assert.ok(modules.has('render.js')&&modules.has('ray-cloud.js'));
  await load('post.wgsl','text/plain');
  for(const path of ['wl.mjs','src/web.mjs','runtime/render.js']){
    assert.equal((await fetch(server.url+path)).status,404,path);
  }
});

test('development preview reuses only identical inputs including nested imports',async t=>{
  let source='pub fn value()->i32{return 1}';
  const main=src('use n from "./lib.wl"\nstate a:i32=0\non tick(_dt){a=n.value()}'+VIEW);
  const s=await serve(mem,{readFile:path=>path.endsWith('/lib.wl')?source:main.readFile(path)});
  t.after(()=>s.stop());
  const load=async()=>{
    const res=await fetch(s.url+'program.wasm');
    assert.ok(res.ok,await res.text());
    return s.last;
  };
  const a=await load();
  assert.equal(await load(),a);
  source=source.replace('return 1','return 2');
  const b=await load();
  assert.notDeepEqual(b.wasm,a.wasm);
  assert.equal(await load(),b);
  s.options={opt:false};
  assert.notEqual(await load(),b);
});

test('optical functions match normal incidence, refraction and absorption in Wasm',()=>{
  const p=run(`use optic from "std/optics"
    state normal:f32=0.0
    state metal:f32=0.0
    state transmit:f32=0.0
    on tick(_dt){
      normal=optic.dielectric(1.5)
      metal=optic.conductor(vec3(2.0),vec3(3.0)).x
      transmit=optic.transmission(vec3(0.23),optic.path(2.0,0.6,1.5)).y
    }`);
  assert.ok(Math.abs(p.state('main.normal')-0.04)<1e-6);
  assert.ok(Math.abs(p.state('main.metal')-10/18)<1e-6);
  assert.ok(Math.abs(p.state('main.transmit')-Math.exp(-0.46/Math.sqrt(1-0.64/2.25)))<1e-5);
});

test('reflector declarations reject ambiguous, unbounded and physically invalid sources',()=>{
  const start=`use field from "std/light"
    world {field.volume(vec3(-2.0),vec3(2.0),0.2)\n`;
  const disk='field.reflector(vec3(0.0),vec3(0.0,1.0,0.0),0.75,vec3(0.88))\n';
  for(const [body,error] of [[disk.repeat(5),/four diffuse/],[disk.replace('0.88','1.2'),/reflectance/],
    [disk.replace('0.75','0.0'),/radius/],[disk.replace('vec3(0.0)','vec3(4.0)'),/outside/],
    ['field.wall(vec3(0.0),vec3(0.41))\n'+disk,/blocker/]]){
    assert.throws(()=>build(start+body+'}'),error);
  }
});

function memoryDevice(t){
  const old=globalThis.GPUBufferUsage;
  globalThis.GPUBufferUsage={VERTEX:1,INDEX:2,COPY_DST:4};
  t.after(()=>{if(old)globalThis.GPUBufferUsage=old;else delete globalThis.GPUBufferUsage;});
  return {limits:{maxBufferSize:2**20},createBuffer({size}){
    const data=new ArrayBuffer(size);
    return {size,data,getMappedRange:()=>data,unmap(){},destroy(){this.destroyed=true;}};
  },queue:{writeBuffer:(target,k,src,i,n)=>new Uint8Array(target.data).set(new Uint8Array(src,i,n),k)}};
}

test('camera cuts reuse a bounded geometry reserve and an idle view eventually releases it',t=>{
  const dev=memoryDevice(t),n=1200,size=8*n;
  const meshes=Array.from({length:8},(_,i)=>({base:i*n,lods:[[i*n,n]]}));
  const batches=meshes.map((_,mesh)=>({mesh})),counts=new Int32Array(8);
  const vertices=new Uint32Array(size*8);
  for(let i=0;i<size;i++)vertices[i*8]=i+1;
  const sections={vertices:vertices.buffer,parents:new ArrayBuffer(size*4),
    indices:Uint16Array.from({length:size},(_,i)=>i%n).buffer};
  const pool=geometryPages(dev,{vertices:size,indexFormat:'uint16',batches,lodLevels:1,meshes},sections,counts);
  function pan(start,length=4){
    counts.fill(0);counts.fill(1,start,start+length);
    const arena=pool.prepare(),v=new Uint32Array(arena.data),idx=new Uint16Array(arena.data);
    for(let i=start;i<start+length;i++){
      const {mesh,first}=pool.slots[i];
      for(const j of [0,n-1])assert.equal(v[12*(mesh.base+idx[first+j])],i*n+j+1);
    }
    assert.ok(arena.size>=pool.stats.active && arena.size<=dev.limits.maxBufferSize);
    return arena;
  }
  const initial=pan(0);
  pan(1);const last=pan(2);
  assert.ok(last.size>initial.size && initial.destroyed);
  for(let j=0;j<20;j++)assert.equal(pan(j%3),last);
  const uploaded=pool.stats.uploaded;
  pan(0,1);
  for(let j=0;j<30;j++)assert.equal(pool.prepare(false),last);
  assert.equal(pan(2),last);
  assert.equal(pool.stats.uploaded,uploaded);
  pan(1,1);
  for(let j=0;j<120;j++)pool.prepare(false);
  assert.ok(last.destroyed && pool.stats.capacity<last.size/2);
  pan(2);
});

for(const Index of [Uint16Array,Uint32Array]){
  test('virtual pages share vertices across finishes and pin the mirror and all shadow views '+Index.name,t=>{
    const dev=memoryDevice(t);
    const vertices=new Uint32Array(2048*8);
    const parents=new Uint32Array(2048);
    for(let i=0;i<2048;i++){
      vertices[i*8]=i+100;
      vertices[i*8+6]=i+1;
      // Both contract to corner 0. Only the disappearing island keeps its UV.
      if(i%1024===883)parents[i]=0x80000001;
      if(i%1024===6)parents[i]=1;
    }
    const high=Array.from({length:1023},(_,i)=>1023-i),low=[0,6,883];
    const row=high.concat(low);
    const indices=new Index(row.concat(row));
    const meshes=[0,1].map(i=>({base:i*1024,lods:[[i*row.length,high.length],[i*row.length+high.length,3]]}));
    const batches=[{mesh:0},{mesh:0},{mesh:1}],counts=new Int32Array(6*5);
    const pool=geometryPages(dev,{vertices:2048,indexFormat:Index===Uint16Array?'uint16':'uint32',batches,lodLevels:2,meshes},
      {vertices:vertices.buffer,indices:indices.buffer,parents:parents.buffer},counts);
    function see(...slots){
      counts.fill(0);
      for(const i of slots)counts[i]=1;
      const arena=pool.prepare(),v=new Uint32Array(arena.data),a=new Index(arena.data);
      for(const slot of slots){
        const p=pool.slots[slot%6],base=slot%6>=4?1024:0;
        const expected=(slot%2?low:high).map(i=>base+i+100);
        assert.deepEqual(Array.from(a.subarray(p.first,p.first+expected.length),i=>v[(p.mesh.base+i)*12]),expected);
        if(slot%2)for(const [n,i] of low.entries()){
          const k=(p.mesh.base+a[p.first+n])*12;
          assert.equal(v[k+6],base+100);
          assert.equal(v[k+10],base+(i===883?i:0)+1);
        }
      }
    }
    see(1,3);assert.equal(pool.slots[1],pool.slots[3]);
    const {active,uploaded,backing}=pool.stats;
    assert.ok(active<backing/100);
    see(3,7);assert.equal(pool.stats.uploaded,uploaded);
    see(0,3,10,17,19,28);see(1,5);see(0,29);see(5);see(0,4);
    assert.ok(pool.stats.rebuilds>=2);
  });
}

test('moving a lamp behind a wall, behind a reflector or out of range extinguishes its bounce',()=>{
  const setup=`use field from "std/light"
    world {
      field.volume(vec3(-3.0),vec3(3.0),0.2)
      field.reflector(vec3(0.0),vec3(0.0,0.0,1.0),1.0,vec3(0.9,0.45,0.0))
      field.wall(vec3(0.0,0.0,1.4),vec3(2.7,2.7,0.1))
    }`;
  const c=build(setup),grid=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.transfer')[0];
  const out=new Float32Array(16);
  const move=(z,r=5)=>{
    diffuseBounce(out,c.meta,grid,[0,0,z,r,1,1,1,0],0,1);
    return out[0];
  };
  const near=move(0.5);
  assert.ok(near>0 && near===2*out[1] && out[2]===0);
  const far=move(1.0);
  assert.ok(far>0 && far<near);
  assert.equal(move(2),0);
  assert.equal(move(-1),0);
  assert.equal(move(0.5,0.25),0);
  assert.equal(move(0.5),near);
});

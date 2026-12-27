// Compare CPU instance expansion and BVH refit on real WL transforms. No GPU,
// uploads, sorting, Wasm evaluation or hashing inside the timed regions.
// git show 5267332:runtime/ray-geometry.js > /tmp/wl-reference.mjs
// node tests/ray-geometry-bench.mjs /tmp/wl-reference.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {cpus} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import * as current from '../runtime/ray-geometry.js';
import {ROOT} from './util.mjs';

const baseline=resolve(process.argv[2]);
const before=await import(pathToFileURL(baseline));
const sha=a=>createHash('sha256').update(a).digest('hex');
const oldSHA256=sha(readFileSync(baseline));
const newSHA256=sha(readFileSync(join(ROOT,'runtime/ray-geometry.js')));
const warmup=90,frames=120,orders=['AB','BA','BA','AB'];
const report={cpu:cpus()[0].model,node:process.version,oldSHA256,newSHA256,warmup,frames,orders,
  units:'microseconds',scope:'CPU-only. Real WL programs. A=baseline, B=current. Expand all instances and refit the entire BVH. No Wasm calls, sorting, uploads, rendering, timing of validation or device synchronization included.',scenes:[]};
const bytes=x=>new Uint8Array(x.buffer,x.byteOffset,x.byteLength);
function stats(data){
  const a=[...data].sort((x,y)=>x-y);
  return {n:a.length,median:(a[a.length/2-1]+a[a.length/2])*.5,p95:a[Math.ceil(a.length*.95)-1],p99:a[Math.ceil(a.length*.99)-1]};
}
// Construct one flat preorder tree from the first frame. Use the same
// longest-axis split and author-order tie breaks as the renderer.
function build(objects){
  const triangles=[];
  let materials=0;
  for(const obj of objects)for(let j=0;j<obj.indices.length;j+=3){
    const points=[0,1,2].map(v=>obj.positions.subarray(3*obj.indices[j+v],3*obj.indices[j+v]+3));
    const lo=[0,1,2].map(d=>Math.min(...points.map(p=>p[d])));
    const hi=[0,1,2].map(d=>Math.max(...points.map(p=>p[d])));
    const material=obj.material!=null;
    if(material)materials++;
    triangles.push({lo,hi,material,id:triangles.length});
  }
  const rows=new Float32Array(32*triangles.length),order=new Uint32Array(triangles.length);
  let node=1,slot=0;
  function flatten(list){
    const k=16*node++;
    if(list.length===1){
      const {id,material}=list[0];
      order[id]=k;
      rows[k+3]=id;rows[k+15]=material?2:1;
      if(material)rows[k+13]=slot++;
      return;
    }
    const lo=[0,1,2].map(d=>Math.min(...list.map(t=>t.lo[d])));
    const hi=[0,1,2].map(d=>Math.max(...list.map(t=>t.hi[d])));
    const d=[0,1,2].sort((a,b)=>(hi[b]-lo[b])-(hi[a]-lo[a]))[0];
    list.sort((a,b)=>a.lo[d]+a.hi[d]-b.lo[d]-b.hi[d]);
    const mid=list.length>>1;
    flatten(list.slice(0,mid));flatten(list.slice(mid));
    rows.set([...lo,node,...hi],k);
  }
  flatten(triangles);rows.set([node,1]);
  return {rows,order,materials};
}
function checkPair(first,second){
  assert.equal(first.length,second.length);
  for(const [j,a] of first.entries()){
    const b=second[j];
    for(const key of ['attributes','positions','indices']){
      assert.deepEqual(bytes(a[key]),bytes(b[key]));
    }
    for(const key of ['tint','material','radiance'])assert.deepEqual(a[key],b[key]);
  }
}
function trial(source){
  const c=compile(join(ROOT,source),{portable:false}),p=instantiate(c);
  const meta=c.meta,L=meta.layout,module=new WebAssembly.Module(c.wasm);
  const sections=Object.fromEntries(['vertices','indices'].map(k=>[k,WebAssembly.Module.customSections(module,'world.'+k)[0]]));
  p.init();
  const states=[];
  for(let i=0;i<frames;i++){
    p.tick();p.view(0,640,360);p.drain();
    const count=meta.nStatic+p.i32[L.n_dyn.addr>>2];
    const state=new Float32Array((L.ray_colors.addr>>2)+count*4);
    assert.ok((L.insts.addr>>2)+count*16<=state.length);
    for(const [key,n] of [['insts',16*count],['ray_colors',4*count]]){
      const start=L[key].addr>>2;
      state.set(p.f32.subarray(start,start+n),start);
    }
    states.push([meta,sections,state,new Int32Array(state.buffer),count]);
  }
  const inputs=states.map(s=>sha(bytes(s[2])));
  assert.equal(new Set(inputs).size,frames);
  const first=before.instanceRays(...states[0]),{rows,order,materials}=build(first);
  function make(api){
    return api.topologyCache(first,rows.slice(),new Float32Array(materials*28),order);
  }
  const a=make(before),b=make(current);
  const frameHashes=[];
  for(const state of states){
    const left=before.instanceRays(...state),right=current.instanceRays(...state);
    checkPair(left,right);
    assert.ok(a.update(left));assert.ok(b.update(right));
    assert.deepEqual(bytes(a.rows),bytes(b.rows));
    assert.deepEqual(bytes(a.corners),bytes(b.corners));
    frameHashes.push(createHash('sha256').update(bytes(a.rows)).update(bytes(a.corners)).digest('hex'));
  }
  assert.equal(new Set(frameHashes).size,frames);
  const runs=[];
  for(const order of orders)for(const id of order){
    const api=id==='A'?before:current,cache=make(api);
    const times={expand:[],refit:[],total:[]};
    for(let i=-warmup;i<frames;i++){
      const args=states[(i+frames)%frames];
      const start=performance.now();
      const objects=api.instanceRays(...args);
      const split=performance.now();
      const ok=cache.update(objects);
      const end=performance.now();
      assert.ok(ok);
      if(i>=0){
        times.expand.push((split-start)*1000);
        times.refit.push((end-split)*1000);
        times.total.push((end-start)*1000);
      }
    }
    assert.deepEqual(bytes(a.rows),bytes(cache.rows));
    assert.deepEqual(bytes(a.corners),bytes(cache.corners));
    runs.push({id,times});
  }
  const summary={};
  for(const id of ['A','B']){
    summary[id]={};
    for(const stage of ['expand','refit','total'])
      summary[id][stage]=stats(runs.filter(r=>r.id===id).flatMap(r=>r.times[stage]));
  }
  return {source,wasmSHA256:sha(c.wasm),triangles:order.length,materials,summary,
    speedup:summary.A.total.median/summary.B.total.median,
    oldCacheBytes:a.bytes,newCacheBytes:b.bytes,frameHashes,runs};
}
for(const source of ['acceptance/07/moving-mesh.wl','examples/filament/main.wl']){
  const item=trial(source);
  report.scenes.push(item);
  console.error(source,JSON.stringify(item.summary),item.speedup);
}
console.log(JSON.stringify(report,null,2));

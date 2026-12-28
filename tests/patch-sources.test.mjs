import test from 'node:test';
import assert from 'node:assert/strict';
import {patchCache} from '../runtime/patches.js';

// Exercise the real cache, dispatch arguments, packing and lifetime rules
// without a GPU. Only grid_vertices is replaced by known endpoint words.
function mockDevice(t,maxBufferSize=1<<27){
  const G={INDEX:1,VERTEX:2,UNIFORM:4,STORAGE:8,COPY_DST:16,COPY_SRC:32,MAP_READ:64};
  for(const [name,value] of Object.entries({GPUBufferUsage:G,GPUMapMode:{READ:1}})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,name,previous);else delete globalThis[name];});
  }
  const usage={maps:0,peak:0,live:0,buffers:0,fail:false};
  const dev={
    limits:{maxBufferSize},queue:{submit(){}},
    async createComputePipelineAsync({compute}){
      assert.equal(compute.entryPoint,'grid_vertices');
      return {getBindGroupLayout:()=>0};
    },
    createBuffer({size,usage:flags}){
      assert.ok(size<=maxBufferSize);
      const bytes=new ArrayBuffer(size);usage.buffers++;
      if(flags&G.MAP_READ){usage.live+=size;usage.peak=Math.max(usage.peak,usage.live);}
      return {size,flags,bytes,getMappedRange:()=>bytes,unmap(){},
        async mapAsync(){usage.maps++;if(usage.fail)throw Error('map failed');},
        destroy(){
          usage.buffers--;
          if(flags&G.MAP_READ)usage.live-=size;
          structuredClone(bytes,{transfer:[bytes]});
        }};
    },
    createBindGroup:({entries})=>Object.fromEntries(entries.map(e=>[e.binding,e.resource.buffer])),
    createCommandEncoder(){
      let group;
      return {
        beginComputePass(){
          return {setPipeline(){},setBindGroup(_,v){group=v;},end(){},
            dispatchWorkgroups(n){
              const [u,v,kind,variant,su,sv]=new Uint32Array(group[9].bytes);
              const size=(u+su)*(v+sv),vb=group[8];
              assert.equal(vb.size,48*size);assert.equal(n,Math.ceil(size/64));
              const data=new Float32Array(vb.bytes),codes=new Uint32Array(vb.bytes);
              // The collapsed endpoint is deliberately unrelated to LOD 0.
              const directions=[0,32767,0x8000,0x7fff0000,0x7fff7fff];
              for(let i=0;i<size;i++){
                data.set([i,variant,kind,0,.125,.875,999,999,999,0,999,999],12*i);
                codes[12*i+3]=directions[i%directions.length];
              }
            }};
        },
        copyBufferToBuffer(a,off,b,to,len){
          assert.ok(a.flags&G.COPY_SRC);assert.ok(b.flags&G.COPY_DST);
          new Uint8Array(b.bytes,to,len).set(new Uint8Array(a.bytes,off,len));
        },
        finish(){}
      };
    }
  };
  return {dev,usage};
}

function fixture(){
  const meshes=[0,1,2].map(variant=>({grids:[{u:3,v:1}],patch:0,variant,spans:[3,1]}));
  return {meshes,batches:[1,0,2,0].map(mesh=>({mesh})),rayPatches:[2,0,2],lodLevels:5};
}
const cost=2*(12*44)+36;

test('patch rays share span indices, preserve folded normals and reuse each visible grid',async t=>{
  const {dev,usage}=mockDevice(t),counts=new Int32Array(20);
  const c=await patchCache(dev,{},fixture(),counts);
  assert.equal(c.raySources.size,2);assert.equal(c.stats.rayReadbacks,1);
  assert.equal(c.stats.raySourceBytes,cost);assert.equal(usage.live,0);
  assert.equal(c.stats.triangles,0);
  const a=c.raySources.get(2),b=c.raySources.get(0);
  assert.equal(a.indices,b.indices);
  assert.deepEqual([...a.indices],[0,1,6,6,1,7,2,3,8,8,3,9,4,5,10,10,5,11]);
  assert.deepEqual([...a.points.subarray(0,8)],[0,2,0,0,0,0,.125,.875]);
  assert.deepEqual([...b.points.subarray(0,8)],[0,0,0,0,0,0,.125,.875]);
  assert.deepEqual([...a.normals.subarray(0,15)].map(x=>x===0?0:x),
    [0,0,1,1,0,0,-1,0,0,0,1,0,0,0,-1]);
  counts[5]=counts[10]=counts[15]=1;
  c.prepare(dev.createCommandEncoder(),x=>x,false,false);
  assert.equal(c.stats.generated,2);assert.equal(c.stats.triangles,18);
  assert.equal(c.slots[5],c.slots[15]);
  counts[0]=1;
  c.prepare(dev.createCommandEncoder(),x=>x,false,false);
  assert.equal(c.stats.generated,3);assert.equal(usage.maps,1);
  assert.ok(!(c.slots[0].vb.flags&GPUBufferUsage.COPY_SRC));
  const plain=await patchCache(dev,{},{...fixture(),rayPatches:undefined},counts);
  assert.equal(plain.stats.generated,0);assert.equal(plain.raySources,undefined);
});

test('patch rays reject the CPU budget before allocation and release failed staging buffers',async t=>{
  const {dev,usage}=mockDevice(t,600),counts=new Int32Array(20);
  const open=geometryHostBytes=>patchCache(dev,{},{...fixture(),universe:{geometryHostBytes}},counts);
  await assert.rejects(open(cost-1),/geometryHostBytes limit/);
  assert.equal(usage.buffers,0);
  await assert.rejects(patchCache(dev,{},fixture(),counts,bytes=>{
    assert.equal(bytes,cost);throw RangeError('combined geometry limit');
  }),/combined geometry limit/);
  assert.equal(usage.buffers,0);
  usage.fail=true;
  await assert.rejects(open(cost),/map failed/);
  assert.equal(usage.live,0);assert.equal(usage.buffers,0);
  usage.fail=false;
  const c=await open(cost);
  assert.equal(c.stats.rayReadbacks,2);assert.equal(c.stats.raySourceBytes,cost);
  assert.equal(usage.live,0);assert.equal(usage.peak,576);
  assert.equal(c.raySources.get(2).points[1],2);
  assert.equal(c.raySources.get(0).points[1],0);
});

test('patch ray sources survive idle-cache eviction without another readback',async t=>{
  const {dev,usage}=mockDevice(t),counts=new Int32Array(22);
  const size=129*129;
  const meshes=Array.from(counts,(_,variant)=>({grids:[{u:128,v:128}],patch:0,variant,spans:[1,1]}));
  const meta={meshes,rayPatches:meshes.map((_,i)=>i),batches:meshes.map((_,mesh)=>({mesh})),lodLevels:1};
  const c=await patchCache(dev,{},meta,counts);
  assert.equal(c.stats.rayReadbacks,5);assert.equal(c.stats.raySourceBytes,22*size*44+128*128*12);
  assert.equal(c.stats.rayReadbackBytes,22*size*48);assert.equal(c.stats.rayReadbackPeak,usage.peak);
  assert.ok(usage.peak<=4*1024*1024);assert.equal(usage.live,0);
  assert.ok(c.stats.residentBytes<16*1024*1024);
  assert.equal(c.raySources.get(21).points[1],21);assert.equal(c.raySources.get(0).points[1],0);
  counts[0]=counts[21]=1;
  c.prepare(dev.createCommandEncoder(),x=>x,false,false);
  assert.equal(c.stats.generated,23);assert.equal(usage.maps,5);
  assert.equal(c.raySources.get(0).indices,c.raySources.get(21).indices);
});

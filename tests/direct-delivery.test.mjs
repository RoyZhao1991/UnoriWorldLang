import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {geometryPages as current} from '../runtime/render.js';
import {deliveryVariant,historicalRenderer} from './direct-delivery.mjs';

const render=new URL('../runtime/render.js',import.meta.url);
// Apply the frozen patch only to its exact source revision. Exercise the
// live allocator independently with the same inputs and bitwise checks.
const direct=historicalRenderer();
const url=render.href+'?delivery=pitch';
const hook=registerHooks({load(path,ctx,next){
  return path===url?{format:'module',source:deliveryVariant(direct,'pitch'),shortCircuit:true}:next(path,ctx);
}});
let candidate;
try{({geometryPages:candidate}=await import(url));}finally{hook.deregister();}

function device(t) {
  const before=globalThis.GPUBufferUsage;
  globalThis.GPUBufferUsage={VERTEX:1,INDEX:2,COPY_DST:4};
  t.after(()=>before?globalThis.GPUBufferUsage=before:delete globalThis.GPUBufferUsage);
  return {limits:{maxBufferSize:2**20},createBuffer({size}){
    const data=new ArrayBuffer(size);
    return {size,data,getMappedRange:()=>data,unmap(){},destroy(){this.destroyed=true;}};
  },queue:{writeBuffer:(target,k,src,i,n)=>new Uint8Array(target.data).set(new Uint8Array(src,i,n),k)}};
}

for(const [label,geometryPages] of Object.entries({current,candidate}))for(const Index of [Uint16Array,Uint32Array]){
  test(label+' position-only pages preserve all XYZ bits across camera cuts, mixed materials and odd index offsets '+Index.name,t=>{
    const dev=device(t),w=Index.BYTES_PER_ELEMENT;
    const xy=[0x80000000,0,0x3f800001,0x7f7fffff,0x00000001,0x80000001];
    const points=51, index=[1,2,0,3,2,1,4,2,0];
    const materials=[{positionOnly:true},{positionOnly:true}];
    const meshes=Array.from({length:10},(_,i)=>({base:i*points,lods:[[i*index.length,index.length]]}));
    const batches=meshes.map((_,mesh)=>({mesh,mat:mesh%2})),counts=new Int32Array(meshes.length);
    const vertices=meshes.length*points;
    const raw=new Uint32Array(vertices*8);
    for(let i=0;i<vertices;i++){
      raw[i*8]=xy[i%xy.length];raw[i*8+1]=i+123;raw[i*8+2]=xy[(i+1)%xy.length];
      raw[i*8+4]=0x3f800000;
    }
    const sections={vertices:raw.buffer,indices:new Index(meshes.flatMap(()=>index)).buffer};
    for(const [output,full,pitch] of [['direct',false,geometryPages===candidate?12:48],['direct',true,48],['mixed',false,48]]){
      materials[1].positionOnly=!full;
      const meta={output,vertices,indexFormat:w===2?'uint16':'uint32',batches,lodLevels:1,materials,meshes};
      const pool=geometryPages(dev,meta,sections,counts);
      const rawBytes=raw.byteLength+sections.indices.byteLength;
      const hostBytes=rawBytes+vertices*(4+pitch)+sections.indices.byteLength+(w===2?2:0);
      assert.equal(pool.stats.hostBytes,hostBytes);
      assert.throws(()=>geometryPages(dev,{...meta,universe:{geometryHostBytes:hostBytes-1}},sections,counts),/host bytes/);
      for(const first of [0,1,4,3,0,6,0]){
        counts.fill(0); counts.fill(1,first,first+4);
        const arena=pool.prepare(),v=new Uint32Array(arena.data),idx=new Index(arena.data);
        const active=4*(5*pitch+pitch*Math.ceil(index.length*w/pitch));
        assert.equal(pool.stats.active,active);
        assert.ok(arena.size>=active && arena.size%pitch===0);
        for(let i=first;i<first+4;i++){
          const p=pool.slots[i];
          for(const [j,src] of index.entries()){
            const offset=(p.mesh.base+idx[p.first+j])*pitch/4, vertex=(i*points+src)*8;
            assert.deepEqual(v.slice(offset,offset+3),raw.slice(vertex,vertex+3));
          }
        }
      }
    }
  });
}

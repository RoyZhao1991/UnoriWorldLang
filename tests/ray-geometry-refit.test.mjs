import test from 'node:test';
import assert from 'node:assert/strict';
import {createCinema} from '../runtime/cinema.js';
import {instanceRays,topologyCache} from '../runtime/ray-geometry.js';

const bytes=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
function fixture(Index,endpoints){
  // Two adjacent instances share a mesh. The first leaf in the BVH is
  // the second instance and uses constant radiance, not a material slot.
  const meta={indexFormat:Index===Uint16Array?'uint16':'uint32',
    layout:{insts:{addr:0},ray_colors:{addr:128}},cinema:{rayTriangles:2},
    meshes:[{base:0,lods:[[0,3]]},{base:4,lods:[[3,3]]}],
    batches:[{mesh:0,mat:9},{mesh:1,mat:13}]};
  const raw=new Float32Array(40),ids=new Int32Array(raw.buffer);
  raw.set([1,2,3,0,0,0,0,1,1,1,1,0,.75,-0,1,.5]);
  raw.set([-1,0,1,0,0,0,0,1,2,-1,.5,0,0,0,0,1],16);
  raw.set([0,0,0,2,.25,1,2,1],32);
  const vertices=new Float32Array(7*8);
  for(let j=0;j<7;j++)vertices.set([j,j*.5,j%3,0,0,1,-0,j*3],j*8);
  const indices=new Index([2,0,1,1,2,0]);
  const sections={indices:indices.buffer,vertices:vertices.buffer};
  const collect=()=>instanceRays(meta,sections,raw,ids,2);
  const rows=new Float32Array(64),corners=new Float32Array(28);
  rows.set([4,1]);rows.set([-50,-50,-50,4,50,50,50],16);
  rows[35]=1;rows[47]=1;rows[63]=2;
  const cache=topologyCache(collect(),rows,corners,new Uint32Array([48,32]),endpoints);
  function check(items){
    assert.ok(cache.update(items));
    const points=[];
    for(const [i,item] of items.entries()){
      const k=i?32:48,attr=[];
      for(const index of item.indices){
        points.push(item.positions.slice(index*3,index*3+3));
        if(!i)attr.push(...item.attributes.slice(index*8,index*8+8));
      }
      const [a,b,c]=points.slice(-3);
      const sub=v=>endpoints?v:v.map((x,d)=>x-a[d]);
      const tail=i?[...item.radiance,1]:[item.material,0,0,2];
      const expected=new Float32Array([...a,i,...sub(b),0,...sub(c),0,...tail]);
      assert.deepEqual(bytes(rows.slice(k,k+16)),bytes(expected));
      if(!i)assert.deepEqual(bytes(corners),bytes(new Float32Array([...attr,...item.tint])));
    }
    const lo=[0,1,2].map(d=>Math.min(...points.map(p=>p[d])));
    const hi=[0,1,2].map(d=>Math.max(...points.map(p=>p[d])));
    assert.deepEqual([...rows.slice(16,24)],[...lo,4,...hi,0]);
  }
  return {collect,check,ids,raw,vertices,indices,cache};
}
for(const Index of [Uint16Array,Uint32Array])for(const endpoints of [false,true]){
  const label=' ('+Index.name+', endpoints='+endpoints+')';
  test('shared LOD bounds follow equal-count index edits, mesh switches and new poses'+label,()=>{
    const {collect,check,ids,raw,indices,vertices,cache}=fixture(Index,endpoints);
    const initial=collect();
    assert.deepEqual(initial.map(o=>o.positions.length),[9,9]);
    check(initial);
    // Reuse the same backing buffers. Only the maximum referenced ID,
    // source data and pose change. Both instances must see the new vertex.
    indices.set([3,1,0]);vertices[24]=7;
    raw.set([0,.5,0,Math.sqrt(.75)],4);
    raw.set([-.25,.125,0],8);
    raw.set([.25,1,.5,1],12);
    const moved=collect();
    assert.deepEqual(moved.map(o=>o.positions.length),[12,12]);
    assert.equal(moved[0].attributes[24],7);
    assert.equal(moved[1].positions[9],13);
    check(moved);
    ids[3]=1;
    const switched=collect();
    assert.deepEqual(switched.map(o=>o.positions.length),[9,12]);
    assert.equal(switched[0].material,13);
    assert.equal(switched[0].attributes[0],4);
    check(switched);
    raw[39]=2;
    assert.equal(cache.update(collect()),false);
    raw[39]=0;
    assert.equal(cache.update(collect()),false);
  });
  test('all nine leaf coordinate lanes independently reject NaN, infinite and out-of-range inputs'+label,()=>{
    const {cache,collect,check}=fixture(Index,endpoints);
    for(let i=0;i<9;i++)for(const x of [NaN,Infinity,-Infinity,1e16,-1e16]){
      const items=collect();items[0].positions[i]=x;
      assert.throws(()=>cache.update(items),/Invalid vertex/);
    }
    // An invalid index also produces undefined loads. A subsequent good
    // traversal overwrites any partially updated leaves and parents.
    const items=collect();items[1].indices=new Index([0,8,1]);
    assert.throws(()=>cache.update(items),/Invalid vertex/);
    check(collect());
  });
  for(const layers of (endpoints?[false,true]:[false]))
  test('130 posed faces match fresh cinema builds after morph, motion and repartition ('+Index.name+', '+(layers?'layers only':endpoints?'multiple bounces':'single bounce')+')',async t=>{
    // Exercise the real CPU partitioner and the topology reuse threshold.
    // Record only the data sent to the queue. No shader or GPU is run here.
    for(const key of ['GPUShaderStage','GPUBufferUsage','GPUTextureUsage']){
      const original=Object.getOwnPropertyDescriptor(globalThis,key);
      if(original)continue;
      globalThis[key]={};
      t.after(()=>{delete globalThis[key];});
    }
    const count=130;
    const meta={indexFormat:Index===Uint16Array?'uint16':'uint32',nStatic:0,
      layout:{insts:{addr:0},ray_colors:{addr:count*64}},
      cinema:{rayTriangles:count,rayMaterials:true,reflectionBounces:endpoints&&!layers?3:1,...(layers?{reflectionLayers:2}:{})},
      rayShader:'// material',meshes:[{base:0,lods:[[0,3]],rig:0}],batches:[{mesh:0,mat:7}]};
    const make=async()=>{
      const writes=[];
      const dev={createBuffer:x=>x,createBindGroupLayout(){},createBindGroup(){},createPipelineLayout(){},
        createRenderPipelineAsync:async()=>({}),createShaderModule:({code})=>{
          // Every WL ray query projects shared endpoints. The single-hit
          // variant still keeps its own traversal and screen-space priority.
          assert.match(code,/fn rayEdge\(/);
          assert.equal(code.includes('fn rayReflectedHit('),endpoints&&!layers);
          assert.equal(code.includes('fn rayHitSegment('),layers);
          return {getCompilationInfo:async()=>({messages:[]})};
        },
        queue:{writeBuffer:(_buffer,_at,data)=>writes.push(data.slice())}};
      const cine=await createCinema({meta,dev,B:{insts:{size:count*64}},needed:[],dirty(){}});
      return {stats:cine.api.stats,upload(items){
        writes.length=0;
        cine.syncGeometry(items);
        assert.equal(writes.length,2);
        return writes.map(bytes);
      }};
    };
    // One joint per vertex. The third vertex also has one sparse position
    // and normal delta, controlled by the final word of the pose palette.
    const skin=new Uint32Array([6,1,8,1,10,65537,0,0,0,0,0,0,12,0,0,0,0,0,0]);
    const weights=new Float32Array(skin.buffer);
    weights[7]=weights[9]=weights[11]=1;
    weights[14]=.25;weights[16]=.5;
    const palette=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0]);
    const sections={vertices:new Float32Array([1,1,2,0,0,1,0,0, 2,1,2,0,0,1,1,0, 1,2,2,0,0,1,0,1]).buffer,
      indices:new Index([0,1,2]).buffer,skin:skin.buffer};
    const state=new Float32Array(count*20),ids=new Int32Array(state.buffer);
    for(let i=0;i<count;i++){
      state.set([i*4,0,0,0,0,0,0,1,1,1,1,0,.25,.5,1,1],16*i);
      state.set([.5,1,.75,i%2+1],16*count+4*i);
    }
    const cached=await make();
    const compare=async(amount,reuses,partitions)=>{
      palette[11]=amount;palette[12]=amount;
      const items=instanceRays(meta,sections,state,ids,count,{palette});
      assert.equal(items[1].positions[7],2+.25*amount);
      assert.equal(items[1].positions[8],2+amount);
      assert.equal(items[1].attributes[20]>0,amount>0);
      const actual=cached.upload(items),fresh=(await make()).upload(items);
      assert.equal(cached.stats.rayTriangles,count);
      assert.equal(cached.stats.rayReuses,reuses);
      assert.equal(cached.stats.rayPartitions,partitions);
      assert.deepEqual(actual,fresh);
      const rows=new Float32Array(actual[1].buffer);
      for(let k=16;k<rows.length;k+=16)if(rows[k+15]!==0){
        // Both fresh and refitted leaves retain the absolute endpoint.
        assert.equal(rows[k+6],2+amount);
      }
      return actual;
    };
    const initial=await compare(0,0,1);
    await compare(.5,1,1);
    assert.deepEqual(await compare(0,2,1),initial);
    // Stretch every interval without changing the sorted order. The first
    // update marks the tree stale. The next edit must build a new partition.
    for(let i=0;i<count;i++)state[16*i]=i*256;
    await compare(.25,3,1);
    await compare(.5,3,2);
    await compare(.75,4,2);

    // Last two triangles span much more than one sixteenth of the
    // scene. In every WL endpoint tree they share a two-leaf root child.
    for(let i=0;i<count;i++)state[16*i]=i*4;
    for(const i of [count-2,count-1])state[16*i+8]=100;
    const mixed=await make();
    for(const amount of [0,.4]){
      palette[11]=amount;
      const items=instanceRays(meta,sections,state,ids,count,{palette});
      const data=mixed.upload(items);
      assert.deepEqual(data,(await make()).upload(items));
      const rows=new Float32Array(data[1].buffer);
      assert.equal(rows[2*16+3],5);
      assert.deepEqual([rows[3*16+3],rows[4*16+3]],[128,129]);
    }
    assert.equal(mixed.stats.rayReuses,1);
  });
}

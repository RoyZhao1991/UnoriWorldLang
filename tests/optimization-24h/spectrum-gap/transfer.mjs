// Independent CPU oracle. Use the real two createCinema implementations,
// WordSpan, prepare/encode, history, resize and restore. The in-memory queue
// observes ordered buffer effects. It cannot validate image shading or timing.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {WordSpan} from './ref/runtime/vector.js';
Object.assign(globalThis,{GPUBufferUsage:{},GPUTextureUsage:{},GPUShaderStage:{},GPUMapMode:{}});
const tex=(width,height,format,{ms=1}={})=>({width,height,format,sampleCount:ms,createView(){return {texture:this};}});
const digest=data=>createHash('sha256').update(data).digest('hex');
const makeBuffer=({size})=>({size,data:new Uint8Array(size),async mapAsync(){},
  getMappedRange(){return this.data.buffer;},destroy(){}});
async function fixture(key,eligible=true,foldGrade=true,sky=false){
  const {createCinema}=await import('./'+key+'/runtime/cinema.js');
  const B={frame:makeBuffer({size:448}),insts:makeBuffer({size:4*64})};
  const stats={frameWrites:0,paramsWrites:0,priorCopies:0,invalidations:0};
  const resources=[];
  let fail='',pending=false;
  const queue={
    writeBuffer(b,offset,source,from=0,n=undefined){
      if(key==='test'&&fail==='frame'&&b===B.frame)throw new Error("rejected frame");
      if(key==='test'&&fail==='params'&&b===resources[2])throw new Error("rejected params");
      const bytes=source.BYTES_PER_ELEMENT??1;
      const values=new Uint8Array(source.buffer??source,(source.byteOffset??0)+from*bytes,n===undefined?source.byteLength-from*bytes:n*bytes);
      b.data.set(values,offset);
      if(b===B.frame)stats.frameWrites++;
      if(b===resources[2])stats.paramsWrites++;
    },
    writeTexture(){},
    submit(lists){for(const ops of lists)for(const op of ops)op();}
  };
  function encoder(){
    const ops=[];
    return {
      finish(){return ops;},
      copyBufferToBuffer(a,off,b,dest,count){
        if(a===B.frame&&b===resources[0])stats.priorCopies++;
        ops.push(()=>b.data.set(a.data.slice(off,off+count),dest));
      },
      clearBuffer(b,from,count){ops.push(()=>b.data.fill(0,from,from+count));},
      copyTextureToTexture(){},copyTextureToBuffer(){},
      beginRenderPass(){return {setPipeline(){},setBindGroup(){},draw(){},end(){}};}
    };
  }
  const materials=[{entry:{fs:true}}];
  const meta={nStatic:1,layout:{},materials,cinema:{},output:eligible?'scene':'mixed',batches:[{}]};
  if(sky)Object.assign(meta,{emptyDepth:true,materials:[],batches:[]});
  const dev={queue,limits:{maxBufferSize:2**28,maxTextureDimension2D:8192},
    createBuffer(desc){const b=makeBuffer(desc);resources.push(b);return b;},createCommandEncoder:encoder,
    createBindGroupLayout(){},createBindGroup:x=>x,createPipelineLayout(){},createRenderPipelineAsync:async()=>({}),
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})})};
  const cine=await createCinema({dev,meta,B,needed:sky?[]:[0],pipes:[{}],tex,dirty(){},foldGrade});

  const span=new WordSpan();
  const resize=(w=96,h=54)=>cine.resize(w,h,[],tex(w,h,'depth32float',{ms:4}),{},{},[]);
  resize();
  // Match the renderer's fixed-size CPU shadow update, including bitwise
  // flags and signed zero in subspans. Invalidate even for aborted renders.
  function step(data,time,n,stop){
    const dirty=span.update(new Int32Array(data.buffer,data.byteOffset,data.length),0,data.length);
    const changed=dirty||pending;
    if(key==='ref'&&dirty&&span.length)queue.writeBuffer(B.frame,span.first*4,span.data,span.first,span.length);
    if(key==='test'&&changed)pending=true;
    if(stop==='before')return;
    if(key==='test')pending=true;
    if(stop==='frame'||stop==='params'){
      if(key==='test'){
        fail=stop;
        assert.throws(()=>cine.prepare(data,time,n,changed),new RegExp('rejected '+stop));
        fail='';
      }
      return;
    }
    cine.prepare(data,time,n,changed);
    pending=false;
    if(stop==='during')return;
    const e=encoder();
    cine.encode(e,()=>{},()=>{},()=>{});
    queue.submit([e.finish()]);
  }
  function bytes(){return [B.frame,...resources.slice(0,3)].map(b=>digest(b.data));}
  return {stats,api:cine.api,step,resize,bytes,deferred:()=>!!cine.deferred};
}
for(const [eligible,fold,sky=false] of [[true,true],[false,true],[true,false],[false,false,true]]){
  const ref=await fixture('ref',eligible,fold,sky),candidate=await fixture('test',eligible,fold,sky);
  const a=[ref,candidate];
  let frame=0,time=0,reuses=0;
  const f=new Float32Array(112);f[0]=f[5]=f[10]=f[15]=1;f[31]=.125;
  const bits=new Uint32Array(f.buffer),expected=[];
  const act=(k,...args)=>a.forEach(t=>t.api[k](...args));
  const draw=(stop='')=>{
    const prev=a.map(t=>t.stats.frameWrites);
    for(const v of a)v.step(f,time,frame%4,stop);
    if(['before','frame','params'].includes(stop)){
      // Pre-prepare is not a submitted state. Only compare the durable
      // motion histories here. Compare all four buffers at the next draw.
      assert.deepEqual(candidate.bytes().slice(1,3),ref.bytes().slice(1,3));
      time+=1/60;return;
    }
    assert.deepEqual(candidate.bytes(),ref.bytes(),'byte divergence '+frame);
    assert.equal(ref.deferred(),candidate.deferred());
    const difference=(ref.stats.frameWrites-prev[0])-(candidate.stats.frameWrites-prev[1]);
    assert.ok(difference===0||difference===1);
    if(difference)reuses++;
    assert.ok(candidate.stats.frameWrites-prev[1]<=1);
    expected.push(ref.bytes());frame++;time+=1/60;
  };
  draw();draw();draw();
  bits[100]=0x80000000;draw();draw();
  bits[100]=0;draw('before');draw();
  bits[101]=0x7fc001ad;draw();draw();bits[101]=0;draw();
  for(let i=0;i<112;i++){
    bits[i]^=1;
    draw();draw();draw('during');
    bits[i]^=1;draw('before');draw();
    if(i%13===0){act('reset');draw();}
  }
  for(const kind of ['frame','params']){
    for(const i of [3,12,19,49,70,111]){
      bits[i]^=1;draw(kind);draw();draw();bits[i]^=1;draw();
    }
  }
  for(let i=0;i<112;i++){bits[i]^=1;draw();bits[i]^=1;draw();}
  const plain=ref.api.save();
  for(let i=0;i<4;i++){
    f[49]=.125;draw();draw();f[49]=0;draw();draw();
    act('set',{taa:.6,shutter:.18});draw();draw();
    const snap=await Promise.all(a.map(x=>x.api.snapshot()));
    assert.deepEqual(snap[0],snap[1]);
    f[3]+=.02;draw();draw();
    act('load',snap[0]);draw();draw();act('load',plain);
    a.forEach(x=>x.resize(100+i,56+i));draw();draw();
    act('lights',[{position:[.1,.2,2],color:[.3,.5,.2],radius:1.8}]);draw();
    act('lights',[]);draw();a.forEach(x=>x.resize());draw();draw();
    time-=.3;draw();draw();time+=.8;draw();draw();
  }
  assert.equal(ref.stats.paramsWrites,candidate.stats.paramsWrites);
  assert.equal(ref.stats.priorCopies,candidate.stats.priorCopies);
  assert.ok(reuses>0);
  const checksum=digest(JSON.stringify(expected));
  console.log(JSON.stringify({eligible,fold,sky,frame,reuses,checksum,ref:ref.stats,test:candidate.stats}));
}

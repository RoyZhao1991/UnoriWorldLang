import assert from 'node:assert/strict';
import test from 'node:test';
import {createCompute} from '../runtime/compute.js';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {build} from './util.mjs';

// Record commands at encode time but execute copies at submit time. Fixtures
// supply sentinel writes, not a WGSL interpreter. A deferred map lets us
// finish telemetry and required readback independently in either order.
function recorder(t,kernels={}){
  const constants={
    GPUShaderStage:{COMPUTE:4},GPUMapMode:{READ:1},
    GPUBufferUsage:{STORAGE:1,COPY_SRC:2,COPY_DST:4,MAP_READ:8,UNIFORM:16,QUERY_RESOLVE:32}
  };
  for(const [k,value] of Object.entries(constants)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{configurable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k]});
  }
  const calls=[],clocks=[],maps=[],offsets=[],layouts=[],bindings=[];
  const device={
    features:new Set(['timestamp-query']),
    limits:{maxStorageBufferBindingSize:65536,minUniformBufferOffsetAlignment:256},
    queue:{
      writeBuffer(b,to,src,from=0,length){
        const data=src instanceof ArrayBuffer?new Int32Array(src):src;
        b.words.set(data.subarray(from,length===undefined?undefined:from+length),to/4);
        if(b.label==='WorldLang step')clocks.push([b.words[0],new Float32Array(b.words.buffer)[1]]);
      },
      submit(commands){
        assert.equal(commands.length,1);
        calls.push(commands[0].map(c=>c.name));
        for(const c of commands[0])c.run?.();
      }
    },
    createBuffer({size,label}){
      const words=new Int32Array(size/4);
      return {size,label,words,mapped:false,
        async mapAsync(mode,at=0,n=size){
          assert.equal(mode,GPUMapMode.READ);
          assert.equal(this.mapped,false);
          if(label==='readback'&&device.rejectRead)throw Error('read mapping failed');
          this.mapped=true;
          const row={label,n,after:calls.length};
          maps.push(row);
          if(label.endsWith(' timing')||label==='readback'&&device.hold)
            await new Promise(resolve=>{row.finish=resolve;});
        },
        getMappedRange(at=0,n=size){assert.ok(this.mapped);return words.buffer.slice(at,at+n)},
        unmap(){assert.ok(this.mapped);this.mapped=false},destroy(){}
      };
    },
    createQuerySet(){return {destroy(){}}},
    createShaderModule(){},createBindGroupLayout({entries}){layouts.push(entries.map(e=>e.binding));},createPipelineLayout(){},
    async createComputePipelineAsync({label}){return {label,getBindGroupLayout(){}}},
    createBindGroup({entries}){bindings.push(entries.map(e=>e.binding));const slots=[];for(const e of entries)slots[e.binding]=e.resource.buffer;return slots},
    createCommandEncoder(){
      const cmds=[];
      let open=false,pipe,bound,offset;
      return {
        beginComputePass(options){
          assert.ok(!open);open=true;
          cmds.push({name:options?.timestampWrites?'timed':'pass'});
          return {
            setPipeline(p){pipe=p},
            setBindGroup(_,buffers,off){bound=buffers;offset=off?.[0]},
            dispatchWorkgroups(n){
              const [params,to,...reads]=bound,name=pipe.label;
              assert.ok(open&&!reads.includes(to));
              if(offset!==undefined)offsets.push([offset,n,...params.words.slice(offset/4,offset/4+2)]);
              cmds.push({name,run:()=>kernels[name]?.(to.words,reads[0]?.words,params?.words)});
            },
            end(){open=false;cmds.push({name:'end'})}
          };
        },
        resolveQuerySet(q,i,n,b){
          assert.ok(!open);
          cmds.push({name:'resolve',run:()=>new BigUint64Array(b.words.buffer).set([9n,1500009n])});
        },
        copyBufferToBuffer(src,at,dst,to,bytes){
          assert.ok(!open&&!dst.mapped);
          cmds.push({name:src.label+' -> '+dst.label,run:()=>dst.words.set(src.words.subarray(at/4,(at+bytes)/4),to/4)});
        },
        finish(){assert.ok(!open);return cmds}
      };
    }
  };
  return {device,calls,clocks,maps,offsets,layouts,bindings};
}

const scene=`storage cells:[i32;5]
storage paired:[i32;5]
state address:i32=2
state active:bool=true
state head:i32=0
state pair:[i32;2]=[0;2]
compute seed(i) start -> cells {return 100+i}
compute move(i,step,dt) tick -> cells {return cells[i]+step+i32(8.0*dt)}
compute twice(i) tick -> paired {return cells[i]*2}
readback start -> head = cells[1]
readback tick -> head = cells[1] when active
readback tick -> pair = paired[address] when active
`;
async function setup(t,observe=false){
  const c=build(scene,{portable:true,release:true});
  const p=instantiate(c);p.init();
  const {compute,clockFree}=p.meta;
  const q=recorder(t,{
    seed:out=>out.set([100,101,102,103,104]),
    move:(out,src,stamp)=>out.set(src.map(x=>x+stamp[0]+8*new Float32Array(stamp.buffer)[1])),
    twice:(out,src)=>out.set(src.map(x=>x*2))
  });
  const g=await createCompute(q.device,compute,p.i32,observe,clockFree);
  t.after(g.destroy);
  const [,head,pair]=compute.readbacks;
  const values=()=>[p.i32[head.addr/4],...p.i32.slice(pair.addr/4,pair.addr/4+2)];
  return {...q,g,values,active:v=>{p.i32[head.flag/4]=v},index:v=>{p.i32[pair.index/4]=v}};
}

test('only an actual read of the destination needs two slots, across all stages and helpers',async t=>{
  const {g}=await setup(t);
  const fixed=g.buffer('paired'),first=g.buffer('cells');
  await g.tick(.25);
  assert.equal(g.buffer('paired'),fixed);
  assert.notEqual(g.buffer('cells'),first);
  await g.tick(.25);
  assert.equal(g.buffer('cells'),first);
  assert.equal(g.buffer('paired'),fixed);
  assert.equal(g.stats.bytes,3*5*4+12);
});

test('storage admission counts one physical copy except for transitive feedback',()=>{
  const src='universe {budgetMB:1}\nstorage a:[vec4;65536]\ncompute fill(i) start -> a{return vec4(f32(i))}';
  assert.ok(build(src).meta.compute);
  const self='\nfn last(i:i32)->vec4{return a[i]}\ncompute add(i) manual -> a{return last(i)+vec4(1.0)}';
  assert.throws(()=>build(src+self),/GPU plan exceeds/);
  assert.ok(build(src.replace('65536','32768')+self).meta.compute);
  assert.throws(()=>build(src.replace('65536','32769')+self),/GPU plan exceeds/);
});

test('start and tick append all enabled slices to their pass submission, using the just-written slots',async t=>{
  const {g,values,clocks,calls,maps}=await setup(t);
  assert.deepEqual(calls,[['pass','seed','end','cells back -> readback']]);
  assert.deepEqual(clocks,[]);
  assert.deepEqual(values(),[101,0,0]);
  await g.tick(.25);
  assert.deepEqual(values(),[103,208,210]);
  await g.tick(.5);
  assert.deepEqual(values(),[108,218,220]);
  assert.deepEqual(calls.slice(1),[
    ['pass','move','twice','end','cells -> readback','paired -> readback'],
    ['pass','move','twice','end','cells back -> readback','paired -> readback']
  ]);
  assert.deepEqual(clocks,[[0,.25],[1,.5]]);
  assert.deepEqual(maps.map(m=>[m.label,m.n,m.after]),[['readback',4,1],['readback',12,2],['readback',12,3]]);
  assert.equal(g.stats.downloaded,28);
  assert.deepEqual([g.revision('cells'),g.revision('paired')],[3,2]);
});

test('rejected read maps leave all outputs untouched and the staging slot reusable',async t=>{
  const {g,device,values,clocks}=await setup(t);
  device.rejectRead=true;
  await assert.rejects(g.tick(.25),/read mapping failed/);
  assert.deepEqual(values(),[101,0,0]);
  assert.equal(g.stats.downloaded,4);
  device.rejectRead=false;
  await g.tick(.5);
  assert.deepEqual(values(),[108,218,220]);
  assert.deepEqual(clocks,[[0,.25],[1,.5]]);
  assert.equal(g.stats.downloaded,16);
});

test('destroying a device prevents a late successful map from publishing any results',async t=>{
  const {g,device,values,maps}=await setup(t);
  device.hold=true;
  const pending=g.tick(.25);
  g.destroy();
  maps.at(-1).finish();
  await pending;
  assert.deepEqual(values(),[101,0,0]);
  assert.equal(g.stats.downloaded,4);
});

test('guarded off and out-of-range reads preserve the entire GPU step without partial CPU publication',async t=>{
  const {g,values,active,index,calls,clocks,maps}=await setup(t);
  active(0);index(4);
  assert.equal(g.tick(.25),undefined);
  active(1);
  assert.throws(()=>g.tick(.25),/Invalid storage range for paired/);
  assert.deepEqual(calls.slice(1),Array(2).fill(['pass','move','twice','end']));
  assert.deepEqual(values(),[101,0,0]);
  assert.equal(g.stats.downloaded,4);
  assert.equal(maps.length,1);
  index(3);
  await g.tick(.25);
  assert.deepEqual(clocks,[[0,.25],[1,.25],[2,.25]]);
  assert.deepEqual(values(),[110,224,226]);
  assert.equal(calls.length,4);
  assert.equal(g.stats.downloaded,16);
});

test('a pure readback rate uses one copy submission, or none if no row is active',async t=>{
  const {device,calls,maps,clocks}=recorder(t);
  const c=build(`storage x:[i32;3]
state head:i32=42
state flag:bool=true
readback start -> head = x[0]
readback tick -> head = x[1] when flag`);
  const p=instantiate(c);p.init();
  const {compute}=p.meta,[row,conditional]=compute.readbacks;
  const g=await createCompute(device,compute,p.i32,true);
  t.after(g.destroy);
  assert.equal(p.i32[row.addr/4],0);
  g.write('x',[7,8,9]);
  p.i32[conditional.flag/4]=0;
  assert.equal(g.tick(0),undefined);
  assert.equal(calls.length,1);
  p.i32[conditional.flag/4]=1;
  await g.tick(0);
  assert.equal(p.i32[row.addr/4],8);
  assert.deepEqual(calls,[['x -> readback'],['x -> readback']]);
  assert.equal(maps.length,2);
  assert.deepEqual(clocks,[]);
  assert.deepEqual((await g.snapshot()).steps,{start:0,tick:0,frame:0,manual:0});
});

test('timing resolve, staging copies and deferred publication are independent on a shared submission',async t=>{
  const {g,device,values,index,calls,maps}=await setup(t,true);
  device.hold=true;
  const ready=g.tick(.25);
  assert.deepEqual(calls[1],['timed','move','twice','end','resolve','compute timing -> tick timing','cells -> readback','paired -> readback']);
  assert.deepEqual(maps.slice(1).map(m=>[m.label,m.after]),[['tick timing',2],['readback',2]]);
  assert.deepEqual(values(),[101,0,0]);
  maps[2].finish();
  await ready;
  assert.deepEqual(values(),[103,208,210]);
  assert.equal(g.stats.tickGpuMs,-1);
  maps[1].finish();
  await Promise.resolve();await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,1.5);
  index(-1);
  assert.throws(()=>g.tick(.25),RangeError);
  assert.deepEqual(calls[2],['timed','move','twice','end','resolve','compute timing -> tick timing']);
  assert.equal(maps.length,4);
  maps[3].finish();
  await Promise.resolve();await Promise.resolve();
  assert.equal(g.stats.downloaded,16);
  index(0);
  const next=g.tick(.25);
  maps[4].finish();
  await Promise.resolve();await Promise.resolve();
  assert.deepEqual(values(),[103,208,210]);
  maps[5].finish();await next;
  assert.deepEqual(values(),[110,218,220]);
  assert.equal(g.stats.downloaded,28);
});

test('enabled rows pack tightly and snapshot dynamic indices before any publication',async t=>{
  const {device,calls,maps}=recorder(t,{fill:out=>out.set([1,22,33,44])});
  const c=build(`storage x:[i32;4]
state address:i32=2
state active:bool=false
state pair:[i32;2]=[0;2]
compute fill(i,_s) tick -> x {return if i==0 {1} else {11*(i+1)}}
readback tick -> address = x[0] when active
readback tick -> pair = x[address]`,{portable:true,release:true});
  assert.equal(c.meta.clockFree,undefined);
  assert.doesNotMatch(webPage(c),/m\.clockFree/);
  const p=instantiate(c);p.init();
  const {compute}=p.meta,[a,b]=compute.readbacks;
  const g=await createCompute(device,compute,p.i32);
  t.after(g.destroy);
  const pair=()=>[...p.i32.slice(b.addr/4,b.addr/4+2)];
  await g.tick(0);
  assert.equal(p.i32[a.addr/4],2);
  assert.deepEqual(pair(),[33,44]);
  p.i32[a.flag/4]=1;
  await g.tick(0);
  assert.equal(p.i32[a.addr/4],1);
  assert.deepEqual(pair(),[33,44]);
  await g.tick(0);
  assert.deepEqual(pair(),[22,33]);
  assert.deepEqual(maps.map(m=>m.n),[8,12,12]);
  assert.equal(calls.length,3);
});

const ranked=`storage keys:[i32;259]
storage ids:[i32;259]
storage out:[i32;259]
compute rank tick -> ids = argsort(keys)
compute clock(i,s) frame -> out {return i+s}
compute plain(i) manual -> keys {return i}
compute model(i,t,dt) manual -> keys {return i+t+i32(8.0*dt)}
`;
test('WL emits clock hints outside the checkpoint schema and binds rank parameters independently',async t=>{
  const c=build(ranked,{portable:true,release:true});
  const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
  const {compute,clockFree}=JSON.parse(new TextDecoder().decode(section));
  assert.deepEqual(clockFree,[0,2]);
  assert.equal(Object.hasOwn(compute,'clockFree'),false);
  assert.match(webPage(c),/m\.clockFree/);
  const [rank,step,plain,full]=compute.jobs;
  assert.ok(rank.rank);
  assert.match(step.code,/stamp\.step/);assert.doesNotMatch(step.code,/stamp\.dt/);
  assert.doesNotMatch(plain.code,/stamp\.(step|dt)/);
  assert.match(full.code,/stamp\.step,stamp\.dt/);
  const {device,calls,clocks,offsets}=recorder(t);
  const g=await createCompute(device,compute,null,false,clockFree);
  t.after(g.destroy);
  g.tick(.25);
  assert.deepEqual(calls,[['pass','rank','rank','rank','end']]);
  assert.deepEqual(offsets,[[0,2,0,0],[256,2,512,256],[512,2,512,0]]);
  assert.equal(g.stats.sortPasses,3);
  g.frame(.125);g.run('plain',.25);g.run('model',.5);
  assert.deepEqual(clocks,[[0,.125],[1,.5]]);
  for(const name of ['clock','',undefined])assert.throws(()=>g.run(name,.25),/manual kernel/);
  assert.throws(()=>g.run('plain',-1),/step duration/);
  g.write('keys',[42],3);
  const saved=await g.snapshot();
  assert.equal(saved.schema,JSON.stringify(compute));
  assert.deepEqual(saved.steps,{start:0,tick:1,frame:1,manual:2});
  assert.equal(saved.data[0][3],42);
  assert.equal(saved.data[1].length,259);
  const legacy=await createCompute(device,compute,null);
  t.after(legacy.destroy);
  legacy.restore(saved);
  assert.deepEqual(await legacy.read('keys',3,1),Int32Array.of(42));
  legacy.run('plain',.25);
  legacy.run('model',.5);
  assert.deepEqual(clocks.slice(2),[[2,.25],[3,.5]]);
  const back=await legacy.snapshot();
  g.write('keys',[19],3);
  g.restore(back);
  assert.deepEqual(await g.read('keys',3,1),Int32Array.of(42));
  g.tick(0);g.run('model',.125);g.frame(.25);
  assert.deepEqual(clocks.slice(4),[[4,.125],[1,.25]]);
});
test('index-only kernels need no clock allocation, layout, binding or write',async t=>{
  const c=build(`storage x:[i32;4]
storage y:[i32;4]
compute seed(i) start -> x {return i}
compute sample(i) tick -> y {return x[i]}`,{portable:true});
  const {compute,clockFree}=c.meta;
  assert.deepEqual(clockFree,[0,1]);
  const {device,layouts,bindings,clocks}=recorder(t);
  const g=await createCompute(device,compute,null,false,clockFree);
  t.after(g.destroy);
  g.tick(.125);
  assert.deepEqual(layouts,[[1],[1,2]]);
  assert.deepEqual(bindings,layouts);
  assert.deepEqual(clocks,[]);
  assert.equal(g.stats.clockBytes,0);
  const snap=await g.snapshot();
  assert.deepEqual(snap.steps,{start:1,tick:1,frame:0,manual:0});
  const legacy=await createCompute(device,compute,null);
  t.after(legacy.destroy);
  legacy.restore(snap);
  assert.equal(legacy.stats.clockBytes,16);
  legacy.tick(.5);
  assert.deepEqual(clocks,[[0,0],[1,.5]]);
});

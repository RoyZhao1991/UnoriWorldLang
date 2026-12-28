import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fitMap,fitRange,joinRanges} from '../src/equation-atlas.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {mapBuilder} from '../runtime/inverse-pool.js';
import {liveCompute} from '../runtime/inverse.js';
import {ROOT,mem,src,VIEW} from './util.mjs';

const model=body=>equationModel(mem,'f',[],src('@equation fn f(p:vec2)->vec2{return '+body+'}'+VIEW).readFile);
const domain=[-2.45,.965,-.081,1.0961],grid={nx:13,ny:9,bins:23};
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);

function compare(map,box,config,cuts){
  const serial=fitMap(map,box,config,true);
  const parts=cuts.slice(1).map((end,i)=>fitRange(map,box,config,cuts[i],end,true));
  for(const {first,end,owners} of parts)
    assert.ok(bytes(serial.owners.subarray(first*4,end*4)).equals(bytes(owners)));
  const result=joinRanges(parts,config);
  assert.deepEqual(result.stats,serial.stats);
  assert.ok(bytes(serial.atlas).equals(bytes(result.atlas)),'headers, index, links and coefficients');
}

test('partitioning inside rows keeps global owner bounds and adjacent halos',()=>{
  for(const body of ['p','vec2(p.x*p.x,p.y)','vec2(sin(p.x+p.y),sqrt(3.0+p.x)+p.y)'])
    compare(model(body),domain,grid,[0,1,6,12,14,87,116,117]);
});

test('Cobalt double refraction retains the complete 24,090-tile table',()=>{
  const {header}=JSON.parse(readFileSync(join(ROOT,'evidence/equation/inverse/tick-30.json')));
  const optical=equationModel(join(ROOT,'tests/equation/search.wl'),'law.refract',header.parameters);
  const {nx,ny}=header.config;
  compare(optical,header.domain,header.config,[0,165,331,10000,12045,24089,nx*ny]);
});

test('only complete integral ranges within the chart and index budget can be joined',()=>{
  const map=model('p');
  const fit=(a,b,config=grid)=>fitRange(map,domain,config,a,b);
  for(const [a,b] of [[-1,1],[1,1],[2,1],[.5,1],[0,2.5],[0,118],[0,NaN]])
    assert.throws(()=>fit(a,b),RangeError);
  assert.throws(()=>fit(0,1,{...grid,budget:16}),/budget/);
  assert.throws(()=>fit(0,1,{...grid,nx:0}),RangeError);
  const l=fit(0,2),r=fit(2,117),parts=[l,r];
  for(const bad of [[],[r,l],[l],[l,l,r],[l,fit(3,117)],[l,fit(1,117)],
    [{...l,block:l.block.slice(1)},r],[{...l,block:new Uint32Array(l.block.buffer)},r]]){
    assert.throws(()=>joinRanges(bad,grid),RangeError);
  }
  const mid=l.block.length/4;
  assert.throws(()=>joinRanges([
    {...l,end:.5,block:l.block.slice(0,mid)},
    {...l,first:.5,block:l.block.slice(mid)},r
  ],grid),RangeError);
  const {stats}=joinRanges(parts,grid);
  assert.ok(stats.links>stats.tiles+4);
  assert.throws(()=>joinRanges(parts,{...grid,budget:stats.bytes-1}),/budget/);
  assert.deepEqual(joinRanges(parts,{...grid,budget:stats.bytes}).stats,stats);
});

// Hold worker replies until the test delivers or cancels them explicitly.
function fixture(){
  const workers=[],revoked=[],whole=[],pending=[];
  const platform={navigator:{hardwareConcurrency:3},Blob,
    URL:{createObjectURL:()=> 'blob:chart',revokeObjectURL:u=>revoked.push(u)},
    Worker:class {
      constructor(url){assert.equal(url,'blob:chart');workers.push(this);}
      postMessage({ticket,args}){
        const [first,end]=args.slice(-2);
        pending.push(error=>this.onmessage({data:{ticket,error,value:{first,end,block:new Float32Array(2)}}}));
      }
      terminate(){this.stopped=true;}
    }};
  const build=mapBuilder(()=>({
    whole:(_i,values)=>{whole.push(values);return values[0];},
    join:parts=>parts.map(({first,end})=>[first,end])
  }),platform);
  const run=(n=65)=>build.parallel(0,[.125],domain,{nx:n,ny:n,bins:32});
  return {build,run,platform,workers,revoked,whole,pending};
}

test('small maps, low concurrency and missing workers use the synchronous kernel',async()=>{
  const {build,run,platform,workers,whole}=fixture();
  assert.equal(await run(2),.125);
  platform.navigator.hardwareConcurrency=1;
  assert.equal(await run(),.125);
  platform.navigator.hardwareConcurrency=8;
  delete platform.Worker;
  assert.equal(await run(),.125);
  assert.equal(whole.length,3);
  assert.equal(workers.length,0);
  build.close();
});

test('partial startup and async worker errors release the pool and disable retries',async()=>{
  for(const mode of ['constructor','postMessage','onerror','onmessageerror']){
    const {build,run,platform,workers,revoked,whole}=fixture();
    if(mode==='constructor')platform.Worker=class extends platform.Worker {
      constructor(url){
        if(workers.length)throw RangeError('worker creation blocked');
        super(url);
      }
    };
    if(mode==='postMessage')platform.Worker=class extends platform.Worker {
      postMessage(){throw RangeError('transfer failed');}
    };
    const pending=run();
    if(mode==='onerror'||mode==='onmessageerror')workers[1][mode]({});
    assert.equal(await pending,.125);
    const count=workers.length;
    assert.ok(count>0&&workers.every(w=>w.stopped));
    assert.equal(build.stats.workers,0);
    assert.equal(await run(),.125);
    assert.equal(workers.length,count);
    assert.equal(whole.length,2);
    build.close();
    assert.deepEqual(revoked,['blob:chart']);
  }
});

test('map errors propagate without synchronous retry, and subsequent replies stay ordered',async()=>{
  const {build,run,workers,revoked,pending,whole}=fixture();
  const failed=run();
  pending[1]('Interval division across zero');
  await assert.rejects(failed,{name:'RangeError',message:'Interval division across zero'});
  assert.equal(whole.length,0);
  assert.equal(build.stats.builds,0);
  const ok=run();
  pending[3]();pending[0]();pending[2]();
  assert.deepEqual(await ok,[[0,2112],[2112,4225]]);
  assert.equal(build.stats.builds,1);
  assert.equal(build.stats.ranges,2);
  assert.equal(build.stats.transferred,16);
  const cancelled=run();
  build.close();build.close();
  await assert.rejects(cancelled,/stopped/);
  await assert.rejects(run(),/closed/);
  assert.equal(workers.length,2);
  assert.ok(workers.every(w=>w.stopped));
  assert.deepEqual(revoked,['blob:chart']);
  assert.equal(whole.length,0);
});

test('frame preparation cannot publish stale values after seek or manual stepping',async()=>{
  const cpu=new Int32Array(4),state=new Float32Array(cpu.buffer);
  const requests=[],writes=[],fallback=[],destroyed=[];
  const plan={
    live:[{name:'atlas',domain,config:grid,inputs:[{addr:0,indices:[null,2]}],values:[0,0,0]}],
    buffers:[{name:'atlas',width:4,count:0,capacity:1}],
    jobs:[{rate:'frame',inverse:{table:'atlas'}},{rate:'manual',name:'check',inverse:{table:'atlas'}}]
  };
  const build=(_i,key)=>{fallback.push(key[2]);return Float32Array.of(key[2],0,0,0);};
  build.parallel=(_i,key)=>new Promise((resolve,reject)=>{
    requests.push({reject,finish:()=>resolve(Float32Array.of(key[2],1,0,0))});
  });
  build.close=()=>destroyed.push('pool');
  const device={queue:{writeBuffer:(_name,_offset,table)=>writes.push([...table.slice(0,2)])}};
  const g=await liveCompute(async()=>({
    stats:{uploaded:16},buffer:n=>n,frame(){},run(){},destroy(){destroyed.push('runtime');}
  }),build)(device,plan,cpu);
  state[1]=1;
  const late=g.prepareFrame();
  state[1]=2;
  const next=g.prepareFrame();
  requests[1].finish();await next;
  requests[0].finish();await late;
  state[0]=7; // Unused component must not invalidate the prepared table.
  await g.prepareFrame();
  assert.equal(requests.length,2);
  assert.deepEqual(writes,[]);
  g.frame();
  assert.deepEqual(writes,[[2,1]]);
  state[1]=3;
  const seek=g.prepareFrame();
  requests[2].finish();await seek;
  state[1]=4;g.frame();
  state[1]=5;
  const manual=g.prepareFrame();
  state[1]=6;g.run('check');requests[3].finish();await manual;g.frame();
  assert.deepEqual(writes,[[2,1],[4,0],[6,0]]);
  assert.deepEqual(fallback,[4,6]);
  state[1]=7;
  const bad=g.prepareFrame();
  requests[4].reject(new RangeError('bad equation'));
  await assert.rejects(bad,/bad equation/);
  assert.equal(g.stats.uploaded,48);
  assert.equal(g.stats.inverseBuilds,3);
  g.destroy();
  assert.deepEqual(destroyed.sort(),['pool','runtime']);
});

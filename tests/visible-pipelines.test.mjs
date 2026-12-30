import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fragmentRequests,surfaceDemand} from '../runtime/render.js';

// Synthetic Wasm count slots. Distinct materials have independent main and
// reflected visibility, and the last batch reuses the first material.
function scene({reflection=true}={}){
  const materials=Array.from({length:48},(_,i)=>({
    entry:{vs:'vs',fs:'shade'+i,sh:'shadow',mv:'reflect',mf:'mirror'+i},
    display:true
  }));
  if(reflection)materials[6].medium='layer';
  else materials[4].entry.identity='identity';
  const batches=materials.map((_,mat)=>({mat}));
  batches.push({mat:0});
  const lodLevels=3,stride=batches.length*lodLevels;
  const meta={materials,batches,lodLevels,reflection,output:reflection?'hdr':'direct'};
  const counts=new Int32Array((reflection?5:1)*stride);
  function set(view,batch,lod,n=1){counts[view*stride+batch*lodLevels+lod]=n;}
  set(0,batches.length-1,2);
  set(0,1,1);
  if(reflection){
    set(1,2,0);set(2,2,1);set(3,2,2);
    set(4,3,2);set(4,1,0);set(0,6,0);
  }
  return {meta,counts,set};
}

// Model the renderer's initial Promise.all followed by repeated prepare
// calls. Preserve the original descriptor identities through deferral.
async function start(s=scene()){
  const {meta,counts}=s;
  const descriptors=new Map(),calls=[],pending=[],pipes=meta.materials.map(()=>({}));
  let live=true,delay=false,reject;
  function issue(d){
    calls.push(d);
    if(reject)throw reject;
    const task=Promise.withResolvers();
    if(delay)pending.push({...task,d});
    else task.resolve({descriptor:d});
    return task.promise;
  }
  const queue=surfaceDemand(meta,counts,issue,()=>live);
  assert.ok(queue);
  const jobs=[];
  for(const [i,m] of meta.materials.entries()){
    const kinds=['main'];
    if(meta.reflection&&!m.medium)kinds.unshift('mirror');
    if(m.entry.identity)kinds.push('identity');
    for(const kind of kinds){
      const d=Object.freeze({id:i+'/'+kind});
      descriptors.set(d.id,d);
      const first=queue.select(i,kind,d);
      if(first!==undefined)jobs.push(first.then(value=>{pipes[i][kind]=value;}));
    }
  }
  await Promise.all(jobs);
  const prepare=()=>queue.prepare(pipes);
  return {...s,pipes,calls,pending,prepare,descriptors,delay(){delay=true;},
    fail(error){reject=error;},retire(){live=false;}};
}

test('incomplete layouts, invalid batches and fully visible worlds retain the eager path',()=>{
  const {meta,counts}=scene();
  const eager=(m,c)=>{
    assert.equal(surfaceDemand(m,c,()=>assert.fail('planning issued a pipeline'),()=>true),null);
  };
  eager(meta,counts.subarray(0,-1));
  eager({...meta,lodLevels:0},counts);
  eager({...meta,batches:[{mat:meta.materials.length},...meta.batches.slice(1)]},counts);
  eager({...meta,batches:[]},counts);
  counts.fill(1);
  eager(meta,counts);
});

test('the WebKit forecast keeps shared depth and follows the actual first-view order',()=>{
  const {meta,counts}=scene();
  const {mask}=surfaceDemand(meta,counts,()=>assert.fail('unexpected issue'),()=>true);
  assert.deepEqual(fragmentRequests(meta,mask),[
    ['shadow'],['vs','shade0'],['reflect','mirror1'],['vs','shade1'],
    ['reflect','mirror3'],['vs','shade6']
  ]);
});

test('all batches and LODs contribute, shadow slots never demand a colour pipeline',async()=>{
  const s=await start();
  assert.deepEqual(s.calls.map(d=>d.id).sort(),
    ['0/main','1/main','1/mirror','3/mirror','6/main']);
  assert.equal(s.prepare(),undefined);
  assert.equal(s.pipes[2].main,undefined);
  assert.equal(s.pipes[3].main,undefined);
  s.counts.fill(0);
  s.set(4,0,1);s.set(4,0,2);s.set(0,3,0);s.set(0,3,2);
  const work=s.prepare();
  assert.ok(work?.then);
  await work;
  assert.equal(s.pipes[0].mirror.descriptor,s.descriptors.get('0/mirror'));
  assert.equal(s.pipes[3].main.descriptor,s.descriptors.get('3/main'));
  s.counts.fill(0);
  s.set(0,0,1);s.set(4,3,2);
  assert.equal(s.prepare(),undefined);
  assert.equal(s.calls.length,7);
});

test('a direct material prepares both vertex variants when its first batch appears',async()=>{
  const s=await start(scene({reflection:false}));
  assert.deepEqual(s.calls.map(d=>d.id).sort(),['0/main','1/main']);
  s.set(0,4,2);
  await s.prepare();
  for(const kind of ['main','identity'])
    assert.equal(s.pipes[4][kind].descriptor,s.descriptors.get('4/'+kind));
  assert.equal(s.prepare(),undefined);
  assert.equal(s.calls.length,4);
});

test('changing views issue exactly the union of required variants, once each',async()=>{
  const s=await start();
  const {batches,materials,lodLevels}=s.meta,seen=new Set();
  let seed=34719;
  const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
  for(let t=0;t<64;t++){
    if(t){
      s.counts.fill(0);
      for(let j=0;j<17;j++)s.set(random(5),random(batches.length),random(lodLevels),1+random(8));
    }
    // Derive the expected draws by decoding nonempty physical slots, not
    // by iterating the scheduler's per-material flags or forecast.
    const before=seen.size;
    for(const [slot,n] of s.counts.entries()){
      if(!n)continue;
      const row=Math.floor(slot/lodLevels),view=Math.floor(row/batches.length);
      const i=batches[row%batches.length].mat;
      if(view===0)seen.add(i+'/main');
      if(view===4&&!materials[i].medium)seen.add(i+'/mirror');
    }
    const job=s.prepare();
    if(!t||seen.size===before)assert.equal(job,undefined);
    else assert.ok(job?.then);
    await job;
    assert.equal(s.calls.length,seen.size);
    for(const id of seen){
      const [i,kind]=id.split('/');
      assert.equal(s.pipes[i][kind].descriptor,s.descriptors.get(id));
    }
  }
});

test('overlapping demands share pending requests and wait for every required stage',async()=>{
  const s=await start();
  s.delay();
  s.set(4,10,0);s.set(0,10,0);
  const a=s.prepare(),b=s.prepare();
  assert.ok(a?.then&&b?.then);
  let finished=0;
  const both=Promise.all([a,b].map(p=>p.then(()=>finished++)));
  await turn();
  assert.deepEqual(s.pending.map(t=>t.d.id).sort(),['10/main','10/mirror']);
  const [first,last]=s.pending;
  first.resolve({descriptor:first.d});
  await turn();
  assert.equal(finished,0);
  last.resolve({descriptor:last.d});
  await both;
  assert.equal(finished,2);
  assert.equal(s.prepare(),undefined);
  for(const kind of ['main','mirror'])
    assert.equal(s.pipes[10][kind].descriptor,s.descriptors.get('10/'+kind));
});

test('a synchronous submission error and asynchronous rejections stay observable',async()=>{
  const first=await start(),failure=Error('invalid material');
  first.fail(failure);first.set(0,7,0);
  await assert.rejects(async()=>first.prepare(),e=>e===failure);
  assert.equal(first.pipes[7].main,undefined);
  const s=await start();
  s.delay();s.set(4,8,0);s.set(0,8,0);
  const observed=assert.rejects(s.prepare(),e=>e===failure);
  await turn();
  assert.equal(s.pending.length,2);
  s.pending[0].reject(failure);
  s.pending[1].reject(Error('another rejection from the same batch'));
  await observed;
  assert.equal(s.pipes[8].main,undefined);
  assert.equal(s.pipes[8].mirror,undefined);
});

test('an empty driver result is not a prepared material',async()=>{
  const s=await start();
  s.delay();s.set(4,12,2);
  const work=s.prepare();
  await turn();
  assert.equal(s.pending.length,1);
  s.pending[0].resolve(undefined);
  await assert.rejects(work,/mirror.*12/);
  assert.equal(s.pipes[12].mirror,undefined);
});

test('a retired renderer cannot publish a late pipeline',async()=>{
  const s=await start();
  s.delay();s.set(0,9,1);
  const work=s.prepare();
  await turn();
  assert.equal(s.pending.length,1);
  s.retire();
  s.pending[0].resolve({descriptor:s.pending[0].d});
  await assert.rejects(work);
  assert.equal(s.pipes[9].main,undefined);
});

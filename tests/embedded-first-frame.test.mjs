import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate as turn} from 'node:timers/promises';
import {unplane} from '../runtime/mesh.js';

// Run the actual host's detail cache, startup and draw functions in one
// closure. Gate individual decompressions and renderer setup independently.
// No browser, real network, elapsed-time threshold or GPU is involved.
const host=readFileSync(new URL('../runtime/host.js',import.meta.url),'utf8');
function section(begin,end){
  const a=host.indexOf(begin),b=host.indexOf(end,a+1);
  assert(a>=0&&b>a,begin);
  return host.slice(a,b);
}
const run=Function('env',`
  const {manual,detail,inline,unzip,fetch,unplane,openingJob,program,draw,wl,embeddedImages,console}=env;
  const diagnostics=null,forced=true,document={},canvas={width:640,height:360},t0=0,embedded=[];
  const assets=async()=>[new Uint8Array(),null],WebAssembly={compile:async()=>({})};
  const $=id=>({id,remove(){}}),unpackProgram=()=>program,matchesPage=async()=>true;
  const progress=()=>{},boot=()=>{},size=()=>{},start=()=>{},drain=()=>{},guard=f=>{f();return true;};
  let prog,scenes,vectorOnly,world,R,stopped,rebuilding,clock=0,recoveryAttempts;
  function opening(){
    return {ready:openingJob().then(()=>{R={frame:draw,device:{queue:{onSubmittedWorkDone:async()=>{}}}};}),
      wait:p=>p};
  }
  ${section('function detailCache(','function unpackProgram(')}
  ${section('async function load()','function initialize(')}
  ${section('function frame(alpha,','const lastHud=')}
  return load();
`);

function fixture({manual=false,external=false,maps=false,prefetch=false}={}){
  const gpu=Promise.withResolvers(),late=Promise.withResolvers();
  const events=[],draws=[],warnings=[],wl={};
  const i32=new Int32Array(20),f32=new Float32Array(i32.buffer);
  const layout={count:{addr:0,words:3},first:{addr:12},n_visible:{addr:24},morph:{addr:28}};
  const ids=[0,1,2];
  const program={
    meta:{tick:1/60,layout,lodLevels:1,batches:ids.map(mesh=>({mesh})),meshes:ids.map(i=>({lods:[[i,1]]}))},
    sections:{vertices:new ArrayBuffer(0),parents:new ArrayBuffer(0),indices:new ArrayBuffer(12)},
    i32,f32,X:{view(){events.push('view');i32.set([1,prefetch?0:1,0,0,1,2,2]);}}
  };
  if(prefetch){
    program.meta.residency=[{ids:[1],want:48}];
    i32[12]=1;
  }
  const detail=ids.map(id=>[id,0,1,external?'remote-'+id:null]);
  const env={
    manual,detail,program,wl,unplane,embeddedImages:maps?[Promise.resolve(new Uint8Array())]:undefined,
    console:{warn:(...args)=>warnings.push(args)},
    openingJob(){events.push('open');return gpu.promise;},
    inline(node){return Uint8Array.of(Number(node.id.split('-')[1]));},
    async fetch(url){
      const id=Number(url.split('-')[1]);events.push('fetch'+id);
      if(id===1)await late.promise;
      return {ok:true,arrayBuffer:async()=>Uint8Array.of(id).buffer};
    },
    async unzip([id]){
      events.push('unzip'+id);
      if(!external&&id===1)await late.promise;
      return Uint8Array.of(id+1,0,0,0).buffer;
    },
    draw(time,view,morph){
      const {stats}=program.sections.detail;
      draws.push({ready:stats.ready,pending:stats.pending,indices:[...new Uint32Array(program.sections.indices)],
        morph:morph&&[...new Float32Array(morph.buffer)]});
      return true;
    }
  };
  const finished=run(env);
  return {gpu,late,events,draws,warnings,wl,program,finished};
}

for(const manual of [false,true])test('initial embedded visible pages overlap GPU setup and precede first draw, manual='+manual,async()=>{
  const t=fixture({manual,maps:manual});
  await turn();
  assert.deepEqual(t.events,['open','view','unzip0','unzip1']);
  assert.equal(t.program.sections.detail.stats.ready,1);
  t.gpu.resolve();
  await turn();
  assert.deepEqual(t.draws,[],'a late embedded page must not change initial geometry');
  assert(!t.wl.ready);
  t.late.resolve();
  await t.finished;
  assert.equal(t.wl.ready,true);
  assert.deepEqual(t.draws,[{ready:2,pending:0,indices:[1,2,0],morph:undefined}]);
  assert.equal(t.program.sections.detail.stats.requested,2);
  assert.equal(t.program.sections.detail.available(2),false);
  assert.deepEqual(t.events,['open','view','unzip0','unzip1']);
});

test('external pages stream after the first frame without holding startup',async()=>{
  const t=fixture({external:true});
  await turn();
  t.gpu.resolve();
  await turn();
  assert.equal(t.wl.ready,true);
  assert.equal(t.draws.length,1);
  assert.equal(t.draws[0].pending,1);
  assert.deepEqual(t.draws[0].indices,[1,0,0]);
  assert.equal(t.events.filter(e=>e==='fetch1').length,1);
  assert(!t.events.includes('fetch2'));
  t.late.resolve();
  await t.finished;
  await turn();
  assert.equal(t.program.sections.detail.stats.ready,2);
  assert.deepEqual([...new Uint32Array(t.program.sections.indices)],[1,2,0]);
  assert.deepEqual([...new Float32Array(t.program.sections.detail.request().buffer)],[0,1]);
});

test('speculative local residency stays asynchronous and a later visible page still fades',async()=>{
  const t=fixture({prefetch:true});
  await turn();
  t.gpu.resolve();
  await turn();
  assert.equal(t.wl.ready,true);
  assert.deepEqual(t.draws,[{ready:1,pending:1,indices:[1,0,0],morph:undefined}]);
  t.program.i32[1]=1;
  t.late.resolve();
  await t.finished;
  await turn();
  assert.equal(t.program.sections.detail.stats.ready,2);
  assert.deepEqual([...new Float32Array(t.program.sections.detail.request().buffer)],[0,1]);
});

test('failed embedded detail keeps the coarse fallback and reports the failure once',async()=>{
  const t=fixture();
  await turn();
  t.late.reject(Error('bad compressed page'));
  await turn();
  assert.deepEqual(t.draws,[]);
  t.gpu.resolve();
  await t.finished;
  assert.equal(t.wl.ready,true);
  assert.equal(t.warnings.length,1);
  assert.equal(t.program.sections.detail.stats.failed,1);
  assert.equal(t.draws[0].pending,0);
  assert.deepEqual(t.draws[0].indices,[1,0,0]);
});

// Full offscreen render and interactive control. The two controllers and
// two shading implementations are independent. No generated shader is
// imported into Babylon. Quality observations live on separate pages.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {compile,defaultRead} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {digest} from '../scatter-beam.mjs';
import {session} from '../orbit-peer/host.mjs';
import {observe,resources} from '../orbit-peer/observe.mjs';
import {babylon} from '../orbit-peer/babylon.mjs';
import {controls,keys,ready,capture} from '../orbit-peer/build.mjs';
import {validate as compare} from '../orbit-peer/quality.mjs';
import {schedule,timed,analyze} from '../orbit-peer/timings.mjs';
import {drive,connect} from './babylon-drive.mjs';

const entry=join(ROOT,'examples/equation-orbit/main.wl');
const [variant='cadence',...args]=process.argv.slice(2);
const repeated=variant==='repeat';
const scheduled=repeated||variant==='cadence';
const extended=scheduled||['balanced','extended'].includes(variant);
const current=variant==='native'||extended;
assert.ok(current||['shared','direct','swept'].includes(variant));
// One warmup cycle, then 32 single frames and 8 batches of 8.
// Batch order changes the fences, never the inputs.
const sequence=extended?Array(7).fill(keys).flat():keys;
function features(balanced){
  const proto=GPUAdapter.prototype,request=proto.requestDevice;
  proto.requestDevice=function(desc={}){
    const requested=Array.from(desc.requiredFeatures??[]),key='timestamp-query';
    globalThis.orbitRequest={hasTimer:this.features.has(key),requested};
    const requiredFeatures=requested.filter(f=>!balanced||f!==key);
    return request.call(this,{...desc,requiredFeatures});
  };
}
const src=readFileSync(current||variant==='shared'?entry:new URL('./'+variant+'.wl',import.meta.url),'utf8');
const shading=readFileSync(new URL(current||variant==='shared'?'./shared.wgsl':'../orbit-peer/gallery.wgsl',import.meta.url),'utf8');
const names=['drive','slope','residual','status','steps'];
const root=join(ROOT,'evidence/equation/orbit');
const archive=variant==='direct'?root:join(root,scheduled?'cadence':variant);
const [mode='audit',dir=archive,...sizes]=args;
assert.ok(['cpu','verify','measure','audit'].includes(mode));
const modules=process.env.WL_PEER_MODULES;
const started=performance.now();
const c=compile(entry,{readFile:path=>path===entry?src:defaultRead(path),portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
assert.deepEqual(c.report.equations.map(v=>[v.dimension,v.strategy]),[[1,'newton']]);
const html=webPage(c,undefined,{deferSky:current,sampleSky:scheduled}),compileMs=performance.now()-started;
function pages(w,quality){
  const h=9*w/16;
  const caps=extended&&!scheduled?'<script>('+features+')('+(variant==='balanced')+')</script>':'';
  const trace=caps+(quality?`<script>(${resources})();(${observe})();</script>`:'');
  const world=html.replace('<head>','<head>'+trace);
  const baseline=`<!doctype html><html><head>${trace}<style>body{margin:0}canvas{display:block}</style></head>
<body><canvas width="${w}" height="${h}"></canvas>
<script type="module">window.start=async()=> (${connect})(await (${babylon})(${w},${h},${JSON.stringify(shading)}),${drive})</script></body></html>`;
  return {pages:{world,babylon:baseline},info:{source:digest(src),wasm:digest(c.wasm),shader:digest(shading),
    world:digest(world),babylon:digest(baseline),drive:digest(drive.toString()),controls:digest(controls.toString())}};
}
// Use a monotone bracket independent of both derivatives and initial guesses.
function physical([phase,,k],[angle,slope,res,status,steps]){
  const a=phase/Math.PI,load=a-2*Math.floor((a+1)/2);
  let l=-1,r=1;
  for(let i=0;i<58;i++){
    const x=(l+r)/2;
    if(x+k*x**3<(1+k)*load)l=x;else r=x;
  }
  assert.equal(status,0);assert.ok(Math.abs(res)<=5.01e-7&&Number.isInteger(steps)&&steps<=8);
  const x=(l+r)/2,error=Math.abs(phase+Math.PI*(x-load)-angle);
  assert.ok(error<4e-6&&Math.abs(1+3*k*x*x-slope)<5e-6);
  return error;
}
function cpu(){
  const p=instantiate(c);p.init();
  const tick=controls();let peak=0,updated=0;
  for(let i=0;i<1536;i++){
    const key=i<112?keys[i%keys.length]:i%107===0?'KeyT':i===567?'KeyR':i===907||i===977?'Space':'';
    if(key){p.key(key,1);p.key(key,0);}
    p.tick();p.view(0,1920,1080);p.drain();
    const state=tick(key),motion=names.map(k=>p.state('main.'+k));
    assert.deepEqual(JSON.parse(JSON.stringify(motion)),JSON.parse(JSON.stringify(drive(state[0],state[2]))),'motion at '+i);
    updated+=+(motion[4]>0);
    peak=Math.max(peak,physical(state,motion));
  }
  assert.ok(updated>1400);
  return {states:1536,updated,peak};
}
const cpuCheck=cpu();
async function bind(id,p,w,start){
  const setup=await ready(id,p,w,start);
  await p.ev(`(()=>{const initial=app.state;
    app.state=()=>[...initial(),...(globalThis.wl?${JSON.stringify(names)}.map(n=>wl.state('main.'+n)):app.motion)];
    return true;})()`);
  if(scheduled)setup.features=await p.ev('({interval:globalThis.wl?.renderer.gpuSampleInterval??null,enabled:[...app.device.features]})');
  else if(extended)setup.features=await p.ev('({...orbitRequest,enabled:[...app.device.features]})');
  return setup;
}
function verifyState(state){
  const base=state.slice(0,6),value=state.slice(6);
  assert.deepEqual(value,JSON.parse(JSON.stringify(drive(base[0],base[2]))));
  physical(base,value);
  return base;
}
function validateFeatures(id,f){
  if(!extended)return;
  if(scheduled)assert.equal(f.interval,id==='world'?64:null);
  else{
    assert.equal(f.hasTimer,true);
    assert.equal(f.requested.includes('timestamp-query'),id==='world');
  }
  assert.equal(f.enabled.includes('timestamp-query'),variant!=='balanced'&&id==='world');
  assert.ok(f.enabled.includes('rg11b10ufloat-renderable'));
}
function gate(data,w,info){
  for(const id of ['world','babylon'])validateFeatures(id,data[id].features);
  const copy=structuredClone(data);
  assert.deepEqual(data.cpuCheck,cpuCheck);
  for(const [i,f] of data.world.frames.entries()){
    const peer=data.babylon.frames[i];
    assert.deepEqual(f.state,peer.state);
    copy.world.frames[i].state=copy.babylon.frames[i].state=verifyState(f.state);
  }
  const summary=compare(copy,w,info,sequence);
  return {data,summary:{...summary,full:digest(JSON.stringify(data.world.frames)),cpuCheck}};
}
async function verify(w,file,build){
  assert.ok(!existsSync(file));
  const data={width:w,utc:new Date().toISOString(),info:build.info,keys:sequence,version:'8.30.0',compileMs,cpuCheck};
  await session(w,build.pages,async open=>{
    for(const id of ['world','babylon'])await open(id,async(p,start)=>{
      const setup=await bind(id,p,w,start),bytes=await p.ev('orbitBytes()'),samples=await p.ev('orbitSamples');
      const frames=[];
      for(const k of sequence)frames.push(await capture(p,w,k));
      data[id]={...setup,bytes,samples,frames,errors:await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]')};
    });
  },modules);
  console.log(gate(data,w,build.info).summary);
  writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
}
async function cost(w,file,quality){
  const {pages:model,info}=pages(w,false);
  const header={w,info,probe:digest(timed.toString()),quality:quality.summary.full,keys};
  const data=mode==='audit'?JSON.parse(readFileSync(file)):{header,utc:new Date().toISOString(),compileMs,runs:[]};
  if(mode==='measure'){
    assert.ok(!existsSync(file));
    for(const offset of [0,4])await session(w,model,async open=>{
      for(let i=offset;i<offset+4;i++){
        const id=schedule[i];
        await open(id,async(p,start)=>{
          const setup=await bind(id,p,w,start);
          const count=()=>p.ev('globalThis.wl?.renderer.gpuTimes.length??0');
          if(extended)setup.before=await count();
          const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+((i+(i>>2))%2)+')',120000);
          if(extended)setup.after=await count();
          data.runs.push({id,...setup,samples});
        });
      }
    },modules);
  }
  const copy=structuredClone(data);
  for(const run of copy.runs){
    validateFeatures(run.id,run.features);
    if(extended){
      assert.ok(run.after>=run.before);
      if(scheduled&&run.id==='world')assert.ok(run.after-run.before<=2);
      if(!run.features.enabled.includes('timestamp-query'))assert.equal(run.after,run.before);
    }
  }
  for(const run of copy.runs)for(const {rows} of run.samples)for(const row of rows)row[2]=verifyState(row[2]);
  const result=analyze(copy,quality,header);
  if(mode==='measure')writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
}
if(mode==='cpu')console.log(cpuCheck);
else{
  if(mode==='verify')mkdirSync(dir,{recursive:true});
  for(const w of sizes.length?sizes.map(Number):[1920,3840]){
    assert.ok([320,1920,3840].includes(w));
    const file=join(dir,'quality-'+w+'.json'),build=pages(w,true);
    if(mode==='verify')await verify(w,file,build);
    else await cost(w,join(dir,(repeated?'repeat-':'times-')+w+'.json'),gate(JSON.parse(readFileSync(file)),w,build.info));
  }
}

// Replay the actual work with the general loop and automatic plan. Only
// frame digests and numerical bounds are saved. No video or frame sequence.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile,implicitSolarStore} from '../src/compile.mjs';
import {generalSolarPath,solarLowering} from '../src/ray-focus.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {frame} from './grazing-replay.mjs';
import {press} from './resident-rays.mjs';

const current=process.argv[4]==='analytic';
const work='examples/focusing/main.wl';
const text=readFileSync(join(ROOT,work),'utf8'),pages={},builds={};
for(const key of ['general','paired']){
  const c=compile(join(ROOT,work),{portable:true,verify:validate,[implicitSolarStore]:true,[generalSolarPath]:key==='general',
    [solarLowering]:current?(key==='general'?{analytic:true}:undefined):{}});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.proof.ok,true);
  assert.equal(c.report.rayPlan.features.pairedProbes,key==='paired');
  assert.equal(!!c.report.rayPlan.features.solarDifferentials,current);
  const page=pages[key]=webPage(c);
  builds[key]={wasm:digest(c.wasm),page:digest(page)};
}
const actions=[[0],[7],[13],[17],[1,'Space'],[5],[1,'KeyC'],[1,'KeyC'],[1,'KeyW'],[1,'KeyW'],[1,'Space'],[9]];
function bounds(){
  const a=new Float16Array(capture.hdr.buffer,capture.hdr.byteOffset,capture.hdr.length/2);
  let black=0,max=0;
  for(let i=0;i<a.length;i+=4){
    const sum=a[i]+a[i+1]+a[i+2];
    if(!Number.isFinite(sum))throw Error('nonfinite radiance');
    if(sum===0)black++;
    max=Math.max(max,a[i],a[i+1],a[i+2]);
  }
  return {black,max};
}
const record={work,source:digest(text),builds,width:1920,frames:[]};
const {width,frames}=record;
if(process.argv[2]==='run'){
  await openPages(width,pages,open=>open('general',a=>open('paired',async b=>{
    for(const [n,key] of actions){
      const row={n,key};
      const frozen=frames.length===5;
      for(const [id,p] of [['general',a],['paired',b]]){
        if(key)await press(p,key);
        // Paused frames can be culled without issuing a draw.
        if(frozen)await p.ev('wl.step('+n+')');
        row[id]=await p.ev('('+frame+')('+(key||frozen?0:n)+','+width+')',90000);
      }
      row.extent=await b.ev('('+bounds+')()');
      frames.push(row);
    }
  })));
}else{
  const old=JSON.parse(readFileSync(process.argv[3]??join(ROOT,'evidence/caustics/nacre.json')));
  frames.push(...old.frames);assert.deepEqual(record,old);
}
assert.equal(frames.length,actions.length);
let tick=0;
for(const [i,r] of frames.entries()){
  const [n,key]=actions[i];
  assert.equal(r.key,key);assert.equal(r.n,n);
  tick+=n;
  assert.equal(r.paired.ticks,tick);
  assert.equal(r.paired.faces,16);
  assert.ok(!r.paired.adapter.fallback);
  assert.deepEqual(r.general,r.paired);
  assert.ok(r.extent.black===0&&r.extent.max>1);
}
for(const k of ['hdr','rgba']){
  const values=frames.map(r=>r.paired[k]);
  assert.equal(new Set(values.slice(0,4)).size,4);
  for(const i of [4,5,7,9])assert.equal(values[i],values[3]);
  for(const i of [6,8,10,11])assert.notEqual(values[i],values[3]);
}
if(process.argv[2]==='run')writeFileSync(process.argv[3],JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log({width,tick,frames:frames.length,peak:Math.max(...frames.map(r=>r.extent.max))});

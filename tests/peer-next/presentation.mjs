// Offline by default. --capture FILE runs only WorldLang, no third-party engine.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync,gzipSync} from 'node:zlib';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {session} from '../orbit-peer/host.mjs';
import {keys,ready,capture} from '../orbit-peer/build.mjs';
import {observe,resources} from '../orbit-peer/observe.mjs';
import {timed} from '../orbit-peer/timings.mjs';

const eq=assert.deepStrictEqual,w=3840;
const [mode='--audit',output]=process.argv.slice(2);
assert.ok(mode==='--audit'||(mode==='--capture'&&output&&!existsSync(output)));
const path=output??new URL('presentation.json.gz',import.meta.url);
const records=readFileSync(new URL('frames.json.gz',import.meta.url));
eq(digest(records),'9d54d209a59942aed8461203b376c7761aa308d6e988c415de66c81c8e53a8b8');
if(!output)eq(digest(readFileSync(path)),'e2710fd9934c4abea776d618d3bc108a479ab15b233dd6641bea4258fa0fdf9e');
const peer=JSON.parse(gunzipSync(records));
const base=JSON.parse(peer['babylon/quality-3840.json']),timing=JSON.parse(peer['babylon/times-3840.json']);
const c=compile(join(ROOT,'examples/equation-orbit/main.wl'),{portable:true,verify:validate});
eq(c.diags.json(),[]);assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
const original=webPage(c,undefined,{deferSky:true,sampleSky:true});
const marker="alphaMode:meta.transparent||solidCanvas?'premultiplied':'opaque'";
eq(original.split(marker).length,2);
// One-variable diagnostic for the checked output only. No change to production eligibility.
const pages={opaque:original,premultiplied:original.replace(marker,"alphaMode:'premultiplied'")};
const trace='<script>('+resources+')();('+observe+')();</script>';
const each=f=>Object.fromEntries(Object.keys(pages).map(k=>[k,f(pages[k])]));
const checked=each(p=>p.replace('<head>','<head>'+trace));
eq(digest(original),timing.header.info.world);eq(digest(checked.opaque),base.info.world);
const header={width:w,quality:each(p=>digest(p.replace('<head>','<head>'+trace))),timing:each(digest),
  wasm:digest(c.wasm),keys:Array(7).fill(keys).flat(),timer:digest(timed.toString())};
eq(header.wasm,base.info.wasm);eq(header.keys,base.keys);
const schedule=Array.from({length:8},(_,r)=>r%2?['premultiplied','opaque','opaque','premultiplied']:
  ['opaque','premultiplied','premultiplied','opaque']);
const data=mode==='--audit'?JSON.parse(gunzipSync(readFileSync(path))):
  {header,utc:new Date().toISOString(),quality:[],runs:[]};
eq(data.header,header);
async function start(p,t){
  const setup=await ready('world',p,w,t);
  const extra=await p.ev(`(()=>{const old=app.state;
    app.state=()=>[...old(),...['drive','slope','residual','status','steps'].map(k=>wl.state('main.'+k))];
    const cfg=document.querySelector('canvas').getContext('webgpu').getConfiguration();
    return {mode:cfg.alphaMode,usage:cfg.usage,interval:wl.renderer.gpuSampleInterval,
      enabled:[...app.device.features].sort()};})()`);
  return {...setup,...extra};
}
function setupCheck(item,id,usage){
  eq(item.mode,id);eq(item.usage,usage);eq(item.device,base.world.device);assert.ok(item.boot>0);
  eq(item.interval,base.world.features.interval);eq(item.enabled,base.world.features.enabled.toSorted());
}
if(mode==='--capture')await session(w,checked,async open=>{
  for(const id of Object.keys(pages))await open(id,async(p,t)=>{
    const setup=await start(p,t),bytes=await p.ev('orbitBytes()'),samples=await p.ev('orbitSamples');
    const frames=[],nonOpaque=[];
    for(const [i,key] of header.keys.entries()){
      const frame=await capture(p,w,key);eq(frame,base.world.frames[i]);frames.push(frame);
      nonOpaque.push(await p.ev('(()=>{const a=orbitPixels.rgba;let n=0;for(let i=3;i<a.length;i+=4)n+=+(a[i]!==255);return n})()'));
    }
    eq(await p.ev('wl.renderer.errors'),[]);
    data.quality.push({...setup,bytes,samples,nonOpaque,frames});console.log('quality',id,frames.length);
  });
},process.env.WL_PEER_MODULES);
eq(data.quality.length,2);
for(const [i,q] of data.quality.entries()){
  setupCheck(q,Object.keys(pages)[i],17);
  eq(q.frames,base.world.frames);eq(q.nonOpaque,Array(112).fill(0));eq(q.samples,4);
  eq(q.bytes,base.world.bytes);
}
const reversed=i=>(i+Math.floor(i/4))%2;
if(mode==='--capture'){
  for(const order of schedule)await session(w,pages,async open=>{
    for(const id of order)await open(id,async(p,t)=>{
      const setup=await start(p,t);
      const count=()=>p.ev('wl.renderer.gpuTimes.length');
      const before=await count();
      const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+reversed(data.runs.length)+')',120000);
      data.runs.push({...setup,before,after:await count(),samples});
    });
    console.log('timed',order.join('/'),data.runs.length,new Date().toISOString());
  },process.env.WL_PEER_MODULES);
  data.end=new Date().toISOString();
}
eq(data.runs.map(r=>r.mode),schedule.flat());
for(const [i,r] of data.runs.entries()){
  setupCheck(r,schedule.flat()[i],16);assert.ok(r.after>=r.before&&r.after-r.before<=2);
  eq(r.samples.map(b=>b.n),reversed(i)?[8,1]:[1,8]);
  let tick=16;
  for(const b of r.samples){
    eq(b.rows.length,b.n===8?8:32);
    for(const [cpu,total,state] of b.rows){
      assert.ok(cpu>=0&&cpu<=total&&total>0&&Number.isFinite(total));
      tick+=b.n;eq(state,base.world.frames[tick-1].state);
    }
  }
  eq(tick,112);
}
if(mode==='--capture')writeFileSync(path,gzipSync(JSON.stringify(data)),{flag:'wx'});
assert.ok(Date.parse(data.end)>Date.parse(data.utc));
console.log(data.utc,data.end);
function stats(samples){
  const t=samples.toSorted((a,b)=>a-b),n=t.length;
  return {n,p50:(t[(n-1)>>1]+t[n>>1])/2,p95:t[Math.ceil(n*.95)-1],p99:t[Math.ceil(n*.99)-1]};
}
const sum=a=>a.reduce((s,v)=>s+v,0);
function result(list){
  const rows=n=>list.flatMap(r=>r.samples.find(b=>b.n===n).rows);
  const single=rows(1),batch=rows(8),n=8*batch.length;
  const cpu=sum(batch.map(r=>r[0]))/n,total=sum(batch.map(r=>r[1]))/n;
  return {frames:n,fps:1000/total,cpu,wait:total-cpu,total,single:stats(single.map(r=>r[1])),
    boot:stats(list.map(r=>r.boot)),queries:sum(list.map(r=>r.after-r.before)),
    over8ms:single.filter(r=>r[1]>8).length,
    over8msAtBlockStart:single.filter((r,i)=>i%32===0&&r[1]>8).length};
}
console.log('bytes',data.quality.map(q=>q.bytes.liveBytes));
const summarize=runs=>Object.fromEntries(Object.keys(pages).map(id=>[id,result(runs.filter(r=>r.mode===id))]));
const rows=schedule.map((_,i)=>{
  const {opaque:a,premultiplied:b}=summarize(data.runs.slice(i*4,i*4+4));
  return {a:a.fps,b:b.fps,ratio:b.fps/a.fps,total:b.total-a.total,single:b.single.p50-a.single.p50};
});
const totals=summarize(data.runs);
console.log(JSON.stringify({totals,rows,wins:rows.filter(r=>r.ratio>1).length,
  p50Wins:rows.filter(r=>r.single<0).length,
  throughputRatio:totals.premultiplied.fps/totals.opaque.fps,
  p50Ratio:totals.premultiplied.single.p50/totals.opaque.single.p50},null,2));

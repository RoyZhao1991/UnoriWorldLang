// Before this change reflected patches failed compilation. Compare the
// author-written indexed equivalent with the exact same fold coordinates.
// This comparison measures the cost of formula geometry, not an engine race.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {source,reference,build} from './patch-rays.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {stats} from './beam-cost.mjs';
import {frame,diff,stats as errors} from './grazing-replay.mjs';
import {press} from './resident-rays.mjs';

const [action,dir=join(ROOT,'evidence/patchrays')]=process.argv.slice(2);
const mesh=reference(source).replace('1.8-1.2*f32(j)','1.8-3.6*(f32(j)/3.0)').replaceAll('x-1.2','1.8-3.6*w');
const sources={patch:source,mesh},keys=['KeyV','KeyC','KeyV','KeyC'];
const schedule=['mesh','patch','patch','mesh','patch','mesh','mesh','patch'];
const pages={},info={},compileMs={};
for(const key of ['mesh','patch']){
  const t=performance.now(),c=build(sources[key]);
  compileMs[key]=performance.now()-t;
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const page=pages[key]=webPage(c);
  info[key]={source:digest(sources[key]),wasm:digest(c.wasm),page:digest(page),
    bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)};
}
async function run(w,keys,n){
  const r=wl.renderer,q=r.device.queue,s=wl.world.cinema.stats;
  const canvas=document.querySelector('canvas');
  const rows=[],states=[];
  const ids=keys.map(code=>wl.prog.meta.keys[code]);
  await q.onSubmittedWorkDone();
  const start=s.frames;
  for(let i=-8;i<32;i+=n){
    const t=performance.now();
    for(let k=i;k<i+n;k++){
      const id=ids[k&3];
      wl.push('key',id,1);wl.push('key',id,0);
      if(wl.step(1)||!wl.frame(0)||s.rayTriangles!==14)throw Error('unexpected frame');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0){
      rows.push([sent-t,performance.now()-t]);states.push(wl.hash());
    }
  }
  const m=wl.world.metrics();
  if(wl.lost||wl.trap||r.errors.length||s.frames-start!==40||wl.renderScale!==1||
      canvas.width!==w||canvas.height!==w*9/16)throw Error('unexpected size or device');
  return {rows,n,states,adapter:m.adapter,browser:navigator.userAgent,first:wl.firstFrameMs,wasm:m.wasmBytes,
    host:m.geometryHostBytes,gpu:m.gpuKnownBytes,patches:r.patches??null,ticks:m.ticks};
}
async function measure(w){
  const runs=[],shots=[],utc=new Date().toISOString();
  for(let r=0;r<2;r++){
    await openPages(w,pages,async open=>{
      for(let i=0;i<4;i++){
        const id=schedule[r*4+i];
        runs.push(await open(id,async p=>{
          const samples=[];
          for(const n of (r+i)%2?[1,8]:[8,1])
            samples.push(await p.ev('('+run+')('+w+','+JSON.stringify(keys)+','+n+')',90000));
          return {id,samples};
        }));
      }
    });
  }
  await openPages(w,pages,open=>open('mesh',a=>open('patch',async b=>{
    for(const key of [null,...keys]){
      const shot={key};
      for(const [id,p] of [['mesh',a],['patch',b]]){
        if(key)await press(p,key);
        shot[id]=await p.ev('('+frame+')(0,'+w+')',90000);
      }
      shot.deltas={};
      for(const k of ['hdr','rgba'])if(shot.patch[k]!==shot.mesh[k])
        shot.deltas[k]=errors(await diff([a,b],k),k,w);
      shots.push(shot);
    }
  })));
  return {w,info,compileMs,utc,shots,runs};
}
function check(data,w){
  assert.equal(data.w,w);
  assert.deepEqual(data.info,info);
  assert.deepEqual(data.runs.map(x=>x.id),schedule);
  const result={w,compileMs:data.compileMs},control={},base=data.runs[0].samples[0];
  assert.ok(!base.adapter.fallback&&base.wasm>0&&base.gpu>0);
  for(const [i,{id,samples}] of data.runs.entries()){
    assert.deepEqual(samples.map(x=>x.n),(i+(i>>2))%2?[1,8]:[8,1]);
    assert.equal(samples[0].first,samples[1].first);
    for(const [j,s] of samples.entries()){
      assert.equal(s.ticks,(1+j)*40);
      assert.equal(s.rows.length,32/s.n);
      assert.equal(s.rows.length,s.states.length);
      assert.deepEqual(s.adapter,base.adapter);assert.equal(s.browser,base.browser);
      assert.ok(s.rows.every(([a,b])=>a>=0&&b>=a&&b>0));
      assert.equal(s.wasm,base.wasm);
      const states=s.states;
      const group=j+'-'+s.n;
      control[group]??=states;
      assert.deepEqual(states,control[group]);
      if(id==='patch'){
        assert.equal(s.gpu,base.gpu+1284);
        assert.equal(s.patches.rayReadbacks,1);assert.equal(s.patches.generated,2);
        assert.equal(s.host,9686);
      }else{
        assert.equal(s.patches,null);assert.equal(s.gpu,base.gpu);
      }
    }
  }
  for(const j of [0,1])assert.deepEqual(control[j+'-1'].filter((x,i)=>i%8===7),control[j+'-8']);
  assert.deepEqual(data.shots.map(x=>x.key),[null,...keys]);
  for(const [i,x] of data.shots.entries()){
    assert.equal(x.patch.ticks,i);
    for(const k of ['ticks','state','adapter','faces'])assert.deepEqual(x.mesh[k],x.patch[k]);
    assert.equal(x.patch.faces,14);assert.deepEqual(x.patch.adapter,base.adapter);
    for(const k of ['hdr','rgba']){
      assert.equal(x.patch[k]===x.mesh[k],!x.deltas[k]);
      if(x.deltas[k])assert.ok(x.deltas[k].ulps<=1&&x.deltas[k].changed<w);
    }
  }
  for(const id of ['mesh','patch']){
    const groups=data.runs.filter(r=>r.id===id).flatMap(r=>r.samples);
    const one=groups.filter(s=>s.n===1),many=groups.filter(s=>s.n===8);
    const fps=groups=>32000*groups.length/groups.flatMap(x=>x.rows).reduce((n,r)=>n+r[1],0);
    result[id]={latency:stats(one.flatMap(s=>s.rows.map(x=>x[1]))),cpu:stats(one.flatMap(s=>s.rows.map(x=>x[0]))),
      fps:fps(many),rounds:[fps(many.slice(0,2)),fps(many.slice(2))],first:one.map(s=>s.first),
      gpu:one[0].gpu,host:one[0].host,wasm:one[0].wasm};
  }
  return {...result,deltas:data.shots.map(x=>x.deltas)};
}
for(const w of [1920,3840]){
  if(action==='run')mkdirSync(dir,{recursive:true});
  const path=join(dir,'fold-'+w+'.json');
  const data=action==='run'?await measure(w):JSON.parse(readFileSync(path));
  const result=check(data,w);
  if(action==='run')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
}

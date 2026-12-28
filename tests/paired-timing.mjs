// Same four-state replay with the two orders reversed in a fresh browser.
// Readbacks and channel differences are kept outside the timing region.
import assert from 'node:assert/strict';
import {openPages} from './scatter-beam.mjs';
import {stats} from './beam-cost.mjs';
import {frame,diff,stats as errors} from './grazing-replay.mjs';
import {press} from './resident-rays.mjs';

async function run(w,keys,n,faces){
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
      if(id!==undefined){wl.push('key',id,1);wl.push('key',id,0);}
      if(wl.step(1)||!wl.frame(0)||s.rayTriangles!==faces)throw Error('unexpected frame');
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

export function pairedTiming({names:[before,after],pages,info,compileMs,keys,faces,resources,compare}){
  assert.ok(keys.length===4||keys.length===0);
  const steps=keys.length?[null,...keys]:[0,1,1,1,1];
  const schedule=[before,after,after,before,after,before,before,after];
  async function measure(w){
    const runs=[],shots=[],utc=new Date().toISOString();
    for(let r=0;r<2;r++){
      await openPages(w,pages,async open=>{
        for(let i=0;i<4;i++){
          const id=schedule[r*4+i];
          runs.push(await open(id,async p=>{
            const samples=[];
            for(const n of (r+i)%2?[1,8]:[8,1])
              samples.push(await p.ev('('+run+')('+w+','+JSON.stringify(keys)+','+n+','+faces+')',90000));
            return {id,samples};
          }));
        }
      });
    }
    await openPages(w,pages,open=>open(before,a=>open(after,async b=>{
      for(const key of steps){
        const shot={key};
        for(const [id,p] of [[before,a],[after,b]]){
          if(keys.length&&key)await press(p,key);
          shot[id]=await p.ev('('+frame+')('+(keys.length?0:key)+','+w+')',90000);
        }
        shot.deltas={};
        for(const k of ['hdr','rgba'])if(shot[after][k]!==shot[before][k])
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
    const observations=new Set();
    for(const [i,{id,samples}] of data.runs.entries()){
      assert.deepEqual(samples.map(x=>x.n),(i+(i>>2))%2?[1,8]:[8,1]);
      assert.equal(samples[0].first,samples[1].first);
      for(const [j,s] of samples.entries()){
        const observation=JSON.stringify(s.rows);
        assert.ok(!observations.has(observation),'duplicate timing samples');
        observations.add(observation);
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
        resources(id,s,base);
      }
    }
    for(const j of [0,1])assert.deepEqual(control[j+'-1'].filter((x,i)=>i%8===7),control[j+'-8']);
    assert.deepEqual(data.shots.map(x=>x.key),steps);
    for(const [i,x] of data.shots.entries()){
      assert.equal(x[after].ticks,i);
      for(const id of [before,after]){
        const run=data.runs.find(s=>s.id===id).samples[0];
        assert.equal(x[id].bytes,run.gpu);assert.equal(x[id].wasm,run.wasm);
        for(const k of ['hdr','rgba'])assert.match(x[id][k],/^[a-f0-9]{64}$/);
      }
      for(const k of ['ticks','state','adapter','faces'])assert.deepEqual(x[before][k],x[after][k]);
      assert.equal(x[after].faces,faces);assert.deepEqual(x[after].adapter,base.adapter);
      for(const k of ['hdr','rgba']){
        assert.equal(x[after][k]===x[before][k],!x.deltas[k]);
        if(x.deltas[k])compare(x.deltas[k],k,w);
      }
    }
    for(const id of [before,after]){
      const groups=data.runs.filter(r=>r.id===id).flatMap(r=>r.samples);
      const one=groups.filter(s=>s.n===1),many=groups.filter(s=>s.n===8);
      const fps=groups=>32000*groups.length/groups.flatMap(x=>x.rows).reduce((n,r)=>n+r[1],0);
      result[id]={latency:stats(one.flatMap(s=>s.rows.map(x=>x[1]))),cpu:stats(one.flatMap(s=>s.rows.map(x=>x[0]))),
        fps:fps(many),rounds:[fps(many.slice(0,2)),fps(many.slice(2))],first:one.map(s=>s.first),
        gpu:one[0].gpu,host:one[0].host,wasm:one[0].wasm};
    }
    return {...result,deltas:data.shots.map(x=>x.deltas)};
  }
  return {check,measure};
}

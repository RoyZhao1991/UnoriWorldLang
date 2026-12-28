// Rebuild all engine pairs, then check complete sequences across telemetry modes.
// Does not launch Chrome, estimate frame times from GPU counters, or rank WL builds.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {keys} from '../orbit-peer/build.mjs';

const rows=[],frames=new Map(),merged=new Map();
const median=xs=>xs.slice().sort((a,b)=>a-b).slice(1,3).reduce((a,b)=>a+b)/2;
for(const variant of ['cadence','repeat','balanced','extended','native']){
  const folder=join(ROOT,'evidence/equation/orbit',variant==='repeat'?'cadence':variant);
  const output=execFileSync(process.execPath,[join(ROOT,'tests/equation-orbit/run.mjs'),
    variant,'audit',folder,'1920','3840'],{encoding:'utf8'});
  const pairs=output.trim().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(pairs.map(p=>p.w),[1920,3840]);
  for(const {w,world,babylon,ratio} of pairs){
    const read=kind=>JSON.parse(readFileSync(join(folder,kind+'-'+w+'.json'),'utf8'));
    const data=read('quality'),samples=read(variant==='repeat'?'repeat':'times');
    if(variant==='cadence'||variant==='repeat'){
      if(!merged.has(w))merged.set(w,{w,header:samples.header,sets:[]});
      const group=merged.get(w);
      assert.deepEqual(samples.header,group.header);
      group.sets.push(samples);
    }
    const count=variant==='native'?16:112;
    assert.equal(data.world.frames.length,count);
    if(!frames.has(w))frames.set(w,data.world.frames);
    assert.deepEqual(data.world.frames,frames.get(w).slice(0,count));
    assert.deepEqual(samples.header.keys,keys);
    assert.equal(world.latency.n,128);assert.equal(babylon.latency.n,128);
    assert.equal(world.boot.length,4);assert.equal(babylon.boot.length,4);
    const counters=samples.runs.filter(x=>x.id==='world').map(x=>x.after-x.before);
    rows.push({variant,w,frames:count,distinct:new Set(data.world.frames.map(x=>x.hdr)).size,
      ratio,world,babylon,bootMedian:[median(world.boot),median(babylon.boot)],
      compileMs:samples.compileMs,timerReads:variant==='native'?null:counters});
  }
}
// Pool the actual durations. Averaging per-run FPS can overstate throughput.
function aggregate({w,sets}){
  assert.equal(sets.length,2);
  assert.notEqual(sets[0].utc,sets[1].utc);
  function summarize(id){
    const runs=sets.flatMap(s=>s.runs.filter(r=>r.id===id));
    const samples=n=>runs.flatMap(r=>r.samples.find(b=>b.n===n).rows);
    const waits=samples(1),batch=samples(8);
    assert.equal(waits.length,256);assert.equal(batch.length,64);
    function stats(values){
      const sorted=values.slice().sort((a,b)=>a-b),k=values.length/2;
      const percentile=f=>sorted[Math.ceil(f*values.length)-1];
      return [(sorted[k-1]+sorted[k])/2,percentile(.95),percentile(.99)];
    }
    return {fps:batch.length*8*1000/batch.reduce((s,r)=>s+r[1],0),
      latency:stats(waits.map(r=>r[1])),submit:stats(waits.map(r=>r[0])),
      readyMedian:stats(runs.map(r=>r.boot))[0]};
  }
  const world=summarize('world'),babylon=summarize('babylon');
  return {w,world,babylon,ratio:world.fps/babylon.fps};
}
console.log(JSON.stringify({current:[...merged.values()].map(aggregate),rows},null,2));

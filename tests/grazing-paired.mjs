// Interleave the two queues, with only one timed submission active.
// Both pages remain resident. Report this separately from single-page runs.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {ROOT} from './util.mjs';
import {file} from './architecture-replay.mjs';
import {toolchain} from './architecture-build.mjs';
import {runBatch,replay,stats} from './beam-cost.mjs';
import {openPages} from './scatter-beam.mjs';

const archive=await toolchain(),live=await toolchain(ROOT,{historical:false});
const ids=['previous','current'],nameOf=(name,h)=>join(ROOT,'evidence/grazing',name+'-'+h+'-paired.json');
const sequence=Array.from({length:18},(_,i)=>({n:i<9?1:8,order:([0,3,5,6].includes(i%9%8)===(i<9))?ids:ids.toReversed()}));
async function measure(name,h,info,pages){
  const w=h*16/9,rows=[];
  const cfg=JSON.stringify({name,width:w,height:h,warmup:0,frames:8});
  await openPages(w,pages,async open=>open('previous',a=>open('current',async b=>{
    const active={previous:a,current:b};
    for(const [i,{n,order}] of sequence.entries()){
      for(const key of order){
        const p=active[key],g=await p.ev('('+runBatch+')('+cfg+','+n+')',90000);
        const state=await p.ev('[wl.hash(),wl.world.metrics().ticks]');
        const shot=i===2||i===5||i===17?await p.ev('('+replay+')(0,'+w+','+h+')',90000):null;
        rows.push({i,key,g,state,shot});
      }
    }
  })));
  return {name,h,info,rows};
}
function verify(data,name,h,info){
  assert.deepEqual([data.name,data.h,data.info],[name,h,info]);
  const ref=JSON.parse(readFileSync(join(ROOT,'evidence/grazing',name+'-'+h+'-1.json')));
  assert.deepEqual(ref.info,info);
  const old=ref.runs[0].groups[0];
  assert.equal(data.rows.length,36);
  const times={previous:{one:[],multi:[]},current:{one:[],multi:[]}};
  for(const [i,{order,n}] of sequence.entries()){
    const [a,b]=data.rows.slice(i*2,i*2+2);
    assert.deepEqual([a.key,b.key],order);assert.deepEqual(a.state,b.state);
    assert.equal(a.state[1],8*(i+1));
    for(const row of [a,b]){
      assert.equal(row.i,i);
      const g=row.g;
      assert.deepEqual([g.adapter,g.browser,g.bytes,g.triangles],[old.adapter,old.browser,old.bytes,old.triangles]);
      assert.equal(g.n,n);assert.equal(g.rows.length*n,8);assert.equal(g.frames,8);
      if(i===2||i===5)assert.deepEqual(row.shot,ref.runs.find(v=>v.key===row.key).shots[i===2?0:1]);
      if(i===17)assert.match(row.shot.hdr,/^[a-f0-9]{64}$/);
      for(const [submit,total] of g.rows){
        assert.ok(total>=submit&&submit>=0&&total>0);
        if(i%9)times[row.key][n===1?'one':'multi'].push(total);
      }
    }
  }
  const result={name,h};
  for(const k of ids){
    const {one,multi}=times[k];
    assert.equal(one.length,64);assert.equal(multi.length,8);
    result[k]={latency:stats(one),fps:64000/multi.reduce((s,t)=>s+t,0)};
  }
  return {...result,ratio:result.current.fps/result.previous.fps};
}
const results=[];
for(const name of ['breakwater','veil']){
  const previous=archive.build(file(name)),current=live.build(file(name));
  const info={previous:previous.info,current:current.info},pages={previous:previous.page,current:current.page};
  for(const h of [1080,2160]){
    const dest=nameOf(name,h),record=process.argv[2]==='record';
    const data=record?await measure(name,h,info,pages):JSON.parse(readFileSync(dest));
    const report=verify(data,name,h,info);
    if(record)writeFileSync(dest,JSON.stringify(data)+'\n');
    console.error(name,h,report.ratio);results.push(report);
  }
}
console.log(JSON.stringify(results,null,2));

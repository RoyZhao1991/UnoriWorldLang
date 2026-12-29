import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
function stats(values){
  const v=values.slice().sort((a,b)=>a-b);
  const n=v.length;
  assert.ok(n&&v.every(Number.isFinite));
  return {median:(v[(n-1)>>1]+v[n>>1])/2,p95:v[Math.ceil(n*.95)-1],p99:v[Math.ceil(n*.99)-1],
    mean:v.reduce((a,b)=>a+b,0)/n,max:v[n-1]};
}
const r=x=>x.toFixed(3);
function compare(pairs,label,key,fn){
  const [a,b]=[0,1].map(v=>pairs.map(p=>fn(p[v])));
  const [old,now]=[a,b].map(stats);
  const out={old,now};
  if(b.every(v=>v>0)){
    out.pairedMedian=stats(a.map((v,i)=>v/b[i])).median;
    out.p95=old.p95/now.p95;
    out.p99=old.p99/now.p99;
    out.aggregate=old.mean/now.mean;
    out.wins=b.filter((v,i)=>v<a[i]).length;
  }
  if(key==='wall')assert.ok(out.pairedMedian>0,label);
  return out;
}
function traceSummary(rows){
  const combine=a=>({n:a.length,...Object.fromEntries(Object.entries({gc:t=>t.gc.ms,wall:t=>t.wall,
    thread:t=>t.thread,jit:t=>t.trace.jit,installed:t=>t.trace.installed,deopt:t=>t.trace.bailouts.length})
    .map(([k,fn])=>[k,stats(a.map(fn))]))});
  const phases={};
  for(const {name} of rows[0].phases){
    const group=rows.map(x=>{
      const p=x.phases.find(p=>p.name===name);
      const q=x.trace.phases.find(p=>p.phase===name);
      return {wall:p.wall,thread:p.thread,gc:p.gc.ms,jit:q.jit,installed:q.installed,deopts:q.deopts};
    });
    phases[name]=Object.fromEntries(Object.keys(group[0]).map(k=>[k,stats(group.map(p=>p[k]))]));
  }
  const tail=rows.slice().sort((a,b)=>b.wall-a.wall).slice(0,Math.ceil(rows.length*.1));
  return {all:combine(rows),slowestDecile:combine(tail),phases};
}
function pairGroup(pairs,label,tag,trace){
  const measures={wall:t=>t.wall,thread:t=>t.thread,process:t=>t.cpu,lower:t=>t.metrics.lower,
    optimize:t=>t.metrics.optimize,check:t=>t.metrics.check,wait:t=>t.wall-t.thread,
    gcBefore:t=>t.gcBefore,peakRssMiB:t=>t.rss/1024};
  if(trace)measures.overlap=t=>t.gc.ms;
  const sample=Object.fromEntries(Object.entries(measures).map(([key,fn])=>[key,compare(pairs,label,key,fn)]));
  const byVersion=[0,1].map(v=>pairs.map(p=>p[v]));
  const out={tag,pairs:pairs.length,sample};
  if(trace&&tag==='afterFirst')out.trace=byVersion.map(traceSummary);
  if(tag==='afterFirst'){
    out.slowest=byVersion.map(rows=>rows.slice().sort((a,b)=>b.wall-a.wall).slice(0,4).map(x=>{
      const {label,version,metrics:m,trace,phases,end,start,...stats}=x;
      return {...stats,metrics:m,gap:x.wall-x.thread,
        ...trace?{jit:trace.jit,deopts:trace.bailouts.length}:{}};
    }));
    const {wall,thread}=sample;
    console.error(label,pairs.length,'wall',r(wall.old.median),r(wall.now.median),'ratio',r(wall.pairedMedian),
      'tails',r(wall.p95),r(wall.p99),'thread',r(thread.pairedMedian),r(thread.p99),'wins',wall.wins);
  }
  return out;
}
function summarize(raw){
  const {labels,trace,dual,force,rounds,complete,workers,low,verify}=raw;
  assert.equal(verify,false);
  assert.equal(workers.length,complete*(dual?1:2));
  const grouped=labels.map(([label])=>{
    const pairs=new Map;
    for(const w of workers)for(const row of w.records){
      if(row.label!==label)continue;
      const {i,version}=row;
      const key=w.round+'-'+i;
      const p=pairs.get(key)??[null,null];
      assert.equal(p[version],null);
      p[version]={...row,round:w.round,flip:w.flip,reverse:w.reverse,isFirst:w.records[0].label===label};
      pairs.set(key,p);
    }
    const items=[...pairs.values()];
    assert.equal(items.length,complete*(rounds+1));
    for(const [a,b] of items){assert.equal(a.i,b.i);assert.equal(a.isFirst,b.isFirst);}
    const segments={
      initial:r=>r.i===-1&&r.isFirst, firstAfterSwitch:r=>r.i===-1&&!r.isFirst,
      firstFour:r=>r.i>=0&&r.i<4,middle:r=>r.i>=4&&r.i<12,late:r=>r.i>=12,
      afterFirst:r=>r.i>=0,firstProgram:r=>r.i>=0&&r.isFirst,secondProgram:r=>r.i>=0&&!r.isFirst
    };
    const groups=[];
    for(const [name,pick] of Object.entries(segments)){
      const p=items.filter(([r])=>pick(r));
      if(p.length)groups.push(pairGroup(p,label,name,trace));
    }
    return {label,groups};
  });
  return {dual,force,trace,low,rounds,complete,grouped};
}
function transitions(data){
  const groups={};
  for(const [label] of data.labels)for(const version of [0,1]){
    const all=data.workers.flatMap(w=>w.records).filter(
      r=>r.label===label&&r.version===version&&r.i>=0);
    const prepare=rows=>{
      const fields={wall:r=>r.wall,thread:r=>r.thread,cpu:r=>r.cpu,overlap:r=>r.gc.ms,
        jit:r=>r.trace.jit,bailouts:r=>r.trace.bailouts.length};
      return Object.fromEntries(Object.entries(fields).map(([key,get])=>[key,stats(rows.map(get)).mean]));
    };
    const first=all.filter(r=>r.i<4),last=all.filter(r=>r.i>=Math.max(0,data.rounds-4));
    (groups[label]??=[]).push({firstFour:prepare(first),lastFour:prepare(last),
      worst:all.reduce((a,b)=>a.wall>b.wall?a:b)});
  }
  return groups;
}
function checked(){
  const base=new URL('../../../../evidence/optimization-24h/spatial/stability/',import.meta.url);
  const compressed=readFileSync(new URL('samples.json.gz',base));
  const summary=JSON.parse(readFileSync(new URL('results.json',base)));
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',import.meta.url)));
  assert.equal(compressed.length,summary.archive.bytes);
  assert.equal(createHash('sha256').update(compressed).digest('hex'),summary.archive.sha256);
  const raw=JSON.parse(gunzipSync(compressed));
  assert.deepEqual(Object.keys(raw),summary.archive.files);
  const out={};
  for(const [name,data] of Object.entries(raw)){
    assert.equal(data.base,manifest.base);
    assert.equal(data.patch,manifest.historicalPatch);
    assert.deepEqual(data.inputs,manifest.sources);
    const count=summary.audit[name];
    assert.equal(data.workers.length,count.workers);
    assert.deepEqual(data.labels,count.labels);
    let compilations=0,blocks=0;
    for(const w of data.workers){
      for(const [label,result] of Object.entries(w.expected))assert.deepEqual(result,summary.versions[label]);
      for(const row of w.records){
        compilations++;
        if(row.i<0)blocks++;
        if(!data.trace)continue;
        const ms=w.events.reduce((a,e)=>a+Math.max(0,Math.min(e.end,row.end)-Math.max(e.begin,row.start)),0);
        assert.ok(Math.abs(ms-row.gc.ms)<1e-6);
        assert.deepEqual(row.phases.map(p=>p.name),row.trace.phases.map(p=>p.phase));
        if(data.low)assert.equal(row.trace.jit+row.trace.installed,0);
      }
    }
    assert.equal(compilations,count.compilations);
    assert.equal(blocks,count.blocks);
    console.error(name,compilations,'compilations',blocks,'first builds');
    const report=summarize(data);
    for(const {label,groups} of report.grouped){
      const expected=summary.measurements[name].stats[label];
      const whole=groups.find(g=>g.tag==='afterFirst');
      assert.deepEqual(JSON.parse(JSON.stringify(whole)),expected.repeated);
      for(const g of groups)if(g!==whole){
        const item=expected.segments[g.tag];
        assert.equal(g.pairs,item.pairs);
        for(const [field,ratios] of Object.entries(item.rates)){
          const values=g.sample[field];
          for(const [i,key] of ['pairedMedian','p95','p99','aggregate'].entries())
            assert.ok(Math.abs(values[key]-ratios[i])<=0.00000501);
          assert.equal(values.wins,ratios[4]);
        }
      }
    }
    if(data.trace)report.transitions=transitions(data);
    out[name]=report;
  }
  return out;
}
const input=process.argv.slice(2);
if(!input.length)throw Error('pass --archive or paths to raw runs');
const out=input.includes('--archive')?checked():{};
if(!input.includes('--archive'))for(const file of input){
  const name=file.split('/').at(-1).replace(/\.json$/,'');
  console.error(name);
  const data=JSON.parse(readFileSync(file));
  if(!data.complete)continue;
  const report=summarize(data);
  if(data.trace)report.transitions=transitions(data);
  out[name]=report;
}
console.log(JSON.stringify(out));

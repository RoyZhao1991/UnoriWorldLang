// Each process executes either a cross-over pair or one selected compiler.
// No phase callbacks or V8 trace options in the primary comparison.
import assert from 'node:assert/strict';
import {readFileSync,writeSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {PerformanceObserver} from 'node:perf_hooks';
import {setImmediate} from 'node:timers/promises';
const cfg=JSON.parse(readFileSync(0,'utf8'));
const {roots,datasets,round,reverse,flip,rounds,force,trace,verify}=cfg;
const hash=x=>createHash('sha256').update(x).digest('hex');
const cpu=x=>(x.user+x.system)/1000;
const read=()=>({process:cpu(process.cpuUsage()),thread:cpu(process.threadCpuUsage()),time:performance.now()});
const diff=(a,b)=>({wall:b.time-a.time,thread:b.thread-a.thread,cpu:b.process-a.process});
const event=(name,...extra)=>{if(trace)writeSync(1,['WL',name,...extra].join(' ')+'\n');};
const startup=read();
const ns=[];
const observers=[];
const collect=batch=>{
  for(const e of batch)ns.push({begin:e.startTime,end:e.startTime+e.duration,kind:e.detail.kind,flags:e.detail.flags});
};
if(trace){
  const obs=new PerformanceObserver(list=>collect(list.getEntries()));
  obs.observe({entryTypes:['gc']});observers.push(obs);
}
const entry=p=>pathToFileURL(resolve(p,'src/compile.mjs'));
const {mem,src}=await import(pathToFileURL(resolve('hold/tests/util.mjs')));
const modules=await Promise.all(roots.map(async root=>{
  const c=await import(entry(root));
  await import(pathToFileURL(resolve(root,'wl.mjs')));
  return c;
}));
const imported=read();
const file=mem;
const options=text=>src(text,{[file]:text});
function standard(raw){
  const sections=[raw.subarray(0,8)];
  for(let i=8;i<raw.length;){
    const start=i,id=raw[i++];
    let size=0,shift=0;
    do{size+=(raw[i]&127)*2**shift;shift+=7;}while(raw[i++]&128);
    i+=size;
    assert.ok(i<=raw.length);
    if(id)sections.push(raw.subarray(start,i));
  }
  return hash(Buffer.concat(sections));
}
const expected={};
const records=[];
const inputs=flip?datasets.slice().reverse():datasets;
function product(c,initial){
  assert.deepEqual(c.diags.json(),[]);
  const signature={wasm:standard(c.wasm),wgsl:hash(c.wgsl),ir:c.ir.stats};
  if(!initial)return signature;
  const {exports:X}=new WebAssembly.Instance(new WebAssembly.Module(c.wasm));
  X.init();
  const f32=new Float32Array(X.memory.buffer);
  const bytes=Buffer.from(X.memory.buffer).subarray(...c.meta.stateRange);
  const index=c.meta.state['main.value'].addr>>2;
  let digest='';
  for(let step=1;step<=256;step++){
    X.tick();
    assert.equal(f32[index],step/32);
    digest+=hash(bytes);
  }
  return {build:signature,stateSha:hash(digest),memory:X.memory.buffer.byteLength};
}
function run(version,dataset,i){
  const id=records.length;
  const mod=modules[version];
  const opts=options(dataset.text);
  const gcStart=performance.now();
  if(force)global.gc();
  const gcBefore=performance.now()-gcStart;
  const phases=[];
  let start,next;
  if(trace)globalThis.observeStep=name=>{
    const now=read();
    phases.push({name,...diff(next,now),start:next.time,end:now.time});
    next=now;
    event('phase',name);
  };
  event('begin',id);
  const startCpu=read();
  next=startCpu;
  start=performance.now();
  const c=mod.compile(file,opts);
  const end=performance.now();
  const endpoint=read();
  event('end',id);
  const stamp=product(c,i<0);
  if(i<0){
    expected[dataset.label]??=stamp;
    assert.deepEqual(stamp,expected[dataset.label]);
    if(dataset.reference)assert.deepEqual(stamp,dataset.reference);
  }else assert.deepEqual(stamp,expected[dataset.label].build);
  const {thread,cpu:used}=diff(startCpu,endpoint);
  const record={id,label:dataset.label,version:roots.length===1?cfg.version:version,i};
  if(!verify)Object.assign(record,{start,end,gcBefore,wall:end-start,thread,cpu:used,
    metrics:c.ms,rss:process.resourceUsage().maxRSS});
  if(trace)record.phases=phases;
  records.push(record);
}
for(const dataset of inputs)for(let i=-1;i<rounds;i++){
  const t=i<0?1:i;
  const order=roots.length===1?[0]:(t%4===0||t%4===3)!==reverse?[1,0]:[0,1];
  for(const v of order)run(v,dataset,i);
}
if(trace){
  for(let i=0;i<3;i++)await setImmediate();
  for(const obs of observers){collect(obs.takeRecords());obs.disconnect();}
  assert.ok(ns.length>0);
  function summarize(a){
    let ms=0,count=0;
    for(const e of ns){
      const overlap=Math.min(e.end,a.end)-Math.max(e.begin,a.start);
      if(overlap>0){ms+=overlap;count++;}
    }
    return {count,ms};
  }
  if(!verify)for(const row of records){
    row.gc=summarize(row);
    for(const p of row.phases)p.gc=summarize(p);
  }
  else for(const row of records){
    assert.ok(row.phases.length>=6);
    row.gcSteps=row.phases.filter(p=>summarize(p).count>0).length;
    row.phases=row.phases.map(p=>p.name);
  }
}
const out={round,flip,reverse,force,roots,records,expected};
if(!verify)out.importCost=diff(startup,imported);
if(trace)out.events=verify?ns.length:ns;
console.log('WL out '+JSON.stringify(out));

// All six orders of the three WL versions, with a fresh browser per order.
// Sequential round trips, including CPU control and GPU-to-CPU dependency.
import {history,names as original} from './pick-history.mjs';
import {orders,points,warm,count,digest,verifyHit} from './pick-engines-model.mjs';
import {launch} from './browser.mjs';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
const [mode='--audit',target]=process.argv.slice(2);
assert.ok(['--run','--audit','--run-live','--audit-live'].includes(mode));
const current=mode.endsWith('-live'),capture=mode.startsWith('--run');
const file=target??join(ROOT,'evidence/pick',current?'final.json':'paired.json');
const names=current?['initial','merge','live']:original;
const {spec:all,pages}=history(current);
const spec=Object.fromEntries(names.map(name=>[name,all[name]]));
const variants=['world','three','babylon'];
const schedule=orders.map(row=>row.map(k=>names[variants.indexOf(k)]));
const cycles=3;
const order=Array.from({length:cycles},(_,r)=>r%2?schedule.toReversed():schedule).flat();

async function openRound(visit){
  const server=createServer((req,res)=>{
    const id=new URL(req.url,'http://localhost').pathname.slice(1);
    if(!Object.hasOwn(pages,id)){res.writeHead(204);res.end();return;}
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Content-Security-Policy',"default-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' data: blob:");
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(pages[id]);
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  let browser;
  try{
    browser=await launch({width:320,height:320,developer:false});
    await visit(async(name,fn)=>{
      const page=await browser.page('http://127.0.0.1:'+server.address().port+'/'+name+'?manual=1&size=320x320');
      try{
        await page.ready(30000);
        const r=await fn(page);
        assert.deepEqual(page.errors(),[]);
        return r;
      }finally{await page.close();}
    });
  }finally{server.close();server.closeAllConnections();await browser?.close();}
}

async function measure(inputs,warm){
  const canvas=document.querySelector('canvas');
  const t0=performance.now();
  let t=t0;
  while(t===t0)t=performance.now();
  let quantum=t-t0;
  for(let i=0;i<80;i++){
    const next=performance.now();
    if(next>t){quantum=Math.min(quantum,next-t);t=next;}
  }
  const timing={isolated:crossOriginIsolated,quantum,width:canvas.width,height:canvas.height};
  const world=wl.world,stats=world.compute.stats;
  const query=async cursor=>{
    wl.io.write({cursor});
    await wl.step(1);
    return wl.io.read().hit;
  };
  const first=Array.from(await query([0,0]));
  const {dispatches,downloaded}=stats,rows=[];
  const hits=[];
  for(let i=0;i<inputs.length;i++){
    const cursor=inputs[i],t=performance.now();
    const p=query(cursor);
    const start=performance.now();
    const hit=await p;
    const end=performance.now();
    if(i>=warm)rows.push([start-t,end-t]);
    hits.push(Array.from(hit));
  }
  const m=world.metrics();
  if(wl.lost||wl.trap||wl.renderer.errors.length)throw Error('invalid page');
  return {first,timing,rows,hits,device:m.adapter,agent:navigator.userAgent,steps:m.ticks,firstFrame:wl.firstFrameMs,
    gpu:m.gpuKnownBytes,wasm:m.wasmBytes,bytes:stats.bytes,stampRead:stats.timingBytes,
    dispatches:stats.dispatches-dispatches,downloaded:stats.downloaded-downloaded,uploaded:stats.uploaded};
}
const id=digest(JSON.stringify(points)),driver=digest(measure.toString());
const report=capture?{spec,id,driver,utc:new Date().toISOString(),runs:[]}:JSON.parse(readFileSync(file));
if(capture){
  for(const [i,ids] of order.entries()){
    console.error(i,ids.join(' '));
    await openRound(async open=>{
      for(const name of ids){
        const r=await open(name,page=>page.ev('('+measure+')('+JSON.stringify(points)+','+warm+')',120000));
        verifyHit(r.first,[0,0],false);
        assert.equal(r.hits.length,points.length);
        r.hits.forEach((hit,n)=>verifyHit(hit,points[n],false));
        report.reference??=r.hits;
        assert.deepEqual(r.hits,report.reference);
        delete r.hits;
        report.runs.push({name,...r,hash:digest(JSON.stringify(report.reference))});
      }
    });
  }
}
assert.deepEqual(report.spec,spec);
assert.equal(report.id,id);
assert.equal(report.driver,driver);
assert.equal(report.reference.length,points.length);
report.reference.forEach((hit,n)=>verifyHit(hit,points[n],false));
assert.deepEqual(report.runs.map(r=>r.name),order.flat());
const base=report.runs[0],seen=new Set(),hash=digest(JSON.stringify(report.reference));
assert.ok(base.gpu>0&&base.wasm>0&&base.bytes>0&&base.device.fallback===false);
for(const r of report.runs){
  assert.equal(r.hash,hash);
  assert.deepEqual([r.timing.isolated,r.timing.width,r.timing.height],[true,320,320]);
  assert.ok(r.timing.quantum>0&&r.timing.quantum<=.01);
  verifyHit(r.first,[0,0],false);
  for(const k of ['device','agent','gpu','wasm','steps','bytes','uploaded'])assert.deepEqual(r[k],base[k]);
  assert.equal(r.dispatches,points.length*4);
  assert.equal(r.downloaded,points.length*16);
  assert.equal(r.stampRead,0);
  assert.ok(r.firstFrame>=0);
  assert.equal(r.rows.length,count);
  assert.ok(r.rows.every(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>0&&b>=a));
  const trace=JSON.stringify(r.rows);
  assert.ok(!seen.has(trace));seen.add(trace);
}
const stats=x=>{
  const v=x.toSorted((a,b)=>a-b),q=p=>v[Math.ceil(p*v.length)-1];
  return {n:v.length,p50:q(.5),p95:q(.95),p99:q(.99),max:v.at(-1)};
};
for(const name of names){
  const runs=report.runs.filter(r=>r.name===name),samples=runs.flatMap(r=>r.rows),times=samples.map(x=>x[1]);
  const rounds=runs.map(r=>stats(r.rows.map(x=>x[1])).p50);
  console.log(JSON.stringify({name,rounds,cpu:stats(samples.map(x=>x[0])),elapsed:stats(times),serial:times.length*1000/times.reduce((a,b)=>a+b,0),first:stats(runs.map(r=>r.firstFrame)),gpu:base.gpu,storage:base.bytes,wasm:base.wasm}));
}
if(capture)writeFileSync(file,JSON.stringify(report)+'\n',{flag:'wx'});

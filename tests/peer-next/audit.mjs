// Replay 1fc8020 captures offline. The full audit also rebuilds both
// quality and timing pages from the checkout, without running Chrome.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const sha=data=>createHash('sha256').update(data).digest('hex');
const record=readFileSync(new URL('frames.json.gz',import.meta.url));
assert.equal(sha(record),'9d54d209a59942aed8461203b376c7761aa308d6e988c415de66c81c8e53a8b8');
const files=JSON.parse(gunzipSync(record));
const peers=['babylon','three'],widths=[1920,3840],phases=['quality','times','repeat'];
const names=peers.flatMap(p=>widths.flatMap(w=>phases.map(t=>p+'/'+t+'-'+w+'.json')));
assert.deepEqual(Object.keys(files).sort(),names.sort());
const archived=process.argv[2]==='--recorded';
assert.ok(process.argv.length===(archived?3:2),'Use no flag to verify the build, or --recorded for data only');
const eq=assert.deepStrictEqual;
const read=(...parts)=>JSON.parse(readFileSync(join(root,'evidence',...parts)));
const run=(script,...args)=>execFileSync(process.execPath,['tests/'+script,...args],{cwd:root,encoding:'utf8'});
let audited;
if(!archived){
  const dir=mkdtempSync(join(tmpdir(),'wl-industry-'));
  try{
    for(const p of peers)mkdirSync(join(dir,p));
    for(const f of names)writeFileSync(join(dir,f),files[f]);
    audited=JSON.parse(run('industry-orbit/current.mjs',dir));
    run('sprint/performance.mjs','audit');
    run('relief-cost/current.mjs');
  }finally{rmSync(dir,{recursive:true,force:true});}
}

const sum=a=>a.reduce((x,y)=>x+y,0);
function stats(a){
  const sorted=a.toSorted((a,b)=>a-b),n=a.length;
  assert.ok(n&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,p50:(sorted[(n-1)>>1]+sorted[n>>1])/2,p95:sorted[Math.ceil(n*.95)-1],p99:sorted[Math.ceil(n*.99)-1]};
}
function measure(runs,id,quality){
  const visits=runs.filter(r=>r.id===id);
  const rows=(visits,n)=>visits.flatMap(r=>r.samples.find(b=>b.n===n).rows);
  const frame=rows(visits,1),batch=rows(visits,8);
  eq([visits.length,frame.length,batch.length],[8,256,64]);
  const rate=s=>s.length*8000/sum(s.map(r=>r[1]));
  const perFrame=f=>sum(batch.map(f))/(8*batch.length);
  return {fps:rate(batch),roundFps:[0,2,4,6].map(k=>rate(rows(visits.slice(k,k+2),8))),
    cpuMsPerFrame:perFrame(r=>r[0]),waitMsPerFrame:perFrame(r=>r[1]-r[0]),
    singleMs:stats(frame.map(r=>r[1])),bootMs:stats(visits.map(r=>r.boot)),bytes:quality[id].bytes};
}
function format(id,a){
  const {fps,singleMs:s,cpuMsPerFrame:cpu,waitMsPerFrame:wait,bootMs,bytes}=a;
  return [id,...[fps,s.p50,s.p95,s.p99,cpu,wait,bootMs.p50,bytes.liveBytes/1048576].map(v=>v.toFixed(4))].join(' ');
}
function report(title,w,p,a,b){
  const ratios=a.roundFps.map((v,i)=>v/b.roundFps[i]);
  console.log(title,w,p,format('WL',a),format(p,b));
  console.log('  WL/peer', (a.fps/b.fps).toFixed(5),'rounds',ratios.map(v=>v.toFixed(4)).join(' '),
    'wins',ratios.filter(v=>v>1).length,'extra submitted wait ms/frame',(a.waitMsPerFrame-b.waitMsPerFrame).toFixed(4),
    'extra total ms/frame',(1000/a.fps-1000/b.fps).toFixed(4));
}
console.log(archived?'Stored records only':'Verified page rebuilds and archived records');
console.log('engine fps p50 p95 p99 batchCpuMs/frame batchWaitMs/frame bootP50 liveMiB');
const sprint=read('sprint/performance.json');
for(const w of widths){
  let paired;
  for(const p of peers){
    const keys=phases.map(t=>p+'/'+t+'-'+w+'.json');
    const [q,...pairs]=keys.map(f=>JSON.parse(files[f]));
    const previous=keys.map(f=>read('industry-current',f));
    eq(q.world.frames,q[p].frames);
    eq(q.world.frames,previous[0].world.frames);
    eq(q.world.device,q[p].device);
    eq([q.world.frames.length,q.keys.length,q.world.samples,q[p].samples],[112,112,4,4]);
    eq([q.world.device.width,q.world.device.height,q.world.device.isFallbackAdapter],[w,w*9/16,false]);
    for(const f of q.world.frames){
      eq([f.hdrFormat,f.canvasFormat,f.coverage,f.state.length],['rg11b10ufloat','bgra8unorm',w*w*9/16,11]);
      assert.ok(f.state.every(Number.isFinite)&&f.peak>1);
    }
    eq(new Set(q.world.frames.map(f=>f.hdr)).size,29);
    eq(Math.max(...q.world.frames.map(f=>f.peak)),5.6875);
    if(p==='babylon')assert.ok(q.cpuCheck.states===1536&&q.cpuCheck.peak<1.672e-6);
    assert.ok(q.world.bytes.complete&&q[p].bytes.complete);
    for(const [i,info] of [q.info,...pairs.map(s=>s.header.info)].entries()){
      const old=i?previous[i].header.info:previous[i].info;
      // The workload and peer inputs match, but the older WL page does not.
      eq(Object.keys(info).filter(k=>info[k]!==old[k]),['world']);
    }
    const identity=[q.keys,q.world.frames,pairs[0].header.info.world,q.world.device];
    eq(identity,paired??=identity);
    eq(pairs[0].header,pairs[1].header);
    for(const pair of pairs){
      eq(pair.header.quality,sha(JSON.stringify(q.world.frames)));
      eq(pair.runs.map(r=>r.id),['world',p,p,'world',p,'world','world',p]);
      for(const r of pair.runs){
        eq(r.device,q.world.device);
        let tick=16;
        for(const b of r.samples)for(const [cpu,total,state] of b.rows){
          assert.ok(total>=cpu&&cpu>=0&&total>0);
          tick+=b.n;eq(state,q.world.frames[tick-1].state);
        }
        eq(tick,112);
      }
    }
    const runs=pairs.flatMap(r=>r.runs),wl=measure(runs,'world',q),other=measure(runs,p,q);
    if(audited)eq(wl.fps/other.fps,audited.find(r=>r.width===w&&r.peer===p).relativeThroughput);
    report('Orbit',w,p,wl,other);
    const relief=sprint.relief[w].pooled6;
    report('Relief (historical)',w,p,relief.world,relief[p]);
  }
}

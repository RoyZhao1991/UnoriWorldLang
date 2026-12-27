// Reconstruct the balanced schedule, actual map requests and paired
// animation ticks from one or more independent same-resolution runs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {pageGate,sha} from './engine-queue.mjs';

const periods=[64,8,10000000];
export function extract(r){
  const {capture:c,height,width,images}=r;
  pageGate(r.builds,height);
  assert.equal(sha(readFileSync(new URL('timer-capture.mjs',import.meta.url))),r.script);
  assert.equal(sha(readFileSync(new URL('compare-engines.mjs',import.meta.url))),r.builds.driver);
  assert.deepEqual([c.original,c.info.fallback,c.errors,r.errors],[64,false,[],[]]);
  assert.deepEqual([width,r.count],[height*16/9,3840*(height/540)**2]);
  assert.deepEqual([c.stats.triangles,c.stats.draws,c.stats.views[0].instances],[r.count*12,1,r.count]);
  assert.equal(images.length,9);
  const times=[.123,1.9,3.87];
  for(const [i,image] of images.entries()){
    assert.deepEqual([image.t,image.interval],[times[Math.floor(i/3)],periods[i%3]]);
    assert.match(image.rgba,/^[a-f0-9]{64}$/);
    assert.equal(image.rgba,images[i-i%3].rgba);
    assert.deepEqual(image.stats,images[i-i%3].stats);
    assert.ok(image.stats.std>50);
  }
  assert.equal(new Set(images.map(x=>x.rgba)).size,3);
  assert.equal(c.rows.length,36);assert.equal(r.plan.length,36);
  const frames=[],phases=new Set();
  let last=0;
  for(const [i,row] of c.rows.entries()){
    const {block,traced,interval,completed,events}=row;
    const b=Math.floor(i/6),j=([0,1,5,2,4,3][i%6]+b)%6;
    assert.deepEqual({block,traced,interval},{block:b,traced:j>=3,interval:periods[j%3]});
    assert.deepEqual(r.plan[i],{block,traced,interval});
    assert.equal(row.frames.length,128);
    assert.equal(completed,Math.floor(128/interval));
    assert.equal(events.length,traced?completed:0);
    for(const [k,e] of events.entries()){
      assert.ok(Number.isSafeInteger(e.frame)&&e.frame>=1&&e.frame<=128);
      if(k)assert.equal(e.frame-events[k-1].frame,interval);
      const [start,posted]=row.frames[e.frame-1];
      assert.ok(Number.isFinite(e.request)&&e.request>=start&&e.request<=posted&&e.read>=posted&&Number.isFinite(e.read));
      // Each arm advances the private renderer clock by 13 warmups and
      // 128 different inputs. The initial clock value is not observed.
      if(interval===64)phases.add((141*i+e.frame)%64);
    }
    for(const [k,[start,posted,end]] of row.frames.entries()){
      assert.ok([start,posted,end].every(Number.isFinite));
      assert.ok(start>=last&&posted>=start&&end>=posted);
      last=end;
      const event=events.find(e=>e.frame===k+1);
      frames.push({block,traced,interval,frame:k+1,submit:posted-start,wait:end-posted,
        complete:end-start,event,late:event&&event.read>end});
    }
  }
  assert.equal(phases.size,1);
  const phase=[...phases][0];
  for(const [i,row] of c.rows.entries())for(const e of row.events)
    assert.equal((141*i+e.frame)%row.interval,phase%row.interval);
  return frames;
}

function distribution(a){
  const sorted=a.slice().sort((a,b)=>a-b),n=a.length;
  assert.ok(n>0);
  return {n,median:(sorted[(n-1)>>1]+sorted[n>>1])/2,p95:sorted[Math.ceil(n*.95)-1],p99:sorted[Math.ceil(n*.99)-1]};
}
const stats=rows=>Object.fromEntries(['submit','wait','complete'].map(k=>[k,distribution(rows.map(r=>r[k]))]));

export function summarize(reports){
  assert.ok(reports.length);
  assert.equal(new Set(reports.map(r=>sha(JSON.stringify(r.capture.rows)))).size,reports.length,'duplicate trial');
  const first=reports[0];
  const rows=reports.flatMap((r,run)=>{
    for(const key of ['images','builds','width','height','script'])assert.deepEqual(r[key],first[key]);
    for(const key of ['info','userAgent'])assert.deepEqual(r.capture[key],first.capture[key]);
    return extract(r).map(f=>({...f,run}));
  });
  const result={height:first.height,runs:reports.length,frames:rows.length,arms:[]};
  for(const traced of [false,true])for(const interval of periods){
    const group=rows.filter(f=>f.traced===traced&&f.interval===interval);
    const all=stats(group);
    const arm={interval,traced,all,completed:reports.reduce((s,r)=>s+r.capture.rows
      .filter(a=>a.interval===interval&&a.traced===traced).reduce((n,a)=>n+a.completed,0),0)};
    if(interval!==10000000){
      const deltas=[];
      for(let run=0;run<reports.length;run++)for(let b=0;b<6;b++){
        const inBlock=f=>f.run===run&&f.block===b;
        const active=distribution(group.filter(inBlock).map(f=>f.complete));
        const off=distribution(rows.filter(f=>inBlock(f)&&f.traced===traced&&f.interval===10000000).map(f=>f.complete));
        // Positive means a longer wall duration with sampling enabled.
        deltas.push({run,block:b,median:active.median-off.median,p95:active.p95-off.p95,p99:active.p99-off.p99});
      }
      arm.blockDeltaVsOffMs=deltas;
    }
    if(traced&&interval!==10000000){
      const events=group.filter(f=>f.event);
      const other=group.filter(f=>!f.event);
      // Match by run, block and tick. Off-policy data are independent
      // executions of those inputs, not components of a frame budget.
      const off=events.map(f=>rows.find(g=>g.run===f.run&&g.block===f.block&&g.frame===f.frame&&g.traced&&g.interval===10000000));
      arm.read=stats(events);arm.other=stats(other);arm.offSameInput=stats(off);
      const delta=events.map((f,i)=>f.complete-off[i].complete);
      arm.matchedReadDeltaVsOffMs={...distribution(delta),slower:delta.filter(v=>v>0).length};
      arm.readAfterQueueCallback=events.filter(f=>f.late).length;
      arm.requestToReadMs=distribution(events.map(f=>f.event.read-f.event.request));
      arm.tail={};
      for(const k of ['submit','wait','complete'])for(const q of ['p95','p99']){
        const tail=group.filter(f=>f[k]>=all[k][q]);
        arm.tail[k+'_'+q]={n:tail.length,readbacks:tail.filter(f=>f.event).length};
      }
    }
    result.arms.push(arm);
  }
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(summarize(process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8')))),null,2));

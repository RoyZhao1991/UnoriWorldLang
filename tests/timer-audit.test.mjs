import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {extract,summarize} from './timer-audit.mjs';
import {sha} from './engine-queue.mjs';

function fixture(){
  const read=path=>readFileSync(new URL(path,import.meta.url));
  const archived=JSON.parse(read('../evidence/chroma/1080e.json')).rounds[0];
  const periods=[64,8,10000000];
  const plan=Array.from({length:36},(_,i)=>{
    const block=Math.floor(i/6),slot=([0,1,5,2,4,3][i%6]+block)%6;
    return {block,traced:slot>=3,interval:periods[slot%3]};
  });
  const rows=plan.map((arm,i)=>{
    const events=[];
    let completed=0;
    const frames=Array.from({length:128},(_,k)=>{
      const start=(i*141+k+1)*8,frame=k+1;
      const hit=arm.interval!==10000000&&(141*i+frame)%arm.interval===55%arm.interval;
      if(hit){
        completed++;
        if(arm.traced)events.push({frame,request:start+.5,read:start+3});
      }
      return [start,start+1,start+(hit?4:2)];
    });
    return {...arm,events,frames,completed};
  });
  const images=archived.palette.captureTimes.flatMap(t=>periods.map(interval=>({
    t,interval,stats:{std:51},rgba:sha(String(t))
  })));
  return {width:1920,height:1080,count:15360,plan,images,errors:[],
    script:sha(read('timer-capture.mjs')),
    builds:{...archived.builds,driver:sha(read('compare-engines.mjs'))},
    capture:{original:64,info:{fallback:false},rows,errors:[],stats:archived.worldGPUStatistics}};
}

test('timer audit separates untouched controls, shifted native maps, off and matched samples',()=>{
  const r=fixture(),summary=summarize([r]);
  assert.equal(summary.frames,4608);
  assert.deepEqual(summary.arms.map(a=>a.completed),[12,96,0,12,96,0]);
  const [normal,,,observed,frequent,off]=summary.arms;
  assert.equal(normal.read,undefined);
  assert.equal(observed.read.complete.median,4);
  assert.equal(observed.other.complete.median,2);
  assert.equal(observed.read.wait.median,3);
  assert.equal(observed.read.submit.median,1);
  assert.equal(observed.requestToReadMs.median,2.5);
  assert.equal(observed.matchedReadDeltaVsOffMs.slower,12);
  assert.equal(observed.matchedReadDeltaVsOffMs.median,2);
  assert.deepEqual(observed.tail.complete_p99,{n:12,readbacks:12});
  assert.equal(frequent.tail.complete_p95.readbacks,96);
  assert.equal(off.all.complete.median,2);
  assert.throws(()=>summarize([r,structuredClone(r)]),/duplicate trial/);
});

test('timer audit rejects count, phase, event, clock, image and script inconsistencies',()=>{
  const original=fixture();
  function bad(mutate){
    const r=structuredClone(original),a=r.capture.rows.find(x=>x.interval===64&&x.traced);
    mutate(r,a);
    assert.throws(()=>extract(r));
  }
  bad((r,a)=>a.completed++);
  bad((r,a)=>a.events.pop());
  bad((r,a)=>a.events[0].request=0);
  bad((r,a)=>delete a.events[0].read);
  bad((r,a)=>a.frames[1][2]=0);
  bad((r,a)=>a.events.forEach(e=>{e.frame++;e.request+=8;e.read+=8;}));
  bad(r=>r.images[1].rgba=sha('wrong'));
  bad(r=>r.script=sha('other'));
  bad(r=>r.capture.rows.reverse());
});

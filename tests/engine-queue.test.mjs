import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {root,schedule,capture,config,orders,engines,summarize,validateRows,verify,aggregate} from './engine-queue.mjs';

async function simulate(round){
  let clock=0,pending=[];
  const history=[];
  const noop={empty:true};
  const draw=t=>{pending.push(t);clock+=2;};
  const queue={
    submit(commands){
      assert.equal(commands.length,1);assert.equal(commands[0],noop);
      pending.push('empty');clock+=1;
    },
    async onSubmittedWorkDone(){
      history.push(pending);pending=[];
      clock+=3;
    }
  };
  const device={createCommandEncoder:()=>({finish:()=>noop})};
  const plan=schedule(round);
  // Serialize exactly as for a fresh browser realm. Any accidental
  // dependency on imports, wl, real timers or a physical GPU fails.
  const isolated={window:{ctxBench:{device,draw,queue}},navigator:{userAgent:'simulation'},
    performance:{now:()=>clock}};
  const result=await vm.runInNewContext('('+capture+')('+JSON.stringify(plan)+','+JSON.stringify(config)+')',isolated);
  return {data:JSON.parse(JSON.stringify(result)),history};
}

test('all six orders balance engine slots, arm slots and directed neighbours',()=>{
  assert.equal(new Set(orders.map(o=>o.join())).size,6);
  for(const e of engines)for(let s=0;s<3;s++)
    assert.equal(orders.filter(o=>o[s]===e).length,2);
  for(let i=1;i<=6;i++){
    const plans=schedule(i).map(row=>row.map(a=>a.kind+a.group));
    for(let s=0;s<6;s++)assert.equal(new Set(plans.map(p=>p[s])).size,6);
    const pairs=plans.flatMap(r=>r.slice(1).map((a,j)=>r[j]+'-'+a));
    assert.equal(new Set(pairs).size,30);
    assert.ok(plans.every(r=>new Set(r).size===6));
  }
  assert.throws(()=>schedule(7));
});

test('each width submits the same draw sequence, with exactly one wait per batch',async()=>{
  const {history,data}=await simulate(1);
  validateRows(data,1);
  const times={1:[],4:[],16:[]};
  let cursor=0;
  assert.equal(history[cursor++].length,60);
  for(const {block,kind,group,samples} of data.rows){
    if(cursor===1||history[cursor].length===0){
      for(let i=0;i<8;i++)assert.deepEqual(history[cursor++],[]);
    }
    assert.equal(history[cursor++].length,16);
    for(const sample of samples){
      const submitted=history[cursor++];
      assert.equal(submitted.length,group);
      if(kind==='draw')times[group].push(...submitted);
      else assert.ok(submitted.every(x=>x==='empty'));
      assert.equal(sample.submitMs,(kind==='draw'?2:1)*group);
      assert.equal(sample.completeMs,sample.submitMs+3);
      assert.equal(Math.floor((sample.first-1)/64),block);
    }
  }
  assert.equal(history.length,cursor);
  for(const group of [1,4,16])assert.deepEqual(times[group],Array.from({length:384},(_,i)=>(i+1)*.047));
  const s=summarize([data]);
  assert.equal(s.idleMs.n,48);
  assert.equal(s.empty4.perOperationMs.median,1.75);
  assert.equal(s.draw16.perOperationMs.median,2.1875);
  assert.equal(s.draw16.batchMs.n,24);
  assert.equal(s.draw16.waitMs.p99,3);
});

test('aggregation requires all six unique rounds or one round, fixed payloads and complete records',async()=>{
  const archived=JSON.parse(readFileSync(new URL('evidence/origin/paired-1080.json',root)));
  const reports=[];
  for(let round=1;round<=6;round++){
    const r=structuredClone(archived);
    delete r.latency;
    r.profile=false;r.frames=384;
    r.order=orders[round-1];r.browser='simulation';
    const {data}=await simulate(round);
    r.queue=Object.fromEntries(engines.map(e=>[e,data]));
    r.experiment={config,round,code:{simulation:true}};
    reports.push(r);
    verify(r);
  }
  assert.equal(aggregate(reports).threeGPU.draw16.batchMs.n,144);
  assert.equal(aggregate([reports[0]]).worldGPU.empty1.batchMs.n,384);
  assert.throws(()=>aggregate(reports.slice(0,5)));
  assert.throws(()=>aggregate(reports.map(()=>reports[0])));
  const reject=mutate=>{
    const r=structuredClone(reports[0]);mutate(r);
    assert.throws(()=>verify(r));
  };
  reject(r=>r.quality.threeGPU.frames[2].max++);
  reject(r=>r.builds.worldGPU='other');
  reject(r=>r.queue.worldGPU.rows[0].samples[1].first++);
  reject(r=>r.queue.worldGPU.rows[0].samples.pop());
  reject(r=>r.queue.worldGPU.rows[0].samples[1].submitMs=1e6);
  reject(r=>r.queue.worldGPU.rows.reverse());
});

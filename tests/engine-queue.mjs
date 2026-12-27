import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const root=new URL('../',import.meta.url);
export const sha=x=>createHash('sha256').update(x).digest('hex');
export const engines=['worldGPU','threeGPU','babylonGPU'];
export const orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[0,2,1],[1,0,2]].map(a=>a.map(i=>engines[i]));
export const config={blockSize:64,prewarm:60,armWarmup:16,idle:8};
const arms=[1,4,16].flatMap(group=>['draw','empty'].map(kind=>({kind,group})));

// Balanced six-treatment crossover. Every arm precedes every other arm
// once within a block and visits each slot once across the six blocks.
export function schedule(round){
  assert.ok(Number.isInteger(round)&&round>=1&&round<=6);
  return arms.map((_,b)=>[0,1,5,2,4,3].map(i=>arms[(i+b+round-1)%6]));
}

// This function is serialized into the unmodified benchmark page. Neither
// command-encoder methods nor the application's timing policy are patched.
export async function capture(plan,cfg){
  const {device,queue,draw}=window.ctxBench;
  const empty=()=>queue.submit([device.createCommandEncoder().finish()]);
  const rows=[],idle=[];
  for(let i=0;i<cfg.prewarm;i++)draw(i*.057);
  await queue.onSubmittedWorkDone();
  for(let block=0;block<plan.length;block++){
    // Idle callback cost, with no new submissions.
    for(let i=0;i<cfg.idle;i++){
      const t=performance.now();
      await queue.onSubmittedWorkDone();
      idle.push(performance.now()-t);
    }
    for(const {kind,group} of plan[block]){
      const step=kind==='draw'?draw:empty;
      for(let w=0;w<cfg.armWarmup;w++)step(w*.057);
      await queue.onSubmittedWorkDone();
      const samples=[];
      for(let j=0;j<cfg.blockSize;j+=group){
        const first=1+block*cfg.blockSize+j;
        const start=performance.now();
        for(let k=0;k<group;k++)step((first+k)*.047);
        const returned=performance.now();
        await queue.onSubmittedWorkDone();
        const completed=performance.now();
        samples.push({first,start,submitMs:returned-start,completeMs:completed-start});
      }
      rows.push({block,kind,group,samples});
    }
  }
  return {rows,idle,browser:navigator.userAgent};
}

function stats(a){
  const values=a.slice().sort((a,b)=>a-b),n=values.length;
  assert.ok(n&&values.every(x=>Number.isFinite(x)&&x>=0));
  return {n,median:(values[(n-1)>>1]+values[n>>1])/2,
    p95:values[Math.ceil(.95*n)-1],p99:values[Math.ceil(.99*n)-1],max:values[n-1]};
}

export function validateRows(data,round){
  const plan=schedule(round).flat();
  assert.equal(data.rows.length,plan.length);
  assert.equal(data.idle.length,config.idle*6);
  stats(data.idle);
  let prior=0;
  for(const [i,a] of data.rows.entries()){
    const block=Math.floor(i/6);
    assert.equal(a.block,block);
    assert.deepEqual({kind:a.kind,group:a.group},plan[i]);
    assert.equal(a.samples.length,config.blockSize/a.group);
    for(const [j,v] of a.samples.entries()){
      assert.equal(v.first,1+block*config.blockSize+j*a.group);
      assert.ok([v.start,v.submitMs,v.completeMs].every(Number.isFinite));
      assert.ok(v.start>=prior&&v.completeMs>=v.submitMs&&v.submitMs>=0);
      prior=v.start+v.completeMs;
    }
  }
}

export function summarize(rows){
  const result={idleMs:stats(rows.flatMap(d=>d.idle))};
  for(const {kind,group} of arms){
    const samples=rows.flatMap(d=>d.rows.filter(r=>r.kind===kind&&r.group===group).flatMap(r=>r.samples));
    result[kind+group]={operations:samples.length*group,
      batchMs:stats(samples.map(s=>s.completeMs)),
      submitMs:stats(samples.map(s=>s.submitMs)),
      waitMs:stats(samples.map(s=>s.completeMs-s.submitMs)),
      perOperationMs:stats(samples.map(s=>s.completeMs/group))};
  }
  return result;
}

export function pageGate(builds,height){
  assert.ok([1080,2160].includes(height));
  const prior=JSON.parse(readFileSync(new URL('evidence/chroma/'+(height===1080?'1080e':'4ke')+'.json',root)));
  for(const round of prior.rounds)for(const key of ['other','worldGPU'])
    assert.equal(builds[key],round.builds[key],'different page: '+key);
}

export function verify(r){
  assert.ok(r.chroma&&r.comparable&&!r.profile&&!r.timings&&!r.latency);
  pageGate(r.builds,r.height);
  assert.deepEqual(r.order,orders[r.experiment.round-1]);
  assert.deepEqual(r.experiment.config,config);
  assert.deepEqual([r.width,r.count,r.frames],[r.height*16/9,3840*(r.height/540)**2,384]);
  assert.deepEqual([r.worldGPUStatistics.draws,r.worldGPUStatistics.triangles],[1,r.count*12]);
  assert.deepEqual(r.palette.captureTimes,[.123,1.9,3.87]);
  for(const e of engines){
    assert.deepEqual(r.devices[e],r.devices.worldGPU);
    assert.equal(r.devices[e].fallback,false);
    const canvas=r.canvas[e],q=r.quality[e],data=r.queue[e];
    assert.deepEqual([canvas.width,canvas.height],[r.width,r.height]);
    assert.deepEqual(q.frames.map(x=>x.max),[0,0,0]);
    assert.ok(q.visual.std>50&&q.change.pctOver16>5);
    assert.deepEqual(q.palette,r.quality.worldGPU.palette);
    assert.deepEqual(q.palette.map(v=>v.t),r.palette.captureTimes);
    for(const [i,p] of q.palette.entries()){
      assert.deepEqual(p.bins,Array(4).fill(r.count/4));
      if(i)assert.ok(p.changed===r.count&&p.maskChangePct>5);
    }
    assert.equal(data.browser,r.browser);
    validateRows(data,r.experiment.round);
  }
}

export function aggregate(reports){
  assert.ok([1,6].includes(reports.length),'use one round or all six');
  assert.equal(new Set(reports.map(r=>r.experiment.round)).size,reports.length);
  for(const r of reports){
    verify(r);
    for(const k of ['builds','width','height','canvas','browser','gpu','devices','babylon','three','grid','count','eye'])
      assert.deepEqual(r[k],reports[0][k],k);
    assert.deepEqual(r.experiment.code,reports[0].experiment.code);
  }
  return Object.fromEntries(engines.map(e=>[e,summarize(reports.map(r=>r.queue[e]))]));
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const reports=process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8')));
  console.log(JSON.stringify(aggregate(reports),null,2));
}

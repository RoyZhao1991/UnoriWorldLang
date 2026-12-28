import test from 'node:test';
import assert from 'node:assert/strict';
import {build,checks,controls,points,warm,count,orders,engines,expected,verifyHit} from './pick-engines-model.mjs';
import {screenRay,babylonGraph} from './pick-engines-peers.mjs';
import {versions} from './pick-engines-browser.mjs';
import {auditVerify,audit} from './pick-engines.mjs';

test('09.01 pure picking retains all five checked WL kernels and the original camera rays',()=>{
  const {builds}=build();
  assert.equal(builds.grid.kernels.length,5);
  assert.deepEqual(builds.grid.kernels.map((v,i)=>v===builds.overlap.kernels[i]),[false,true,true,true,false]);
  assert.notEqual(builds.grid.centers,builds.overlap.centers);
  for(const variant of [false,true]){
    const jobs=babylonGraph(variant);
    assert.deepEqual(jobs.map(j=>j.groups),[16384,1024,16,1,1]);
    assert.equal(jobs[4].code.includes('31u-n'),variant);
  }
});

test('independent plane reference catches wrong ordering, stale hits and swapped barycentric weights',()=>{
  assert.deepEqual(expected(controls[0],true),[524800,512,.25,.5]);
  assert.equal(expected(controls[1],true)[0],1048574);
  assert.equal(expected(controls[2],false)[0],1048575);
  assert.equal(expected(controls[4],false)[0],0);
  assert.equal(expected(controls[2],true)[0],-1);
  assert.throws(()=>verifyHit([1048575,512,.25,.5],controls[0],true));
  assert.throws(()=>verifyHit(expected(controls[1],false),controls[1],true));
  assert.throws(()=>verifyHit(expected(controls[2],false),controls[2],true));
  assert.throws(()=>verifyHit([524800,512,.5,.25],controls[0],false));
  assert.throws(()=>verifyHit([524800,NaN,.25,.5],controls[0],false));
  assert.equal(new Set(points.map(JSON.stringify)).size,warm+count);
  assert.equal(points.slice(warm).filter(x=>expected(x,false)[0]<0).length,24);
});

// Synthetic corruption checks only. No test timings are written as evidence.
function synthetic(){
  const builds={grid:{centers:'grid'},overlap:{centers:'overlap'}};
  const device={isFallbackAdapter:false,agent:'test',architecture:'test',vendor:'test'};
  const header=(name,round,overlap)=>({name,round,overlap,device,startup:1,first:expected(controls[0],overlap)});
  const verify={builds,versions,rows:[engines,engines.toReversed()].flatMap((order,r)=>order.map(name=>{
    const overlap=!!r;
    return {...header(name,r,overlap),centers:overlap?'overlap':'grid',
      samples:checks(overlap).map((p,j)=>({hit:expected(p,overlap),ray:screenRay(p),groups:[1024,16,1,1].map(n=>[n,1,1]),
        copies:[16],maps:[[1,16]],writes:name==='world'?(j?[12]:[]):[16],submits:({world:[1],three:[1,1],babylon:[2]})[name]}))};
  }))};
  const timing={builds,versions,rows:orders.flatMap((order,r)=>order.map(name=>({
    ...header(name,r,false),counters:name==='world'?{jobs:points.length*4,bytes:points.length*16}:null,
    samples:points.map((p,j)=>({hit:expected(p,false),...(j<warm?{}:{submit:.1+engines.indexOf(name)*.01,elapsed:1+r})})),
  })))};
  return {builds,verify,timing};
}
test('audit rejects skipped reduction, duplicate read, substituted input, software and mismatched output',()=>{
  const {builds,verify}=synthetic();
  auditVerify(verify,builds);
  for(const mutate of [
    r=>r.samples[0].submits.pop(),
    r=>r.samples[0].writes.pop(),
    r=>r.samples[0].groups.pop(),
    r=>r.samples[0].copies.push(16),
    r=>r.samples[0].maps[0][1]=32,
    r=>r.samples[0].ray[2]=1,
    r=>r.samples[0].hit[2]+=.000001,
    r=>r.device={...r.device,isFallbackAdapter:true},
    r=>r.centers='overlap'
  ]){
    const bad=structuredClone(verify);
    mutate(bad.rows[1]);
    assert.throws(()=>auditVerify(bad,builds));
  }
});
test('timed sequence includes all permutations, rejects mixed builds or omitted warm and tail samples',()=>{
  const {builds,verify,timing}=synthetic();
  const result=audit(timing,verify,builds);
  assert.equal(result.validationQueries,600);
  assert.equal(result.hitsPerRound,96);
  assert.equal(result.results.world.complete.n,720);
  assert.equal(result.results.world.complete.p99,6);
  for(const mutate of [
    r=>r.builds.grid.centers='other',
    r=>r.rows[0].counters.bytes-=16,
    r=>r.rows[0].samples.shift(),
    r=>r.rows[0].first[2]+=.00001,
    r=>r.rows[5].samples=structuredClone(r.rows[0].samples),
    r=>r.rows[0].samples[warm].submit=null,
    r=>r.rows[16].samples.pop(),
    r=>r.rows[13].samples.at(-1).elapsed=-1,
    r=>r.rows[11].samples[60].hit=[1,3,4,5],
    r=>r.rows.reverse()
  ]){
    const bad=structuredClone(timing);
    mutate(bad);
    assert.throws(()=>audit(bad,verify,builds));
  }
});

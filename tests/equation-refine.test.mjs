import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,mem,src} from './util.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {mul,sub} from '../src/equation-bounds.mjs';
import {compileMap} from '../src/equation-isolation.mjs';
import {prepareInversion} from '../src/equation-invert.mjs';
import {refineWindows} from '../src/equation-refine.mjs';
import {cases,config} from './equation-refine-cases.mjs';

const trial=({source})=>equationModel(mem,'f',[],src(source).readFile);
test('local refinement keeps full-domain coverage, disjoint windows and the original GPU failures',()=>{
  const rows=JSON.parse(readFileSync(join(ROOT,'evidence/equation/refine-window/cases.json'),'utf8'));
  const inputs=cases.filter(c=>c.expected>0);
  assert.equal(rows.length,inputs.length);
  for(const [i,c] of inputs.entries()){
    const {id,domain,target,expected}=c,model=trial(c);
    const {out}=rows[i],[row]=out.results;
    assert.equal(rows[i].id,id);
    assert.equal(out.status,'verified');
    assert.deepEqual(out.domain,domain);
    assert.deepEqual(row.target,target);
    assert.deepEqual(out.grid,[16,16]);
    assert.equal(out.device.isFallbackAdapter,false);
    assert.equal(row.original.verification.ok,false);
    assert.deepEqual(row.original.target,target);
    assert.equal(row.original.overflow,0);
    assert.equal(row.verification.ok,true);
    assert.equal(row.refinement.verification.ok,true);
    assert.deepEqual(row.refinement.grid,[17,17]);
    assert.equal(row.refinement.accepted,true);
    const selected=refineWindows(model,domain,target,config);
    assert.deepEqual(row.refinement.selection,selected);
    assert.deepEqual(row.refinement.runs.map(r=>r.domain),selected.windows);
    assert.deepEqual(row.roots,row.refinement.runs.flatMap(r=>r.roots));
    assert.equal(row.roots.length,expected);
    const map=compileMap({...model,domain},config);
    const original=map.query(target,row.original.roots.map(r=>[r.u,r.v]));
    assert.equal(original.missing.length,row.original.verification.missing);
    assert.ok(original.missing.length>0);
    for(const [j,b] of selected.windows.entries()){
      const run=row.refinement.runs[j];
      assert.equal(run.device.isFallbackAdapter,false);
      assert.deepEqual(run.device.errors,[]);
      assert.equal(run.device.stats.dispatches,1);
      assert.equal(run.device.stats.uploaded,run.charts.bytes+16);
      assert.equal(run.overflow,0);
      assert.ok(domain[0]<=b[0]&&b[1]<=domain[1]&&domain[2]<=b[2]&&b[3]<=domain[3]);
      for(const u of selected.windows.slice(0,j))assert.ok(b[1]<u[0]||u[1]<b[0]||b[3]<u[2]||u[3]<b[2]);
    }
    const q=map.query(target,row.roots.map(r=>[r.u,r.v]));
    assert.equal(q.state,'complete');
    assert.equal(q.roots.length,expected);
    assert.equal(q.cost.rejected+q.cost.duplicates,0);
    let error=0,residual=0;
    for(const [k,{u,v,jacobian}] of row.roots.entries()){
      const [x,y,a,b,c,d]=model.eval(u,v);
      const {box,orientation}=q.roots[k];
      const {J:[A,B,C,D]}=model.image(box);
      const [lo,hi]=sub(mul(A,D),mul(B,C));
      assert.ok(orientation*lo>0&&orientation*hi>0&&orientation*jacobian>0);
      error=Math.max(error,...[a*d-b*c,lo,hi].map(t=>Math.abs(jacobian/t-1)));
      residual=Math.max(residual,Math.abs(x-target[0]),Math.abs(y-target[1]));
    }
    assert.equal(residual,row.verification.residual);
    assert.equal(error,row.verification.relativeDeterminant);
    assert.ok(error<=.01&&residual<=1e-6);
  }
});

test('insufficient search budgets and singular sets cannot produce a partial retry',()=>{
  for(const c of cases.filter(c=>['flat','singular','five'].includes(c.id))){
    const model=trial(c);
    for(const limits of [{maxBoxes:30},{maxDepth:3},{maxWindows:0}]){
      const r=refineWindows(model,c.domain,c.target,config,limits);
      assert.equal(r.status,'budget');
      assert.deepEqual(r.windows,[]);
    }
  }
});

test('capacity and explicitly unverified rows never trigger retries',async()=>{
  for(const extra of [[],['--verify']]){
    const q=prepareInversion(join(ROOT,'examples/equation/main.wl'),['--equation','reach',
      '--parameters','[1.5]','--domain','[-2.6,0.1,-1.3,1.3]',
      '--targets','[[0,0]]','--capacity','1',...extra]);
    const out=q.decode(new Float32Array(8));
    const result=await q.retry(out,()=>assert.fail('unexpected GPU retry'));
    assert.equal(result.status,extra.length?'unresolved':'candidates');
    assert.equal(result.results[0].refinement,undefined);
  }
});

test('failed device retries cannot certify empty, invalid, overflowing or invented results',async()=>{
  const q=prepareInversion(join(ROOT,'examples/equation/main.wl'),['--equation','reach',
    '--parameters','[1.5]','--domain','[-2.6,0.1,-1.3,1.3]','--targets','[[0,0]]','--verify']);
  for(const data of [
    [0,0,0,0],[0,1,0,0],[0,0,NaN,0],[1,0,1,0,0,0,0,NaN],[1,0,1,0,0,0,0,1],[1,0,1,0,-1,0,0,1]
  ]){
    const out=q.decode(new Float32Array(36));
    const initial=structuredClone(out.results[0]);
    let calls=0;
    const result=await q.retry(out,async()=>{
      calls++;
      const words=new Float32Array(36);
      words.set(data);
      return {words};
    });
    assert.ok(calls>0&&calls<=8);
    assert.equal(result.status,'unresolved');
    const {refinement,...row}=result.results[0];
    assert.equal(refinement.accepted,false);
    assert.deepEqual(row,initial);
  }
});

test('truly unreachable and boundary cases cannot become spurious interior proofs',()=>{
  for(const c of cases.filter(c=>['boundary','outside'].includes(c.id))){
    const model=trial(c);
    const {status,windows}=refineWindows(model,c.domain,c.target,config);
    assert.equal(status,'bounded');
    const q=compileMap({...model,domain:c.domain},config).query(c.target);
    if(c.id==='boundary'){
      assert.equal(q.state,'unresolved');
      assert.equal(windows[0][1],c.domain[1]);
    }else{
      assert.equal(q.state,'complete');
      assert.equal(q.roots.length,0);
      assert.deepEqual(windows,[]);
    }
  }
});

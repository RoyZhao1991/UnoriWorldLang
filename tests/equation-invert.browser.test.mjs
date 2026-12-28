// Exercise the CLI backend with real GPU words. Never pass the expected
// solutions into the atlas, the shader, or the interval verifier.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {invert} from '../src/equation-invert.mjs';
import {ROOT,VIEW} from './util.mjs';

async function run(t,file,args){
  const out=await invert(file,[...args,'--verify']);
  assert.equal(out.backend,'webgpu');
  assert.equal(out.device.isFallbackAdapter,false);
  assert.deepEqual(out.device.errors,[]);
  assert.equal(out.verification.model,'binary64');
  const {vendor,architecture}=out.device;
  t.diagnostic(JSON.stringify({vendor,architecture,status:out.status,grid:out.grid,results:out.results}));
  return out;
}
function reach(t,distance,capacity=8){
  return run(t,join(ROOT,'examples/equation/main.wl'),['--equation','reach',
    '--domain','[-2.6,0.1,-1.3,1.3]','--parameters',JSON.stringify([distance]),
    '--targets','[[0,0],[10,10]]','--capacity',String(capacity)]);
}
function empty(row){
  assert.deepEqual(row.roots,[]);
  assert.equal(row.overflow,0);
  assert.equal(row.verification.ok,true);
  assert.equal(row.verification.isolated,0);
}

test('hardware inversion distinguishes two certified elbows from an empty target in one dispatch',async t=>{
  const out=await reach(t,1.5);
  assert.equal(out.status,'verified');
  assert.equal(out.overflow,0);
  const [pair,none]=out.results;
  assert.ok(pair.verification.ok);
  assert.equal(pair.verification.isolated,2);
  assert.equal(pair.roots.length,2);
  for(const [i,{u,v,jacobian}] of pair.roots.toSorted((a,b)=>a.v-b.v).entries()){
    const y=(2*i-1)*Math.sqrt(7/18);
    assert.ok(Math.abs(u+1/6)<1e-6&&Math.abs(v-y)<1e-6);
    assert.ok(Math.abs(jacobian/(6*y)-1)<.01);
  }
  empty(none);
});

test('a one-slot buffer reports overflow and leaves the omitted root missing',async t=>{
  const out=await reach(t,1.5,1);
  const [partial,none]=out.results;
  assert.equal(out.status,'unresolved');
  assert.ok(partial.overflow>0&&partial.overflow===out.overflow);
  assert.equal(partial.roots.length,1);
  assert.equal(partial.verification.ok,false);
  assert.ok(partial.verification.reasons.includes('overflow'));
  assert.equal(partial.verification.missing,1);
  empty(none);
});

test('a singular elbow remains unresolved while a separate unreachable target is certified empty',async t=>{
  const out=await reach(t,2);
  assert.equal(out.status,'unresolved');
  const [singular,none]=out.results;
  assert.equal(singular.verification.ok,false);
  assert.ok(singular.verification.reasons.some(r=>['boundary-or-critical','budget','singular'].includes(r)));
  empty(none);
});

test('five nearby simple roots cannot be merged into a verified incomplete set',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-invert-quintic-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'main.wl');
  writeFileSync(file,`@equation fn f(p:vec2)->vec2{
    let r=32768.0*p.x
    return vec2(7.450580596923828125e-9*r*(r*r-1.0)*(r*r-4.0),p.y)
  }`+VIEW);
  const solve=(domain,grid)=>run(t,file,['--equation','f','--targets','[[0,0]]',
    '--domain',JSON.stringify(domain),'--grid',JSON.stringify(grid)]);
  function allFive(out){
    const [row]=out.results;
    assert.equal(out.status,'verified');
    assert.ok(row.verification.ok);
    assert.equal(row.verification.isolated,5);
    assert.equal(row.roots.length,5);
    assert.equal(row.overflow,0);
    for(const [i,{u,v,jacobian}] of row.roots.toSorted((a,b)=>a.u-b.u).entries()){
      const r=i-2,det=(5*r**4-15*r*r+4)/4096;
      assert.ok(Math.abs(32768*u-r)<1e-4&&Math.abs(v)<1e-6);
      assert.ok(Math.abs(jacobian/det-1)<.01);
    }
  }
  // First retain the full CPU counterexample domain. On an insufficient
  // coarse grid, refusing the result is the only alternative to all five.
  const coarse=await solve([-1,1,-1,1],[16,16]);
  assert.equal(coarse.results[0].verification.isolated,5);
  if(coarse.status==='verified')allFive(coarse);
  else {
    assert.equal(coarse.status,'unresolved');
    assert.equal(coarse.results[0].verification.ok,false);
    assert.ok(coarse.results[0].verification.reasons.length);
  }
  // An explicit rescaling tests distinguishability of the same five roots.
  const radius=4/32768;
  allFive(await solve([-radius,radius,-1,1],[31,31]));
});

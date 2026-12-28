// CPU tests exercise the real chart builder, result decoder and independent
// verification on analytic fixtures. No fixture claims to be a GPU capture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {prepareInversion} from '../src/equation-invert.mjs';
import {ROOT} from './util.mjs';

const file=join(ROOT,'examples/equation/main.wl');
const args=['--equation','reach','--domain','[-2.6,0.1,-1.3,1.3]','--parameters','[1.5]','--targets','[[0,0],[10,10]]'];
// At reach 1.5 the two circles intersect at (-1/6, ±sqrt(7/18))
// in this chart. Encode the exact intersections as local float records.
function point(y){
  const a=(2.6-1/6)/2.7*16,b=(y+1.3)/2.6*16,i=Math.floor(a),j=Math.floor(b);
  return [i+16*j,2*(a-i)-1,2*(b-j)-1,6*y];
}
const up=point(Math.sqrt(7/18)),down=point(-Math.sqrt(7/18));
function fixture(...roots){
  const words=new Float32Array(72);
  words.set([roots.length,0,12,0,...roots.flat()]);
  return words;
}

test('batch output stays explicitly unverified unless the original model certifies every target',()=>{
  const q=prepareInversion(file,args);
  const w=fixture(down,up),raw=q.decode(w);
  assert.equal(raw.status,'candidates');
  assert.equal(raw.verification,null);
  assert.equal(q.plan.jobs[0].groups,1);
  assert.equal(q.plan.buffers[2].count,18);
  assert.deepEqual([...q.targets],[0,0,0,0,10,10,0,0]);
  const out=prepareInversion(file,[...args,'--verify']).decode(w);
  assert.equal(out.status,'verified');
  assert.equal(out.verification.model,'binary64');
  assert.deepEqual(out.results.map(r=>r.verification.isolated),[2,0]);
  assert.deepEqual(out.results.map(r=>r.roots),raw.results.map(r=>r.roots));
  assert.ok(out.results[0].verification.relativeDeterminant<1e-5);
  assert.ok(out.results[0].verification.residual<1e-7);
});

test('no omitted, invented, duplicated, misoriented, displaced or misweighted candidates are repaired',()=>{
  const {decode}=prepareInversion(file,['--verify',...args]);
  const wrong=(slot,fn)=>{
    const w=fixture(up,down);
    w[slot]=fn(w[slot]);return w;
  };
  for(const [w,reason] of [
    [fixture(up),'missing'],[fixture(up,down,up),'duplicate'],
    [wrong(7,x=>-x),'orientation'],[wrong(11,x=>1.03*x),'determinant'],
    [wrong(5,x=>x+.001),'residual'],[wrong(6,()=>NaN),'nonfinite'],
    [wrong(1,()=>1),'overflow']
  ]){
    const copy=w.slice(),out=decode(w);
    assert.equal(out.status,'unresolved',reason);
    assert.ok(out.results[0].verification.reasons.includes(reason),reason);
    assert.equal(out.results[0].roots.length,w[0]);
    assert.equal(out.results[0].roots[0].jacobian,w[7]);
    assert.deepEqual(w,copy);
  }
  const bad=fixture(up,down);
  bad.set([1,0,8,0,...up],36);
  assert.equal(decode(bad).status,'unresolved');
  assert.throws(()=>decode(new Float32Array(4)),/size/);
  assert.throws(()=>decode(wrong(0,()=>9)),/count/);
  assert.throws(()=>decode(wrong(4,()=>-1)),/owner/);
  assert.throws(()=>decode(wrong(1,()=>-.5)),/metadata/);
});

test('capacity exhaustion and singular points remain unresolved even if no root was retained',()=>{
  const small=prepareInversion(file,[...args,'--capacity','1']);
  const words=new Float32Array(16);
  words.set([1,1,12,0,...up]);
  const out=small.decode(words);
  assert.equal(out.status,'unresolved');
  assert.equal(out.overflow,1);
  const tangent=prepareInversion(file,[...args.map(a=>a==='[1.5]'?'[2]':a),'--verify']);
  const uncertain=tangent.decode(fixture());
  assert.equal(uncertain.status,'unresolved');
  assert.equal(uncertain.results[0].verification.ok,false);
  assert.equal(uncertain.results[0].roots.length,0);
});

test('invalid CLI and oversized requests are rejected before dispatch',()=>{
  const replace=(key,s)=>args.map((a,i)=>args[i-1]===key?s:a);
  for(const [bad,match] of [
    [replace('--targets','[]'),/targets/],[replace('--targets','[[0,1e400]]'),/targets/],
    [replace('--targets','[[0,"0"]]'),/targets/],[replace('--targets','[[0,1,2]]'),/targets/],
    [replace('--domain','[0,0,-1,1]'),/domain/],[replace('--parameters','[null]'),/parameters/],
    [replace('--parameters','[true]'),/parameters/],[replace('--parameters','[[]]'),/parameters/],
    [replace('--parameters','[1,2]'),/parameters/],[replace('--parameters','[[1,2]]'),/finite/],
    [replace('--targets','['),/JSON/],[replace('--equation','unknown'),/@equation/],
    [[...args,'--capacity','17'],/capacity/],[[...args,'--capacity','"8"'],/capacity/],
    [[...args,'--grid','[257,256]'],/grid/],[[...args,'--grid','[1025,1]'],/grid/],
    [[...args,'--verify','--verify'],/Duplicate/],[[...args,'--fast'],/Unknown/],
    [[...args,'--grid'],/requires/],[args.slice(2),/equation/],
    [replace('--targets',JSON.stringify(Array(65537).fill([0,0]))),/targets/]
  ])assert.throws(()=>prepareInversion(file,bad),match);
  const cmd=spawnSync(process.execPath,['wl.mjs','invert',file,...args,'--capacity','0'],{cwd:ROOT,encoding:'utf8'});
  assert.equal(cmd.status,1);
  assert.match(cmd.stderr,/wl invert: Expected --capacity/);
  assert.equal(cmd.stdout,'');
});

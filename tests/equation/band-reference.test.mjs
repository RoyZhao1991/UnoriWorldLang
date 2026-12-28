import test from 'node:test';
import assert from 'node:assert/strict';
import {auditBand,bandTargets} from './band-reference.mjs';
import {W,first,last,seconds} from '../branches/fold-lines.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {probe} from '../continuation/critical.mjs';
import {forward,target} from '../triptych-reference.mjs';

const index=(x,y)=>(y-first)*W+x;
// Oracle-generated fixtures are confined to the checker self-test.
function fixture(t,k){
  const x=k%W,y=first+Math.floor(k/W),s=seconds(t);
  const r=s<=6?reference(x,y,W,s):null;
  const {roots}=r?.complete?r:probe(x,y,W,t);
  return roots.map(({exit:[x,y]})=>({u:x-3.6,v:y-.6,jacobian:forward(x,y,s).jacobian}));
}
test('band data contain only the common chart and unclassified row-major targets',()=>{
  const q=bandTargets(20),n=W*(last-first+1);
  assert.equal(n,385920);
  assert.equal(q.count,n);
  assert.equal(q.targets.length,2*n);
  assert.ok(q.targets instanceof Float64Array);
  assert.deepEqual(Object.keys(q).sort(),['H','W','count','domain','first','last','parameters','s','t','targets']);
  const angle=.033*Math.sin(.52*q.s);
  for(const k of [0,W-1,W,n-1]){
    const [x,y]=target(k%W,first+Math.floor(k/W),W);
    assert.deepEqual([...q.targets.slice(2*k,2*k+2)],[x+3*Math.cos(angle)-3.6,y+3*Math.sin(angle)-.6]);
  }
  for(const t of [-1,.5,361])assert.throws(()=>bandTargets(t),RangeError);
  for(const indices of [[],[n],[-1],[2,2]])assert.throws(()=>auditBand(0,()=>[],{indices}),RangeError);
  assert.throws(()=>auditBand(0,()=>[],{stride:0}),RangeError);
});
test('absolute pixel IDs, full single-root energy, mandatory multiple-root energy, endpoint time',()=>{
  const indices=Uint32Array.of(index(1096,31),0,1,385919),seen=[];
  const a=auditBand(0,k=>{seen.push(k);return fixture(0,k).reverse();},{indices});
  assert.deepEqual(seen,[...indices]);
  assert.equal(a.ok,true);
  assert.equal(a.verified,4);
  assert.equal(a.verifiedPaths,6);
  assert.equal(a.energy.checked,2);
  assert.deepEqual(a.band.histogram,{1:385556,3:364});
  const b=auditBand(360,k=>fixture(360,k),{indices:[385919],stride:1});
  assert.ok(b.ok&&b.within1===1);
});
test('reject missing or duplicate roots, wrong signs, wrong energy and bad coordinates',()=>{
  const indices=[1096,0,1,2,3,4,5,6,7];
  const a=auditBand(0,k=>{
    const roots=fixture(0,k);
    if(k===1096)roots[2]={...roots[0]};
    if(k===0)roots.length=0;
    if(k===1)roots[0].jacobian*=-1;
    if(k===2)roots[0].jacobian*=1.03;
    if(k===3)roots[0].u=NaN;
    if(k===4)roots[0].u=123;
    if(k===5)roots[0].v+=.001;
    if(k===6)return null;
    return roots;
  },{indices,stride:1});
  assert.equal(a.ok,false);
  assert.deepEqual(a.reasons,{overlap:1,count:1,uncertified:1,energy:1,nonfinite:1,outside:1,residual:1,unresolved:1});
  assert.equal(a.failures,8);
  assert.equal(a.energy.worst.k,2);
  assert.equal(a.worstResidual.k,5);
  assert.equal(a.within1,1);
});
test('nearly singular certified inputs retain both orientations and the reported determinant',()=>{
  for(const [t,x,y] of [[111,957,65],[30,509,158]]){
    const k=index(x,y);
    const a=auditBand(t,i=>fixture(t,i),{indices:[k]});
    assert.ok(a.ok&&a.verifiedPaths===3);
    assert.equal(a.energy.checked,1);
    assert.ok(a.energy.maxBound<.001);
    assert.equal(a.energy.worst.determinants.filter(v=>v<0).length,1);
  }
});
test('default audit visits the full band, counts failures and bounds diagnostic storage',()=>{
  let next=0;
  const a=auditBand(0,k=>{assert.equal(k,next++);return null;});
  assert.equal(next,385920);
  assert.equal(a.queries,next);
  assert.equal(a.expected,386648);
  assert.equal(a.failures,next);
  assert.equal(a.failed.length,8);
  assert.equal(a.energy.requested,1865);
  assert.equal(a.energy.checked,0);
  assert.equal(a.ok,false);
});

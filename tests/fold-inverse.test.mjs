// node --test tests/fold-inverse.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT,rng} from './util.mjs';

const source=compile(join(ROOT,'examples/fold-inverse/main.wl'),{release:true,portable:true});
const THREE=0,REPEATED=1,OUTSIDE=2,UNRESOLVED=3;
const largest=Math.fround(3.4028234663852886e38),smallest=2**-126;
function open(){
  const p=instantiate(source);
  p.init();
  const {api}=ports(p);
  function solve(left,right){
    api.write({left,right});
    p.tick();
    return api.read();
  }
  return {p,api,solve};
}

// Three monotone intervals, each bisected independently in binary64.
// Work at the nearer end so a tiny right distance survives normalization.
function reference(left,right){
  const t=Math.min(left,right)/(left+right);
  const roots=[[-.5,0],[0,1],[1,1.5]].map(([a,b],i)=>{
    for(let n=0;n<200;n++){
      const x=(a+b)/2;
      if(x===a||x===b)break;
      if((x*x*(3-2*x)<t)===(i===1))a=x;
      else b=x;
    }
    return (a+b)/2;
  });
  return left<=right?roots:roots.reverse().map(x=>-x);
}

test('three ordered offsets agree with separate branch bisections across scales',t=>{
  assert.deepEqual(source.diags.list,[]);
  const {solve}=open(),random=rng(29037);
  const distances=[[1,1],[largest,largest],[smallest,smallest],[smallest,2**120],[1,2**-126]];
  for(let i=1;i<256;i++)distances.push([i,256-i]);
  for(let i=0;i<256;i++){
    const number=()=>Math.fround((1+random())*2**(Math.floor(241*random())-120));
    distances.push([number(),number()]);
  }
  let maximumRelative=0,maximumResidual=0,n=0;
  for(const [a,b] of distances)for(const [left,right] of [[a,b],[b,a]]){
    const {origin,offset,status,slopes}=solve(left,right);
    assert.equal(status,THREE);
    assert.equal(origin,+(left>right));
    assert.ok(offset[0]<offset[1]&&offset[1]<offset[2]);
    assert.deepEqual(slopes.map(Math.sign),[-1,1,-1]);
    const expected=reference(left,right);
    for(let j=0;j<3;j++){
      const z=offset[j]*(1-2*origin),r=expected[j]*(1-2*origin);
      const relative=Math.abs(z/r-1);
      const d=Math.abs(slopes[j]/(6*r*(1-r))-1);
      const h=z*z*(3-2*z),u=Math.min(left,right)/(left+right);
      const residual=Math.abs(h-u)/(z<=.5?u:1);
      maximumRelative=Math.max(maximumRelative,relative);
      maximumResidual=Math.max(maximumResidual,residual);
      assert.ok(relative<8e-7&&d<2e-6&&residual<2e-6,
        JSON.stringify({left,right,j,z,r,relative,d,residual}));
      n++;
    }
  }
  t.diagnostic(JSON.stringify({roots:n,maximumRelative,maximumResidual}));
});

test('right-hand roots stay distinct even when absolute f32 coordinates coincide',()=>{
  const {solve}=open();
  for(const gap of [2**-60,2**-90,2**-120]){
    const left=solve(gap,1),right=solve(1,gap);
    assert.equal(right.origin,1);
    assert.deepEqual(right.offset,left.offset.reverse().map(q=>-q));
    assert.ok(right.offset[1]<0&&right.offset[2]>0);
    assert.equal(Math.fround(1+right.offset[1]),Math.fround(1+right.offset[2]));
    assert.ok(right.slopes[1]>0&&right.slopes[2]<0);
  }
});

test('stationary values, out-of-domain inputs and unresolved scales are distinct',()=>{
  const {solve}=open();
  for(const magnitude of [smallest,1,largest]){
    const a=solve(0,magnitude),b=solve(magnitude,-0);
    assert.deepEqual([a.status,a.origin,...a.offset],[REPEATED,0,0,0,1.5]);
    assert.deepEqual([b.status,b.origin,...b.offset],[REPEATED,1,-1.5,0,0]);
  }
  for(const [a,b,expected] of [[-1,2,OUTSIDE],[1,-2,OUTSIDE],[-1,-1,OUTSIDE],
    [0,0,UNRESOLVED],[2**-149,1,UNRESOLVED],[1,2**-127,UNRESOLVED],
    [smallest,largest,UNRESOLVED],[largest,smallest,UNRESOLVED]]){
    const {origin,offset,status}=solve(a,b);
    assert.deepEqual([status,origin,...offset],[expected,0,0,0,0]);
  }
});

test('the pure program initializes, reaches a double root by dragging and resets',()=>{
  const {api,p}=open();
  const start=api.read();
  assert.equal(start.status,THREE);
  p.view(0,1280,720);
  p.pointer(1,0,.8,0,0,0);
  p.tick();
  assert.equal(api.read().status,REPEATED);
  p.pointer(2,0,.8,0,0,0);
  p.key('KeyR',1);
  p.tick();
  assert.deepEqual(api.read(),start);
});

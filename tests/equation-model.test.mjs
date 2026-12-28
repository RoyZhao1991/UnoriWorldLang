import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {equationModel,isolateModel} from '../src/equation-model.mjs';
import {ROOT,mem,src,VIEW} from './util.mjs';

function model(body,parameters=[]){
  return equationModel(mem,'f',parameters,src(body+VIEW).readFile);
}
const domain=[-1,1,-1,1];
test('isolate all simple roots including close roots with the same orientation',()=>{
  const a=model(`@equation fn f(q:vec2)->vec2{
    let r=32768.0*q.x
    return vec2(7.450580596923828125e-9*r*(r*r-1.0)*(r*r-4.0),q.y)
  }`);
  const {status,roots}=isolateModel(a,domain).solve();
  assert.equal(status,'isolated');
  assert.equal(roots.length,5);
  roots.sort((a,b)=>a.point[0]-b.point[0]);
  for(const [i,r] of roots.entries()){
    const x=(i-2)/32768;
    assert.equal(r.orientation,i%2?-1:1);
    assert.ok(r.box[0]<=x&&x<=r.box[1]&&r.box[2]<=0&&r.box[3]>=0);
    assert.ok(Math.abs(r.point[0]-x)<1e-10);
  }
});
test('zero signed degree does not imply empty, or prove coverage',()=>{
  const a=model(`fn terms(q:vec2)->vec2{return q*q}
    @equation fn f(q:vec2,w:f32)->vec2{
      let p=terms(q)
      return p+vec2(w,-w)*p.yx
    }`,[.25]);
  const {solve}=isolateModel(a,domain);
  assert.equal(solve([.3125,.1875]).roots.length,4);
  assert.equal(solve([-.2,.2]).status,'isolated');
  assert.equal(solve([-.2,.2]).roots.length,0);
  assert.equal(solve([.25,1]).status,'unresolved');
  assert.equal(solve([.3125,.1875],{limit:0,cold:true}).status,'unresolved');
  assert.throws(()=>solve([NaN,0]),/Invalid/);
  assert.throws(()=>isolateModel(a,[1,1,0,1]),/Invalid/);
});
test('bounds enclose generated jets with vector constructors, dot, cross, sin and cos',()=>{
  const a=model(`@equation fn f(p:vec2,w:vec3)->vec2{
    let a=vec3(p,1.0)
    let v=normalize(cross(a,w))
    return vec2(dot(v,a)+cos(p.y),sin(p.x)/length(a))
  }`,[[1,.3,0]]);
  const {X,Y,J}=a.image([.2,.3,.25,.4]);
  for(let i=0;i<24;i++){
    const point=a.eval(.2+.1*i/23,.4-.15*i/23);
    for(const [k,[lo,hi]] of [X,Y,...J].entries())assert.ok(lo<=point[k]&&point[k]<=hi);
  }
  assert.throws(()=>model('@equation fn f(p:vec2)->vec2{return exp(p)}'),/No interval/);
  assert.throws(()=>model('@equation fn f(p:vec2)->vec2{return vec2(1.0)/p}').image(domain),/across zero/);
});
test('wl isolate checks a real two-link constraint and separates touching from unreachable',()=>{
  const run=r=>{
    const a=spawnSync(process.execPath,['wl.mjs','isolate','examples/equation/main.wl',
      '--equation','reach','--domain','[-2.6,0.1,-1.3,1.3]','--parameters',JSON.stringify([r])],{cwd:ROOT});
    assert.equal(a.status,r===2?1:0,a.stderr.toString());
    return JSON.parse(a.stdout);
  };
  assert.equal(run(1.5).roots.length,2);assert.equal(run(2).status,'unresolved');
  const q=run(2.01);assert.equal(q.status,'isolated');assert.deepEqual(q.roots,[]);
  const m=equationModel(join(ROOT,'examples/equation-field/main.wl'),'balance',[[.75,-.4]]);
  const result=isolateModel(m,domain).solve();
  assert.equal(result.status,'isolated');assert.equal(result.roots.length,1);
});

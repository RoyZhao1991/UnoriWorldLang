import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW,mem,overlay} from './util.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

const eq=`fn power(x:f32,odd:bool)->f32 {
  let y=x*x
  return if odd {y*y} else {y}
}
@equation(8) fn torque(x:f32,k:f32,u:f32,fifth:bool)->f32{
  return x*(1.0+k*power(x,fifth))-(1.0+k)*u
}
@equation fn paired(q:vec2,high:bool,active:bool)->vec2{
  let alt=high && !active
  let offset=if alt {vec2(1.0)} else {q}
  return if active {q*2.0} else {q+offset}
}
@equation fn select(x:f32,real:bool)->f32{
  return if real {sqrt(x)} else {sqrt(-x)}
}`;

for(const opt of [true,false])test('independent switches propagate scalar tangents and paired Jacobians, opt='+opt,()=>{
  const c=build(eq+`
    input f:bool=false
    input h:bool=false
    input k:f32=0.5
    input u:f32=0.0
    output result:vec4=vec4(0.0)
    output value:vec2=vec2(0.0)
    output jac:vec4=vec4(0.0)
    output proofPair:vec2=vec2(0.0)
    on tick(dt){
      let r=torque_solve(u,0.0000005,k,u,f)
      result=vec4(r.point,r.det,r.residual,f32(r.status))
      let t=paired_eval(vec2(3.0,4.0),h,f)
      value=t.value
      jac=vec4(t.dx,t.dy)
      let s=select_eval(if f {9.0} else {-9.0},f)
      proofPair=vec2(s.value,s.dx)
    }`,{opt,portable:true,verify:validate});
  if(opt)assert.ok(c.proof.ok);
  assert.deepEqual(c.report.equations.map(r=>[r.branches,r.strategy]),[[1,'newton'],[2,'affine'],[1,'newton']]);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  for(const f of [false,true])for(const h of [false,true]){
    for(const k of [.125,.5,1])for(let i=-128;i<=128;i++){
      const u=i/128;
      api.write({f,h,k,u});p.tick();
      const {result:[x,g,error,status],jac,value,proofPair}=api.read();
      const n=f?5:3;
      assert.equal(status,0);
      assert.ok(Math.abs(error)<=5e-7);
      assert.ok(Math.abs(x+k*x**n-(1+k)*u)<1e-6);
      assert.ok(Math.abs(g-1-n*k*x**(n-1))<1.5e-6);
      const slope=h&&!f?1:2;
      assert.deepEqual(value,h&&!f?[4,5]:[6,8]);
      assert.deepEqual(jac,[slope,0,0,slope]);
      assert.deepEqual(proofPair,[3,Math.fround((f?1:-1)/6)]);
    }
  }
});

test('reject state capture, unknown-dependent boundaries and unsupported all-root projections',()=>{
  for(const [code,src] of [
    ['E0461','@equation fn q(x:f32)->f32{return if x>0.0 {x} else {-x}}'],
    ['E0461','state ok:bool=false\n@equation fn q(x:f32)->f32{return if ok {x} else {x*x}}'],
    ['E0460','@equation fn q(x:bool)->f32{return if x {0.0} else {1.0}}'],
    ['E0462',eq+'\non tick(dt){let _q=torque_roots(0.5,0.3,false)}']
  ]){
    const d=diagnose(src+VIEW);
    assert.ok(d.some(r=>r.code===code),JSON.stringify(d));
  }
});

test('bounded inverse rejects conditional Jacobians even when no switch is exposed',()=>{
  const source='@equation fn both(q:vec2)->vec2{return if true {q} else {-q}}';
  const code=source+`
    storage points:[vec2;1]
    storage candidates:[vec4;2]
    compute plane(i) start -> points {return vec2(f32(i))}
    compute glass start -> candidates = inverse(both,points,[-1,1,-1,1],[1,1])
  `;
  assert.throws(()=>equationModel(mem,'both',[],overlay({'main.wl':source+VIEW})),/conditional equation/);
  const ds=diagnose(code+VIEW);
  assert.ok(ds.some(d=>/conditional equation/.test(d.message)),JSON.stringify(ds));
  assert.ok(ds.every(d=>!/undefined|TypeError/.test(d.message)));
});

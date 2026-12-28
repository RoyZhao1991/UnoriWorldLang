import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

function probe(source,more={},opt=true){
  const c=build(source,{opt,portable:true,verify:validate},more);
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return {plan:c.report.equations,read(params={}){
    if(Object.keys(params).length)api.write(params);
    p.tick();return api.read();
  }};
}

test('typed helpers and parameters, all roots without a guess, no aliasing across emissions',()=>{
  const eq=`@equation pub fn force(q:f32,p:vec3)->f32{
    let v=(q-p.x)/p.y
    return work(v)-p.z
  }
  fn work(x:f32)->f32{return x*(x*x-1.0)}`;
  const src=`use spring from "./spring.wl"
  input load:vec3=vec3(3.0,2.0,0.0)
  output roots:vec4=vec4(0.0)
  output sample:vec4=vec4(0.0)
  on tick(_dt){
    let s=spring.force_roots(load)
    roots=vec4(s.points,f32(s.count))
    let j=spring.force_eval(4.0,load)
    let r=spring.force_solve(5.25,0.000001,load)
    sample=vec4(j.value,j.dx,r.point,f32(r.status))
  }`;
  for(const opt of [false,true]){
    const {plan,read}=probe(src,{'spring.wl':eq},opt);
    assert.equal(plan[0].polynomialDegree,3);
    const {roots,sample}=read();
    assert.equal(roots[3],3);
    [...roots.slice(0,3),...sample].forEach((x,i)=>assert.ok(Math.abs(x-[1,3,5,-.375,-.125,5,0][i])<.00001));
    const second=read({load:[0,1,0]});
    assert.deepEqual(second.roots,[-1,0,1,3]);
  }
});

test('affine recognition includes nonlinear parameters and no dependent parameter is folded away',()=>{
  const {plan,read}=probe(`@equation fn mix2(q:vec2,k:f32)->vec2{
    return vec2(exp(k)*q.x+q.y-3.0,q.x-q.y-1.0)
  }
  output value:vec4=vec4(0.0)
  output record:vec4=vec4(0.0)
  on tick(_dt){
    let r=mix2_solve(vec2(10.0),0.00001,0.0)
    let b=mix2_search(vec2(-4.0),vec2(4.0),0.00001,25,0.0)
    value=vec4(r.point,f32(r.status),f32(r.iterations))
    record=vec4(b.a,f32(b.attempts))
  }`);
  assert.equal(plan[0].strategy,'affine');
  assert.deepEqual(read(),{value:[2,1,0,1],record:[2,1,-2,1]});
});

test('multiple orientations and explicit partial, invalid and overflow states',()=>{
  const {read}=probe(`@equation fn f(q:vec2)->vec2{return vec2(q.x*(q.x*q.x-1.0),q.y-q.x)}
  @equation fn g(q:vec2)->vec2{return q*(q*q-vec2(1.0))}
  input trials:i32=9
  output roots:vec4=vec4(0.0)
  output orientation:vec4=vec4(0.0)
  output other:vec4=vec4(0.0)
  on tick(_dt){
    let r=f_search(vec2(-2.0),vec2(2.0),0.000001,trials)
    roots=vec4(r.a.x,r.b.x,r.c.x,f32(r.count))
    orientation=vec4(r.a.z,r.b.z,r.c.z,f32(r.status))
    let s=g_search(vec2(-2.0),vec2(2.0),0.000001,trials)
    other=vec4(f32(s.count),f32(s.status),f32(s.overflow),f32(s.attempts))
  }`);
  const r=read();
  assert.deepEqual(r.roots,[0,-1,1,3]);
  assert.deepEqual(r.orientation,[-1,2,2,6]);
  assert.ok(r.other[0]===4&&r.other[1]===7&&r.other[2]>0&&r.other[3]===9);
  for(const trials of [-1,0,65])assert.deepEqual(read({trials}).other,[0,3,0,0]);
});

test('iteration exhaustion returns residual at the actual last point',()=>{
  const {read}=probe(`@equation(1) fn f(q:f32)->f32{return q*q-2.0}
  output result:vec4=vec4(0.0)
  on tick(_dt){
    let r=f_solve(1.0,0.000001)
    result=vec4(r.point,r.residual,r.det,f32(r.status))
  }`);
  assert.deepEqual(read().result,[1.5,.25,3,4]);
});

test('smooth vector and scalar chain rules agree with an independent centred difference',()=>{
  const {read}=probe(`@equation fn f(q:vec2)->vec2{
    let a=vec3(q,1.0)
    let b=normalize(a)
    let w=cross(b,vec3(3.0,4.0,5.0))
    return vec2(dot(w,a.yzx)/length(a),log(q.x)+sqrt(q.y)*exp(q.x)+sin(q.x)*cos(q.y))
  }
  input base:vec2=vec2(1.0)
  output j:vec4=vec4(0.0)
  on tick(_dt){let e=f_eval(base);j=vec4(e.dx,e.dy)}`);
  function ref(x,y){
    const d=1+x*x+y*y;
    return [((5*y-4)*y+(3-5*x)+(4*x-3*y)*x)/d,Math.log(x)+Math.sqrt(y)*Math.exp(x)+Math.sin(x)*Math.cos(y)];
  }
  for(const [x,y] of [[1,2],[.3,.7],[.5,1.3]]){
    const h=1e-5;
    const deriv=(a,b)=>a.map((z,i)=>(z-b[i])/(2*h));
    const want=[...deriv(ref(x+h,y),ref(x-h,y)),...deriv(ref(x,y+h),ref(x,y-h))];
    read({base:[x,y]}).j.forEach((z,i)=>assert.ok(Math.abs(z-want[i])<2e-6,[z,want[i]]));
  }
});

test('invalid or unsupported equations produce a source diagnostic, never a partial polynomial',()=>{
  for(const [code,source] of [
    ['E0460','@equation fn f(q:vec3)->vec3{return q}'],
    ['E0460','@equation(65) fn f(q:f32)->f32{return q}'],
    ['E0461','state t:f32=0.0\n@equation fn f(q:f32)->f32{return q+t}'],
    ['E0461','@equation fn f(q:f32)->f32{return abs(q)}'],
    ['E0461','@equation fn f(q:f32)->f32{var y=q;return y}'],
    ['E0461','@equation fn f(q:f32)->f32{return f(q)}'],
    ['E0202','@equation fn f(q:f32)->f32{return q}\nfn f_eval(){}'],
    ...['sin(x)','x*x*x*x','1.0/(1.0+x)'].map(x=>['E0462',
      '@equation fn f(x:f32)->f32{return '+x+'}\non tick(_dt){let _r=f_roots()}'])
  ]){
    const list=diagnose(source+VIEW);
    assert.ok(list.some(d=>d.code===code),JSON.stringify({source,list}));
  }
});

test('keep translated double roots local instead of rounding away their discriminant',()=>{
  const {read}=probe(`@equation fn f(x:f32,p:vec2)->f32{return (x-p.x)*(x-p.x)-p.y}
  input params:vec2=vec2(0.0)
  output info:vec4=vec4(0.0)
  on tick(_dt){
    let s=f_roots(params)
    info=vec4(s.points.xy,f32(s.count),f32(s.status))
  }`);
  for(const a of [4097,4097.25,-4097.25]){
    assert.deepEqual(read({params:[a,0]}).info,[a,0,1,1]);
    assert.deepEqual(read({params:[a,1]}).info,[a-1,a+1,2,0]);
    assert.deepEqual(read({params:[a,-1]}).info,[0,0,0,0]);
  }
  assert.deepEqual(read({params:[2**26,1]}).info,[0,0,0,3]);
});

test('opposite orientation between close outer roots prevents a merge, including a thin box',()=>{
  for(const [span,stretch] of [[.0001,.0001],[1,.001]]){
    const {read}=probe(`@equation(40) fn f(p:vec2)->vec2{
      let x=p.x
      return vec2((x-0.0001)*x*(x+0.0001),${stretch}*p.y)
    }
    input width:f32=1.0
    output record:vec4=vec4(0.0)
    on tick(_dt){
      let hi=vec2(width,1.0)
      let r=f_search(-hi,hi,1.0e-8,9)
      record=vec4(r.a.x,r.b.x,r.c.x,f32(r.count))
    }`);
    const r=read({width:span}).record;
    assert.equal(r[3],3);
    assert.ok(r[0]===0&&Math.abs(r[1]+.0001)<1e-8&&Math.abs(r[2]-.0001)<1e-8);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {build,diagnose,ROOT,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

function program(source,opt=true){
  const c=build(source,{portable:true,opt});
  assert.deepEqual(c.diags.json(),[]);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return data=>{api.write(data);p.tick();return api.read();};
}

test('public potential derivatives, fused network projection and direct edge agree',()=>{
  const get=program(`use light from "std/fermat"
network ray(x:f32,d:f32){
  fixed a=x
  fixed b=0.0
  potential leg(a,b)=light.path(1.5,d)
  solve leg
}
input x:f32=0.0
input h:f32=1.0
output p:f32=0.0
output dp:f32=0.0
output slope:f32=0.0
output flow:f32=0.0
output code:i32=0
on tick(t){
  let j=light.path_gradient_eval(x,1.5,h)
  let r=ray(x,h)
  p=light.path_gradient(x,1.5,h)
  dp=j.value
  slope=j.dx
  flow=r.leg
  code=r.status
}`);
  for(const x of [-1.75,0,.5,2.75])for(const h of [.75,2]){
    const r=get({x,h}),dist=Math.hypot(x,h);
    assert.equal(r.code,0);
    assert.equal(r.p,r.dp);
    assert.equal(r.p,r.flow);
    assert.ok(Math.abs(r.p-1.5*x/dist)<3e-7);
    assert.ok(Math.abs(r.slope-1.5*h*h/dist**3)<4e-7);
  }
});

const solve=(decl,edge)=>`${decl}
network n(k:f32){
  fixed ref=0.0
  node x
  ${edge}
  inject x=1.0
  solve x,leg
}
input k:f32=1.0
output x:f32=0.0
output status:i32=0
on tick(t){let s=n(k); x=s.x; status=s.status}`;

test('generated gradients in equations and potentials are checked before AD regardless of source order',()=>{
  const energy='@potential fn E(x:f32,k:f32)->f32{return k*x*x}';
  for(const [kind,law,result] of [['response','@equation fn next(x:f32,k:f32)->f32{return E_gradient(x,k)}',.5],
    ['potential','@potential fn next(x:f32,k:f32)->f32{return E_gradient(x,k)*x}',.25]]){
    for(const defs of [[energy,law],[law,energy]]){
      const get=program(solve(defs.join('\n'),kind+' leg(x,ref)=next(k)'));
      assert.deepEqual(get({k:1}),{x:result,status:0});
    }
  }
  const loop='@potential fn E(x:f32)->f32{return E_gradient(x)}';
  assert.ok(diagnose(loop+VIEW).some(e=>e.code==='E0461'));
});

test('a nested guard keeps module identity and rejects a negative thickness even when its square is positive',()=>{
  const source=solve(`use p from "std/fermat"
fn medium(n:f32,d:f32)->bool{return true}
@potential fn combo(x:f32,k:f32)->f32{return p.path(x,1.5,k)+0.5*x*x}`,
    'potential leg(x,ref)=combo(k)');
  const response=solve(`fn legal(k:f32)->bool{return k>0.0}
@equation @parameters(legal) fn force(x:f32,k:f32)->f32{return x*k*k}
@equation fn combo(x:f32,k:f32)->f32{return force(x,k)}`,'response leg(x,ref)=combo(k)');
  for(const code of [source,response])for(const opt of [false,true]){
    const get=program(code,opt);
    assert.deepEqual(get({k:-1}),{x:0,status:2});
    assert.equal(get({k:1}).status,0);
  }
});

test('a finite derivative cannot hide a domain error in the original potential',()=>{
  for(const [expr,k] of [['sqrt(k)',-1],['log(k)',-1],['1.0/k',0],['k*k',1e25]]){
    const get=program(solve('@potential fn E(x:f32,k:f32)->f32{return 0.5*x*x+'+expr+'}',
      'potential leg(x,ref)=E(k)'));
    assert.deepEqual(get({k}),{x:0,status:2});
    assert.deepEqual(get({k:2}),{x:1,status:0});
  }
});

test('malformed and unused potential calls get author-facing diagnostics',()=>{
  for(const s of ['@potential fn E(x:f32)->bool{return true}',
    '@potential fn E(x:vec2)->vec2{return x}',
    '@potential @equation fn E(x:f32)->f32{return x*x}',
    'network n(){fixed a=0.0;node x;potential leg(x,a)=1.0;solve x}']){
    assert.ok(diagnose(s+VIEW).some(d=>d.message.includes('@potential')),s);
  }
  const dead=`use p from "std/fermat"
network m(){fixed a=0.0; node b,c; link v(b,a)=1.0; potential dead(c,a)=p.path(2.0);solve b}`;
  assert.ok(diagnose(dead+VIEW).some(d=>d.code==='E0471'));
});

test('exp2 coefficients reconstructed from endpoints and Chebyshev extrema, adjacent floats around zero',()=>{
  const f=Math.fround,n=7;
  const xs=Array.from({length:n},(_,i)=>(1-Math.cos(Math.PI*i/(n-1)))*.5);
  const p=xs.map(t=>t===0?Math.LN2:Math.expm1(t*Math.LN2)/t);
  for(let j=1;j<n;j++)for(let i=n-1;i>=j;i--)p[i]=(p[i]-p[i-1])/(xs[i]-xs[i-j]);
  for(let j=n-2;j>=0;j--)for(let i=j;i<n-1;i++)p[i]-=xs[j]*p[i+1];
  const core=readFileSync(join(ROOT,'lib/core.wl'),'utf8');
  const line=core.split('pub fn m_exp2(')[1].match(/let p = .+/)[0];
  assert.deepEqual(line.match(/0\.\d+/g).map(f),p.map(f));
  const get=program('input x:f32=0.0\noutput y:f32=0.0\non tick(t){y=exp2(x)}');
  const bits=new Uint32Array(1),v=new Float32Array(bits.buffer);
  const ulp=x=>{v[0]=x;return bits[0];};
  for(let i=-8192;i<=8192;i++){
    const x=i/8192;
    assert.ok(Math.abs(ulp(get({x}).y)-ulp(2**x))<=1,x.toString());
  }
  for(const e of [-30,-29,-28,-27,-26]){
    const x=2**e;
    assert.equal(get({x:-x}).y,1);
    assert.equal(get({x}).y,1);
  }
});

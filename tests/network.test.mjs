import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,diagnose,mem,src,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {compile} from '../src/compile.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {explainNetwork} from '../src/network.mjs';

function open(source,opt=true,more={}){
  const c=compile(mem,{...src(source,more),portable:true,opt,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return {c,p,api,step(v={}){api.write(v);p.tick();return api.read();}};
}
const rejects=(code,re,id='E0471')=>{
  const ds=diagnose(code+VIEW);
  assert.ok(ds.some(d=>d.code===id&&re.test(d.message)),JSON.stringify(ds)+'\n'+code);
};

test('diagnose missing, incompatible and ambiguous boundary data before lowering',()=>{
  for(const [rows,re] of [
    ['fixed a=1.0','missing network query'],
    ['node a,b; link p(a,b)=1.0; solve a','underdetermined.*a, b'],
    ['node a; fixed b=1.0; flow t(a,b)=2.0; solve b','inconsistent net source.*a'],
    ['node a,b; flow t(a,b)=2.0; link q(a,b)=1.0; solve q','underdetermined'],
    ['node x; inject x=1.0; inject x=1e30; inject x=-1e30; solve x','inconsistent'],
    ['fixed a=2.0; fixed a=4.0; solve a','duplicate.*a'],
    ['fixed a=2.0; inject a=1.0; solve a','unknown node'],
    ['fixed a=2.0; solve a,a','duplicate network query'],
    ['fixed a=2.0; solve v','unknown requested quantity v'],
    ['fixed a=2.0; link l(a,a)=2.0; solve a','distinct'],
    ['fixed a=2.0; link l(a,b)=2.0; solve a','unknown endpoint b'],
    ['node x; fixed b=0.0; resistance t(x,b)=0.0; solve x','positive'],
    ['fixed a=2.0; fixed b=3.0; link l(a,b)=1.0/0.0; solve a','zero divisor'],
    ['fixed a=2.0; fixed b=3.0; link l(a,b)=-4.0; solve a','positive'],
    ['fixed status=0.0; solve status','reserved']
  ])rejects('network trial(){'+rows+'}',new RegExp(re));
  rejects('network n(x:i32){fixed a=1.0;solve a}',/must be f32/);
  rejects('state m:f32=1.0\nnetwork n(){fixed a=m;solve a}',/explicit/);
});

test('even an unused coefficient must be well-typed, pure and resolved',()=>{
  for(const query of ['a','b'])for(const [defs,call,re,id] of [
    ['','unknown(2.0)',/unknown function/,'E0206'],
    ['fn q()->bool{return true}','q()',/expected f32/,'E0203'],
    ['state value:f32=1.0\nfn read()->f32{return value}','read()',/reads state/,'E0240']
  ])rejects(defs+'\nnetwork n(){fixed a=2.0; node b; link l(a,b)='+call+';solve '+query+'}',re,id);
});

test('direct observations fold f32 constants without forming a spurious parallel sum or offset product',()=>{
  const c=build(`const boundary:f32=1.0
network n(){ fixed a=boundary+1.0; fixed b=0.0
 link x(a,b)=2e38 offset 2.0
 link y(a,b)=2e38 offset 2.0
 solve x,y,b
}
output z:f32=1.0
on tick(t){let r=n();z=r.x+r.y+r.b}`);
  const [plan]=c.report.networks;
  assert.ok(plan.constantResult);
  assert.equal(plan.generatedLocals,0);
  assert.equal(plan.systems[0].strategy,'direct');
  const p=instantiate(c);p.init();p.tick();
  assert.equal(p.state('main.z'),0);
});

test('coefficient guards and residual expose invalid domains and unresolved large common offsets',()=>{
  const source=`input v:f32=1.0
input s:f32=1.0
input g:f32=1.0
network n(v:f32,s:f32,g:f32){fixed ref=v;node x;link q(x,ref)=g/s; inject x=1.0;solve x,q}
output code:i32=0
output error:f32=0.0
output value:f32=0.0
on tick(t){let r=n(v,s,g);code=r.status;error=r.residual;value=r.x}`;
  for(const opt of [false,true]){
    const {step}=open(source,opt);
    assert.deepEqual(step(),{code:0,error:0,value:2});
    for(const [s,g,code] of [[0,1,2],[1,-1,2],[1,0,2],[1e-20,1e30,3]])
      assert.deepEqual(step({s,g}),{code,error:0,value:0});
    assert.deepEqual(step({s:1,g:1,v:2**30}),{code:4,error:1,value:0});
    assert.deepEqual(step({v:-1024}),{code:0,error:0,value:-1023});
  }
});

test('public networks compose with imported coefficients and @on_change. Unrelated changes do not trigger a solve',()=>{
  const mod=`use transfer from "std/transport"
pub network path(q:f32,h:f32){
 fixed a=0.0
 node x,y
 inject x=q
 link face(x,a)=transfer.film(h,0.125)
 link aside(y,a)=1.0
 solve x,face
}`;
  const program=`use law from "material.wl"
input load:f32=12.0
input h:f32=8.0
input other:i32=0
output result:f32=0.0
output updates:i32=0
@on_change fn refresh(){let r=law.path(load,h);result=r.x;updates+=1}
on start{refresh()}
on tick(t){refresh();refresh()}`;
  for(const opt of [true,false]){
    const {c,step}=open(program,opt,{'material.wl':mod});
    const [plan]=c.report.networks;
    assert.ok(c.report.dataOnly);
    assert.deepEqual(plan.systems.map(s=>s.unknown),[['x']]);
    assert.deepEqual(plan.systems[0].outputs,['x','face']);
    assert.deepEqual(c.report.onChange[0].inputs,['main.load','main.h']);
    assert.deepEqual(step({other:1}),{result:12,updates:1});
    assert.deepEqual(step({h:4}),{result:24,updates:2});
    assert.deepEqual(step({other:2}),{result:24,updates:2});
    assert.deepEqual(step({load:-2}),{result:-4,updates:3});
    assert.match(explainNetwork(plan),/face = transfer\.film\(h, 0\.125\) \* \(x - a\)/);
    assert.match(explainNetwork(plan),/\[x\] face = q/);
  }
});

test('discarded coefficients add no runtime guards or executable dependencies',()=>{
  const {step,c}=open(`network m(g:f32){fixed a=0.0;node b;link r(b,a)=g;solve a}
output code:i32=1
on tick(t){code=m(-1.0).status}`);
  assert.equal(step().code,0);
  assert.deepEqual(c.report.networks[0].dependencies,[]);
  assert.equal(c.report.networks[0].constantResult,true);
});

test('two independent original drafts compile without a camera and agree with the corrected submissions',()=>{
  for(const item of ['foyer','buffer']){
    const get=s=>readFileSync(new URL('./network-blind/'+item+s,import.meta.url),'utf8');
    const first=open(get('.draft.wl.txt')),final=open(get('.wl'));
    assert.equal(first.c.report.dataOnly,true);
    assert.ok(!final.c.report.dataOnly);
    assert.deepEqual(first.c.report.networks,final.c.report.networks);
    for(let i=0;i<8;i++)assert.deepEqual(first.step(),final.step());
  }
  for(const body of ['','on tick(t){}','fn unused(){value=1.0}']){
    const ds=diagnose('output value:f32=0.0\n'+body);
    assert.ok(ds.some(d=>d.code==='E0239'));
  }
});

test('reject direct and indirect coefficient recursion before executing generated code',()=>{
  for(const [helper,expr] of [['','n(p)'],['fn echo(p:f32)->f32{return n(p).x}','echo(p)']])
    rejects(helper+'\nnetwork n(p:f32){fixed g=0.0;node x;link arm(x,g)='+expr+';solve x}',/recursive network/);
});

test('constant conversions and nested WL helper arguments retain ordinary integer and vector semantics',()=>{
  for(const opt of [false,true]){
    const {step}=open(`const c:f32=f32(1/2)
const d:f32=f32(16777217-16777216)
network m(p:f32){
 fixed a=c
 fixed b=d
 fixed v=length(vec3(p,0.0,0.0))
 link edge(a,b)=f32(1/2)+1.0
 solve a,b,v,edge
}
output z:vec4=vec4(0.0)
on tick(t){let r=m(-2.0);z=vec4(r.a,r.b,r.v,r.edge)}`,opt);
    assert.deepEqual(step().z,[0,1,2,-1]);
  }
});

test('a small physical source survives two opposed inputs for either declaration order',()=>{
  for(const opt of [false,true])for(const order of [['mag','low','-mag'],['low','-mag','mag'],['mag','-mag','low']]){
    const {step}=open(`network n(mag:f32,low:f32){fixed ref=0.0;node x;link e(x,ref)=1.0
${order.map(x=>'inject x='+x).join('\n')}
 solve x,e}
input delta:f32=1.0
output z:vec4=vec4(0.0)
on tick(t){let r=n(16777216.0,delta);z=vec4(r.x,r.e,r.residual,f32(r.status))}`,opt);
    for(const delta of [1,-.25,0])assert.deepEqual(step({delta}).z,[delta,delta,0,0]);
  }
});

test('unrepresentable offset products and a lost offset load cannot report success',()=>{
  const {step}=open(`network n(ref:f32,g:f32,p:f32){
 fixed ground=ref
 node x
 link arm(x,ground)=g offset p
 solve x,arm
}
input ref:f32=0.0
input g:f32=1.0
input p:f32=1.0
output code:i32=0
on tick(t){code=n(ref,g,p).status}`);
  assert.equal(step().code,0);
  assert.equal(step({ref:16777216}).code,4);
  assert.equal(step({ref:0,g:1e-25,p:1e-25}).code,3);
  assert.equal(step({g:1,p:0}).code,0);
});

test('imprint morph requires an explicit finite positive time',()=>{
  for(const time of ['0s','-2ms','500','3deg','abc']){
    const ds=diagnose('imprint p[32] from "a.b" morph '+time+VIEW);
    assert.ok(ds.some(d=>d.message.includes('positive duration')),JSON.stringify(ds));
  }
});

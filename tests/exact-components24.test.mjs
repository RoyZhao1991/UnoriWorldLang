import test from 'node:test';
import assert from 'node:assert/strict';
import {build,run,diagnose,overlay,mem,VIEW} from './util.mjs';
import {checkOnly,createCheckSession} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

const shape=`fn corner(wide:bool,high:bool)->vec4{
  let edge=if wide {122} else {52}
  let height=if high {242} else {113}
  let delta=if wide {-4} else {if high {9} else {-3}}
  return (edge+2*delta,height,edge*delta,delta-height)
}`;
const explicit=shape.replace('(edge+2*delta,height,edge*delta,delta-height)',
  '(f32(edge+2*delta),f32(height),f32(edge*delta),f32(delta-height))');
const toggle=`
state index=0
output pos:vec4=(0,0,0,0)
on tick(dt){
  pos=corner(index%2==1,index>1)
  index+=1
}
sky(d){return corner(d.x>0.0,d.y>0.0).xyz}`;

test('branch bounds survive integer arithmetic for both Wasm and WGSL',()=>{
  for(const opt of [false,true]){
    const options={opt,portable:true,release:true};
    const a=build(shape+toggle,options),b=build(explicit+toggle,options);
    assert.equal(a.wgsl,b.wgsl);
    assert.deepEqual(a.wasm,b.wasm);
    assert.equal(webPage(a)===webPage(b),true);
    const p=run(shape+toggle,0,{opt});
    for(const [x,y,s] of [[52,113,-3],[122,113,-4],[52,242,9],[122,242,-4]]){
      p.tick();
      assert.deepEqual(p.state('main.pos'),[x+2*s,y,x*s,s-y]);
    }
  }
});

test('exact integer components keep condition effects and grouping',()=>{
  const text=`state seq=0
output out:vec4=(0,0,0,0)
fn advance()->bool{seq+=1;return seq%2==0}
on tick(dt){
  let x=if advance() {-3} else {9}
  out=(x,if advance() {x-1} else {4},if advance(){2}else{7},x)
}`;
  for(const opt of [false,true]){
    const p=run(text,1,{opt});
    assert.deepEqual(p.state('main.out'),[9,8,7,9]);
    assert.equal(p.state('main.seq'),3);
  }
});

test('exact proof accepts the endpoints and rejects unknown inputs or any overflowing intermediate',()=>{
  const p=run('output ans:vec3=(0,0,0)\non tick(dt){let x=if dt>0.0 {4096} else {-4096};ans=(x*x,-x*x,-0)}');
  assert.deepEqual(p.state('main.ans'),[16777216,-16777216,-0]);
  for(const expr of ['4097*4096','(16777216+1)-1','if b {42} else {16777217}',
      'if b {1} else {0xffffffff}','a','i32(1.0)','a*0','1/2','3%2','1<<2','unknownValue']){
    const s='state unknownValue=3\nfn v(a:i32,b:bool)->vec2{let t='+expr+';return (t,0)}';
    assert.ok(diagnose(s+VIEW).some(d=>d.code==='E0486'),expr);
  }
  for(const s of [
    'fn v()->vec2{var j=1;return (j,0)}',
    'fn v()->vec2{for j in 0..4 {let x:vec2=(j,0)};return (0,0)}',
    'fn n()->i32{return 3}\nfn v()->vec2{return (n(),0)}'
  ])assert.ok(diagnose(s+VIEW).some(d=>d.code==='E0486'),s);
});

test('component inference is local to the checked component and the current revision',()=>{
  const files={'main.wl':shape+VIEW};
  const opts={readFile:overlay(files),explain:true};
  const session=createCheckSession(mem,opts);
  for(const n of [52,52,16777216,16777217,52,52]){
    files['main.wl']=shape.replace('52',String(n))+VIEW;
    const d=session();
    assert.deepEqual(d.json(),checkOnly(mem,opts).json());
    assert.equal(d.json().some(x=>x.code==='E0486'),n!==52);
  }
  assert.ok(diagnose('fn n()->f32{let x=if true {2} else {1};return x}'+VIEW).some(d=>d.code==='E0203'));
  assert.ok(diagnose('fn v()->vec2{let x=1;return vec2(x,0.0)}'+VIEW).some(d=>d.code==='E0223'));
});

test('the exact interval also proves data-driven shader table indices',()=>{
  const formula=`const power:[f32]=["a":0.25,"b":0.5,"c":0.75,"d":1.0]
fn energy(x:bool,y:bool)->f32{
  let pair=if x {2} else {0}
  let offset=if y {1} else {0}
  return power[pair+offset]
}
sky(d){return vec3(energy(d.x>0.0,d.y>0.0))}
storage samples:[f32;4]
compute field(i) tick -> samples {return energy(i>=2,i%2==1)}
output values:vec4=(0,0,0,0)
on tick(dt){values=(energy(false,false),energy(false,true),energy(true,false),energy(true,true))}`;
  for(const opt of [true,false]){
    const p=run(formula,1,{opt});
    assert.deepEqual(p.state('main.values'),[.25,.5,.75,1]);
    const c=build(formula,{opt});
    assert.ok(c.meta.compute.jobs[0].code.length>0&&c.wgsl.length>0);
  }
  for(const bad of ['pair-offset','pair*2+offset','pair+16777216-16777216','pair/2','pair<<1']){
    const d=diagnose(formula.replace('[pair+offset]','['+bad+']')+VIEW);
    assert.ok(d.some(x=>x.code==='E0240'),bad+' '+JSON.stringify(d));
  }
  for(const bad of ['var pair','var offset']){
    const d=diagnose(formula.replace(bad.replace('var','let'),bad)+VIEW);
    assert.ok(d.some(x=>x.code==='E0240'));
  }
});

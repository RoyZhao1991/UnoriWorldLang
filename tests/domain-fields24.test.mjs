import assert from 'node:assert/strict';
import test from 'node:test';
import {build,run,diagnose,mem,overlay,VIEW} from './util.mjs';
import {createCheckSession,checkOnly} from '../src/compile.mjs';
import {explainImpact} from '../src/impact.mjs';
import {editSession} from '../src/edit-session.mjs';

const controls=`@range(-6,6,3) @keys("KeyD","KeyA") @reset("KeyR") state trim=0
@choices("明","暗") @keys("KeyM") state dark=false
@choices("甲","乙","丙") state channel=1
output slot=0
on tick(dt){
  slot=(trim-trim.min)/trim.step
  print("{trim.min} {trim.max} {trim.step} {trim.initial} / {dark.count} {channel.count} {channel.initial} / {slot}")
}`;

test('range coordinates and label counts follow one declaration, even across resets',()=>{
  for(const opt of [false,true]){
    const p=run(controls,0,{opt});
    for(const [k,value] of [['KeyA',1],['KeyA',0],['KeyA',0],['KeyD',1],['KeyR',2]]){
      p.key(k,1);p.key(k,0);p.tick();
      assert.deepEqual(p.drain().prints,['-6 6 3 0 / 2 3 1 / '+value]);
    }
  }
  const c=build(controls);
  const use=explainImpact(c.prog,c.diags,'channel').direct;
  assert.equal(use.length,1);
  assert.deepEqual(use[0].domain,[7]);
  assert.equal(use[0].read,undefined);
});

test('input contracts retain typed words including signed zero, indices and f32 rounding',()=>{
  const code=`input drive=0.5 with {min:0.1,max:0.9,step:0.2}
const channels:[i32]=[4,7,10,13]
input active=1 with {choices:channels.indices}
@range(-1.0,1.0,0.1) state y=-0.0
output limits=vec3(0.0)
output index=0
output signBit=0
on tick(dt){
  limits=vec3(drive.min,drive.max,drive.step)
  index=active.min+active.max+active.count+active.initial
  signBit=bits(y.initial)
}`;
  for(const opt of [false,true]){
    const p=run(code,1,{opt});
    assert.deepEqual(Array.from(p.state('main.limits')),[.1,.9,.2].map(Math.fround));
    assert.equal(p.state('main.index'),8);
    assert.equal(p.state('main.signBit'),-2147483648);
  }
});

test('pure and GPU uses expand into ordinary typed constants without state loads',()=>{
  const code=`@range(0.125,1.0,0.125) state k=0.5
fn width()->f32{return k.max-k.min}
sky(d){return vec3(width(),k.step,k.initial)}`;
  const direct=code.replace('k.max-k.min','1.0-0.125').replace('k.step,k.initial','0.125,0.5');
  for(const opt of [false,true]){
    const actual=build(code,{opt}),expected=build(direct,{opt});
    assert.equal(actual.wgsl,expected.wgsl);
    assert.equal(actual.prog.fns.find(f=>f.name==='width').direct.length,0);
  }
});

test('WGSL keeps the sign bit, full i32 minimum and a separate unary minus',()=>{
  const text=`@range(-1.5,1.5,0.25) state sample=-0.0
@range(-2147483648,2,1) state n=0
sky(d){return vec3(f32(bits(sample.initial)),-sample.min,f32(n.min))}`;
  const {wgsl}=build(text);
  assert.ok(wgsl.includes('bitcast<f32>(2147483648u)'));
  assert.ok(wgsl.includes('bitcast<i32>(2147483648u)'));
  assert.ok(wgsl.includes('(- -1.5f)'));
});

test('configured instances, declaration visibility and lexical lookup stay separate',()=>{
  const files={'dial.wl':`@option(1) pub const limit=3
@range(0,limit,1) pub state value=1`};
  const code=`use a from "dial.wl" with {limit:5}
use b from "dial.wl" with {limit:9}
struct Window{max:i32}
@range(0,6,1) state channel=2
fn limitOf(channel:Window)->i32{return channel.max}
on tick(dt){
  let local=limitOf(Window{max:7})
  print("{a.value.max} {b.value.max} {channel.max} {local}")
}`;
  const p=run(code,1,{},files);
  assert.deepEqual(p.drain().prints,['5 9 6 7']);
  const hidden={'dial.wl':files['dial.wl'].replace('pub state','state')};
  assert.ok(diagnose(code+VIEW,hidden).some(e=>e.code==='E0204'));
});

test('declaration metadata does not constrain program assignments or remove runtime checks',()=>{
  for(const opt of [false,true]){
    const p=run(`@range(0,1,1) state index=0
const weights:[i32]=[2,6]
output value=0
on tick(dt){index=index.max+1;value=weights[index]}`,0,{opt});
    assert.throws(()=>p.tick(),/index out of range/);
    const outside=run(`@choices("a","b") state mode=0
on tick(dt){mode=mode.count;print("{mode.label} {mode.count}")}`,1,{opt});
    assert.deepEqual(outside.drain().prints,['? 2']);
  }
});

test('closed-function reuse cannot retain metadata after a local or imported edit',()=>{
  const files={'main.wl':`use rack from "rack.wl"
@range(0,8,1) state dial=4
fn position()->i32{return rack.band.max+dial.max}
on tick(dt){print("{position()}")}`+VIEW,'rack.wl':'@range(0,9,1) pub state band=1'};
  const opts={readFile:overlay(files),semantic:true};
  const session=createCheckSession(mem,opts);
  for(const key of ['none','rack.wl','main.wl']){
    if(key!=='none')files[key]=files[key].replace(/@range\([^)]+\)/,'@choices("x","y","z","u","v")');
    const diags=session().json();
    assert.deepEqual(diags,checkOnly(mem,opts).json());
    const bad=diags.filter(e=>e.code==='E0481');
    assert.equal(bad.length,key==='none'?0:key==='rack.wl'?1:2);
    for(const item of bad)assert.ok(item.notes?.some(n=>n.message==='declared here'));
  }
});

test('unavailable fields and metadata assignments fail at the use site',()=>{
  for(const init of ['1.0/0.0','0.0/0.0','sin(0.5)']){
    const text='input x:f32='+init+' with {label:"x"}\nsky(d){return vec3(x.initial)}';
    assert.ok(diagnose(text+VIEW).some(d=>d.code==='E0481'&&d.help.includes('finite')));
  }
  for(const [decl,field] of [['@range(0,4,1) state x=2','count'],
    ['@choices("a","b") state x=1','step'],['input x=3 with {label:"Gain"}','max']]){
    const d=diagnose(decl+'\non tick(dt){print("{x.'+field+'}")}'+VIEW);
    assert.ok(d.some(e=>e.code==='E0481'&&e.line===2&&e.message.includes(field)),JSON.stringify(d));
  }
  assert.ok(diagnose('@range(0,4,1) state x=2\non tick(dt){x.max=4}'+VIEW).some(d=>d.severity==='error'));
});

test('declaration expressions identify the phase boundary without a spurious state read',()=>{
  for(const decl of ['@range(0,8,1) state dial=4','input dial=4 with {step:1}'])
    for(const use of ['const m:i32=dial.step','fn f(x:i32=dial.step)->i32{return x}']){
      const d=diagnose(decl+'\n'+use+VIEW).filter(e=>e.severity==='error');
      assert.deepEqual(d.map(e=>e.code),['E0481']);
      assert.ok(d[0].help.includes('independent constant'));
    }
});

test('edit context follows the symbol through the field even from the middle of an interpolation',()=>{
  const text='@range(0,8,1) state dial=4\non tick(dt){print("{dial.max}")}'+VIEW;
  const session=editSession(mem,{semantic:true,readFile:overlay({'main.wl':text})});
  const a=session({context:'dial'}).context;
  const b=session({context:{at:['main.wl',2,27]}}).context;
  assert.deepEqual(a.sites.map(s=>s.role),['definition','domain max']);
  assert.deepEqual(b.sites,a.sites);
  assert.equal(b.match,'reference');
});

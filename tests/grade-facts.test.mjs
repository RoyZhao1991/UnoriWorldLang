import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {mem,src,ROOT} from './util.mjs';

function scene(body='',prefix='',files={},options={}){
  const code=prefix+'\non view(a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)};'+body+'}\n';
  return compile(mem,{...src(code,files),...options});
}

// Inspect actual Wasm writes to the uniform block, including the next view
// after a conditional writer stops running. Slots 49 and 50 stay dynamic.
function views(c){
  const w=instantiate(c),base=c.meta.layout.frame.addr>>2;
  w.init();
  return a=>{
    w.view(a,320,180);
    return Array.from(w.f32.subarray(base+48,base+56));
  };
}
const balance=([exposure,,,saturation,r,g,b,fade])=>[exposure,saturation,r,g,b,fade];
const neutral=[1,1,1,1,1,0];

test('neutral balance leaves independent, varying grade channels intact',()=>{
  const body=`if a<0.5{grade{bloom:a,vignette:0.0,focus:2.0,blur:a}}
    else{set_grade(if a<0.8{Grade{vignette:a,bloom:0.0}}else{Grade{bloom:a,vignette:a}})}`;
  const c=scene(body),ref=scene(body,'',{},{gradeFacts:false});
  assert.equal(c.meta.neutralBalance,true);
  assert.ok(!ref.meta.neutralBalance);
  assert.equal(c.meta.dof,true);
  const actual=views(c),expected=views(ref);
  for(const [a,bloom,vignette] of [[0.25,0.25,0],[0.75,0,0.75],[0.875,0.875,0.875]]){
    const frame=actual(a);
    assert.deepEqual(frame,expected(a));
    assert.deepEqual(frame.slice(1,3),[bloom,vignette]);
    assert.deepEqual(balance(frame),neutral);
  }
});

test('each conditional grade writer vetoes specialization even when the first frame is neutral',()=>{
  for(const [field,value,changed] of [
    ['exposure','a',[0.75,1,1,1,1,0]],
    ['saturation','a',[1,0.75,1,1,1,0]],
    ['tint','vec3(a,0.5,1.0)',[1,1,0.75,0.5,1,0]],
    ['fade','a',[1,1,1,1,1,0.75]]
  ]){
    const c=scene(`if a>0.5{grade{${field}:${value}}}`);
    assert.ok(!c.meta.neutralBalance,field);
    const read=views(c);
    assert.deepEqual(balance(read(0)),neutral);
    assert.deepEqual(balance(read(0.75)),changed);
    assert.deepEqual(balance(read(0.25)),neutral);
  }
});

test('set_grade follows nested alternatives, mutable arguments and imported aliases',()=>{
  const cases=[
    scene('set_grade(if a<0.5{Grade{}}else{if a>0.8{Grade{bloom:a}}else{Grade{fade:a}}})'),
    scene('var g=Grade{};g.fade=a;set_grade(g)'),
    scene('other.apply(a)','use other from "other.wl"',{
      'other.wl':'use r from "std/rt"\npub fn apply(t:f32){r.set_grade(Grade{fade:t})}'
    })
  ];
  for(const c of cases){
    assert.ok(!c.meta.neutralBalance);
    assert.equal(views(c)(0.75)[7],0.75);
  }
});

test('an overridden default or a changed runtime writer invalidates the proof',()=>{
  const defaults=scene('','',{[ROOT+'/lib/core.wl']:s=>s.replace('exposure: f32 = 1.0','exposure: f32 = 2.0')});
  assert.equal(views(defaults)(0)[0],2);
  assert.ok(!defaults.meta.neutralBalance);
  const writer=scene('','',{[ROOT+'/lib/rt.wl']:s=>s.replace('frame[13] = vec4(g.tint, g.fade)','frame[13] = vec4(g.tint, 0.5)')});
  assert.equal(views(writer)(0)[7],0.5);
  assert.ok(!writer.meta.neutralBalance);
});

test('a different owner of the actual frame binding cannot inherit the stock balance',()=>{
  const c=scene('other.put(a)','use other from "std/other"',{
    [ROOT+'/lib/other.wl']:'@rt state frame:[vec4;28]=[vec4(0.0);28]\npub fn put(x:f32){frame[12]=vec4(x)}'
  });
  assert.equal(views(c)(0.75)[0],0.75);
  assert.ok(!c.meta.neutralBalance);
});

test('unoptimized and direct display outputs never request a grade specialization',()=>{
  assert.equal(scene().meta.neutralBalance,true);
  assert.ok(!scene('','',{},{opt:false}).meta.neutralBalance);
  const c=scene('',`use form from "std/form"
    mesh Box {form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
    material Ink display {surface(f){return Surface{albedo:#328baa,normal:f.normal}}}
    world {place Box with Ink at translate(vec3(0.0))}`);
  assert.equal(c.meta.output,'direct');
  assert.ok(!c.meta.neutralBalance);
});

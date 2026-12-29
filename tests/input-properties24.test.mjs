import assert from 'node:assert/strict';
import test from 'node:test';
import {build,run,diagnose,src,mem,overlay,VIEW} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {ports} from '../runtime/ports.js';
import {author,headless} from '../src/contracts.mjs';
import {explainImpact} from '../src/impact.mjs';
import {dependencies} from '../src/dependency-graph.mjs';

const panel=`input energy=0.7 with {label:"能量",min:0.1,max:0.7,step:0.1,unit:" kWh"}
input active=true with {label:"激活"}
input index=0 with {bind:"index"}
input speed=0 with {min:0,max:4,choices:[0,2,4],step:2}
output meter=0.0
on tick(dt){meter=if active {energy} else {0.0}}
presentation {
  chapters:[{id:"start",title:"{values.energy.label}",nodes:[
    {id:"energy",kind:"control",control:"energy",label:"指定文案",step:0.2},
    {id:"units",kind:"text",text:"{values.energy.label} · {values.energy.unit}"},
    {id:"value",kind:"metric",label:"{values.energy.label}",unit:"{values.energy.unit}",path:"outputs.meter"},
    {id:"action",kind:"action",action:"set",changes:{speed:2},label:"试验"}
  ]},{id:"end",title:"结束",set:{speed:4}}]
}`;

test('one input declares its control, clock, ranges and immutable hints',()=>{
  const c=compile(mem,src(panel)),p=c.meta.presentation;
  assert.deepEqual(Object.keys(p.controls),['energy','active','index','speed']);
  assert.deepEqual(p.controls.energy,{type:'f32',domain:'input',min:0.1,max:0.7,step:0.1,label:'能量',unit:' kWh'});
  assert.equal(p.controls.index.bind,'index');
  assert.equal(p.chapters[0].nodes[0].label,'指定文案');
  assert.equal(p.chapters[0].nodes[0].step,0.2);
  assert.deepEqual(p.outputHints,{'values.energy.label':'能量','values.energy.unit':' kWh'});
  const impact=explainImpact(c.prog,c.diags,'energy');
  assert.deepEqual(impact.sources.label,[{line:1,source:'input'}]);
  assert.deepEqual(impact.presentation.map(x=>x.id),['start','units','units','value','value']);
  const graph=dependencies(c.prog,c.diags);
  assert.equal(graph.through('energy','presentation.units').found,false);
  assert.equal(graph.through('energy','presentation.value').found,true);
});

test('changing a control preserves claims, clock writes, undo and unit checks',()=>{
  const {story,step}=headless(compile(mem,src(panel)));
  const {api,send}=story;
  const apply=(action,args)=>assert.equal(send(action,args).status,'applied');
  const deny=(action,args)=>assert.notEqual(send(action,args).status,'applied');
  apply('claim',{key:'energy'});
  apply('set',{changes:{energy:0.6}});
  step(1);
  assert.equal(api.state().outputs.meter,Math.fround(0.6));
  deny('set',{changes:{energy:0.5},units:{energy:'kWh'}});
  deny('set',{changes:{energy:1.0,active:false}});
  assert.equal(api.state().values.active,true);
  assert.equal(api.state().values.energy,Math.fround(0.6));
  deny('set',{changes:{speed:3}});
  deny('set',{changes:{index:1}});
  apply('release',{key:'energy'});
  apply('save',{key:'baseline'});
  apply('jump',{key:'end'});step(1);
  assert.equal(api.state().values.index,1);
  assert.equal(api.state().values.speed,4);
  apply('restore',{key:'baseline'});
  assert.equal(api.state().values.index,0);
  assert.equal(api.state().values.speed,0);
});

test('raw input remains host-owned and useful without a presentation',()=>{
  const code=`input mass=0.7 with {label:"质量",min:0.1,max:0.7,unit:"kg"}
on tick(dt){print("{mass.label} {mass.unit}")}`;
  const p=run(code);
  assert.deepEqual(p.drain().prints,['质量 kg']);
  const c=build(code),{exports:X}=new WebAssembly.Instance(new WebAssembly.Module(c.wasm));
  X.init();
  const io=ports({meta:c.meta,i32:new Int32Array(X.memory.buffer),f32:new Float32Array(X.memory.buffer)});
  io.api.write({mass:1.0});
  assert.equal(io.inputs().mass,1);
  assert.throws(()=>io.api.write({mass:'1'}),/expects f32/);
  assert.equal(c.report.domains[0].control.max,0.7);
  assert.ok(!c.meta.presentation);
  assert.match(JSON.stringify(diagnose(code+'\non start{mass=0.0}'+VIEW)),/read-only/);
  assert.match(JSON.stringify(diagnose('@keys("KeyM") input x=true'+VIEW)),/state or output/);
});

test('binding aliases are explicit and legacy controller properties remain readable',()=>{
  const program=`input paused=false
input phase=0
input readout=12.5
on tick(dt){print("{readout.label} {readout.unit}")}
presentation {controls:{phase:{bind:"index"},readout:{label:"أجر",unit:"¥"}},
  chapters:[{id:"x",title:"{values.readout.label}"}]}`;
  const c=compile(mem,src(program));
  assert.equal(c.meta.presentation.controls.paused.bind,undefined);
  assert.equal(c.meta.presentation.controls.phase.bind,'index');
  assert.equal(c.meta.presentation.outputHints['values.readout.label'],'أجر');
  const p=run(program);
  assert.deepEqual(p.drain().prints,['أجر ¥']);
});

test('input and explicit controller properties merge once or report both sites',()=>{
  const code=`input voltage=0.5 with {min:0,unit:"V",choices:[0.0,0.5,1.0]}
presentation {
 controls:{voltage:{min:0,max:1,label:"V₁",choices:[0,0.5,1]}},
 chapters:[{id:"one",title:"{values.voltage.label}"}]
}`;
  const c=compile(mem,src(code)),info=explainImpact(c.prog,c.diags,'voltage');
  assert.equal(c.meta.presentation.controls.voltage.label,'V₁');
  assert.deepEqual(info.sources.min,[{source:'input',line:1},{source:'presentation',line:3}]);
  assert.equal(info.domain.control.max,1);
  const ds=diagnose(code.replace('min:0,max:1','min:-1,max:1'));
  const conflict=ds.find(d=>d.code==='E0483'&&d.message.includes('conflicting min'));
  assert.equal(conflict.line,3);
  assert.equal(conflict.notes[0].line,1);
  const duplicates=diagnose(code.replace('[0,0.5,1]','[0,0.5]'));
  assert.match(JSON.stringify(duplicates),/conflicting choices/);
});

test('typos, impossible values, conflicting clock ownership and changes have local diagnostics',()=>{
  for(const [code,match] of [
    ['input x=1 with {labl:"X"}',/unknown input property/],
    ['input x=1 with {unit:2}',/string/],
    ['input x=0 with {min:0,min:1}',/duplicate/],
    ['input x=0 with {value:1}',/unknown input property/],
    ['input x=1 with {step:0}',/positive step/],
    ['input x=1 with {min:1.5}',/expects i32/],
    ['input x=1 with {min:2}',/initial value/],
    ['input x=0.0 with {min:1.0,max:1.00000001}',/round/],
    ['input x=0.0 with {choices:[0.0,1.0,1.00000001]}',/distinct/],
    ['input x=0 with {choices:[0,"bad"]}',/expects i32/],
    ['input x=0 with {bind:"time"}',/invalid clock/],
    ['input x=0.0 with {bind:"time"}',/requires a presentation/],
    ['input x=0 with {label:"X"}\non start{print("{x.unit}")}',/has no unit/],
    ['input x=0 with {unit:"kW"}\non start{print("{x.unit:.2}")}',/precision/],
    ['input x=vec2(1.0) with {min:0}',/bool, i32 or f32/],
    ['input x=true with {min:0}',/boolean control/],
    ['input x=true with {}',/expected input properties/],
    ['output x=0 with {label:"X"}',/expected/]
  ])assert.match(JSON.stringify(diagnose(code+VIEW)),match,code);
  for(const [old,replacement,match] of [
    ['{speed:2}','{speed:3}',/one of/],
    ['{speed:4}','{index:1}',/read only/],
    ['step:0.2','step:0',/positive step/],
    ['"energy",label:"指定文案"','"index",label:"指定文案"',/read only/],
    ['bind:"index"','bind:"index",min:0',/own domain/],
    ['bind:"index"','bind:"index",readonly:false',/read only/],
    ['label:"能量",','',/cannot derive/],
    ['chapters:[','tracks:[{control:"speed",mode:"step",keys:[[0,3]]}],chapters:[',/one of/]
  ])assert.match(JSON.stringify(diagnose(panel.replace(old,replacement))),match,old);
});

test('visible controls cannot offer invalid integer choices or erase an explicit local label',()=>{
  const code=panel.replace('control:"energy",label:"指定文案",step:0.2','control:"speed",label:"档位"');
  const c=compile(mem,src(code));
  assert.equal(c.meta.presentation.chapters[0].nodes[0].label,'档位');
  assert.match(JSON.stringify(diagnose(code.replace('step:2','step:1'))),/disallowed choice/);
  assert.match(JSON.stringify(diagnose(code.replace('0,2,4','0,4'))),/disallowed choice/);
  assert.match(JSON.stringify(diagnose(code.replace('max:4','max:2147483647'))),/disallowed choice/);
  assert.match(JSON.stringify(diagnose(code.replace('active=true with {','active=true with {choices:[true],')
    .replace('control:"speed"','control:"active"'))),/checkbox/);
});

test('targeted metadata edits preserve same-named view objects, exact spans and authored overrides',()=>{
  const files={'main.wl':panel};
  const input=author(mem,{read:overlay(files)});
  const field=input.edit('input.energy','label','電力');
  assert.equal(field.before,'"能量"');
  assert.equal(field.at.line,1);
  assert.equal(field.text,panel.replace('"能量"','"電力"'));
  assert.ok(input.refs('energy').some(v=>v.key==='input.energy.unit'&&v.line===1));
  assert.ok(input.refs('energy').some(v=>v.key==='chapters.0.nodes.1.text'));
  assert.ok(input.refs('meter').some(v=>v.key==='chapters.0.nodes.2.path'));
  const metric=author(mem,{read:overlay({'main.wl':panel.replace('outputs.meter','values.energy')})});
  assert.ok(metric.refs('energy').some(v=>v.key==='chapters.0.nodes.2.path'));
  assert.equal(input.edit('energy','label','取样').text,panel.replace('"指定文案"','"取样"'));
  assert.throws(()=>input.edit('input.energy','max',0.4),/initial value/);
  const raw='input x=0 with {unit:"kW"}'+VIEW;
  assert.equal(author(mem,{read:overlay({'main.wl':raw})}).edit('input.x','unit','W').text,raw.replace('"kW"','"W"'));
});

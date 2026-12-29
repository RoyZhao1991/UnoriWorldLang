import assert from 'node:assert/strict';
import test from 'node:test';
import {diagnose,src,mem,VIEW,overlay} from './util.mjs';
import {compile,createCheckSession,checkOnly} from '../src/compile.mjs';
import {headless} from '../src/contracts.mjs';
import {explainImpact} from '../src/impact.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const source=`input mode=0 with {choices:settings.indices,label:"材料"}
struct Stock{density:f32,gloss:f32}
const settings:[Stock]=[
  "铁":(7850.0,0.8),
  "铝":(2700.0,0.6),
]
output density=0.0
on tick(dt){density=settings[clamp(mode,0,len(settings)-1)].density}
presentation {chapters:[{id:"mass",title:"质量",nodes:[
  {id:"slide",kind:"control",control:"mode"},
  {id:"set",kind:"action",action:"set",changes:{mode:1},label:"铝"}
]}]}`;
const extended=source.replace('2700.0,0.6),','2700.0,0.6),\n  "钛":(4550.0,0.5),');
test('one new row extends bounds, choices and interactions, preserving raw port ownership',()=>{
  for(const code of [source,extended]){
    const n=code===source?2:3;
    const c=compile(mem,src(code));
    const ctrl=c.meta.presentation.controls.mode;
    assert.deepEqual(ctrl,{type:'i32',domain:'input',label:'材料',min:0,max:n-1,choices:n===2?[0,1]:[0,1,2]});
    const proof=explainImpact(c.prog,c.diags,'mode');
    assert.equal(proof.choiceSource.array,'main.settings');
    assert.equal(proof.choiceSource.count,n);
    assert.equal(proof.choiceSource.projection,'indices');
    assert.equal(proof.choiceSource.reference.line,1);
    assert.equal(proof.choiceSource.definition.line,3);
    assert.deepEqual(proof.sources.max,proof.sources.choices);
    const {story:{send,api},step}=headless(c);
    const set=mode=>send('set',{changes:{mode}}).status;
    assert.equal(set(n-1),'applied');
    step(1);assert.equal(api.state().outputs.density,n===2?2700:4550);
    assert.notEqual(set(n),'applied');
    assert.notEqual(set(-1),'applied');
    const p=instantiate(c);p.init();
    const raw=ports(p);
    raw.api.write({mode:208});p.tick();
    assert.equal(raw.inputs().mode,208);
    assert.equal(p.state('main.density'),n===2?2700:4550);
  }
});

test('qualified IDs and numeric options bind to the intended module instance',()=>{
  const code=`use data from "./types.wl"
input row=0 with {choices:data.rates.indices}
input raw=30 with {choices:data.indices}
input enabled=true with {choices:flags}
const flags:[bool]=[false,true]
presentation {chapters:[{id:"run",title:"试验"}]}`;
  const c=compile(mem,src(code,{'types.wl':`pub const rates:[f32]=[1.0,3.0]
pub const indices:[i32;3]=[10,20,30]`}));
  const d=c.meta.presentation.controls;
  assert.deepEqual(d.row.choices,[0,1]);
  assert.deepEqual(d.raw.choices,[10,20,30]);
  assert.deepEqual(d.enabled.choices,[false,true]);
  const proof=explainImpact(c.prog,c.diags,'raw').choiceSource;
  assert.equal(proof.array,'types.indices');
  assert.equal(proof.projection,'values');
});

test('literal f32 labels remain decimal control values while storage stays f32',()=>{
  const code=`const small=0.1
const rates:[f32;3]=[-small,small,0.5+0.25]
const alias:[f32;3]=rates
input rate=0.1 with {min:-0.1,max:0.75,choices:alias}
output echo=0.0
on tick(dt){echo=rate}
presentation {chapters:[{id:"run",title:"转速"}]}`;
  const c=compile(mem,src(code));
  assert.deepEqual(c.meta.presentation.controls.rate.choices,[-0.1,0.1,0.75]);
  const {story:{send,api},step}=headless(c);
  for(const rate of [-0.1,0.75,0.1]){
    assert.equal(send('set',{changes:{rate}}).status,'applied');step(1);
    assert.equal(api.state().outputs.echo,Math.fround(rate));
  }
  assert.notEqual(send('set',{changes:{rate:0.2}}).status,'applied');
});

test('projection failures keep diagnostics local and preserve explicit controls',()=>{
  for(const [decl,match] of [
    ['const a:[i32]=[3,5]\ninput n=1.0 with {choices:a.indices}',/i32 input/],
    ['const a:[i32]=[3,5]\ninput n=2 with {choices:a.indices}',/initial value/],
    ['const a:[i32]=[3,5]\ninput n=0 with {choices:a.indices,max:0}',/outside/],
    ['const a:[i32]=[3,5]\ninput n=0 with {choices:a}',/initial value/],
    ['const a:[f32]=[1.0,1.00000001]\ninput n=1.0 with {choices:a}',/distinct/],
    ['const a:[i32]=[1,2]\ninput n=1.0 with {choices:a}',/expected an array of f32/],
    ['const a:[i32;2]=[get(),2]\nfn get()->i32{return 1}\ninput n=1 with {choices:a}',/finite compile-time/],
    ['const a:[i32;2000000]=[1;2000000]\ninput n=0 with {choices:a.indices}',/explicit elements/],
    ['state a:[i32;2]=[2,4]\ninput n=0 with {choices:a.indices}',/constant array|simulation state/],
    ['input n=0 with {choices:missing.indices}',/unknown name/],
    ['const a:[i32]=[1,2]\ninput n=0 with {choices:a.indices,bind:"index"}',/clock supplies/],
    ['const a:[i32]=[1,2]\ninput n=0 with {choices:a.indices}\npresentation{controls:{n:{max:2}},chapters:[{id:"ok",title:"ok"}]}',/conflicting max/]
  ]){
    const ds=diagnose(decl+VIEW);
    assert.match(JSON.stringify(ds.filter(d=>d.severity==='error')),match,decl);
  }
});

test('cached checks discard obsolete array shape and source binding after an imported edit',()=>{
  const main='use data from "./data.wl"\ninput mode=1 with {choices:data.entries.indices}'+VIEW;
  const files={'main.wl':main},opts={readFile:overlay(files)},session=createCheckSession(mem,opts);
  for(const list of ['1,2','1','3,4,5','1,2']){
    files['data.wl']='pub const entries:[i32]=['+list+']';
    const next=session();assert.deepEqual(next.json(),checkOnly(mem,opts).json());
    assert.equal(!next.errors.length,list!=='1');
  }
});

test('index metadata is never proof of bounds for an unsupervised GPU read',()=>{
  const code=`input n=0 with {choices:colors.indices}
const colors:[vec3]=[#FF3333,#FFFF00]
uniform selected=0
on view(a){selected=n;camera{eye:vec3(0.0,1.0,3.0),look:vec3(0.0)}}
sky(d){return colors[selected]}`;
  assert.match(JSON.stringify(diagnose(code)),/without proven bounds/);
  const safe=code.replace('colors[selected]','colors[clamp(selected,0,1)]');
  assert.equal(compile(mem,src(safe)).diags.errors.length,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,mem,overlay,VIEW} from './util.mjs';
import {createCheckSession,checkOnly} from '../src/compile.mjs';
import {editSession} from '../src/edit-session.mjs';

const data=`struct Style { hold:f32=1.5, visible:bool=true }
struct Phase { style:Style, score:i32 }
const fallback:Style=Style{}
const stage:[Phase]=[
  first "准备":(fallback,3),
  second "运行":Phase{score:2+3,style:Style{visible:false,hold:3.25}}
]`;
const deck=`presentation{chapters:[
 for i in 0..len(stage){
   id:stage.names[i],title:stage.labels[i],duration:stage[i].style.hold,
   nodes:[{id:format("read{i}"),kind:"text",visible:stage[i].style.visible,text:"读数"}]
 }
]}`;

test('nested typed columns, defaults and reordered fields agree with hand-written lists',()=>{
  const explicit=`presentation{chapters:[
    {id:"first",title:"准备",duration:1.5,nodes:[{id:"read0",kind:"text",visible:true,text:"读数"}]},
    {id:"second",title:"运行",duration:3.25,nodes:[{id:"read1",kind:"text",visible:false,text:"读数"}]}
  ]}`;
  for(const opt of [false,true]){
    const a=build(data+'\n'+deck,{opt}),b=build(data+'\n'+explicit,{opt});
    assert.deepEqual(a.meta.presentation,b.meta.presentation);
    assert.deepEqual(a.wasm,b.wasm);
    const list=a.prog.main.decls.find(d=>d.name==='stage');
    assert.deepEqual(list.rowReferences.map(v=>v.kind),
      ['length','names','labels','values.style.hold','values.style.visible']);
  }
  const readFile=overlay({'main.wl':data+'\n'+deck+VIEW});
  const query=editSession(mem,{readFile})({context:'stage'}).context;
  assert.ok(query.ok);
  for(const field of ['stage[i].style.hold','stage[i].style.visible'])
    assert.ok(query.sites.some(s=>s.role==='static list'&&s.text===field));
});

test('live values, missing fields, invalid bounds and non-scalar projections never become metadata',()=>{
  const fail=(s,match)=>{
    const list=diagnose(s+VIEW);
    const d=list.find(item=>item.code==='E0489');
    assert.ok(d,JSON.stringify(list));
    assert.match(d.message,match);
  };
  const src=data+'\n'+deck;
  fail(src.replace('const stage','state stage'),/live/);
  for(const [expr,pattern] of [
    ['stage[i].style.other',/other/],['stage[i].score.hold',/hold/],
    ['stage[i].style',/scalar/],['stage[i+1].style.hold',/outside.*i=1/],
    ['stage.labels[i].x',/projected/],['stage[i].style.hold.x',/no record field/]
  ])fail(src.replace('stage[i].style.hold',expr),pattern);
});

test('imported record columns invalidate when only a declaration or default changes',()=>{
  const files={
    'main.wl':`use plan from "plan.wl"
presentation{chapters:[
  for j in 0..len(plan.steps){
    id:plan.steps.names[j],title:plan.steps.labels[j],
    duration:plan.steps[j].seconds,nodes:[{id:format("t{j}"),kind:"text",text:"现场"}]
  }
]}`+VIEW
  };
  const readFile=overlay(files),run=createCheckSession(mem,{readFile,semantic:true,contextCache:'checks'});
  for(const [name,n] of [['seconds',2],['seconds',4],['other',2],['seconds',3]]){
    files['plan.wl']=`struct Trial { ${name}:i32=${n} }
pub const steps:[Trial]=[a "甲":Trial{},b "乙":(8,)]`;
    const d=run();
    assert.deepEqual(d.json(),checkOnly(mem,{readFile}).json());
    if(name==='other'){
      assert.ok(d.errors.some(e=>e.code==='E0489'),d.render());
      continue;
    }
    assert.equal(d.errors.length,0,d.render());
    const ctx=run.context('plan.steps');
    assert.equal(ctx.incremental.contextReused,true);
    assert.deepEqual(ctx.context,createCheckSession(mem,{readFile}).context('plan.steps').context);
    const c=build(files['main.wl'].slice(0,-VIEW.length),{},files);
    assert.deepEqual(c.meta.presentation.chapters.map(x=>x.duration),[n,8]);
  }
});

test('finite value checks still apply to individual columns',()=>{
  const invalid=data.replace('hold:3.25','hold:1.0/0.0')+'\n'+deck;
  const errors=diagnose(invalid+VIEW);
  assert.ok(errors.some(e=>e.code==='E0485'&&/finite compile-time row/.test(e.message)),JSON.stringify(errors));
});

test('aliases can be chained, invalid initializers cannot escape into static values',()=>{
  const chained=data.replace('const stage', 'const alias:Style=fallback\nconst indirect:Style=alias\nconst stage')
    .replace('(fallback,3)','(indirect,3)');
  const chapter=build(chained+'\n'+deck).meta.presentation.chapters[0];
  assert.equal(chapter.duration,1.5);
  const malformed=[
    chained.replace('alias:Style=fallback','alias:Style=indirect'),
    chained.replace('style:Style, score:i32','other:Style, score:i32'),
    chained.replace('score:2+3','score:false')
  ];
  for(const source of malformed){
    const ds=diagnose(source+'\n'+deck+VIEW);
    assert.ok(ds.length>0);
  }
});

test('the target type checks expanded fields and rejects a non-positive duration',()=>{
  const bad=data.replace('hold:3.25','hold:-1.0')+'\n'+deck+VIEW;
  const ds=diagnose(bad);
  assert.ok(ds.some(d=>/duration/.test(d.message)),JSON.stringify(ds));
});

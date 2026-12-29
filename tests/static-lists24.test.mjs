import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,mem,overlay,VIEW} from './util.mjs';
import {editSession} from '../src/edit-session.mjs';
import {checkOnly,createCheckSession} from '../src/compile.mjs';
import {dependencies} from '../src/dependency-graph.mjs';
import {explainImpact} from '../src/impact.mjs';

const deck=(fields,vars='',more='')=>vars+`
presentation{chapters:[{id:"one",title:"One",nodes:[
  {id:"trace",kind:"chart",type:"bar",duration:0,fields:[${fields}]}${more}
]}]}`;
const input=`output values:[vec2]=[
  depot "仓库":(12,13),
  truck "在途":(1,2),
  dock "码头":(3,4),
]`;
const field='for j in 0..len(values){key:values.names[j],label:values.labels[j],path:values.paths[j]}';
const run=s=>build(s).meta.presentation.chapters[0].nodes[0];
const bad=(s,code='E0489',extra)=>{
  const ds=diagnose(s+VIEW,extra);
  const d=ds.find(d=>d.code===code);
  assert.ok(d,JSON.stringify({s,ds}));
  return d;
};

test('indices, row names, exact paths and ordinary bindings generate the same presentation metadata',()=>{
  const s=deck(field,input);
  const manual=deck(`{key:"depot",label:"仓库",path:"outputs.depot"},
    {key:"truck",label:"在途",path:"outputs.truck"},
    {key:"dock",label:"码头",path:"outputs.dock"}`,input);
  for(const opt of [true,false]){
    const a=build(s,{opt,release:true}),b=build(manual,{opt,release:true});
    assert.deepEqual(a.meta.presentation,b.meta.presentation);
    assert.deepEqual(a.wasm,b.wasm);
    const [record]=a.report.staticLists;
    assert.deepEqual([record.list,record.lo,record.hi,record.index,record.offset],
      ['chapters.0.nodes.0.fields',0,3,'j',0]);
    assert.deepEqual(explainImpact(a.prog,a.diags,'truck').rows.staticUses.map(u=>u.kind),
      ['length','names','labels','paths']);
    const g=dependencies(a.prog,a.diags);
    for(const item of ['depot','truck','dock'])assert.ok(g.through(item,'presentation.trace').found);
  }
});

test('the same expressions generate chapters, nested literals, components and arbitrary records',()=>{
  const s=input+`
const time:[f32]=[1.5,3.25,4.5]
const flags:[bool]=[true,false,true]
presentation{
  brand:format("{len(values)} 站"),
  chapters:[
    {id:"intro",title:"起点"},
    for i in 1..len(values)+1{
      id:values.names[i-1],title:values.labels[i-1],duration:time[i-1],nodes:[
        {id:format("read{i}"),kind:"text",text:binding(values[i-1].y),visible:flags[i-1]},
        {id:format("fixed{i}"),kind:"text",text:"{outputs.truck.0}"}
      ]
    },
    {id:"end",title:"终点",duration:5s,nodes:[{id:"final",kind:"text",text:binding(values[values.index.dock].x)}]}
  ]
}`;
  const c=build(s),p=c.meta.presentation;
  assert.equal(p.brand,'3 站');
  assert.deepEqual(p.chapters.map(n=>n.id),['intro','depot','truck','dock','end']);
  assert.equal(c.report.staticLists[0].offset,1);
  for(let i=1;i<=3;i++){
    const chapter=p.chapters[i];
    assert.equal(chapter.duration,[1.5,3.25,4.5][i-1]);
    assert.equal(chapter.nodes[0].visible,i!==2);
    assert.equal(chapter.nodes[0].id,'read'+i);
    assert.equal(chapter.nodes[0].text,'{outputs.'+chapter.id+'.1}');
    assert.equal(chapter.nodes[1].text,'{outputs.truck.0}');
  }
  assert.equal(p.chapters[4].nodes[0].text,'{outputs.dock.0}');
  const d=c.prog.main.decls.find(d=>d.k==='presentation');
  assert.equal(d.units.get('chapters.4.duration'),'s');
  const at=path=>c.diags.pos(d.spans.get(path)).line;
  assert.equal(at('chapters.1.nodes.0.text'),at('chapters.3.nodes.0.text'));
  const index=editSession(mem,{readFile:overlay({'main.wl':s+VIEW}),semantic:true});
  const query=index({context:{at:['main.wl',at('chapters.3.title'),42]}}).context;
  assert.ok(query.ok,JSON.stringify(query));
  const uses=index({context:'values'}).context;
  assert.ok(uses.sites.some(u=>u.role==='static list'));
  const last=s.replace('duration:5s','duration:5hz');
  assert.equal(bad(last,'E0270').line,at('chapters.4.duration'));
});

test('ordered list concatenation, reverse order, constants and checked arithmetic',()=>{
  const more='for k in 0..2{key:format("x{2-k}"),label:values.labels[len(values)-1-k],path:values.paths[(k*3+1)%2]}';
  const n=run(deck('{key:"first"},'+more+',{key:"next"},'+field,input)).fields;
  assert.deepEqual(n.map(x=>x.key),['first','x2','x1','next','depot','truck','dock']);
  assert.deepEqual(n.slice(1,3).map(x=>[x.label,x.path]),[['码头','outputs.truck'],['在途','outputs.depot']]);
  const last=deck('for i in -1..1{key:format("v{i+1}"),label:values.labels[1-i],ordinal:(4+i)/2}',input);
  assert.deepEqual(run(last).fields.map(x=>x.ordinal),[1,2]);
});

test('reacting to an edited import retains source identities and invalidates a removed label',()=>{
  const s=deck('for j in 0..len(t.items){key:t.items.names[j],label:t.items.labels[j],rank:t.items[j]}','use t from "defs.wl"');
  const files={'main.wl':s+VIEW,'defs.wl':''};
  const options={readFile:overlay(files),semantic:true};
  const check=createCheckSession(mem,options);
  const edit=editSession(mem,options);
  for(const rows of ['first "A":1,next "B":2','next "B":2,first "A":1','next:2,first:1','first "A":1']){
    files['defs.wl']='pub const items:[i32]=['+rows+']';
    const d=check();
    assert.deepEqual(d.json(),checkOnly(mem,options).json());
    if(!rows.includes('"')){
      assert.ok(d.errors.some(e=>e.code==='E0489'));
      continue;
    }
    const query=edit({context:'t.items'}).context;
    assert.ok(query.sites.some(x=>x.role==='static list'));
    const data=build(s,{},files).meta.presentation.chapters[0].nodes[0].fields;
    assert.equal(data[0].key,rows.split(' ')[0]);
    assert.equal(data.length,rows.split(',').length);
  }
  bad(s,'E0204',{'defs.wl':'const items:[i32]=[only "One":1]'});
});

test('no unchecked evaluation, hidden state snapshot, invalid component, or unbounded expansion',()=>{
  const make=expr=>deck('for j in 0..len(values){key:'+expr+'}',input);
  for(const expr of ['values[j]','values.names[-1]','values.labels[3-j]','binding(values[j].z)',
     'binding(values[j].xx)','binding(values)','binding(values[j].x+1)','format("{j/0}")',
     'format("{j:.1}")','values.keys[j]','values.names[j/0]','1.0+j','unknown(j)'])
    bad(make(expr));
  const d=bad(make('values.labels[j+1]'));
  assert.match(d.message,/index 3.*j=2/);
  bad(deck('for j in 0..3{key:values.labels[j]}','state values:[i32]=[a:1,b:2,c:3]'));
  bad(deck('for j in 0..2{key:values.paths[j]}','state values:[bool]=[a:true,b:false]'));
  bad(deck('for j in 0..1{key:binding(s[j])}','state s:[i32]=[x:2]'));
  bad(deck('for j in 0..1{key:c[j]}','state c:[i32]=[x:1]'));
  bad(deck('for j in 0..1{key:f(j)}','fn f(j:i32)->i32{return j}'));
  bad(deck('for j in 0..1{key:j.labels[j]}','const j:[i32]=[one "One":1]'));
  bad(deck('for j in 0..1{key:j.index.one}','const j:[i32]=[one:1]'));
  for(const bound of ['0','-1','4097','true','1.0','1000000','1/0','k','f()'])
    bad(deck('for j in 0..'+bound+'{key:j}','input k=1\nfn f()->i32{return 2}'));
  bad(deck('for j in 0..2{key:[for k in 0..2{v:k}]}'),'E0110');
  bad(deck('for j in 0..2{key:j,key:3}'),'E0110');
  bad(deck('for j in 0..2{__proto__:j}'),'E0110');
  bad(deck('for j in 0..4096{v:['+Array(16).fill('j').join(',')+']}'));
});

test('inline edits distinguish a generated reading from a later explicit sibling',async()=>{
  const {author}=await import('../src/contracts.mjs');
  const source=input+`
presentation{chapters:[{id:"one",title:"One",nodes:[
  for i in 0..len(values){id:values.names[i],kind:"text",text:binding(values[i].x)},
  {id:"footer",kind:"text",text:"Footer"}
]}]}`;
  const a=author(mem,{read:overlay({'main.wl':source})});
  assert.throws(()=>a.edit('truck','text','Override'),/shares a static list/);
  assert.equal(a.edit('footer','text','Next').text,source.replace('"Footer"','"Next"'));
  assert.equal(a.edit('footer','text','Next').key,'chapters.0.nodes.3.text');
  assert.ok(a.refs('truck').some(t=>t.key==='chapters.0.nodes.1.text'));
  assert.equal(a.position('chapters.0.nodes.3.text').line,source.split('\n').findIndex(l=>l.includes('Footer'))+1);
});

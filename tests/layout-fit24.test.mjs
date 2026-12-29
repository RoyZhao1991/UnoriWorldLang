import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,mem,src,diagnose,VIEW} from './util.mjs';
import {compile,createCheckSession} from '../src/compile.mjs';
import {runtimeSection,webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {fitInk} from '../runtime/fit-ink.js';
import {validate} from '../verify/index.mjs';

const presentation='presentation {chapters:[{id:"experiment",title:"测量",nodes:[{id:"left",kind:"text",text:"观察区域"}]}]}\n';
const program=presentation+`
uniform first=vec4(0.0)
uniform same=vec4(0.0)
uniform tall=vec4(0.0)
use frame from "frame.wl"
on view(_a){
  first=layout_fit(2.0)
  same=frame.chart()
  tall=layout_fit(1.0/2.0)
}`;
const helper='pub fn chart()->vec4{return layout_fit(8.0/4.0)}';
const build=(opt,release=false)=>compile(mem,{...src(program,{'frame.wl':helper}),opt,release,portable:true,verify:validate});

test('layout queries intern equal constants across functions and modules outside checkpoints',()=>{
  for(const opt of [false,true]){
    const c=build(opt),{layoutFits:slots,rewind}=c.meta;
    assert.deepEqual(c.diags.json(),[]);
    assert.ok(!opt||c.proof.ok);
    assert.deepEqual(slots.map(s=>s.ratio).sort(),[.5,2]);
    assert.equal(c.meta.imprints,undefined);
    assert.equal(c.report.layoutFits.length,2);
    assert.ok(slots.every(s=>s.addr+16<=rewind[0]&&s.addr%16===0));
    const p=instantiate(c);p.init();
    const initial=p.hash(),wide=[.5,.25,.5,.25],tall=[.125,0,.25,.5];
    for(const s of slots)p.f32.set(s.ratio===2?wide:tall,s.addr/4);
    p.view();
    for(const [name,v] of [['first',wide],['same',wide],['tall',tall]]){
      const i=c.prog.uniforms.find(u=>u.name===name).addr/4;
      assert.deepEqual([...p.f32.slice(i,i+4)],v);
    }
    assert.equal(p.hash(),initial);
  }
});
test('a plain layout query ships no glyph samplers or font kernels, with or without debug support',()=>{
  for(const release of [false,true]){
    const c=build(true,release);
    const page=webPage(c);
    assert.match(page,/function fitInk\(/);
    assert.doesNotMatch(page,/createImprint|inkWorkspace|inkProgram|inkLookahead|matchInk/);
    assert.ok(!page.includes('/*layoutslots:'));
    assert.ok(!page.includes('/*inkbindings:'));
  }
  const page=webPage(compile(mem,src(presentation+VIEW)));
  assert.doesNotMatch(page,/function fitInk\(|mountImprintView|layoutFits/);
});
test('the host measures all ratios after layout and before drawing, and only solves changed bounds',()=>{
  const view=readFileSync(join(ROOT,'runtime/imprint-view.js'),'utf8');
  // Exercise the same tree-shaking switches as the web build.
  const code=runtimeSection(runtimeSection(view,'inkbindings',false),'layoutslots',true);
  let solves=0,measures=0;
  const mount=Function('fitInk',code.replace(/^export /gm,'')+';return mountImprintView;')(
    (...args)=>{solves++;return fitInk(...args);});
  const box=(left,top,width,height)=>({left,top,width,height,bottom:top+height});
  const block=getBoundingClientRect=>({getBoundingClientRect});
  let width=100,covered=30,gutter=0,drawn=0;
  const stage=block(()=>box(10,20,width,100));
  const layout={head:block(()=>box(10,20,width,10)),nav:block(()=>box(10,110,width,10)),
    screen:{children:[block(()=>{measures++;return box(10,30,covered,80);})]},
    zones:()=>[box(10+width-gutter,30,gutter,80)]};
  const ui={layout,frame(preparing){assert.equal(preparing,true);drawn++;}};
  const prog={f32:new Float32Array(8),meta:{layoutFits:[{ratio:2,addr:0},{ratio:.5,addr:16}]},
    X:{view(){return [...prog.f32];}},story:{}};
  mount(stage,prog,ui);
  const frame=()=>prog.X.view();
  assert.deepEqual(frame(),[.3,.325,.7,.35,.3,.1,.4,.8].map(Math.fround));
  assert.deepEqual(frame(),[...prog.f32]);
  assert.equal(measures,2);
  assert.equal(solves,2);
  gutter=20;
  assert.deepEqual(frame().slice(0,4),[.3,.375,.5,.25].map(Math.fround));
  assert.equal(solves,4);
  covered=80;assert.ok(frame().every(v=>v===0));
  covered=30;gutter=0;assert.ok(frame()[2]>0);
  width=0;assert.ok(frame().every(v=>v===0));
  width=100;assert.ok(frame()[2]>0);
  assert.equal(drawn,7);
});
test('bad ratios, missing layout, simulation, initializers and shader use get local diagnostics',()=>{
  for(const arg of ['0.0','-2.0','1.0/0.0','2','x','true']){
    const d=diagnose(presentation+'input x=1.0\non view(_a){let _v=layout_fit('+arg+')}');
    assert.ok(d.some(e=>e.code==='E0470'&&e.message.includes('positive finite f32')&&e.line===3),JSON.stringify(d));
  }
  const f='fn query()->vec4{return layout_fit(1.0)}\n';
  assert.ok(diagnose(f+VIEW).some(e=>e.code==='E0470'&&e.message.includes('presentation')));
  for(const body of ['on tick(_dt){let _v=query()}','state x:vec4=query()','sky(_d){return query().xyz}']){
    const d=diagnose(presentation+f+body+VIEW);
    assert.ok(d.some(e=>e.code==='E0240'),JSON.stringify(d));
  }
  // The new lookup falls through after normal bindings for compatibility.
  assert.deepEqual(diagnose('fn layout_fit(x:i32)->i32{return x+1}\noutput y=0\non tick(_dt){y=layout_fit(y)}'+VIEW),[]);
});
test('incremental checks retain view effects and diagnose removing the presentation',()=>{
  const {readFile}=src(program,{'frame.wl':helper});
  let code=program;
  const run=createCheckSession(mem,{semantic:true,readFile:p=>p===mem?code:readFile(p)});
  assert.deepEqual(run().json(),[]);
  assert.deepEqual(run().json(),[]);
  code=program.replace(presentation,'');
  assert.ok(run().errors.some(e=>e.code==='E0470'));
  code=program;
  assert.deepEqual(run().json(),[]);
});

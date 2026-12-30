import assert from 'node:assert/strict';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {dependencies} from '../src/dependency-graph.mjs';
import {explainImpact} from '../src/impact.mjs';
import {decimalF32} from '../src/types.mjs';
import {mem,src,diagnose,rng} from './util.mjs';

const panel=`input power=0.3 with {label:"功率",min:0.1,max:0.9,step:0.2,unit:" W"}
input active=false with {label:"开关"}
const marks:[i32]=[3,5,8,13]
input row=1 with {choices:marks.indices}
@choices("轻","重") @keys("KeyC") output mode=1
@range(-3,3,1) @keys("ArrowUp","ArrowDown") output gain=0
presentation {chapters:[{id:"power",title:"额定 {values.power.initial}{values.power.unit}",nodes:[
  {id:"limits",kind:"text",text:"{values.power.label} {values.power.min}—{values.power.max} Δ{values.power.step}"},
  {id:"step",kind:"text",text:"{outputs.gain.min}—{outputs.gain.max} · {outputs.gain.step}"},
  {id:"mode",kind:"text",text:"{outputs.mode.label} / {outputs.mode.count}"},
  {id:"info",kind:"text",text:"{values.active.initial} {outputs.mode.initial}"},
  {id:"table",kind:"text",text:"{values.row.min}—{values.row.max} / {values.row.count}"}
]}]}`;

test('titles and nodes share typed declarations and keep the original data dependencies',()=>{
  for(const n of [4,5]){
    const c=compile(mem,src(n===4?panel:panel.replace('8,13]','8,13,21]')));
    const h=c.meta.presentation.outputHints;
    assert.deepEqual(h,{
      'values.power.initial':'0.3','values.power.unit':' W','values.power.label':'功率',
      'values.power.min':'0.1','values.power.max':'0.9','values.power.step':'0.2',
      'outputs.gain.min':'-3','outputs.gain.max':'3','outputs.gain.step':'1',
      'outputs.mode.label':['轻','重'],'outputs.mode.count':'2',
      'values.active.initial':'false','outputs.mode.initial':'1',
      'values.row.min':'0','values.row.max':String(n-1),'values.row.count':String(n)
    });
    const graph=dependencies(c.prog,c.diags);
    for(const [from,to] of [['power','limits'],['mode','info'],['gain','step'],['row','table']])
      assert.equal(graph.through(from,'presentation.'+to).found,false,from);
    assert.equal(graph.through('mode','presentation.mode').found,true);
    assert.deepEqual(explainImpact(c.prog,c.diags,'mode').presentation.map(h=>[h.id,h.field]),
      [['mode','label'],['mode','count'],['info','initial']]);
  }
});

test('display expressions report undeclared data even for a later presentation override',()=>{
  for(const [source,path] of [
    [panel.replace('outputs.gain.step','outputs.mode.step'),'outputs.mode.step'],
    [panel.replace('outputs.gain.max','outputs.missing.max'),'outputs.missing.max'],
    [panel.replace(',step:0.2','').replace('presentation {','presentation {controls:{power:{step:0.2}},'),'values.power.step']
  ]){
    const d=diagnose(source);
    assert.ok(d.some(e=>e.code==='E0270'&&e.message.includes('cannot derive '+path)),JSON.stringify(d));
  }
});

test('readable decimals retain finite f32 words, including subnormals and both zero signs',()=>{
  const next=rng(3707),a=new Uint32Array(1),f=new Float32Array(a.buffer);
  for(const word of [0,1,0x7fffff,0x800000,0x7f7fffff,0x80000000,0xff7fffff,
    ...Array.from({length:4096},()=>next()*4294967296)]){
    a[0]=word;
    const x=f[0];
    if(!Number.isFinite(x))continue;
    const decimal=decimalF32(x);
    f[0]=decimal;
    assert.equal(a[0],word>>>0);
  }
});

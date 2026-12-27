import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createChart } from '../runtime/charts.js';

const samples=JSON.parse(readFileSync(new URL('../examples/chartbook/samples.json',import.meta.url)));
// Browser tests cover SVG layout, native input and display. A small DOM substitute
// keeps all data-driven tests independent of a Chrome installation.
class Element {
  constructor(tag){this.localName=tag;this.attrs=new Map();this.children=[];this.style={};}
  get firstElementChild(){return this.children[0];}
  append(...children){for(const c of children){this.children.push(c);c.parent=this;}}
  remove(){this.parent.children=this.parent.children.filter(c=>c!==this);}
  getAttribute(k){return this.attrs.get(k)??null;}
  setAttribute(k,v){this.attrs.set(k,String(v));}
  removeAttribute(k){this.attrs.delete(k);}
  addEventListener(){}
  removeEventListener(){}
  *nodes(){yield this;for(const c of this.children)yield* c.nodes();}
}
function create(options){
  const div=new Element('div');
  div.clientWidth=760;div.clientHeight=440;
  div.ownerDocument={
    createElementNS:(_,tag)=>new Element(tag),
    createElement:()=>({getContext:()=>({measureText:str=>({width:str.length*9})})})
  };
  const chart=createChart(div,options);
  const all=(attr,v)=>[...div.nodes()].filter(n=>n.attrs.has(attr)&&(v==null||n.attrs.get(attr)===v));
  return {div,chart,all};
}
for(const sample of samples)test('chart geometry, values and labels: '+sample.type,()=>{
  const {chart,div,all}=create();
  chart.update(sample);
  const snap=chart.snapshot();
  assert.deepEqual(snap.keys,sample.rows.map(row=>row.key));
  for(const p of snap.points){
    const row=sample.rows.find(r=>r.key===p.key);
    const group=all('data-key',p.key)[0];
    assert.ok(group.getAttribute('aria-label').includes(row.label));
    for(const [j,value] of p.values.entries()){
      assert.equal(value,row[sample.series?.[j]?.key??sample.series?.[j]??'value']);
      assert.ok(group.getAttribute('aria-label').includes(String(value)));
    }
    assert.ok(group.children.length>1);
  }
  for(const n of div.nodes())for(const v of n.attrs.values())assert.doesNotMatch(v,/NaN|Infinity|undefined/);
  if(sample.links)assert.deepEqual(all('data-source').map(n=>n.getAttribute('data-target')),sample.links.map(e=>e.target));
  if(sample.type==='sankey'){
    const widths=all('data-source').map(n=>+n.getAttribute('stroke-width'));
    assert.ok(Math.abs(widths[0]/widths[1]-4)<1e-9);
  }
  chart.destroy();
  assert.equal(div.children.length,0);
});
test('keyed update survives reorders, partial writes, deletion, morph interruptions and drill',()=>{
  const messages=[];
  const {chart,all}=create({onChange:e=>messages.push(e)});
  const rows=[{key:'a',value:'9007199254740993.01'},{key:'b',value:10}];
  chart.update({type:'column',rows}).select('a').zoom(3);
  const group=all('data-key','a')[0], mark=all('data-mark','mark')[0];
  assert.equal(mark.getAttribute('data-value'),rows[0].value);
  chart.update({rows:rows.toReversed(),type:'line',duration:.2});
  assert.equal(chart.frame(.05),true);
  const x=mark.getAttribute('x');
  chart.update({type:'column',rows});
  assert.equal(mark.getAttribute('x'),x);
  chart.frame(.25);
  assert.equal(all('data-key','a')[0],group);
  assert.equal(all('data-mark','mark')[0],mark);
  assert.equal(chart.snapshot().selected,'a');
  chart.drill();assert.equal(messages.at(-1).row.value,'9007199254740993.01');
  chart.update({rows:rows.slice(1)});
  assert.equal(chart.snapshot().selected,null);
  assert.equal(all('data-key','a').length,0);
  chart.destroy();chart.destroy();
  assert.equal(chart.frame(.1),false);
  assert.throws(()=>chart.update({}),/destroyed/);
});
test('empty data, missing numbers, bad records, cycles and invalid dates leave recoverable state',()=>{
  const {chart,all}=create();
  chart.update({rows:[]});
  assert.equal(all('data-mark','empty')[0].textContent,'暂无数据');
  chart.update({rows:[{key:'a',value:null}]}).select('a');
  const prev=chart.snapshot();
  assert.ok(prev.diagnostics.includes('missing-value'));
  assert.deepEqual(prev.points[0].text,['—']);
  for(const attempt of [
    {rows:[{key:'a'},{key:'a'}]}, {rows:[{key:'v',value:Infinity}]},
    {rows:[{key:1,value:'123ab'}]}, {type:'pie',rows:[{key:'neg',value:-1}]},
    {type:'tree',rows:[{key:'p',parent:'q'},{key:'q',parent:'p'}]},
    {type:'network',links:[{source:'a',target:'missing'}]},
    {type:'timeline',rows:[{key:'x',start:'2023-02-29'}]},
    {type:'map',rows:[{key:'x',lon:0,lat:91,value:1}]}
  ]){
    assert.throws(()=>chart.update(attempt));
    assert.deepEqual(chart.snapshot(),prev);
  }
});
test('map with geographic boundaries and filled region uses both layers',()=>{
  const {chart,all}=create();
  const geometry={type:'Polygon',coordinates:[[[1,1],[2,4],[0,3],[1,1]]]};
  chart.update({type:'map',bounds:[0,0,5,5],features:[geometry],rows:[{key:'t',value:2,geometry}]});
  assert.equal(all('data-mark','region').length,1);
  assert.equal(all('data-mark','land0').length,1);
});

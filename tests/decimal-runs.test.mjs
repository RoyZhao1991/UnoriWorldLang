import test from 'node:test';
import assert from 'node:assert/strict';
import {fixedDisplay} from '../runtime/decimal-display.js';
import {createTypography} from '../runtime/typography.js';
import {mountImprintView} from '../runtime/imprint-view.js';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {diagnose,mem,src} from './util.mjs';

function reading(format='{decimals:1}',text='{outputs.angle}',chart=false){
  return 'output angle:f32=9.9\noutput flag:bool=true\n'+
    (chart?'imprint digits[96] from "copy.reading" to "bars.amount"\n':'')+
    'presentation {chapters:[{id:"one",title:"Angle",nodes:[{id:"copy",kind:"text",rich:[{id:"reading",text:"'+text+'",reserveDigits:4,format:'+format+'}]},'+
    '{id:"bars",kind:"chart",type:"column",rows:[{key:"amount",label:"Angle",value:"{outputs.angle}"}]}]}]}';
}

test('fixed precision, exact decimal strings, exponents, carry, signs and locales',()=>{
  const one={decimals:1};
  for(const [input,expected] of [
    ['-0','0.0'],['-0.049','0.0'],['-0.05','-0.1'],['9.9','9.9'],['9.95','10.0'],
    ['+9.95','+10.0'],['999.95','1,000.0'],['1.25e-2','0.0'],['-7.5e-2','-0.1'],
    ['—','—'],['',''],['x12','x12'],['Infinity','Infinity']
  ])assert.equal(fixedDisplay(input,one),expected);
  assert.equal(fixedDisplay('9007199254740993.125',{decimals:2,group:false}),'9007199254740993.13');
  assert.equal(fixedDisplay('1.005',{decimals:2}),'1.01');
  assert.equal(fixedDisplay('-.5',{decimals:0}),'-1');
  assert.equal(fixedDisplay('-0.0001',{decimals:0}),'0');
  assert.equal(fixedDisplay('1',{decimals:24}),'1.'+'0'.repeat(24));
  assert.equal(fixedDisplay('1234.56',{decimals:1,locale:'de-DE',prefix:'≈',suffix:' °C'}),'≈1.234,6 °C');
  assert.equal(fixedDisplay('1234567.8',{decimals:2,locale:'hi-IN'}),'12,34,567.80');
});

test('decimal precision and measurement types have field-level diagnostics',()=>{
  for(const fmt of ['{decimals:0}','{decimals:24,group:false}','{decimals:2,locale:"de-DE",minDigits:1}'])
    assert.deepEqual(diagnose(reading(fmt)),[]);
  for(const fmt of ['{decimals:25}','{decimals:-1}','{decimals:1.5}','{decimals:1s}','{decimals:true}',
      '{decimals:"1"}','{decimals:2,minDigits:3}','{decimals:2,minDigits:1s}','{decimals:1,group:1}','{decimals:1,prefix:2}',
      '{decimals:1,locale:"de_DE"}','{decimals:1,locale:false}']){
    const d=diagnose(reading(fmt));
    assert.ok(d.some(x=>x.code==='E0270'&&x.message.includes('rich.0.format.')),fmt+' '+JSON.stringify(d));
  }
  for(const text of ['{outputs.flag}','{outputs.missing}','{totals.notHere}','{compare.delta.missing}','{values.missing}','{unknown.field}','{outputs.angle.unit}','8 metres'])
    assert.ok(diagnose(reading(undefined,text)).some(d=>d.code==='E0270'&&d.message.includes('rich.0.text')));
});

test('manual and release payloads include precision only on demand and preserve the binding',()=>{
  for(const release of [false,true]){
    const build=(format,withChart)=>compile(mem,{...src(reading(format,undefined,withChart)),portable:true,release});
    const c=build('{decimals:1}',true);
    assert.equal(c.meta.imprints[0].text,'{outputs.angle}');
    const [copy,bars]=c.meta.presentation.chapters[0].nodes;
    assert.equal(copy.rich[0].text,bars.rows[0].value);
    const html=webPage(c);
    assert.equal((html.match(/function fixedDisplay\(/g)??[]).length,1);
    assert.equal(/decimal-display\.js|decimalimport:|decimalruns:/.test(html),false);
    assert.equal(/fixedDisplay|decimalFormatters|decimalruns:|decimalimport:/.test(webPage(build('{minDigits:1}',true))),false);
  }
});

test('a chart alone can request precision, with the same diagnostics and formatter',()=>{
  const example=fmt=>'presentation {chapters:[{id:"one",title:"Balance",nodes:['+
    '{id:"bars",kind:"chart",type:"bar",format:'+fmt+',unit:"kg",rows:[{key:"k",label:"mass",value:"9.95"}]}]}]}';
  const code=example('{decimals:1}');
  assert.deepEqual(diagnose(code),[]);
  assert.ok(diagnose(example('{decimals:1s}')).some(e=>e.code==='E0270'&&e.message.includes('nodes.0.format.decimals')));
  const c=compile(mem,{...src(code),portable:true,release:true});
  const html=webPage(c);
  assert.equal((html.match(/function fixedDisplay\(/g)??[]).length,1);
  assert.equal(/function createTypography\(|decimal-display\.js|decimalimport:|decimalruns:/.test(html),false);
  assert.equal(c.meta.presentation.chapters[0].nodes[0].rows[0].value,'9.95');
});

// A small DOM double checks the handoff independently of browser layout.
test('a raw reading can change without a glyph rebuild or loss of selection',t=>{
  const old={ResizeObserver:globalThis.ResizeObserver,createImprint:globalThis.createImprint};
  t.after(()=>{for(const [k,v] of Object.entries(old))if(v===undefined)delete globalThis[k];else globalThis[k]=v;});
  globalThis.ResizeObserver=class {observe(){}};
  const sampled=[];
  globalThis.createImprint=()=>el=>{
    sampled.push(el.textContent);
    return {status:1,clusters:el.textContent.length,points:new Float32Array([.5,.5,1,0])};
  };
  function element(){
    const attrs=new Map();
    return {style:{},dataset:{},children:[],append(x){this.children.push(x);},replaceChildren(){this.children=[];},
      setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),hasAttribute:k=>attrs.has(k),
      addEventListener(){},getBoundingClientRect:()=>({left:0,top:0,width:100,height:32})};
  }
  const stage=element(),owner=element(),chart=element(),mark=element();
  stage.ownerDocument={defaultView:{getComputedStyle:e=>e.style},createElement:element};
  const copy={rich:[{id:'reading',text:'{outputs.angle}',format:{decimals:1},reserveDigits:4}]};
  let value='9.9';
  const bind=()=>value;
  const update=createTypography(stage).mount(owner,copy,bind);
  const run=owner.children[0].children[0];
  owner.querySelector=()=>run;chart.dataset.chartType='column';chart.querySelector=()=>mark;mark.localName='rect';
  const addresses={points:0,box:16,target:32,selected:48,clusters:52,status:56};
  const f32=new Float32Array(16),prog={X:{view(){}},story:{notify(){}},i32:new Int32Array(f32.buffer),f32,
    meta:{imprints:[{name:'digits',owner:'copy',run:'reading',chart:'bars',key:'amount',count:1,addresses}]}};
  const ui={api:{diagnose:()=>[]},layout:{node:id=>id==='copy'?owner:chart,bind,selected:()=>'amount'},frame:update};
  mountImprintView(stage,prog,ui);
  for(const [next,shown,reads] of [['9.9','9.9',1],['9.91','9.9',1],['9.99','10.0',2],['-0.02','0.0',3]]){
    value=mark.dataset.value=next;prog.X.view();
    const s=ui.api.imprint('digits');
    assert.deepEqual([s.value,s.text,s.status,s.selected,s.reads,s.clusters],[next,shown,1,true,reads,shown.length]);
    assert.equal(owner.getAttribute('aria-label'),shown);
    assert.equal(run.style.minInlineSize,'4ch');
    assert.equal(run.style.fontVariantNumeric,'tabular-nums');
    assert.equal(run.getAttribute('aria-pressed'),'true');
  }
  assert.deepEqual(sampled,['9.9','10.0','0.0']);
  // The same rounded label does not excuse a mismatched underlying mark.
  value='-0.03';prog.X.view();
  assert.equal(ui.api.imprint('digits').status,-4);
});

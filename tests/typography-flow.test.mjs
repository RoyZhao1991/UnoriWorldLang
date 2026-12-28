import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paragraphBonds, createTypography } from '../runtime/typography.js';
import { diagnose } from './util.mjs';

const bonds=(text,units,atoms)=>paragraphBonds(text,units,atoms).map(([a,b])=>text.slice(a,b));
test('保留中文括号、连续标点、数字单位和完整字素',()=>{
  assert.deepEqual(bonds('当前吞吐（1,280.21 GB/s），持续运行 24 小时。'),['（1,280.21 GB/s），','24 小时。']);
  assert.deepEqual(bonds('温度 −12.5 °C\n总计３５％'),['−12.5 °C','３５％']);
  assert.deepEqual(bonds('欢迎「👩🏽‍💻」！读《e\u0301》'),['「👩🏽‍💻」！','《e\u0301》']);
  assert.deepEqual(bonds('3 A+B 与 2 件/小时。',['件','件/小时','A+B']),['3 A+B','2 件/小时。']);
  assert.deepEqual(bonds('2 miles 3\nkg 4\r\ns'),[]);
  assert.deepEqual(bonds('5\u202fkg 6.02e+23 次'),['5\u202fkg','6.02e+23 次']);
  assert.deepEqual(bonds('分批投产（12 台）。',[],[[0,2],[2,6]]),['投产（12 台）。']);
});

test('原生 .wl 声明检查与报错定位',()=>{
  const program=(flow,kind='text')=>'program "test" {}\npresentation {version:1,chapters:[{id:"demo",title:"标题",nodes:[{id:"copy",kind:"'+kind+'",flow:'+flow+',rich:[{text:"12 件/小时"}]}]}]}';
  for(const flow of ['{keepUnits:true,units:["件/小时"]}','{keepUnits:false}','{leading:1.5}'])
    assert.deepEqual(diagnose(program(flow)),[]);
  for(const flow of ['{keepUnits:"yes"}','{units:["台"]}','{keepUnits:true,units:[" "]}','{keepUnits:true,units:[2]}','{keepUnits:false,units:["台"]}']){
    assert.ok(diagnose(program(flow)).some(d=>d.code==='E0270'&&d.message.includes('nodes.0.flow.')));
  }
  assert.ok(diagnose(program('{keepUnits:true}','label')).some(d=>d.code==='E0270'&&d.message.includes('nodes.0.flow')));
});

test('数值保留宽度由有界整数指定，拒绝路径文字',()=>{
  const source=(value,path='')=>'program "test" {}\npresentation {version:1,chapters:[{id:"slide",title:"落点",nodes:[{id:"n",kind:"text",'+path+'rich:[{text:"42",reserveDigits:'+value+'}]}]}]}';
  for(const value of [1,2,32])assert.deepEqual(diagnose(source(value)),[]);
  for(const text of [0,33,1.5,'"3"',false].map(v=>source(v)).concat(source(3,'path:"M0,0 L100,0",')))
    assert.ok(diagnose(text).some(d=>d.code==='E0270'&&d.message.includes('rich.0.reserveDigits')));
});

// Only the tree operations used by mount(). Pixel geometry belongs to browser checks.
class Element {
  constructor(tag){this.tag=tag;this.style={};this.dataset={};this.attrs={};this.childNodes=[];}
  append(el){
    if(el.tag==='#fragment'){for(const n of [...el.childNodes])this.append(n);return;}
    if(el.parentNode){const old=el.parentNode.childNodes;old.splice(old.indexOf(el),1);}
    this.childNodes.push(el);el.parentNode=this;
  }
  replaceChildren(...nodes){
    for(const el of this.childNodes)el.parentNode=null;
    this.childNodes=[];this.raw='';
    for(const el of nodes)this.append(el);
  }
  set textContent(s){this.replaceChildren();this.raw=s;}
  get textContent(){return this.childNodes.length?this.childNodes.map(n=>n.textContent).join(''):this.raw??'';}
  setAttribute(k,v){this.attrs[k]=v;}
  cloneNode(){return Object.assign(new Element(this.tag),{dataset:{...this.dataset},style:{...this.style}});}
}
const tree=x=>[x,...x.childNodes.flatMap(tree)];
test('动态值与不同样式、逐字动画重排保持原文和无障碍标签',t=>{
  const old=globalThis.ResizeObserver;
  globalThis.ResizeObserver=class {observe(){}};
  t.after(()=>{if(old)globalThis.ResizeObserver=old;else delete globalThis.ResizeObserver;});
  const root=new Element('main'),x=new Element('div');
  root.ownerDocument={defaultView:{},createElement:n=>new Element(n),createDocumentFragment:()=>new Element('#fragment'),
    createTextNode:s=>Object.assign(new Element('#text'),{textContent:s})};
  root.append(x);
  let rate='1280.21';
  const render=createTypography(root).mount(x,{flow:{keepUnits:true},rich:[
    {text:'吞吐（'},{text:'{rate}',weight:700,format:{},reserveDigits:4},{text:' GB/s），持续 3 小时。',motion:{unit:'char'}}
  ]},v=>v==='{rate}'?rate:v);
  for(const [value,shown] of [['1280.21','1,280.21'],['7','7'],['17800','17,800']]){
    rate=value;render();
    assert.equal(x.textContent,'吞吐（'+shown+' GB/s），持续 3 小时。');
    assert.equal(x.attrs['aria-label'],x.textContent);
    const groups=tree(x).filter(n=>n.dataset.bond!==undefined);
    assert.deepEqual(groups.map(g=>g.textContent),['（'+shown+' GB/s），','3 小时。']);
    assert.ok(groups.every(g=>g.style.whiteSpace==='pre'&&g.style.display==='inline-block'));
    const number=tree(groups[0]).find(n=>n.style.fontWeight===700);
    assert.equal(number.textContent,shown);
    assert.equal(number.style.minInlineSize,'4ch');
    assert.equal(number.style.fontVariantNumeric,'tabular-nums');
    assert.equal(tree(groups[1]).filter(n=>n.dataset.unit==='char').length,4);
    render();
    assert.equal(tree(x).find(n=>n.dataset.bond!==undefined),groups[0]);
  }
});

test('超宽组合与子集缺字诊断带上位置和 Unicode 码位',t=>{
  const old=globalThis.ResizeObserver;
  globalThis.ResizeObserver=class {observe(){}};
  t.after(()=>{if(old)globalThis.ResizeObserver=old;else delete globalThis.ResizeObserver;});
  const root=new Element('main'),x=new Element('div');
  x.dataset.id='copy';root.append(x);
  const canvas={getContext:()=>({clearRect(){},fillRect(){},getImageData:()=>({data:[0,0,0]})})};
  root.ownerDocument={defaultView:{getComputedStyle:()=>({fontSize:'16px',fontFamily:'Body',backgroundColor:'rgb(255,255,255)'})},
    createElement:n=>n==='canvas'?canvas:new Element(n),createDocumentFragment:()=>new Element('#fragment')};
  const typography=createTypography(root,{fonts:[{family:'Body',coverage:'456 kg'}]});
  typography.mount(x,{flow:{keepUnits:true},text:'456 kg𠮷'},v=>v)();
  for(const el of tree(root)){
    el.getBoundingClientRect=()=>({x:0,y:0,width:45,height:60,right:45,bottom:60});
    el.getClientRects=()=>[el.getBoundingClientRect()];
    el.closest=q=>q==='[data-id]'?x:null;
    el.querySelector=()=>null;
    el.querySelectorAll=q=>q==='[data-bond]'?tree(el).filter(n=>n.dataset.bond!==undefined):
      q==='[data-run]'?tree(el).filter(n=>n.dataset.run!==undefined):[x];
    el.classList=[];el.classList.contains=()=>false;el.matches=()=>false;
    el.clientWidth=45;el.offsetWidth=70;
  }
  const issues=typography.diagnose();
  const width=issues.find(i=>i.code==='UNBREAKABLE'),glyph=issues.find(i=>i.code==='MISSING_GLYPH');
  assert.deepEqual([width.object,width.offset,width.text,width.limit,width.extent],['copy',0,'456 kg',45,70]);
  assert.deepEqual([glyph.font,glyph.run,glyph.missing,glyph.points],['Body','0',['𠮷'],['U+20BB7']]);
  x.childNodes[0].clientWidth=70;
  assert.ok(!typography.diagnose().some(i=>i.code==='UNBREAKABLE'));
});

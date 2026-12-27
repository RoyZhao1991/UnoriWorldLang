// Opt-in evidence generation. Ordinary test runs do not write into the checkout.
// WL_FINANCE_RECORD=1 node --test tests/annual-extra.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {randomInt} from 'node:crypto';
import {cpus,tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';
import {annualReference} from '../toolkits/ledger/reference.mjs';

const src=join(ROOT,'examples/annual/main.wl');
const path=join(ROOT,'examples/annual/ledger.json');
const base=JSON.parse(readFileSync(path));
const recording=process.env.WL_FINANCE_RECORD==='1';
const seed=Number(process.env.WL_FINANCE_SEED??(recording?randomInt(1,2147483646):1903817));
const identities=[['sales','priorRevenue','revenue'],['outlay','priorCost','cost'],['profit','priorProfit','profit']];
const frame='new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))';
const assertEqual=(a,b)=>assert.deepEqual(a,b);

test('06-A1: 12 fresh budgets, full and half-year, charts and labels, branch replay, offline reconnect and three viewports',async t=>{
  const report={test:'06-A1 F03',seed,mode:'release offline',node:process.version,cpu:cpus()[0].model,
    tolerance:{amount:'0',percent:'0',barHeight:.02,minimumPaintedBar:1},
    basis:'round half-even per row per half, in fen. Aggregate amounts before dividing. Rates are percentage points.',
    declarations:base,substitutions:[],viewports:[],events:[],boundaries:[]};
  const dir=mkdtempSync(join(tmpdir(),'wl-finance-'));
  const browser=await launch({developer:false,width:1280,height:720});
  t.after(async()=>{await browser.close();rmSync(dir,{recursive:true,force:true});});
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  report.browser=(await p.cdp('Browser.getVersion')).product;
  const load=async(name,spec)=>{
    const file=join(dir,name+'.html');
    writeFileSync(file,webPage(compile(src,{release:true,portable:true,
      readFile:spec?overlay({[path]:JSON.stringify(spec)}):undefined})));
    await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
    await p.until('location.href==='+JSON.stringify(pathToFileURL(file).href));
    await p.ready(30000);
    await p.ev(frame);
  };
  await load('baseline');
  const state=()=>p.ev('wl.io.state()');
  let serial=0,seq=base.source.version;
  const send=async(action,args={},status='applied')=>{
    const request={action,id:'finance-'+(++serial),source:'user',units:{rise:'%',firstShare:'%'},...args};
    const r=await p.ev(`(()=>{
      const {branch,revision,generation}=wl.io.state();
      return wl.io.command({branch,revision,generation,expires:Date.now()+30000,...${JSON.stringify(request)}})
    })()`);
    assert.equal(r.status,status,JSON.stringify(r));
    return r;
  };
  const version=n=>({id:base.source.id,version:n,asOf:new Date(Date.UTC(2026,0,1,0,0,n)).toISOString().replace('.000Z','Z')});
  const push=(data,changes)=>send('update',{data,changes,sourceVersion:version(++seq)});
  const jump=key=>send('jump',{key});
  const metric=k=>p.ev(`document.querySelector('[data-id="${k}"] .number span').textContent`);
  const series=k=>p.ev(`wl.io.chart("${k}")`);
  const inspect=async(rows,params,half)=>{
    const expected=annualReference(rows,params);
    const observed=await state();
    const current=observed.totals;
    const differences=Object.keys(expected).filter(k=>expected[k]!==current[k]);
    assertEqual(differences,[]);
    const labels=await p.ev(`Object.fromEntries([...document.querySelectorAll('.metric[data-id]')].map(el=>[el.dataset.id,el.querySelector('.number span').textContent]))`);
    const chart=await series(half?'h2':'years');
    const tooltip=await p.ev(`Object.fromEntries([...document.querySelectorAll('g[data-key]')].map(el=>[el.dataset.key,[el.getAttribute('aria-label'),el.querySelector('title')?.textContent]]))`);
    const wanted=half?[['baseProfit','baseProfit'],['profit','profit']]:identities;
    for(const [id,...fields] of wanted) {
      const mark=chart.points.find(r=>r.key===id);
      const labels=fields.map(k=>expected[k]);
      assertEqual(mark.values,labels);
      assertEqual(mark.text,labels);
      for (const s of tooltip[id])for(const text of labels)assert.ok(s.includes(text+'万元'),s);
    }
    assertEqual(labels,half?
      {remaining:expected.h2Cost,profit:expected.profit,delta:expected.delta}:
      {revenue:expected.revenue,cost:expected.cost,profit:expected.profit});
    const trace=await p.ev('wl.io.query({op:"trace",key:"profit"})');
    assert.equal(trace.value,expected.profit);
    assert.equal(trace.source.version,seq);
    return {params,source:observed.source,expected,observed:current,labels,
      plot:chart.points.map(m=>[m.key,...m.text]),tooltipMatched:true,differences};
  };
  const verifyAxis=async()=>{
    assert.ok(await p.until('!wl.io.chart("years").animating'));
    const data=await p.ev(`(()=>{
      const root=document.querySelector('[data-id=years] svg');
      const ticks=[...root.querySelectorAll('text')].filter(el=>!el.closest('[data-key]') && /^[-+0-9.]+(?:e[+-]?[0-9]+)?$/.test(el.textContent))
        .map(el=>[Number(el.textContent),Number(el.getAttribute('y'))]);
      const bars=[...root.querySelectorAll('rect[data-value]')].map(el=>[el.dataset.value,Number(el.getAttribute('height'))]);
      return {ticks,bars};
    })()`);
    assert.equal(data.bars.length,6);
    assert.ok(data.ticks.length>=2,JSON.stringify(data.ticks));
    const [a,b]=data.ticks;
    const k=Math.abs((b[1]-a[1])/(b[0]-a[0]));
    const errors=data.bars.map(([text,height])=>Math.abs(height-Math.max(1,Math.abs(Number(text))*k)));
    data.maxError=Math.max(...errors);
    assert.ok(data.maxError<=report.tolerance.barHeight,JSON.stringify(data));
    return data;
  };
  report.baselineAxis=await verifyAxis();
  const baselineRows=base.rows;
  await send('save',{key:'initial'});
  let x=seed;
  const next=()=>x=x*48271%2147483647;
  const money=(max,lower=0)=>String(lower+next()%max)+'.'+String(next()%1000000).padStart(6,'0');
  for(let i=0;i<12;i++){
    const rows=baselineRows.map(r=>({...r,priorRevenue:money(703,23),priorCost:money(489),
      revenue:money(987,121),baseCost:money(603,11)}));
    const rise=String(next()%30)+'.'+String(next()%10000).padStart(4,'0');
    const firstShare=String(10+next()%80)+'.'+String(next()%10000).padStart(4,'0');
    if(i)await jump('budget');
    const full={rise,firstShare,settled:false};
    await push({rows},full);
    const annual=await inspect(rows,full,false);
    const sample={rows,annual};
    if(i===0 || i===11)sample.axis=await verifyAxis();
    await jump('half');
    const mid={...full,settled:true};
    await send('set',{changes:mid});
    sample.mid=await inspect(rows,mid,true);
    const ref=annualReference(rows,{...mid,rise:'0'});
    assert.equal(sample.mid.observed.h1Cost,ref.h1Cost);
    report.substitutions.push(sample);
  }

  // Live edits, user selection, stable row keys and chart transition.
  await jump('regions');
  await push({rows:baselineRows},{rise:'0',settled:false,firstShare:'40'});
  await send('select',{key:'东区'});
  const group=async rows=>{
    const expected=annualReference(rows.filter(r=>r.region==='东区')).profit;
    const current=await state();
    assert.deepEqual(current.totals,annualReference(rows));
    assert.equal(current.source.version,seq);
    const c=await series('distribution');
    assert.equal(c.selected,'东区');
    assert.equal(current.selected,'东区');
    assert.equal(c.points.find(r=>r.key==='东区').text[0],expected);
    for(const m of c.points)assert.equal(m.text[0],annualReference(rows.filter(r=>r.region===m.key)).profit);
    return {version:seq,branch:current.branch,type:c.type,selected:c.selected,points:c.points,
      ids:rows.map(r=>r.id),totals:current.totals};
  };
  const changes=[];
  changes.push(await group(baselineRows));
  await send('save',{key:'edit'});
  await push({patch:[{id:'EA',baseCost:'300.000001'}]});
  const patched=[{...baselineRows[0],baseCost:'300.000001'},...baselineRows.slice(1)];
  changes.push(await group(patched));
  await push({remove:['WB']});
  changes.push(await group(patched.slice(0,3)));
  await push({insert:[baselineRows[3]]});
  changes.push(await group(patched));
  const reversed=[...baselineRows].reverse();
  await push({rows:reversed});
  await send('object',{key:'distribution',changes:{type:'line'}});
  changes.push(await group(reversed));
  assert.equal(changes.at(-1).type,'line');
  assert.ok(await p.until('!wl.io.chart("distribution").animating'));
  await send('restore',{key:'edit'});
  seq=(await state()).source.version;
  changes.push(await group(baselineRows));
  assert.equal(changes.at(-1).type,'column');
  report.reorder=changes;
  await send('filter',{value:{product:'A'}});
  report.filtered=await group(baselineRows.filter(r=>r.product==='A'));
  await send('filter',{value:{}});
  await group(baselineRows);
  async function drill(k){
    await p.ev(`document.querySelector('[data-key="${k}"]').focus()`);
    await p.cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter'});
    await p.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'});
  }
  report.drill=[];
  for(const [k,where] of [['东区',{region:'东区'}],['A',{region:'东区',product:'A'}],[null,{}]]){
    if(k)await drill(k);else await send('filter',{value:{}});
    const s=await state();
    const expected=annualReference(baselineRows.filter(r=>Object.entries(where).every(([key,v])=>r[key]===v)));
    assertEqual(s.filter,where);
    assertEqual(s.totals,expected);
    report.drill.push({where,expected:expected.profit,observed:s.totals.profit});
  }
  const dense=Array.from({length:96},(_,i)=>({...baselineRows[i%4],id:String(i),region:'示例区域分公司 · '+i}));
  await push({rows:dense});
  assert.ok(await p.until('!wl.io.chart("distribution").animating'));
  const denseChart=await series('distribution');
  const reduced=await p.ev(`[...document.querySelectorAll('[data-id=distribution] g[data-key]')].map(el=>({
    key:el.dataset.key,label:el.getAttribute('aria-label'),visible:!!el.querySelector('text')
  }))`);
  assert.equal(reduced.length,dense.length);
  for(const item of reduced){
    const wanted=annualReference(dense.filter(r=>r.region===item.key)).profit;
    assert.ok(item.label.includes(item.key)&&item.label.includes(wanted+'万元'),item.label);
  }
  report.density={count:reduced.length,labels:reduced.filter(r=>r.visible).length,diagnostics:denseChart.diagnostics};
  assert.ok(report.density.labels<report.density.count);
  await jump('budget');
  const huge=structuredClone(baselineRows);
  huge[0].revenue='100000001.000001';
  await push({rows:huge});
  const active=await state();
  await send('disconnect');
  assert.equal((await state()).source.status,'offline');
  for (const v of [seq-1,seq,seq+2]) {
    const r=await send('update',{sourceVersion:version(v),data:{remove:['EA']}},'rejected');
    assert.equal(r.code,'VERSION');
    report.events.push({v,result:r.code});
  }
  assert.deepEqual((await state()).totals,active.totals);
  for (const [width,height,dpr] of [[1280,720,1],[390,844,2],[1920,1080,1]]) {
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:false});
    await p.ev(frame);
    const inspection=await p.ev(`(()=>{
      const screen=document.querySelector('#story .screen');
      const fields=[...screen.querySelectorAll('.number')];
      const feed=document.querySelector('#story .brand > span:last-child');
      const bounds=fields.map(el=>{
        const r=el.getBoundingClientRect();
        return {text:el.textContent,left:Math.round(r.left),right:Math.round(r.right),width:el.clientWidth,overflow:el.scrollWidth-el.clientWidth};
      });
      return {bounds,feed:feed.innerText,feedVisible:feed.getBoundingClientRect().width>0,
        accessibleHeight:screen.scrollHeight<=screen.clientHeight+3||getComputedStyle(screen).overflowY==='auto',
        overflow:screen.scrollWidth-screen.clientWidth}
    })()`);
    report.viewports.push({width,height,dpr,...inspection});
    assert.ok(inspection.bounds.every(r=>r.left>=0&&r.right<=width+2&&r.overflow<3));
    assert.ok(inspection.overflow<3&&inspection.accessibleHeight,JSON.stringify(inspection));
    assert.ok(inspection.feedVisible&&inspection.feed.includes('离线快照')&&inspection.feed.includes(active.source.asOf));
    assert.equal(await metric('revenue'),'100001001.000001');
  }
  await send('set',{changes:{rise:'20'}});
  const local=await state();
  assertEqual(local.totals,annualReference(huge,{rise:'20'}));
  assert.equal(local.source.status,'offline');
  assert.equal(await metric('profit'),local.totals.profit);
  report.events.push({offline:true,source:local.source,rise:'20',profit:local.totals.profit});
  await push({patch:[{id:'EA',revenue:'500'}]},{rise:'0'});
  assert.equal((await state()).source.status,'live');
  assert.equal(await metric('revenue'),'1500');
  const before=await state();
  for (const [data,code] of [
    [{rows:{format:'table',data:[['id','product']]}},'FIELD'],
    [{patch:[{id:'EA',baseCost:null}]},'MISSING'],
    [{insert:[baselineRows[0]]},'DUPLICATE'],
    [{patch:[{id:'EA',baseCost:{value:'100',unit:'元'}}]},'UNIT'],
    [{patch:[{id:'EA',baseCost:'1'+'0'.repeat(33)}]},'OVERFLOW'],
    [{patch:[{id:'EA',revenue:'0.0000001'}]},'SCALE']
  ]) {
    const r=await send('update',{data,changes:{rise:'20'}},'rejected');
    assert.equal(r.code,code);
    assert.deepEqual((await state()).totals,before.totals);
    assert.equal((await state()).dataVersion,before.dataVersion);
    report.boundaries.push({data,code:r.code,reason:r.reason});
  }
  await push({rows:[]});
  assert.equal(await metric('revenue'),'—');
  assert.equal((await state()).totals.profit,null);
  assert.ok((await series('years')).diagnostics.includes('missing-value'));
  report.boundaries.push({rows:0,profit:null,display:'—',chart:'missing-value'});
  const zeros=baselineRows.map(r=>({...r,priorRevenue:r.priorCost,revenue:'0'}));
  await push({rows:zeros});
  const z=(await state()).totals;
  assert.equal(z.growth,null);assert.equal(z.margin,null);
  report.boundaries.push({rows:zeros,margin:z.margin,growth:z.growth});
  await send('restore',{key:'initial'});
  await jump('compare');
  await send('save',{key:'S0'});
  await send('fork',{key:'scenario'});
  await send('set',{changes:{rise:'20'}});
  const pair=await p.ev(`[...document.querySelectorAll('[data-id=compareValues] .number')].map(el=>el.textContent)`);
  assertEqual(pair,['500','300','-200']);
  report.comparison=pair;
  await send('restore',{key:'S0'});
  assert.equal((await state()).totals.profit,'500');

  // Replacement at compile time as well as through the running release.
  const fromFile=structuredClone(base);
  fromFile.rows=[{...base.rows[0],revenue:'100000001'}];
  await load('substituted',fromFile);
  assert.equal(await metric('revenue'),'100000001');
  assert.equal(await p.ev('wl.io.query({op:"rows"})[0].revenue'),'100000001');
  const roundTrip=[];
  for(const v of ['100000002','100000001']) {
    const want=v;
    await send('update',{data:{patch:[{id:'EA',revenue:v}]}});
    const text=await metric('revenue');
    const s=await state();
    const graph=(await series('years')).points.find(r=>r.key==='sales');
    assertEqual([text,s.totals.revenue,graph.values[1],graph.text[1]],Array(4).fill(want));
    roundTrip.push({input:v,expected:want,text,output:s.totals.revenue,tooltip:graph.text[1]});
  }
  report.fileRoundTrip=roundTrip;
  report.errors=p.errors();
  assertEqual(report.errors,[]);
  if(recording) {
    const audit=JSON.parse(execFileSync(process.execPath,[join(ROOT,'toolkits/ledger/audit.mjs'),'--bench'],{encoding:'utf8'}));
    report.baseline={count:audit.scenarios.length,errors:audit.scenarios.filter(s=>s.differences.length)};
    report.benchmark=audit.benchmark;
    writeFileSync(join(ROOT,'evidence/story/finance.json'),JSON.stringify(report,null,2)+'\n');
  }
  t.diagnostic(JSON.stringify({seed,substitutions:report.substitutions.length,views:report.viewports.length}));
});

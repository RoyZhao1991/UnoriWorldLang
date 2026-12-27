import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('M2 V02 B1-B4 on an offline release with only public operations and visible labels',async t=>{
  const browser=await launch({developer:false,width:1280,height:720});
  const dir=mkdtempSync(join(tmpdir(),'wl-year-'));
  t.after(async()=>{await browser.close();rmSync(dir,{recursive:true,force:true});});
  const annual=resolve(ROOT,'examples/annual/main.wl'),src=resolve(ROOT,'examples/annual/ledger.json');
  const make=async(file,readFile)=>{
    const path=join(dir,file+'.html');
    writeFileSync(path,webPage(compile(annual,{readFile,portable:true,release:true})));
    const p=await browser.page('about:blank');await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href});await p.ready();
    assert.equal(await p.ev('wl.prog===undefined && wl.step===undefined'),true);
    return p;
  };
  const p=await make('report');
  const state=()=>p.ev('wl.io.state()'),next=async(action,key,args={})=>{
    const {generation,revision,branch}=await state();
    return {id:crypto.randomUUID(),source:'user',branch,generation,revision,expires:Date.now()+60000,units:{rise:'%'},action,key,...args};
  };
  const req=m=>p.ev('wl.io.command('+JSON.stringify(m)+')');
  const send=async(...args)=>{const m=await next(...args),r=await req(m);assert.equal(r.status,'applied',JSON.stringify(r));return r;};
  const visible=()=>p.ev('document.querySelector("[data-id=profit] .number span").textContent');
  const untouched=await state();
  for(const type of ['scatter','timeline']){
    const r=await req(await next('object','years',{changes:{type}}));
    assert.equal(r.code,'FIELD');assert.equal(r.revision,untouched.revision);
    assert.equal(await p.ev('wl.io.chart("years").points.length'),3);
  }
  await send('save','S0');await send('jump','regions');
  await send('filter',null,{value:{region:'东区'}});assert.equal((await state()).totals.profit,'350');
  await send('filter',null,{value:{region:'东区',product:'A'}});assert.equal((await state()).totals.profit,'200');
  await send('filter',null,{value:{}});await send('jump','half',{at:1});
  await send('select','EA');await send('save','S1');await send('pause');const s=await state();
  await p.ev('new Promise(r=>setTimeout(r,160))');
  assert.equal((await state()).time,s.time);assert.notEqual((await state()).outputs.spin,s.outputs.spin);
  await send('grant','rise');await send('claim','rise');
  await send('set',null,{changes:{rise:'10'}});
  const ai=await next('set',null,{changes:{rise:'20'},source:'ai'});
  assert.equal((await req(ai)).code,'CONFLICT');
  assert.equal(await visible(),'440');assert.equal((await state()).totals.h2Cost,'660');
  await send('release','rise');await send('claim','rise',{source:'ai'});
  const valid=await next('set',null,{changes:{rise:'20'},source:'ai'});
  assert.equal((await req(valid)).totals.profit,'380');assert.equal((await req(valid)).code,'DUPLICATE');
  assert.equal(await visible(),'380');
  assert.equal(await p.ev('wl.io.chart("h2").points.find(r=>r.key==="profit").text[0]'),'380');
  await send('release','rise',{source:'ai'});
  const wrong=await next('set',null,{changes:{rise:'13',settled:1}});
  assert.equal((await req(wrong)).status,'rejected');assert.equal(await visible(),'380');
  await send('set',null,{changes:{rise:'7'}});assert.equal(await visible(),'458');
  await send('restore','S0');await send('fork','future');
  for(const [rise,want] of [['7','430'],['20','300'],['10','400']]){
    await send('set',null,{changes:{rise}});assert.equal(await visible(),want);assert.equal((await state()).compare.base.profit,'500');
  }
  const late=await next('set',null,{changes:{rise:'75'}});
  await send('restore','S1');
  assert.equal((await req(late)).code,'STALE');assert.equal(await visible(),'500');
  const restored=await state();for(const k of ['tracks','time','chapter','selected','focus','owners','filter','totals'])assert.deepEqual(restored[k],s[k],k);
  await send('claim','dolly');await send('set',null,{changes:{dolly:1}});await send('release','dolly');
  assert.equal((await state()).tracks.dolly.position,s.tracks.dolly.position);
  assert.deepEqual(p.errors(),[]);await p.close();
  const changed=JSON.parse(readFileSync(src));
  changed.rows[0].revenue='100000001';changed.rows[0].baseCost='301.1845';
  const q=await make('changed',overlay({[src]:JSON.stringify(changed)}));
  const exact=await q.ev('wl.io.query({op:"rows"})[0].revenue');
  assert.equal(exact,'100000001');assert.equal(await q.ev('document.querySelector("[data-id=revenue] .number span").textContent'),'100001001');
  assert.deepEqual(q.errors(),[]);
});

test('release shows first input and dynamic output, clears overrides on restore',async t=>{
  const b=await launch({developer:false,width:1280,height:720});
  const dir=mkdtempSync(join(tmpdir(),'wl-first-input-'));
  t.after(async()=>{await b.close();rmSync(dir,{recursive:true,force:true});});
  const file=join(dir,'main.wl'),html=join(dir,'index.html');
  writeFileSync(file,`input rise:i32=0
output profit:i32=500
on tick(dt){profit=1500-(1000+10*rise)}
presentation {controls:{rise:{min:0,max:30,unit:"%"}},chapters:[
{id:"start",title:"预算",nodes:[
{kind:"text",id:"result",text:"全年利润 {outputs.profit} 万元"},
{kind:"control",id:"slider",control:"rise",label:"成本涨幅"}
]}]}`);
  writeFileSync(html,webPage(compile(file,{portable:true,release:true})));
  const p=await b.page(pathToFileURL(html).href);await p.ready();
  assert.equal(await p.ev(`(()=>{const e=document.querySelector('[data-id=slider] input');e.value=20;e.dispatchEvent(new Event('input'));return wl.io.state().values.rise})()`),20);
  assert.equal(await p.ev(`(async()=>{const e=document.querySelector('[data-id=result]');for(let i=0;i<50&&!e.textContent.includes('300');i++)await new Promise(requestAnimationFrame);return e.textContent})()`),'全年利润 300 万元');
  const act=(action,args)=>p.ev(`(()=>{const {revision,branch,generation}=wl.io.state();return wl.io.command({id:'${action}',source:'user',action:'${action}',revision,branch,generation,expires:Date.now()+30000,...${JSON.stringify(args)}}).status})()`);
  assert.equal(await act('object',{key:'result',changes:{scale:2,angle:32,position:[6,12],opacity:0.3}}),'applied');
  const styles=()=>p.ev(`(()=>{const e=document.querySelector('[data-id=result]').style;return [e.scale,e.rotate,e.translate,e.opacity]})()`);
  assert.deepEqual(await styles(),['2','32deg','6px 12px','0.3']);
  assert.equal(await act('reset',{}),'applied');assert.deepEqual(await styles(),['','','','']);
  assert.deepEqual(p.errors(),[]);await p.close();
});

test('06.04.02 + .07 one selected datum drives geometry, material, particles and text atomically',async t=>{
  const b=await launch({width:1280,height:720,developer:false});
  const dir=mkdtempSync(join(tmpdir(),'wl-linked-'));
  t.after(async()=>{await b.close();rmSync(dir,{recursive:true,force:true});});
  const html=join(dir,'index.html');
  writeFileSync(html,webPage(compile(join(ROOT,'examples/linked/main.wl'),{portable:true,release:true})));
  const p=await b.page(pathToFileURL(html).href);await p.ready();
  assert.ok(await p.until("wl.io.state().outputs.height<0.84"));
  const before=await p.ev('wl.io.state().outputs');
  const select=async key=>{
    const [x,y]=await p.ev(`(()=>{const b=document.querySelector('[data-key="${key}"] [data-mark=mark]').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()`);
    await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
    await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
  };
  await select('b');
  assert.ok(await p.until('wl.io.state().outputs.dots===88'));
  const after=await p.ev('wl.io.state()');
  assert.equal(after.selected,'b');assert.equal(after.values.demand,88);
  assert.ok(after.outputs.height>before.height*2);assert.ok(after.outputs.tint[0]>before.tint[0]);
  assert.match(await p.ev('document.querySelector("[data-id=reading]").textContent'),/88 MW/);
  assert.equal(await p.ev(`(()=>{const {revision,branch,generation}=wl.io.state();return wl.io.command({id:'bad',source:'user',action:'select',key:'c',changes:{demand:101},units:{demand:'MW'},revision,branch,generation,expires:Date.now()+5000}).status})()`),'rejected');
  assert.equal(await p.ev('wl.io.state().selected'),'b');
  await select('c');assert.ok(await p.until('wl.io.state().outputs.dots===59'));
  assert.deepEqual(p.errors(),[]);await p.close();
});

test('light feature layout never adds a dark scrim under dark navigation and copy',async t=>{
 const b=await launch({developer:false,width:1280,height:720});
 const dir=mkdtempSync(join(tmpdir(),'wl-light-'));
 t.after(async()=>{await b.close();rmSync(dir,{recursive:true,force:true});});
 const f=join(dir,'main.wl'),html=join(dir,'page.html');
 writeFileSync(f,'presentation {theme:"light",chapters:[{id:"test",title:"明亮主题",layout:"feature"}]}');
 writeFileSync(html,webPage(compile(f,{portable:true,release:true})));
 const p=await b.page(pathToFileURL(html).href);await p.ready();
 for(const [width,height] of [[1280,720],[390,844]]){
  await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  assert.equal(await p.ev('getComputedStyle(document.querySelector("#story"),"::before").content'),'none');
 }
 await p.close();
});

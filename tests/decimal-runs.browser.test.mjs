import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';

const source=`
input value:f32=9.9
input picked:f32=0.0
output angle:f32=0.0
imprint digits[96] from "copy.reading" to "bars.amount"
presentation {version:1,lang:"zh-CN",chapters:[{id:"read",title:"温度",nodes:[
  {id:"copy",kind:"text",flow:{keepUnits:true},rich:[
    {text:"读数（"},{id:"reading",text:"{outputs.angle}",format:{decimals:1},reserveDigits:4},
    {text:" °C），"},{id:"local",text:"{outputs.angle}",format:{decimals:1,locale:"de-DE"}}]},
  {id:"bars",kind:"chart",type:"column",duration:0,unit:"°C",format:{decimals:1},
    select:{field:"value",control:"picked"},rows:[
    {key:"amount",label:"温度",value:"{outputs.angle}"}]}
]}]}
on start {angle=value}
on tick(_dt){angle=value}`;

test('fixed decimal layout, accessible text, raw chart and sampled glyphs stay synchronized',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-fixed-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1000,height:700,developer:false});
  t.after(()=>b.close());
  const open=async release=>{
    const file=join(dir,release?'release.html':'manual.html');
    writeFileSync(file,webPage(compile(mem,{...src(source),portable:true,release})));
    const p=await b.page('about:blank');
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(file).href+(release?'':'?manual=1')});
    await p.ready(30000);
    return p;
  };
  const p=await open(false);
  await p.ev(`document.fonts.ready.then(()=>{
    window.readFixed=value=>{
      if(value!==undefined){
        const {generation,branch,revision}=wl.io.state();
        const res=wl.io.command({id:'update-'+revision,generation,branch,revision,source:'user',
          expires:Date.now()+60000,action:'set',changes:{value}});
        if(res.status!=='applied')throw Error(res.reason);
        wl.step(1);
      }
      wl.frame(0);
      const root=document.querySelector('[data-id=copy]'),run=root.querySelector('[data-run=reading]');
      const row=document.querySelector('[data-key=amount]'),bar=row.querySelector('[data-mark=mark]');
      return {ink:wl.io.imprint('digits'),width:run.getBoundingClientRect().width,
        text:root.textContent,label:root.getAttribute('aria-label'),group:run.closest('[data-bond]')?.textContent,
        raw:wl.io.state().outputs.angle,mark:bar.dataset.value,height:+bar.getAttribute('height'),
        chart:row.querySelector('[data-mark=number]').textContent,title:row.querySelector('title').textContent,
        chartLabel:row.getAttribute('aria-label'),unit:document.querySelector('[data-mark=unit]').textContent,
        pressed:run.getAttribute('aria-pressed')};
    };return true;
  })`);
  const initial=await p.ev('readFixed()');
  assert.equal(initial.ink.text,'9.9');
  assert.ok(initial.width>0);
  await p.ev('document.querySelector("[data-run=reading]").click();true');
  for(const [value,shown,reads] of [[9.91,'9.9',0],[9.99,'10.0',1],[10.01,'10.0',1],[-.01,'0.0',2]]){
    const s=await p.ev('readFixed('+value+')');
    assert.equal(s.raw,Math.fround(value));assert.equal(s.mark,String(s.raw));
    assert.equal(s.chart,shown);assert.equal(s.unit,'°C');
    assert.equal(s.chartLabel,'温度 · 数值 '+shown+'°C');assert.equal(s.title,s.chartLabel);
    if(value===9.91)assert.ok(s.height>initial.height);
    assert.equal(s.ink.value,s.mark);
    assert.equal(s.ink.status,1);
    assert.equal(s.ink.text,shown);
    assert.equal(s.ink.clusters,shown.length);
    assert.equal(s.ink.reads,initial.ink.reads+reads);
    assert.equal(s.ink.selected,true);assert.equal(s.pressed,'true');
    assert.equal(s.label,s.text);
    assert.equal(s.text,'读数（'+shown+' °C），'+shown.replace('.',','));
    assert.equal(s.group,'（'+shown+' °C），');
    assert.equal(s.width,initial.width);
  }
  const picked=await p.ev(`document.querySelector('[data-key=amount] [data-mark=mark]')
    .dispatchEvent(new MouseEvent('click',{bubbles:true}));wl.step(1);wl.frame(0);wl.io.state().values.picked`);
  assert.equal(picked,Math.fround(-.01));
  assert.deepEqual(p.errors(),[]);
  const q=await open(true);
  const offline=await q.ev(`document.fonts.ready.then(()=>({
    ink:wl.io.imprint('digits'),point:wl.io.chart('bars').points[0],
    label:document.querySelector('[data-key=amount]').getAttribute('aria-label')
  }))`);
  assert.equal(offline.ink.status,1);assert.equal(offline.ink.text,'9.9');
  assert.equal(offline.ink.value,String(Math.fround(9.9)));
  assert.equal(offline.point.values[0],offline.ink.value);
  assert.equal(offline.point.text[0],offline.ink.text);
  assert.equal(offline.label,'温度 · 数值 9.9°C');
  assert.deepEqual(q.errors(),[]);
});

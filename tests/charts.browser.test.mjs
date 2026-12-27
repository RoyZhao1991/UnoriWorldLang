import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';
import { createChart } from '../runtime/charts.js';

const samples=JSON.parse(readFileSync(new URL('../examples/chartbook/samples.json',import.meta.url)));
test('offline native SVG chart book: all twenty mappings, keyed update, hit, drill and release',async t=>{
  const browser=await launch({developer:false,width:960,height:640});
  t.after(()=>browser.close());
  const page=await browser.page('about:blank');
  await page.cdp('Network.enable');
  await page.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await page.ev(`
    window.make=${createChart};
    window.events=[];
    window.el=document.createElement('div');
    el.style.cssText='width:720px;height:420px';
    document.body.append(el);
    window.samples=${JSON.stringify(samples)};
    window.newChart=()=>make(el,{onSelect:(key,r)=>events.push(['select',key,r?.value]),onDrill:(key,r)=>events.push(['drill',key,r?.value])});
    true`);
  for(const [i,s] of samples.entries()){
    const answer=await page.ev(`(()=>{
      const c=newChart();
      c.update(samples[${i}]);
      const rect=el.getBoundingClientRect();
      const invalid=[...el.querySelectorAll('path,rect,circle,text')].filter(n=>Object.values(n.attributes).some(a=>/NaN|Infinity|undefined/.test(a.value))).length;
      const keys=[...el.querySelectorAll('[data-key]')].map(g=>g.dataset.key);
      const count=el.querySelectorAll('[data-key] [data-mark]').length;
      const outside=[...el.querySelectorAll('text')].filter(n=>{const r=n.getBoundingClientRect();return r.left<rect.left-1||r.right>rect.right+1||r.top<rect.top-1||r.bottom>rect.bottom+1}).map(n=>n.textContent);
      c.destroy();
      return {keys,invalid,count,outside};
    })()`);
    assert.deepEqual(answer.keys,s.rows.map(r=>r.key),s.type);
    assert.ok(answer.count>=s.rows.length,s.type);
    assert.equal(answer.invalid,0,s.type);
    assert.deepEqual(answer.outside,[],s.type+' text bounds');
  }
  const [x,y]=await page.ev(`
    window.chart=newChart();chart.update(samples[0]);
    window.mark=el.querySelector('[data-key="ea"] [data-mark="mark"][data-series="value"]');
    const rect=mark.getBoundingClientRect();[rect.x+rect.width/2,rect.y+rect.height/2]`);
  for(let clickCount=1;clickCount<=2;clickCount++){
    await page.mouse('mousePressed',x,y,{button:'left',clickCount});
    await page.mouse('mouseReleased',x,y,{button:'left',clickCount});
  }
  assert.deepEqual(await page.ev('events'),[['select','ea','200'],['select','ea','200'],['drill','ea','200']]);
  assert.equal(await page.ev('chart.snapshot().selected'),'ea');
  await page.mouse('mouseWheel',x,y,{deltaX:0,deltaY:-280});
  assert.ok(await page.until('chart.snapshot().zoom>1'));
  assert.equal(await page.ev(`
    chart.reset();chart.select("ea");
    window.orig=mark.width.baseVal.value;
    chart.update({type:"line",rows:samples[0].rows.toReversed(),duration:.5});
    chart.frame(.25);
    mark.width.baseVal.value>8 && mark.width.baseVal.value<orig`),true);
  assert.deepEqual(await page.ev(`
    chart.frame(.25);
    [mark.isConnected,mark.width.baseVal.value,mark.dataset.value,chart.snapshot().selected,chart.snapshot().animating]`),
    [true,8,'200','ea',false]);
  await page.key('Enter',true);await page.key('Enter',false);
  assert.deepEqual(await page.ev('events.at(-1)'),['drill','ea','200']);
  assert.deepEqual(await page.ev(`(()=>{
    const b=el.firstChild;
    const observer=new MutationObserver(()=>{});
    observer.observe(b,{attributes:true,childList:true,subtree:true});
    chart.update({type:'line',duration:0});
    for(let i=0;i<120;i++)chart.frame(1/60);
    return observer.takeRecords().map(r=>[r.type,r.attributeName]);
  })()`),[]);
  assert.deepEqual(await page.ev(`el.style.width="320px";new Promise(resolve=>setTimeout(()=>{chart.frame(0);resolve([el.firstChild.viewBox.baseVal.width,chart.snapshot().selected])},100))`),[320,'ea']);
  assert.equal(await page.ev('chart.destroy(); el.children.length'),0);
  assert.deepEqual(page.errors(),[]);
});

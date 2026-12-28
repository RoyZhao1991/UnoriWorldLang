import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';

function attach(){
  let serial=0;
  window.station=document.querySelector('[data-id="station"]');
  window.snapshot=()=>{
    const tag=wl.io.callout('station');
    const leader=document.querySelector('[data-leader="station"]');
    const line=leader?.querySelector('path');
    const end=line?.getPointAtLength(line.getTotalLength());
    const guide=leader?.querySelector('circle');
    return {rows:['station','stationB','stationC'].map(wl.io.callout),
      same:station===document.querySelector('[data-id="station"]'),
      chart:wl.io.chart('bars'),chosen:wl.io.state().selected,picked:wl.io.state().values.picked,
      issues:wl.io.diagnose(),pressed:station.getAttribute('aria-pressed'),
      label:station.getAttribute('aria-label'),
      draw:tag?.status==='placed'?[+guide.getAttribute('cx'),+guide.getAttribute('cy'),end.x,end.y]:null};
  };
  window.applyNote=(action,fields)=>{
    const {branch,generation,revision}=wl.io.state();
    const result=wl.io.command({id:'note-'+(++serial),source:'user',branch,generation,revision,
      expires:Date.now()+60000,action,...fields});
    if(result.status!=='applied')throw Error(result.reason);
    wl.step(1);wl.frame(0);
    return snapshot();
  };
  window.change=changes=>applyNote('set',{changes});
  return true;
}

function checkLayout(s,w,h,lo=.14,hi=.76){
  assert.deepEqual(s.issues,[]);
  const [a]=s.rows;
  assert.equal(s.same,true);assert.equal(s.label,a.text);
  const expected=[w*a.at[0],h*a.at[1],w*a.box[0],h*(a.box[1]+.5*a.box[3])];
  for(const [i,x] of s.draw.entries())assert.ok(Math.abs(x-expected[i])<.05,x+' vs '+expected[i]);
  const ordered=[...s.rows].sort((a,b)=>a.at[1]-b.at[1]);
  let tail=lo;
  for(const r of ordered){
    assert.equal(r.status,'placed');
    assert.ok((r.box[1]-tail)*h>=-.02);
    assert.ok(r.box[1]+r.box[3]<=hi+.02/h);
    tail=r.box[1]+r.box[3]+8/h;
  }
  assert.equal(s.chart.points[0].text[0]+' °C',a.text.slice(3));
}

test('projected labels retain identity, measured gaps, keyboard focus and chart links in offline pages',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-labels-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1200,height:720,developer:false});
  t.after(()=>b.close());
  async function open(release){
    const file=join(dir,release?'release.html':'manual.html');
    writeFileSync(file,webPage(compile(join(ROOT,'tests/callouts.wl'),{portable:true,release})));
    const p=await b.page('about:blank');
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(file).href+(release?'':'?manual=1')});
    await p.ready(25000);
    await p.ev('document.fonts.ready.then('+attach+')');
    return p;
  }
  const p=await open(false);
  try{
    const first=await p.ev('snapshot()');
    checkLayout(first,1200,720);
    const same=await p.ev('change({value:9.91,anchorX:0.55})');
    checkLayout(same,1200,720);
    assert.equal(same.rows[0].solves,first.rows[0].solves);
    assert.equal(same.rows[0].text,first.rows[0].text);
    assert.notEqual(same.chart.points[0].values[0],first.chart.points[0].values[0]);
    const moved=await p.ev('change({value:10.13,anchorY:0.47})');
    checkLayout(moved,1200,720);
    assert.ok(moved.rows[0].solves>first.rows[0].solves);
    assert.equal(moved.rows[0].text,'上游 10.1 °C');
    await p.ev('station.focus();true');
    for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    const entered=await p.ev('wl.frame(0);snapshot()');
    assert.equal(entered.chosen,'up');assert.equal(entered.chart.selected,'up');
    assert.equal(entered.picked,Math.fround(10.13));
    assert.equal(entered.pressed,'true');
    const linked=await p.ev('document.querySelector("[data-id=stationC]").click();wl.frame(0);snapshot()');
    assert.equal(linked.chosen,'down');assert.equal(linked.chart.selected,'down');
    assert.deepEqual(linked.rows.map(x=>x.selected),[false,false,true]);
    await p.ev('applyNote("save",{key:"sample"});true');
    const forced=await p.ev('change({space:.06})');
    const noSpace=forced.issues.find(x=>x.code==='CALLOUT_NO_SPACE');
    assert.ok(noSpace?.missing>30);
    assert.ok(forced.rows.every(x=>x.status==='list'&&x.text));
    const invalid=await p.ev('change({startX:.93})');
    assert.ok(invalid.issues.some(x=>x.code==='CALLOUT_BOUNDS'));
    assert.ok(invalid.rows.every(x=>x.status==='hidden'&&x.box===null));
    const clipped=await p.ev('change({space:.62,startX:.67,anchorX:-.1})');
    assert.equal(clipped.rows[0].status,'hidden');assert.equal(clipped.rows[1].status,'placed');
    const again=await p.ev('applyNote("restore",{key:"sample"})');
    checkLayout(again,1200,720);
    assert.deepEqual(again.rows.map(x=>x.box),linked.rows.map(x=>x.box));
    assert.equal(again.chosen,'down');
    await p.ev('applyNote("jump",{key:"west"});true');
    const west=await p.ev('({left:wl.io.callout("leftOne"),next:wl.io.callout("leftTwo"),old:wl.io.callout("station"),issues:wl.io.diagnose()})');
    assert.equal(west.old,null);assert.deepEqual(west.issues,[]);
    assert.ok(west.left.box[1]+west.left.box[3]+.01<=west.next.box[1]);
    assert.equal(await p.ev('applyNote("jump",{key:"last"});document.querySelectorAll("[data-leader]").length'),0);
    assert.deepEqual(p.errors(),[]);
  }finally{await p.close();}
  const q=await open(true);
  try{
    assert.equal(await q.ev('!!wl.prog'),false);
    const live=await q.ev('snapshot()');
    checkLayout(live,1200,720);
    await q.ev('station.click();true');
    assert.ok(await q.until('wl.io.callout("station").selected&&wl.io.chart("bars").selected==="up"'));
    await q.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
    assert.ok(await q.until('Math.abs(innerWidth-390)<1&&wl.io.callout("station").box[3]>.02&&Math.abs(wl.io.callout("station").box[0]-.47)<.001'));
    await b.wait(80);
    const narrow=await q.ev('snapshot()');
    checkLayout(narrow,390,844,.58,.84);
    assert.equal(narrow.rows[0].selected,true);
    assert.deepEqual(q.errors(),[]);
  }finally{await q.close();}
});

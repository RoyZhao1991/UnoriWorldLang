import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {ROOT,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

async function scene(t,name) {
  const dir=mkdtempSync(join(tmpdir(),'wl-audit-')), file=join(dir,name+'.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=compile(join(ROOT,'examples',name,'main.wl'),{portable:true});
  writeFileSync(file,webPage(c));
  const browser=await launch({width:640,height:360,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1&size=640x360'});
  await p.ready();
  await p.ev(`window.serial=0;
    window.perform=(action,args={})=>{
      const {revision,branch,generation}=wl.io.state();
      const result=wl.io.command({id:'audit-'+(++serial),action,...args,source:'user',revision,branch,generation,expires:Date.now()+5000});
      if(result.status==='applied'){wl.step(1);wl.frame(0)}
      return result.status;
    };
    perform('pause');true`);
  const act=async (action,args={})=>assert.equal(await p.ev('perform('+JSON.stringify(action)+','+JSON.stringify(args)+')'),'applied');
  const at=async (key,time)=>{
    await act('jump',{key,at:time});
    return p.pixels();
  };
  await p.settle();
  return {act,at,p,chapters:c.meta.presentation.chapters};
}
test('P0-04.03 ten bounded effects animate, rewind and remain usable offline',async t=>{
  const {act,at,p,chapters}=await scene(t,'effects');
  await act('set',{changes:{budget:512}});
  const rows=[];
  for(const {id} of chapters){
    const before=await at(id,1.2),after=await at(id,1.85);
    const dynamic=await p.ev('wl.stats().dynamic');
    const delta=diff(before,after);
    assert.ok(delta.pctOver16>.08,id+' '+JSON.stringify(delta));
    assert.ok(dynamic>0&&dynamic<=1024);
    assert.ok(diff(before,await at(id,1.2)).meanAbs<.4);
    rows.push([id,dynamic,delta.pctOver16]);
  }
  await act('set',{changes:{budget:0}});
  assert.equal(await p.ev('wl.stats().dynamic'),0);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  t.diagnostic('04.03 effect / instances / % changed '+JSON.stringify(rows));
});
test('04-A1 all seven scene boundaries, source swaps, empty budget rejection, low and high budgets',async t=>{
  const {act,at,p,chapters}=await scene(t,'launch');
  const boundaries=[];
  for(const [i,c] of chapters.entries()){
    const a=await at(c.id,c.duration);
    const b=await at(chapters[(i+1)%chapters.length].id,0);
    boundaries.push(diff(a,b).meanAbs);
  }
  t.diagnostic('04-A1 endpoint deltas '+JSON.stringify(boundaries));
  const base=await at('field',4.8);
  for(let i=0;i<12;i++)await act('set',{changes:{reverseTitle:i%2===0}});
  assert.ok(diff(base,await p.pixels()).meanAbs<.4);
  assert.equal(await p.ev("perform('set',{changes:{budget:0}})"),'rejected');
  assert.equal(await p.ev('wl.io.state().values.budget'),1536);
  assert.ok(diff(base,await p.pixels()).meanAbs<.4);
  const timings=[];
  for(const budget of [128,1536]){
    await act('set',{changes:{budget}});
    const result=await p.ev(`(async()=>{
      const samples=[];
      for(let i=0;i<12;i++){
        const start=performance.now();
        perform('jump',{key:'field',at:1+i*.08});
        await wl.renderer.device.queue.onSubmittedWorkDone();
        samples.push(performance.now()-start);
      }
      samples.sort((a,b)=>a-b);
      return {instances:wl.stats().dynamic,median:Math.round(samples[6]*100)/100,max:Math.round(samples[11]*100)/100};
    })()`);
    assert.equal(result.instances,budget);
    timings.push(result);
  }
  t.diagnostic('04-A1 640x360 frame times ms '+JSON.stringify(timings));
  assert.ok(Math.max(...boundaries)<.6);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
});
test('01-A4 offline moving title follows the projected anchor without a second copy',async t=>{
  const {at,p}=await scene(t,'callout');
  const start=await at('open',0);
  const separated=await at('observe',0);
  assert.ok(diff(start,separated).pctOver16>2);
  assert.equal(await p.ev('wl.io.read().covered'),false);
  await at('observe',3);
  assert.equal(await p.ev('wl.io.read().covered'),true);
  const end=await at('close',5);
  assert.ok(diff(start,end).meanAbs<.4);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
});

test('03.02.09 a PNG drives real vertex displacement, with flat and bounded reproducible endpoints',async t=>{
  const {relief}=await import('../toolkits/assets/height.mjs');
  const png=readFileSync(join(ROOT,'examples/shared/maps/grain-base.png'));
  assert.throws(()=>relief(png,1),/resolution/);
  const source=relief(png,24);
  // Flatten the shading normals. A silhouette change must come from the vertex stage.
  const flat=source.replace('normal:normal,albedo','normal:f.normal,albedo');
  const c=compile(mem,{...src(flat),portable:true});
  const dir=mkdtempSync(join(tmpdir(),'wl-height-')),file=join(dir,'height.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:384,height:288,developer:false});
  t.after(()=>browser.close());
  writeFileSync(file,webPage(c));
  const p=await browser.page(pathToFileURL(file).href+'?manual=1&size=384x288');
  await p.ready();await p.settle();
  const shot=async amount=>{
    await p.ev('wl.io.write({amount:'+amount+'});wl.step(1)');
    return p.pixels();
  };
  const a=await shot(0),b=await shot(.4),clamped=await shot(1);
  assert.ok(diff(a,b).pctOver16>1);
  assert.ok(diff(b,clamped).meanAbs<.1);
  assert.ok(diff(a,await shot(0)).meanAbs<.1);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
});

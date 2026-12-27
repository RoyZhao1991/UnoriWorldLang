import {launch} from '../../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const browser=await launch({width:1280,height:800,developer:false});
try{
 const p=await browser.page(pathToFileURL(resolve('dist/inlet.html')).href);
 await p.ready();
 const wait=browser.wait,ev=p.ev;
 const click=async s=>{await ev(`document.querySelector('${s}').click()`);await wait(185)};
 const mode=a=>click('[data-mode="'+a+'"]');
 const camera=a=>click('[data-shot="'+a+'"]');
 const state=()=>ev('wl.io.read()');
 const snap=async id=>{await p.shot('evidence/'+id+'.png')};
 await wait(455);
 await snap('overview');
 await click('#play');
 const time=(await state()).seconds;
 assert((await state()).still);
 const stats={};
 for(const [i,name] of [[6,'deck'],[7,'trees'],[8,'cabin'],[9,'boat'],[1,'scene']]){
  await camera(i);
  assert.equal(await ev('wl.state("main.sampan")'),i===9?1:0);
  await mode('a');
  await snap(name+'-a');
  const tri=await ev('wl.stats().triangles');
  const a=await p.pixels();
  await mode('b');
  const b=await p.pixels();
  assert.equal(tri,await ev('wl.stats().triangles'));
  await snap(name+'-b');
  let d=0,total=0;
  for(let j=0;j<b.length;j+=4){
   const diff=Math.max(...[0,1,2].map(k=>Math.abs(a[j+k]-b[j+k])));
   if(diff>7)d++;
   total+=diff;
  }
  assert.equal((await state()).seconds,time);
  stats[name]={tri,changed:d/(a.length/4),mean:total/(a.length/4)};
  assert(stats[name].changed>0.005);
  console.log(name,stats[name]);
  await mode('d');
  await snap(name+'-split');
 }
 await p.mouse('mousePressed',640,400,{button:'left',buttons:1});
 await p.mouse('mouseMoved',730,380,{buttons:1});
 await p.mouse('mouseReleased',730,380,{button:'left'});
 await wait(180);assert(Math.abs(await ev('wl.state("main.cut")')-730/1280)<.01);
 await ev('document.getElementById("rail").dispatchEvent(new MouseEvent("dblclick"))');
 await p.mouse('mouseMoved',640,400);
 await p.mouse('mousePressed',640,400,{button:'left',buttons:1,clickCount:1});
 await p.mouse('mouseMoved',892,380,{button:'left',buttons:1});
 await p.mouse('mouseReleased',892,380,{button:'left',clickCount:1});
 await wait(160);assert(Math.abs(await ev('wl.state("main.cut")')-892/1280)<.01);
 await snap('compare');
 await camera(6);await mode('b');
 const dry=await p.pixels();
 await ev('document.querySelector("#wet").value=95;document.querySelector("#wet").dispatchEvent(new Event("input"))');
 await wait(150);
 const wet=await p.pixels();
 let diff=0;
 for(let i=0;i<dry.length;i+=4)if(Math.abs(dry[i]-wet[i])>8)diff++;
 assert(diff/(dry.length/4)>0.08);stats.moistureChange=diff/(dry.length/4);
 await ev('document.querySelector("#wet").value=0;document.querySelector("#wet").dispatchEvent(new Event("input"))');
 await click('#options')
 const choose=async val=>{await ev('document.getElementById("fibre").value='+JSON.stringify(val)+';document.getElementById("fibre").dispatchEvent(new Event("change"))');await wait(180)}
 await choose('Pi')
 const pine=await p.pixels()
 await choose('Wa')
 const walnut=await p.pixels()
 const fraction=(a,b)=>{let amount=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])>8)amount++;return amount/(a.length/4)}
 stats.speciesChange=fraction(pine,walnut)
 assert(stats.speciesChange>0.05)
 await ev('document.getElementById("liquid").value=94;document.getElementById("liquid").dispatchEvent(new Event("input"))')
 await wait(180)
 stats.waterChange=fraction(walnut,await p.pixels())
 assert(stats.waterChange>0.01)
 await mode('a')
 const legacy=await p.pixels()
 await ev('wl.io.write({filmLevel:0,woodTone:[0,0,0,0]})');await wait(165)
 assert(fraction(legacy,await p.pixels())<0.001)
 await mode('b');await choose('')
 await ev('document.getElementById("liquid").value=0;document.getElementById("liquid").dispatchEvent(new Event("input"))')
 await click('#options')
 await camera(1);
 await click('#rain');assert((await state()).rainOn);
 await click('#options');await click('#fog');assert(!(await state()).fogOn);
 await click('#boat');await snap('controls');
 await click('#hide');assert(await ev('document.getElementById("lab").hidden'));
 await click('#reveal');await mode('b');await click('#play');assert((await state()).seconds>time);
 await wait(340);
 await ev('window.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyA"}))');
 assert.equal(await ev('wl.state("main.cut")'),2);
 await camera(1);await mode('b');
 const metrics=await ev('({adapter:wl.renderer.device.adapterInfo.architecture,scale:wl.renderScale,boot:wl.navigationMs,runtime:wl.renderer.errors,trap:wl.trap})');
 console.log(metrics);
 await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await wait(420);await snap('mobile');
 assert(!metrics.trap);assert.equal(metrics.runtime.length,0);assert.equal(p.errors().length,0);
 writeFileSync('evidence/review.json',JSON.stringify({time,stats,metrics,errors:p.errors()},null,2));
}finally{await browser.close()}

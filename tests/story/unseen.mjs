import {launch} from '../../src/chrome.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [file,tag,out]=process.argv.slice(2),bird=tag==='bird';
const b=await launch({developer:false});
const report=[];
try{
 for(const [width,height] of [[1280,720],[390,844]]){
   const p=await b.page('about:blank');
   await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   await p.cdp('Network.enable');
   await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
   await p.cdp('Page.navigate',{url:pathToFileURL(resolve(file)).href});
   await p.ready();
   const step=async key=>{
     await b.wait(500);
     const r=await p.ev(`(()=>{const el=document.querySelector('.screen'),s=wl.io.state();
       return {chapter:s.chapter,text:el.innerText,overflow:[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight],
       errors:document.querySelectorAll('[data-error]').length,visible:[...el.querySelectorAll('h1,p,button,input')].filter(e=>e.offsetWidth).every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.top>=-1&&r.right<innerWidth+1&&r.bottom<innerHeight+1})}})()`);
     report.push({width,...r});
     if(out)await p.shot(out+'-'+key+'-'+width+'.png');
     assert.equal(r.chapter,key);assert.equal(r.errors,0);assert.ok(r.visible,JSON.stringify(r));assert.ok(Math.max(...r.overflow)<2,JSON.stringify(r));
     return r.text;
   };
   const click=async selector=>{
     const [x,y]=await p.ev(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
     await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
     await p.mouse('mouseReleased',x,y,{button:'left',buttons:0,clickCount:1});await b.wait(120);
   };
   const opening=bird?'opening':'welcome';
   assert.ok((await step(opening)).includes(bird?'候鸟环志站':'印坊排期'));
   await click('.screen button');
   assert.ok((await step(bird?'records':'shifts')).includes(bird?'37':'10'));
   if(bird){
     for(const [k,n] of [['noon',7],['dusk',12],['dawn',18]]){
       await click('[data-key='+k+'] [data-mark=mark]');
       assert.equal(await p.ev('wl.io.state().values.count'),n);
       assert.ok((await p.ev('document.querySelector(".screen").innerText')).includes(String(n)+' 只'));
     }
   }else{
     const pts=await p.ev('wl.io.chart("seats").points.map(p=>[p.key,Number(p.values[0])])');
     assert.deepEqual(Object.fromEntries(pts),{am:2,pm:5,eve:3});
   }
   await p.key('ArrowRight',true);await p.key('ArrowRight',false);
   assert.ok((await step(bird?'forecast':'quote')).includes(bird?'111':'90'));
   const samples=[];
   for(const n of (bird?[1,7,4]:[1,5,3])){
     await p.ev(`(()=>{const el=document.querySelector('.screen input');el.value='${n}';for(const s of ['input','change'])el.dispatchEvent(new Event(s))})()`);
     await b.wait(120);
     const total=n*(bird?37:45);
     const text=await p.ev('document.querySelector(".screen").innerText');
     assert.ok(text.includes(String(total))&&text.includes(bird?'只次':'元'),text);
     samples.push([n,total]);
   }
   await click('.screen .action');
   const back=await p.ev('wl.io.state()');
   assert.equal(back.chapter,opening);assert.equal(Number(back.values[bird?'days':'guests']),bird?3:2);
   assert.deepEqual(p.errors(),[]);report.push({width,samples,reset:true,errors:p.errors()});
   await p.close();
 }
}finally{await b.close();console.log(JSON.stringify(report,null,2));}

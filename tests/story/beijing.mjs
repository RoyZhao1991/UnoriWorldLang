import assert from 'node:assert/strict';
import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {mkdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const path=resolve(process.argv[2]??'examples/beijing/index.html'),shots=process.argv[3];
if(shots)mkdirSync(shots,{recursive:true});
const b=await launch({width:1920,height:1080,developer:false});
const report={sha256:createHash('sha256').update(readFileSync(path)).digest('hex'),views:[]};
try{
 for(const [width,height,dpr] of [[1920,1080,1],[1280,720,1],[390,844,2]]){
   const p=await b.page('about:blank');
   await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:false});
   await p.cdp('Network.enable');
   await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
   await p.cdp('Page.navigate',{url:pathToFileURL(path).href});
   await p.ready(40000);
   const result={width,height,dpr,steps:[]};
   report.views.push(result);
   const click=async id=>{
     const [x,y]=await p.ev(`(()=>{const e=document.querySelector('[data-id=${id}]'),r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
     await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
     await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
     await b.wait(130);
   };
   const key=async code=>{await p.key(code,true);await p.key(code,false);await b.wait(100);};
   const state=()=>p.ev('wl.io.state()');
   const chapter=async name=>{
     await b.wait(740);
     const check=await p.ev(`(()=>{const e=document.querySelector('.screen'),s=wl.io.state(),titles=e.querySelector('h1');
       const clip=[...e.querySelectorAll('p,h1,button,a,.metric,input')].filter(x=>x.offsetWidth).filter(x=>{const r=x.getBoundingClientRect();return r.left< -1||r.top< -1||r.right>innerWidth+1||r.bottom>innerHeight+1}).map(x=>x.innerText);
       return {key:s.chapter,title:titles.innerText,clip,overflow:[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight],paused:s.paused,issue:s.issue}})()`);
     result.steps.push(check);
     assert.equal(check.key,name);assert.equal(check.issue,null);assert.deepEqual(check.clip,[]);assert.deepEqual(check.overflow,[0,0]);
     if(shots)await p.shot(resolve(shots,name+'-'+width+'.png'));
   };
   await chapter('start');
   await click('begin');assert.equal((await state()).paused,false);
   await key('Space');assert.equal((await state()).paused,true);await chapter('profile');
   await key('ArrowRight');await chapter('scope');
   for(const [id,n] of [['eco',2],['market',1],['svc',0]]){
     await click(id==='eco'?'ecosystem':id);
     assert.equal((await state()).values.route,n);
   }
   await key('ArrowRight');await chapter('compute');
   const x=await p.ev(`(()=>{const x=document.querySelector('[data-id=spread] input'),r=x.getBoundingClientRect();return [r.x+.23*r.width,r.y+.5*r.height]})()`);
   await p.mouse('mousePressed',...x,{buttons:1,button:'left',clickCount:1});
   await p.mouse('mouseReleased',...x,{buttons:0,button:'left',clickCount:1});await b.wait(200);
   result.spread=(await state()).values.spread;assert.ok(result.spread<.36&&result.spread>.05);
   // Arrow keys belong to the focused range control. Navigate with the visible next button.
   const [nx,ny]=await p.ev("(()=>{const b=document.querySelector('[aria-label^=下一章]').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()");
   await p.mouse('mousePressed',nx,ny,{buttons:1,button:'left',clickCount:1});
   await p.mouse('mouseReleased',nx,ny,{buttons:0,button:'left',clickCount:1});
   await chapter('connect');
   const {provinces,cities,firms}= (await state()).values;
   assert.deepEqual([provinces,cities,firms],[4,19,5]);
   for(const [id,n] of [['city',2],['enterprise',3],['province',1],['all',0]]){await click(id);assert.equal((await state()).values.level,n);}
   await key('ArrowRight');await chapter('case');
   for (const [id,n] of [['test',1],['assess',2],['sample',0]]){await click(id);assert.equal((await state()).values.stepNo,n);}
   await key('ArrowRight');await chapter('impact');
   assert.ok(await p.ev('document.querySelector(".screen").innerText.includes("610")'));
   await key('ArrowRight');await chapter('references');
   result.references=await p.ev('[...document.querySelectorAll(".screen a")].map(e=>e.href)');
   assert.equal(result.references.length,3);
   await click('reset');assert.equal((await state()).chapter,'start');
   await b.wait(500);
   const a=(await state()).outputs.azimuth;
   const y=height*(width<600?.75:.55);
   await p.mouse('mousePressed',.7*width,y,{buttons:1,button:'left',clickCount:1});
   await p.mouse('mouseMoved',.85*width,y,{buttons:1,button:'left'});
   await p.mouse('mouseReleased',.85*width,y,{buttons:0,button:'left'});await b.wait(160);
   result.rotation=Math.abs((await state()).outputs.azimuth-a);assert.ok(result.rotation>.1);
   await p.mouse('mouseWheel',width*.7,y,{deltaX:0,deltaY:120});
   result.errors=p.errors();assert.deepEqual(result.errors,[]);await p.close();
   console.error(width,'8/8',result.spread,result.rotation);
 }
}finally{await b.close();console.log(JSON.stringify(report,null,2));}

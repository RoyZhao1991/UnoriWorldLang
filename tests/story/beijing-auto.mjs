// Run the shipped work end to end at its authored speed, without a test clock.
import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const file=resolve(process.argv[2]??'examples/beijing/index.html');
const browser=await launch({width:1280,height:720,developer:false});
const report={sha256:createHash('sha256').update(readFileSync(file)).digest('hex'),changes:[]};
try{
 const p=await browser.page('about:blank');
 await p.cdp('Network.enable');
 await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
 await p.ready(40000);
 const [x,y]=await p.ev("(()=>{const b=document.querySelector('[data-id=begin]').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()");
 const start=performance.now();
 await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
 await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
 let last='';
 while(performance.now()-start<130000){
   const s=await p.ev('wl.io.state()');
   assert.equal(s.issue,null);
   const key=[s.chapter,s.values.route,s.values.level,s.values.stepNo].join('/');
   if(key!==last||s.paused){
     report.changes.push({key,wall:Math.round(performance.now()-start),time:s.time,paused:s.paused});
     last=key;
   }
   if(s.paused)break;
   await browser.wait(240);
 }
 report.events=await p.ev('wl.io.events()');
 report.errors=p.errors();
 assert.equal(report.changes.at(-1).paused,true);
 assert.equal(last.split('/')[0],'references');
 assert.deepEqual([...new Set(report.changes.map(d=>d.key.split('/')[0]))],['profile','scope','compute','connect','case','impact','references']);
 assert.deepEqual(report.events.filter(e=>e.type==='cue').map(e=>e.id),['market','ecosystem','province','city','enterprise','all','test','assess']);
 assert.deepEqual(report.errors,[]);
}finally{await browser.close();console.log(JSON.stringify(report,null,2));}

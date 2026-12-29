import {launch} from '../../src/chrome.mjs';
import {readFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=resolve(process.env.KIT_DIR||join(dirname(fileURLToPath(import.meta.url)),'build/WorldLang-0.12.0-alpha.1'));
const url=file=>pathToFileURL(join(root,file)).href;
const manifest=JSON.parse(readFileSync(join(root,'manifest.json')));
for(let [key,{sha256}] of Object.entries(manifest.files))assert.equal(createHash('sha256').update(readFileSync(join(root,key))).digest('hex'),sha256);
const jobs=process.argv.slice(2);if(!jobs.length)jobs.push('orbit','letters','demos');
const browser=await launch({developer:false,width:1366,height:900});
const open=async file=>{
 const p=await browser.page('about:blank');
 await p.cdp('Network.enable');await p.cdp('Network.setBlockedURLs',{urls:['https://*','http://*']});
 await p.cdp('Page.navigate',{url:url(file)});
 return p;
};
try{
 for(const job of jobs){
   if(job==='demos'){
     for(let id of Object.keys(manifest.records)){
       const p=await open('demos/'+id+'.html');
       try{
         const ok=await p.until('globalThis.wl?.ready||globalThis.wl?.trap',30000);
         console.log(id,ok,await p.ev('({title:document.title,ready:!!window.wl?.ready,trap:window.wl?.trap})'),JSON.stringify(p.errors()).slice(0,260));
         assert.ok(ok&&await p.ev('!!wl.ready&&!wl.trap'));assert.equal(p.errors().length,0);
       }finally{await p.close()}
     }
     continue;
   }
   const p=await open('index.html');
   try{
     assert.ok(await p.until('document.querySelector("#start")?.onclick!=null',10000));
     if(process.env.PREVIEW)await p.shot(process.env.PREVIEW);
     const size=process.env.KIT_SIZE||'both';
     const length=process.env.KIT_LENGTH||'quick';
     await p.ev('document.getElementById("scene").value="'+job+'";document.getElementById("size").value="'+size+'";document.getElementById("length").value="'+length+'";document.querySelector("#start").click();true');
     if(process.env.ACTION_SHOT){await browser.wait(1850);await p.shot(process.env.ACTION_SHOT)}
     const until=Date.now()+360000;
     let prev='';
     while(Date.now()<until){
       const x=await p.ev('({status:window.testReport?.status,msg:document.getElementById("status").textContent,proof:document.getElementById("quality").textContent})');
       if(prev!==x.msg)console.log(job,x.status,x.msg);
       prev=x.msg;
       if(x.status!=='running'){console.log(x.proof);break}
       await browser.wait(500);
     }
     const res=await p.ev('window.testReport');
     console.log('result',res.status,res.runs.length,res.verification,JSON.stringify(p.errors()).slice(0,300));
     assert.equal(res.status,'complete',res.error);
     assert.equal(res.runs.length,(size==='both'?2:1)*(job==='letters'?1:3)*(length==='quick'?1:3));
     assert.equal(res.summary.length,res.widths.length*(job==='letters'?1:3));
     const measured=res.framesPerPhase*res.rounds;
     for(const r of res.summary){
       assert.equal(r.paced.duration.count,measured);
       assert.ok(r.paced.duration.mean>0);
       if(job==='orbit'){assert.equal(r.serial.duration.count,measured);assert.ok(r.fps>0)}
       else assert.ok(r.changes.count>=res.rounds);
     }
     const exported=await p.ev('(async()=>{let b;const orig=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;URL.createObjectURL=x=>{b=x;return orig(x)};HTMLAnchorElement.prototype.click=function(){};document.getElementById("export").click();URL.createObjectURL=orig;HTMLAnchorElement.prototype.click=click;return JSON.stringify(JSON.parse(await b.text()))===JSON.stringify(testReport)})()');
     assert.ok(exported);assert.equal(p.errors().length,0);
     if(process.env.END_SHOT)await p.shot(process.env.END_SHOT);
     if(res.mismatch)console.log('Check differences before comparing.',JSON.stringify(res.runs.map(r=>r.glyphs)).slice(0,550));
   }finally{if(p.errors().length)console.log(JSON.stringify(p.errors()).slice(0,480));await p.close()}
 }
}finally{await browser.close()}

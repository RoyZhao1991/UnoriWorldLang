import {resolve,join,basename} from 'node:path';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const dir=resolve(process.argv[2]),src=join(dir,'toolchain'),get=name=>import(pathToFileURL(join(src,name)));
const {compile}=await get('src/compile.mjs'),{webPage}=await get('src/web.mjs'),{launch}=await get('src/chrome.mjs'),{validate}=await get('verify/index.mjs');
const {getEncoding}=createRequire(resolve(process.argv[3]??'../qa/package.json'))('js-tiktoken');
const encoder=getEncoding('o200k_base');
const read=file=>existsSync(file)?readFileSync(file,'utf8'):'',file=name=>read(join(dir,name));
const result={id:basename(dir),version:file('version.txt').trim(),duration:+file('finished.txt')-+file('started.txt'),
 materials:['tasks.md','starter.wl','pause.wl','rows.csv','guide.md'].reduce((a,k)=>a+encoder.encode(file(k)).length,0),
 queries:encoder.encode(file('queries.txt')).length,attempts:[]};
const b=await launch({developer:false});
try{
 for(let j=1;j<=4;j++)for(let task=1;task<=5;task++){
   const f=join(dir,'attempt'+j,task+'.wl'),source=read(f);
   if(!source&&j!==1)continue;
   const r={task,round:j,code:encoder.encode(source).length,compiled:false,passed:false,viewports:[]};
   result.attempts.push(r);
   if(!source){r.error='missing';continue;}
   const out=f+'.html';
   try{
     const c=compile(f,{verify:validate,release:true,portable:true});
     if(!c.proof?.ok)throw Error('Verification refused');
     const html=webPage(c);
     writeFileSync(out,html);r.compiled=true;
     const p=await b.page(pathToFileURL(out).href);
     try{
       await p.ready(20000);
       if(task===1){
         const alt=join(dir,'attempt'+j,'alternative.wl');
         const edited=source.replace(/\b500\b/,'517');
         writeFileSync(alt,edited);
         const other=compile(alt,{verify:validate,release:true,portable:true});
         writeFileSync(alt+'.html',webPage(other));
         const q=await b.page(pathToFileURL(alt+'.html').href);
         try{
           await q.ready();
           r.replaced=!!other.proof?.ok&&await q.ev('document.getElementById("hud").textContent.includes("517")');
         }finally{await q.close();await p.cdp('Page.bringToFront');}
       }
       if(task===3){
         r.pause=await p.ev('(async()=>{const w=()=>new Promise(r=>setTimeout(r,160)); const read=()=>wl.io.read();const hold=x=>{if(wl.io.command){const {branch,generation,revision}=wl.io.state();wl.io.command({branch,generation,revision,source:"user",id:crypto.randomUUID(),action:"set",changes:{hold:x},expires:Date.now()+20000})}else wl.io.write({hold:x})};await w(); hold(true);await w();const a=read();await w();const b=read();hold(false);await w();const c=read();return a.elapsed===b.elapsed&&a.pulse<b.pulse&&c.elapsed>b.elapsed})()');
       }
       for(const [width,height] of (task===4?[[1280,720],[390,844]]:[[1280,720]])){
         await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
         await p.ev('new Promise(r=>setTimeout(r,650))');
         const metrics=await p.ev(`(()=>{
          const items=[...document.querySelectorAll('#hud text,#story h1,#story .intro p,#story [data-id] p,#story .metric .caption,#story .number,#story .control label,#story .action')].filter(x=>x.getBoundingClientRect().width);
          const labels=items.map(e=>{const b=e.getBoundingClientRect();return [e.textContent,Number((parseFloat(getComputedStyle(e).fontSize)*(e.getScreenCTM?.().a??1)).toFixed(2)),Math.round(b.x),Math.round(b.y),Math.round(b.right),Math.round(b.bottom)]});
          const fits=labels.every(([,px,x,y,right,bottom])=>px>=13&&x>=-1&&y>=-1&&right<=innerWidth+1&&bottom<=innerHeight+1);
          return {labels,fits}
         })()`);
         r.viewports.push({width,...metrics});await p.shot(f+'.'+width+'.png');
       }
       const labels=r.viewports[0].labels.map(a=>a[0]).join(' ');
       if(task===4){
         r.amount=await p.ev(`(async()=>{wl.io.write({amount:257});await new Promise(r=>setTimeout(r,180));return document.getElementById("hud").textContent.includes("257")})()`);
       }
       if(task===5){
         r.live=await p.ev(`(async()=>{
           const input=document.querySelector('input[type=range]'),button=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('复原'));
           if(!input||!button)return false;
           input.value='20';input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));
           await new Promise(r=>setTimeout(r,160));
           const content=()=>document.getElementById('stage').innerText+' '+document.getElementById('hud').textContent;
           const during=content();
           button.click();
           await new Promise(r=>setTimeout(r,160));
           return /\\b300\\b/.test(during)&&/\\b500\\b/.test(content())&&'rise' in wl.io.state().values
         })()`);
         if(!r.live&&await p.ev('!document.querySelector("input[type=range]")')){
           const wait=()=>p.ev('new Promise(r=>setTimeout(r,160))');
           const click=async(x,y,tx)=>{
             await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
             if(tx)await p.mouse('mouseMoved',tx,y,{buttons:1});
             await p.mouse('mouseReleased',tx??x,y,{button:'left',buttons:0,clickCount:1});await wait();
           };
           const [x,y,to,bx,by]=JSON.parse(file('pointer.json')||'[280,450,760,910,594]');
           await click(x,y,to);
           const during=await p.ev('document.getElementById("hud").textContent');
           await click(bx,by);
           r.live=during.includes('300 万元')&&await p.ev('document.getElementById("hud").textContent.includes("500 万元")&&!!wl.io.schema.rise');
         }
       }
       const fit=r.viewports.every(v=>v.fits&&v.labels.some(([,s])=>s>=24));
       r.passed=!!(p.errors().length===0&&(task===3?r.pause:fit&&(
         task===1?r.replaced&&['年度经营','400','500','万元'].every(k=>labels.includes(k)):
         task===2?source.trim()===file('starter.wl').replace('季度复盘','年度复盘').trim():
         task===4?r.amount&&r.viewports.every(v=>['季度复盘','123','万元'].every(k=>v.labels.some(([t])=>t.includes(k)))):r.live)));
       r.errors=p.errors();
     } finally{await p.close();}
   }catch(e){r.error=e.message.slice(0,550);}
 }
}finally{await b.close();}
writeFileSync(join(dir,'results.json'),JSON.stringify(result,null,2));
console.log(result.id,result.duration,result.materials,result.queries,result.attempts.map(r=>[r.task,r.code,r.compiled,r.passed,r.error?.slice(0,180)]));

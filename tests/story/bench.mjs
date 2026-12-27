// Run this same probe against either checkout; frame intervals are browser-side and not display latency.
import { resolve,join } from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir,cpus,totalmem,release} from 'node:os';
const dir=resolve(process.argv[2]??'.');
const get=name=>import(pathToFileURL(join(dir,'src',name+'.mjs')));
const {compile}=await get('compile'),{webPage}=await get('web'),{launch}=await get('chrome');
const b=await launch({width:1280,height:720,developer:false});
const out={os:release(),cpu:cpus()[0].model,memory:totalmem(),node:process.version,viewport:[1280,720],scenes:{}};
const d=mkdtempSync(join(tmpdir(),'wl-compare-'));
try {
  for (const name of process.argv.slice(3).length?process.argv.slice(3):['binary','tides','atelier']) {
    let start=performance.now();
    const c=compile(join(dir,'examples',name,'main.wl'),{portable:true});
    const html=webPage(c),compileMs=performance.now()-start;
    const path=join(d,'index.html');writeFileSync(path,html);
    const page=await b.page(pathToFileURL(path).href+'?quality=native');
    await page.ready(45000);
    out.browser=await page.ev('navigator.userAgent');
    const metrics=await page.ev(`(async()=>{
      const waits=()=>new Promise(r=>requestAnimationFrame(r));
      for(let i=0;i<10;i++)await waits();
      const start=wl.intervals.length; for(let i=0;i<120;i++)await waits();
      const describe=a=>{
        if(!a?.length)return null;
        const b=[...a].sort((a,b)=>a-b),q=k=>b[Math.ceil(b.length*k)-1];
        return {n:b.length,mean:b.reduce((x,y)=>x+y)/b.length,p50:q(.5),p95:q(.95),p99:q(.99)};
      };
      return {first:wl.firstFrameMs,navigation:wl.navigationMs,intervals:describe(wl.intervals.slice(start)),cpu:describe(wl.cpu.slice(start)),gpu:describe(wl.renderer?.gpuTimes),gpuGeometry:wl.renderer?.geometry,heap:performance.memory?.usedJSHeapSize,trap:wl.trap}
    })()`);
    if(metrics.trap||page.errors().length) throw Error(JSON.stringify([metrics.trap,page.errors()]));
    out.scenes[name]={html:Buffer.byteLength(html),compileMs,...metrics};
    await page.close();
  }
} finally {await b.close();rmSync(d,{recursive:true,force:true});}
console.log(JSON.stringify(out,null,2));

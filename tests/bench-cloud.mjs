// Run with node tests/bench-cloud.mjs > evidence/cloud.json.
// GPU queue fences include CPU submission, scene drawing, post and compute.
// Each sample waits for completion. The numbers are not steady-state FPS.
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const width=640,height=360,dir=mkdtempSync(join(tmpdir(),'wl-cloud-bench-'));
const browser=await launch({width,height,developer:false});
const reference=process.argv.includes('--reference');
const report={width,height,reference,manual:true,clockHz:60,warmup:8,samples:21,runs:[]};
// Retain the older triangle list and untagged linked cells only in this
// benchmark. Both paths keep the same point count, precision and scan limit.
function baseline(page){
  for(const [a,b] of [
    ['const strip=!config.mesh&&(!history||config.segments===1);','const strip=false;'],
    ['(h&0xffe00000u)|(i+1u)','i+1u'],
    ['let j=(node&0x001fffffu)-1u;','let j=node-1u;'],
    ['let same=((node^h)&0xffe00000u)==0u;',''],
    ['if(!same||i==j){continue;}','if(i==j){continue;}']
  ]){
    assert.equal(page.split(a).length,2,a);
    page=page.replace(a,b);
  }
  return page;
}
try {
  for(const count of [100000,1048576]) {
    const code=`
program "Cloud measurement" {tick_rate:60hz}
universe {adaptive:false}
cloud {count:${count},seed:902,emitter:"box",extent:[2.8,1.5,1.0],color:[0.12,0.54,1.0,0.22],
  radius:1.2,trail:0.05,velocity:[0.1,0.05,0.0],vortex:0.5,attract:0.2,noise:0.15,life:5.0,stagger:1.0}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,6.0),look:vec3(0.0),near:0.05,range:100.0,fov:45deg}}
`;
    const file=join(dir,'world.html');
    const html=webPage(compile(mem,{...src(code),portable:true}));
    writeFileSync(file,reference?baseline(html):html);
    const p=await browser.page(pathToFileURL(file).href+'?manual=1&size='+width+'x'+height);
    await p.ready(45000);
    const measure=async(count,warmup,samples)=>{
      const d=wl.renderer.device,c=wl.world.cloud;
      const duration=async fn=>{
        const a=performance.now();await fn();await d.queue.onSubmittedWorkDone();
        return +(performance.now()-a).toFixed(3);
      };
      const first=await c.track(count);
      const tick=()=>{wl.step(1);wl.frame(0);};
      for(let i=0;i<warmup;i++)await duration(tick);
      const frameFenceMs=[];
      for(let i=0;i<samples;i++)frameFenceMs.push(await duration(tick));
      const last=await c.track(count),image=await wl.pixels();
      let lit=0;for(let i=2;i<image.length;i+=4)if(image[i]>16)lit++;
      const pick=()=>c.pick(320,180);
      const nearest=await pick(),pickFenceMs=[];
      for(let i=0;i<5;i++)pickFenceMs.push(await duration(pick));
      const region=await c.query({rect:[300,160,340,200],limit:32});
      const resident=c.stats.bytes;
      c.configure({collision:0.008});
      const contactFrameFenceMs=[];
      await duration(tick);
      for(let i=0;i<samples;i++)contactFrameFenceMs.push(await duration(tick));
      const hash=async rgba=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)),b=>b.toString(16).padStart(2,'0')).join('');
      const rgbaSHA256=await hash(image),contactSHA256=await hash(await wl.pixels());
      return {rgbaSHA256,contactSHA256,device:wl.renderer.info,count,buffers:resident,buffersWithContacts:c.stats.bytes,drawn:c.stats.drawn,
        lastSlotMoved:first.position.some((v,i)=>v!==last.position[i]),litPixels:lit,nearestId:nearest?.id,regionTotal:region.total,
        frameFenceMs,pickFenceMs,contactFrameFenceMs,errors:wl.renderer.errors};
    };
    const x=await p.ev('('+measure+')('+[count,report.warmup,report.samples].join(',')+')',90000);
    assert.deepEqual(p.errors(),[]);assert.deepEqual(x.errors,[]);
    assert.equal(x.drawn,count);assert.equal(x.lastSlotMoved,true);assert.ok(x.litPixels>10000);
    assert.ok(x.nearestId>=1&&x.nearestId<=count);assert.ok(x.regionTotal>10);
    report.runs.push(x);
    await p.close();
  }
  console.log(JSON.stringify(report,null,2));
} finally { await browser.close();rmSync(dir,{recursive:true,force:true}); }

// Pair identical workloads before quoting a ratio. No draw or projection.
// One fixed step is measured through the queue fence. State exports and
// reference checks happen outside the timed section.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {cpus,tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src,VIEW} from './util.mjs';
import {launch} from './browser.mjs';

const counts=[512,131072,1048576];
const samples=Number(process.env.SAMPLES??41),warmup=7,batch=5;
assert.ok(Number.isSafeInteger(samples)&&samples>=5&&samples<=80);
function program(count,ordered){
  const code='cloud {count:'+count+',seed:85,collision:0.125,stiffness:32,restitution:0.5'+(ordered?',contactLimit:512':'')+'}'+VIEW;
  return compile(mem,{...src(code),portable:true});
}
async function prepare(){
  const c=wl.world.cloud,s=await c.snapshot();
  const data=new Float32Array(s.particles);
  for(let i=0;i<s.count;i++){
    const j=i>>1;
    data[i*24]=1.125*((j%1024)-512)+(i%2)/16;
    data[i*24+1]=1.125*((j>>10)-256);
    data[i*24+2]=0;
  }
  c.restore(s);
  await wl.renderer.device.queue.onSubmittedWorkDone();
  return {gpu:wl.renderer.info,bytes:c.stats.bytes};
}
async function measure(n){
  const c=wl.world.cloud,d=wl.renderer.device;
  const t=[];
  for(let k=0;k<n;k++){
    const start=performance.now();
    c.step(1/64);
    await d.queue.onSubmittedWorkDone();
    t.push(performance.now()-start);
  }
  return t;
}
async function compare(checkFirst){
  const c=wl.world.cloud,s=await c.snapshot();
  const a=new Float32Array(s.particles);
  let bad=0;
  for(let i=0;i<s.count;i++){
    const sign=(i%2)?1:-1;
    if((checkFirst?a[i*24+4]!==sign/32:!(sign*a[i*24+4]>0))||a[i*24+5]!==0||a[i*24+6]!==0)bad++;
  }
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',s.particles)),b=>b.toString(16).padStart(2,'0')).join('');
  return {bad,hash,overflow:s.contactOverflow,errors:wl.renderer.errors};
}
async function pair(dir,browser,count){
  const rows=[],pages=[];
  async function check(first){
    let digest;
    for(const [k,p] of pages.entries()){
      const r=await p.ev('('+compare+')('+first+')',60000);
      assert.deepEqual(p.errors(),[]);assert.deepEqual(r.errors,[]);
      assert.equal(r.bad,0);
      if(k)assert.equal(r.overflow,0);
      if(digest)assert.equal(r.hash,digest);
      digest=r.hash;
    }
    return digest;
  }
  try{
    for(const ordered of [false,true]){
      const f=join(dir,count+'-'+ordered+'.html');
      writeFileSync(f,webPage(program(count,ordered)));
      const p=await browser.page(pathToFileURL(f).href+'?manual=1&size=320x180');
      pages.push(p);await p.ready(45000);
      const init=await p.ev('('+prepare+')()',60000);
      assert.equal(init.gpu.fallback,false);
      if(rows.length)assert.deepEqual(init.gpu,rows[0].gpu);
      rows.push({...init,ms:[]});
      await p.ev('('+measure+')(1)',60000);
    }
    const first=await check(true);
    for(const p of pages)await p.ev('('+measure+')('+(warmup-1)+')',60000);
    for(let off=0;off<samples;off+=batch){
      for(const k of off%2?[1,0]:[0,1]){
        const p=pages[k];
        await p.cdp('Page.bringToFront');
        rows[k].ms.push(...await p.ev('('+measure+')('+Math.min(batch,samples-off)+')',60000));
      }
    }
    const final=await check(false);
    for(const row of rows){
      const ms=row.ms.slice().sort((a,b)=>a-b);
      const q=t=>ms[Math.ceil(ms.length*t)-1];
      row.median=q(.5);row.p95=q(.95);row.p99=q(.99);
    }
    return {count,pairs:count/2,first,final,legacy:rows[0],ordered:rows[1],medianRatio:rows[0].median/rows[1].median};
  }finally{for(const p of pages)await p.close();}
}
if(process.argv.includes('--check')){
  for(const count of counts)for(const flag of [false,true])program(count,flag);
  console.log('All six variants compiled');
}else{
  const dir=mkdtempSync(join(tmpdir(),'wl-collision-bench-'));
  const browser=await launch({width:320,height:180,developer:false});
  try{
    const runs=[];
    for(const count of counts)runs.push(await pair(dir,browser,count));
    console.log(JSON.stringify({cpu:cpus()[0].model,samples,warmup,batch,
      scope:'Cloud fixed step through GPU queue completion, ms. Excludes drawing, state export and verification.',
      equality:'First and last snapshots of all particle bytes. Each of the known pairs has two opposite impulses.',
      runs},null,2));
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
}

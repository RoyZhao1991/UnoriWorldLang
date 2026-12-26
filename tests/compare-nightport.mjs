// Pass paths to clean trees at 23ab6ab and 5120898. Every build runs from
// an offline file. The matched Nightport pair uses identical scene and material inputs.
import assert from 'node:assert/strict';
import {cpus,tmpdir} from 'node:os';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {PROBE} from './probe.mjs';
import {ROOT} from './util.mjs';
import {launch,diff} from './browser.mjs';

const [old,study,mode]=process.argv.slice(2);
assert.ok(old&&study,'Pass reference trees 23ab6ab and 5120898');
const groups=mode==='quick'?2:mode==='soak'?60:10, batch=12;
const dir=mkdtempSync(join(tmpdir(),'nightport-'));
const report={date:new Date().toISOString(),cpu:cpus()[0].model,groups,batch,size:'1920x1080',scenes:{}};
const browser=await launch({width:1920,height:1080,flags:['--disable-dawn-features=timestamp_quantization']});
const load=(root,name)=>import(pathToFileURL(resolve(root,name)));
async function render(scene,source,engine=source){
  const {compile,defaultRead}=await load(source,'src/compile.mjs');
  const {validate}=await load(engine,'verify/index.mjs');
  const {webPage}=await load(engine,'src/web.mjs');
  // The first study still used a colliding intrinsic name. Use today's
  // compiler for the matched scene and load the old culling + GPU runtime.
  const readFile=p=>defaultRead(p===resolve(source,'lib/rt.wl') ? resolve(engine,'lib/rt.wl') : p);
  const c=compile(resolve(source,'examples',scene,'main.wl'),{portable:true,verify:validate,readFile});
  assert.ok(c.proof.ok);
  return {html:webPage(c),hash:createHash('sha256').update(c.wasm).digest('hex')};
}
async function run(count,pan,walking){
  const gpu=[], cpu=[], r=wl.renderer;
  if (walking) wl.push('key',wl.prog.meta.keys.KeyW,1);
  for(let i=0;i<count;i++) {
    if (pan) {wl.push('pointer',1,0,0,0,0,0);wl.push('pointer',0,0,0,pan*.002,-pan*.0007,0)}
    const n=r.gpuTimes.length, t=performance.now();
    wl.step(1);
    if(!wl.frame(.42))throw Error('frame skipped');
    cpu.push(+(performance.now()-t).toFixed(3));
    await r.device.queue.onSubmittedWorkDone();
    while(r.gpuTimes.length===n){
      if(performance.now()-t>3000)throw Error('missing GPU timestamp');
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    gpu.push(+r.gpuTimes.at(-1).toFixed(4));
  }
  if(walking) wl.push('key',wl.prog.meta.keys.KeyW,0);
  return {gpu,cpu,hash:wl.hash(),trap:wl.trap,work:wl.stats()};
}
// Measure pass attribution separately. Extra queries change scheduling.
async function breakdown(p,moving,saved) {
  const samples=await p.ev(`(async()=>{
    const data=[];
    for(let i=0;i<28;i++){
      if(${moving}){wl.push('pointer',1,0,0,0,0,0);wl.push('pointer',0,0,0,.001,-.0005,0)}
      wl.step(1);
      const r=await probe.frame({alpha:.42});
      if(i>=4)data.push({ms:r.passes.map(v=>v.ms),work:r.work});
    }
    return data;
  })()`);
  const groups={shadows:moving?3:0,mirror:4,primary:1,depthOcclusionShafts:saved?0:3,bloom:11,grade:1};
  let i=0;
  const passMedian={};
  for(const [key,count] of Object.entries(groups)){
    passMedian[key]=summary(samples.map(s=>s.ms.slice(i,i+count).reduce((a,b)=>a+b,0))).median;
    i+=count;
  }
  for(const s of samples)assert.equal(i,s.ms.length);
  return {passMedian,work:samples[0].work,frames:samples.length};
}
function summary(a){
  const s=a.slice().sort((a,b)=>a-b);
  return {n:s.length,median:+((s[s.length/2-1]+s[s.length/2])/2).toFixed(4),p95:s[Math.ceil(.95*s.length)-1]};
}
try{
  for (const scene of mode==='soak'?['courtyard']:['nightport','courtyard']) {
    const city=scene==='nightport', names=city?['study','matched','current']:['matched','current'];
    const result=report.scenes[scene]={builds:{},frames:{},pixels:{}}, pages={};
    for(const name of names){
      const {html,hash}=await (name==='study'?render(scene,study):name==='matched'?(city?render(scene,ROOT,study):render(scene,old)):render(scene,ROOT));
      const file=join(dir,scene+name+'.html');
      writeFileSync(file,html);
      const p=pages[name]=await browser.page(pathToFileURL(file).href+'?manual=1&size='+report.size);
      await p.ready(45000);await p.settle();
      const adapter=await p.ev('wl.renderer.info');
      assert.equal(adapter.fallback,false);
      report.adapter??=adapter;
      assert.deepEqual(adapter,report.adapter);
      result.builds[name]={hash,bytes:Buffer.byteLength(html)};
      await p.ev(`(${run})(8,0,false)`);
    }
    if(city) assert.notEqual(result.builds.matched.hash,result.builds.current.hash);
    for(const condition of ['fixed','moving']){
      const logs=result.frames[condition]={};
      for (const n of names) logs[n]={batches:[]};
      for(let g=0;g<groups;g++){
        let baseline;
        const order=g%2?[...names].reverse():names.slice();
        if(city && g%4>1) order.splice(1,0,order.splice(order.indexOf('study'),1)[0]);
        for(const n of order){
          const moving=condition==='moving';
          const r=await pages[n].ev(`(${run})(${batch},${moving?g%2?1:-1:0},${moving&&city})`);
          assert.equal(r.trap,null);
          if(n!=='study'){
            baseline??=[r.hash,r.work];
            assert.deepEqual([r.hash,r.work],baseline);
          }
          logs[n].batches.push({gpu:r.gpu,cpu:r.cpu});
        }
      }
      for(const n of names){
        const log=logs[n];
        log.gpu=summary(log.batches.flatMap(x=>x.gpu));
        log.cpu=summary(log.batches.flatMap(x=>x.cpu));
        console.error(scene,condition,n,log.gpu,log.cpu);
      }
      const d=diff(await pages.matched.pixels(),await pages.current.pixels());
      result.pixels[condition]=d;
      console.error(d);
      assert.ok(d.meanAbs<0.02 && d.pctOver16<0.01);
    }
    result.breakdown={};
    for(const name of ['matched','current']){
      const p=pages[name];
      await p.ev(PROBE);
      result.breakdown[name]={
        fixed:await breakdown(p,false,name==='current'),
        moving:await breakdown(p,true,false)
      };
    }
    for(const p of Object.values(pages)){
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
      assert.deepEqual(p.errors(),[]);await p.close();
    }
  }
  console.log(JSON.stringify(report,null,2));
} finally {
  await browser.close();rmSync(dir,{recursive:true,force:true});
}

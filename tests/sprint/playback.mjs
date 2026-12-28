// A user-visible loop smoke test of the released HTML. The observations
// follow rAF, not a fence, so never use them as an engine throughput test.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
const file=resolve(process.argv[2]),evidence=JSON.parse(readFileSync(new URL('../../evidence/form-order.json',import.meta.url)));
assert.equal(digest(readFileSync(file)),evidence.release.sha256);
function loop(cycles){
  const marks=[],frames=[],forces=new Set(),surfaces=new Set(),blocks=new Set();
  const canvas=document.querySelector('canvas'),size=[canvas.width,canvas.height];
  const start=performance.now();
  let last=start,before,ticks=0,max=0,prior;
  const changes=[];
  return new Promise((done,fail)=>{
    function update(){
      const now=performance.now();
      if(now-start>cycles*70000)return fail(Error('No complete playback loop in 70s'));
      const {outputs:v}=wl.io.state();
      if(v.status||v.fault)return fail(Error('solver status '+v.status));
      if(canvas.width!==size[0]||canvas.height!==size[1])return fail(Error('resized'));
      if(before!=null){
        frames.push(now-last);
        const delta=(v.beat-before+1440)%1440;
        max=Math.max(max,delta);
        ticks+=delta;
      }
      if(prior!==v.degree){
        const {text,reads,cacheHits,profile}=wl.io.imprint('figure');
        if(!profile||String(v.degree)!==text)return fail(Error('Out-of-sync reading at '+v.beat));
        changes.push({tick:ticks,beat:v.beat,text,reads,cacheHits,intervalMs:prior===undefined?null:now-last});
        prior=v.degree;
      }
      const block=Math.floor(v.beat/120);
      if(!blocks.has(block)){
        marks.push({ms:Math.round(now-start),beat:v.beat,degree:v.degree,force:v.force,coating:v.coating});
        blocks.add(block);
      }
      if(Number.isInteger(v.coating))surfaces.add(v.coating);
      forces.add(v.mode);
      before=v.beat;last=now;
      if(ticks<1440*cycles)return requestAnimationFrame(update);
      const elapsed=now-start;
      frames.sort((a,b)=>a-b);
      const at=q=>frames[Math.ceil(q*frames.length)-1];
      done({userAgent:navigator.userAgent,size,ticks,maxStep:max,elapsed,callbacks:frames.length,
        intervalsMs:[at(.5),at(.95),at(.99)],marks,forces:[...forces].sort(),surfaces:[...surfaces].sort(),
        issues:wl.io.diagnose(),cycles,changes});
    }
    requestAnimationFrame(update);
  });
}
const cycles=process.argv.includes('--twice')?2:1;
const [width,height]=process.argv.includes('--4k')?[3840,2160]:[1920,1080];
const b=await launch({width,height,developer:false});
try{
  const p=await b.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
  await p.ready(45000);
  await p.ev('document.fonts.ready.then(()=>true)');
  assert.equal(await p.ev('!!wl.prog'),false);
  const r=await p.ev('('+loop+')('+cycles+')',cycles*78000);
  console.log(JSON.stringify(r));
  assert.deepEqual(r.size,[width,height]);
  assert.deepEqual(r.forces,[0,2,3]);assert.deepEqual(r.surfaces,[0,1,2]);
  assert.equal(r.marks.length,12);
  assert.ok(r.changes.length>=20*cycles);
  assert.ok(r.changes.at(-1).cacheHits>0);
  assert.ok(r.maxStep<=6);
  assert.deepEqual(r.issues,[]);
  assert.deepEqual(p.errors(),[]);
  if(process.argv[3]&&!process.argv[3].startsWith('--'))writeFileSync(process.argv[3],JSON.stringify({utc:new Date().toISOString(),
    page:evidence.release.sha256,...r},null,2)+'\n',{flag:'wx'});
}finally{await b.close();}

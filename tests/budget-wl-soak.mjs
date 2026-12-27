// Continuous same-page run. Do not reset, restore or restart between cycles.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,appendFileSync,existsSync} from 'node:fs';
import {tmpdir,cpus} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';
import {width,height,warmup,marks} from './budget-wl-audit.mjs';
import {auditSoak,offsets,chunk,minimum} from './budget-wl-soak-audit.mjs';

const pack=data=>deflateSync(data).toString('base64');
async function record(p){
  const state=await p.ev('({position:wl.state("10.05.position"),speed:wl.state("10.05.speed"),output:wl.io.read()})');
  return {...state,rgba:pack(await p.pixels())};
}

// One browser clock for the whole run, including gaps between submissions.
// Read counters only after draining the last frame in the window.
async function windowData(p,count){
  const w=await p.ev(`(async()=>{
    const now=()=>Math.round(performance.now()*1000);
    const rows=[],begin=now();
    for(let i=0;i<${count};i++){
      const t=now();
      await wl.step(1);
      if(!wl.frame(0))throw Error('frame was not drawn');
      await wl.renderer.device.queue.onSubmittedWorkDone();
      rows.push(now()-t);
    }
    const end=now(),m=wl.world.metrics();
    return {begin,end,rows,step:wl.io.read().steps,dynamic:wl.stats().dynamic,scale:wl.renderScale,
      wasmBytes:m.wasmBytes,jsHeapBytes:m.jsHeapBytes,gpuKnownBytes:m.gpuKnownBytes,
      geometryHostBytes:m.geometryHostBytes,sameDevice:wl.renderer.device===window.__soakDevice,
      lost:wl.lost,recovered:wl.recovered,errors:wl.renderer.errors.length};
  })()`,120000);
  const raw=Buffer.alloc(count*4);
  assert.equal(w.rows.length,count);
  w.rows.forEach((us,i)=>raw.writeUInt32LE(us,4*i));
  delete w.rows;
  return {...w,count,us:pack(raw)};
}
export async function captureSoak(frames=minimum,journal){
  const points=offsets(frames);
  const page=webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}));
  const r={format:'10.05-soak-1',width,height,frames,processor:cpus()[0]?.model,
    program:createHash('sha256').update(page).digest('hex'),windows:[],checkpoints:[]};
  const dir=mkdtempSync(join(tmpdir(),'wl-soak-'));
  let b;
  try{
    const file=join(dir,'10.05.html');
    writeFileSync(file,page);
    b=await launch({width,height,developer:false});
    const p=await b.page(pathToFileURL(file).href+'?size='+width+'x'+height+'&quality=native&manual=1');
    await p.ready(40000);await p.settle();
    r.adapter=await p.ev('window.__soakDevice=wl.renderer.device;wl.world.metrics().adapter');
    await p.ev('wl.step('+marks.at(-1)+')',90000);
    await windowData(p,warmup);
    r.checkpoints.push(await record(p));
    await p.ev('wl.world.snapshot().then(s=>{window.__soakSave=s;})');
    let frame=0,written=0;
    if(journal)writeFileSync(journal,JSON.stringify(r)+'\n',{flag:'wx'});

    for(const end of points.slice(1)){
      while(frame<end){
        const count=Math.min(chunk,end-frame);
        r.windows.push({frame,...await windowData(p,count)});
        frame+=count;
      }
      r.checkpoints.push(await record(p));
      // Record only completed checkpoints. The journal is never used
      // to restart a run, or as evidence for restoration and replay.
      if(journal){
        const part={frame,windows:r.windows.slice(written),checkpoint:r.checkpoints.at(-1)};
        appendFileSync(journal,JSON.stringify(part)+'\n');
        written=r.windows.length;
      }
      console.error('10.05 continuous frames',frame,'/',frames);
    }
    await p.ev('wl.world.restore(window.__soakSave);delete window.__soakSave');
    r.restored=await record(p);
    for(let left=frames;left>0;left-=100000)await p.ev('wl.step('+Math.min(100000,left)+')',120000);
    r.replayed=await record(p);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost,wl.recovered,wl.renderer.device===window.__soakDevice]'),[null,[],0,0,true]);
    assert.deepEqual(p.errors(),[]);
    await p.close();
    return r;
  }finally{
    try{await b?.close();}finally{rmSync(dir,{recursive:true,force:true});}
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [file,count,journal]=process.argv.slice(2);
  assert.ok(file,'usage: node tests/budget-wl-soak.mjs RAW.json [frames [journal.ndjson]]');
  assert.ok(!existsSync(file)&&file!==journal,'select a new output file distinct from the journal');
  const r=await captureSoak(count===undefined?minimum:Number(count),journal);
  writeFileSync(file,JSON.stringify(r),{flag:'wx'});
  console.log(JSON.stringify(auditSoak(r,{allowShort:r.frames<minimum}),null,2));
}

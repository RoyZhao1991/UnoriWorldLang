// Replay the direct-display geometry and command-bundle experiment. Only
// --run opens Chrome. Patches are never applied to files on disk.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {launch} from './browser.mjs';
import {aggregate,root,sha} from './engine-queue.mjs';

const read=file=>readFileSync(new URL(file,root));
const evidence='evidence/direct-delivery/';
const revision='d0427e16953f11d90392c0c3db48673efdea870d';
export function historicalRenderer(){
  return execFileSync('git',['show',revision+':runtime/render.js'],{cwd:root,encoding:'utf8'});
}
const methods=['base','pitch','bundle','both'];
const order='base pitch both bundle pitch bundle base both bundle both pitch base both base bundle pitch'.split(' ');

// Each hunk has a unique, exact match in both the original module and
// the embedded renderer. Ignore only line numbers, never context.
export function deliveryVariant(source,k){
  assert.ok(methods.includes(k));
  for(const key of k==='both'?['pitch','bundle']:k==='base'?[]:[k]){
    const diff=read(evidence+key+'.patch').toString();
    const [header,...hunks]=diff.split(/^@@ -\d+,\d+ \+\d+,\d+ @@\n/m);
    assert.equal(header,'--- a/runtime/render.js\n+++ b/runtime/render.js\n');
    assert.ok(hunks.length);
    for(const hunk of hunks){
      const lines=hunk.slice(0,-1).split('\n');
      assert.ok(lines.every(s=>!s||' +-'.includes(s[0])));
      const part=skip=>lines.filter(s=>s[0]!==skip).map(s=>s.slice(1)+'\n').join('');
      const before=part('+'),after=part('-');
      assert.ok(before && source.includes(before) && source.indexOf(before)===source.lastIndexOf(before));
      source=source.replace(before,()=>after);
    }
  }
  return source;
}

async function build(h){
  assert.ok([1080,2160].includes(h));
  // Historical hashes cover the entire player, down to the JS source.
  // Never substitute current compiler output into the old measurement.
  const dir=mkdtempSync(join(tmpdir(),'wl-direct-history-'));
  try{
    const input=execFileSync('git',['archive',revision,'--',
      'src','runtime','lib','verify','wl.mjs','package.json','LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md',
      'tests/compare-engines.mjs','tests/browser.mjs','tests/engine-probe.mjs','tests/util.mjs','tests/fixtures/direct-grid.wl'],
      {cwd:root,maxBuffer:32<<20});
    execFileSync('tar',['-xf','-'],{cwd:dir,input});
    return await archived(h,pathToFileURL(join(dir,'tests/compare-engines.mjs')));
  }finally{rmSync(dir,{recursive:true,force:true});}
}

async function archived(h,driver){
  const chunks=readFileSync(driver,'utf8').split('const setup=async function');
  assert.equal(chunks.length,2);
  for(const k of ['PROFILE','WL_OPT','WL_IDENTITY','WL_TRANSIENT','WL_VARYING','WL_PACK_STATIC','SAMPLES'])
    delete process.env[k];
  process.env.WL_CHROMA='1';
  process.env.DENSE=String(h/540);
  const script=new URL('build-only.mjs',driver);
  assert.ok(!chunks[0].includes('await launch('));
  writeFileSync(script,chunks[0]+'\nexport {wlGPU,count};',{flag:'wx'});
  const {wlGPU,count}=await import(script);
  const ref=JSON.parse(read('evidence/chroma/'+(h===1080?'1080e':'4ke')+'.json'));
  assert.equal(ref.rounds.length,6);
  for(const round of ref.rounds)assert.equal(sha(wlGPU),round.builds.worldGPU);
  assert.equal(count,3840*(h/540)**2);
  const pages=Object.fromEntries(methods.map(k=>[k,deliveryVariant(wlGPU,k)]));
  assert.equal(new Set(Object.values(pages).map(sha)).size,4);
  return {count,pages};
}

function tick(t){
  wl.io.write({seconds:t});wl.step(1);return wl.frame(0);
}
async function verify(tick,mode){
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('webgpu');
  const {device:d}=wl.renderer,q=d.queue, {width:w,height:h}=canvas;
  const config=ctx.getConfiguration();
  ctx.configure({...config,usage:config.usage|GPUTextureUsage.COPY_SRC});
  const read=d.createBuffer({size:w*h*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const frames=[], counts={};
  for(const [C,k] of [[GPURenderPassEncoder,'executeBundles'],[GPURenderPassEncoder,'drawIndexed'],[GPURenderBundleEncoder,'drawIndexed'],[GPUQueue,'writeBuffer']]){
    const old=C.prototype[k],name=C.name+'.'+k;
    C.prototype[k]=function(...args){
      const rec=counts[name]??={calls:0};
      rec.calls++;
      if(k==='drawIndexed')rec.args=args;
      if(k==='writeBuffer')rec.bytes=(rec.bytes??0)+(args[4]??args[2].length)*(args[2].BYTES_PER_ELEMENT??1);
      return old.apply(this,args);
    }
  }
  const times=[...Array.from({length:60},(_,j)=>j*.057),...Array.from({length:120},(_,j)=>(j+1)*.047),...Array.from({length:320},(_,j)=>j*.047)];
  wl.renderer.redraw();
  for(const t of times){
    const v=ctx.getCurrentTexture();
    if(!tick(t))throw Error('no draw at '+t);
    const e=d.createCommandEncoder();
    e.copyTextureToBuffer({texture:v},{buffer:read,bytesPerRow:w*4},[w,h]);q.submit([e.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const sha=await crypto.subtle.digest('SHA-256',read.getMappedRange());
    frames.push(Array.from(new Uint8Array(sha),n=>n.toString(16).padStart(2,'0')).join(''));
    read.unmap();
  }
  return {frames,counts,format:config.format,usage:config.usage,alphaMode:config.alphaMode};
}
async function timing(draw,n=120){
  const queue=wl.renderer.device.queue;
  for(let j=0;j<60;j++)draw(j*.057);
  await queue.onSubmittedWorkDone();
  const samples=[],cpu=[];
  for(let i=0;i<n;i++){
    const t=performance.now();draw((i+1)*.047);cpu.push(performance.now()-t);
    await queue.onSubmittedWorkDone();samples.push(performance.now()-t);
  }
  const grouped=[];
  for(let j=0;j<20;j++){
    const t=performance.now();
    for(let i=0;i<16;i++)draw((j*16+i)*.047);
    await queue.onSubmittedWorkDone();grouped.push((performance.now()-t)/16);
  }
  return {samples,cpu,grouped,userAgent:navigator.userAgent};
}

async function capture(mode,h){
  assert.ok(['verify','timing','reverse'].includes(mode));
  const {count,pages}=await build(h),w=h*16/9;
  const sequence=mode==='verify'?methods:mode==='timing'?order:order.toReversed();
  if(mode==='reverse')mode='timing';
  const srv=createServer((req,res)=>{
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('content-type','text/html; charset=utf-8');
    res.end(pages[req.url.split('?')[0].slice(1)]??'');
  });
  const b=await launch({width:w,height:h,developer:false});
  let images;
  try{
    await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
    for(const k of sequence){
      const p=await b.page('http://127.0.0.1:'+srv.address().port+'/'+k+'?manual=1&size='+w+'x'+h);
      try{
        await p.ready(30000);
        const raw=await p.ev('('+(mode==='timing'?timing:verify)+')('+tick+(mode==='timing'?'':','+JSON.stringify(mode))+')',140000);
        const info=await p.ev('({stats:wl.stats(),geometry:wl.renderer.geometry,info:wl.renderer.info,errors:wl.renderer.errors})');
        const record={k,h,sha:sha(pages[k]),...info,...raw};
        console.log(JSON.stringify(record));
        assert.deepEqual(p.errors(),[]);
        assert.deepEqual(info.errors,[]);
        assert.equal(info.info.fallback,false);
        assert.deepEqual(info.stats.views,[{instances:count,triangles:count*12,draws:1,nodes:1}]);
        if(mode!=='timing'){
          images??=raw.frames;
          assert.deepEqual(raw.frames,images);
        }
      }finally{await p.close();}
    }
  }finally{await b.close();srv.close();srv.closeAllConnections();}
}

const lines=s=>s.toString().trim().split('\n').map(s=>JSON.parse(s));
const parse=(k,h)=>lines(read(evidence+k+'-'+h+'.jsonl'));
const quant=a=>{
  const x=a.toSorted((a,b)=>a-b),n=x.length;
  assert.ok(n&&x.every(v=>Number.isFinite(v)&&v>=0));
  return [n,(x[(n-1)>>1]+x[n>>1])/2,x[Math.ceil(.95*n)-1],x[Math.ceil(.99*n)-1]].map(a=>+a.toFixed(6));
};

async function audit(){
  const results=[];
  for(const h of [1080,2160]){
    const runs=lines(gunzipSync(read('evidence/queue/'+h+'.ndjson.gz'))),ref=aggregate(runs);
    const wait={};
    for(const group of [1,16]){
      const rows=runs.flatMap(x=>x.queue.worldGPU.rows.filter(r=>r.group===group&&r.kind==='draw').flatMap(x=>x.samples));
      const af=rows.map(({submitMs,completeMs})=>[completeMs/group,submitMs/group,(completeMs-submitMs)/group]);
      const measures=[0,1,2].map(j=>quant(af.map(a=>a[j])));
      const peer=ref.babylonGPU['draw'+group].perOperationMs;
      const ratios=['median','p95','p99'].map((s,j)=>+(peer[s]/measures[2][j+1]).toFixed(4));
      const tails=[.95,.99].map(p=>{
        const cut=[0,1,2].map(j=>af.map(a=>a[j]).sort((x,y)=>x-y)[Math.ceil(af.length*p)-1]);
        const slow=af.filter(a=>a[0]>=cut[0]);
        const both=[1,2].map(j=>slow.filter(a=>a[j]>=cut[j]).length);
        return {p,n:slow.length,submit:both[0],waiting:both[1]};
      });
      wait[group]={measures,ratios,tails};
    }
    const {count,pages}=await build(h);
    const checks=parse('verify',h);
    assert.deepEqual(checks.map(x=>x.k),methods);
    assert.equal(checks[0].sha,runs[0].builds.worldGPU);
    const quality={};
    for(const c of checks){
      assert.equal(c.h,h);
      assert.equal(c.sha,sha(pages[c.k]));
      assert.deepEqual(c.info,{vendor:'apple',architecture:'metal-3',description:'',fallback:false});
      assert.deepEqual([c.format,c.alphaMode,c.usage],['bgra8unorm','premultiplied',16]);
      assert.deepEqual(c.stats.views,[{instances:count,triangles:count*12,draws:1,nodes:1}]);
      assert.equal(c.frames.length,500);
      assert.equal(new Set(c.frames).size,378);
      const packed=['pitch','both'].includes(c.k),bundled=['bundle','both'].includes(c.k);
      assert.deepEqual(c.geometry,{backing:936,hostBytes:packed?1394:2258,active:packed?168:480,
        capacity:packed?216:624,uploaded:packed?168:480,rebuilds:1});
      if(bundled)assert.deepEqual(c.counts['GPURenderPassEncoder.executeBundles'],{calls:500});
      else assert.deepEqual(c.counts['GPURenderPassEncoder.drawIndexed'],{calls:500,args:[36,count,packed?48:192,0,0]});
      assert.deepEqual(c.frames,checks[0].frames);
      assert.deepEqual(c.errors,[]);
      assert.deepEqual(c.stats,checks[0].stats);
      assert.deepEqual(c.info,checks[0].info);
      assert.deepEqual(c.counts['GPUQueue.writeBuffer'],{calls:499,bytes:1996});
      assert.ok(c.frames.every(v=>/^[a-f0-9]{64}$/.test(v)));
      quality[c.k]={sha:c.sha,frames:sha(JSON.stringify(c.frames)),distinct:new Set(c.frames).size,geometry:c.geometry};
    }

    const timings=[...parse('timing',h),...parse('reverse',h)];
    assert.deepEqual(timings.map(t=>t.k),[...order,...order.toReversed()]);
    for(const t of timings){
      const c=checks.find(x=>x.k===t.k);
      assert.equal(t.h,h);
      assert.match(t.userAgent,/HeadlessChrome\/159\./);
      assert.ok(t.samples.every((s,i)=>s>0&&s>=t.cpu[i]));
      assert.ok(t.grouped.every(s=>s>0));
      assert.deepEqual(t.stats,c.stats);assert.deepEqual(t.geometry,c.geometry);assert.deepEqual(t.info,c.info);
      assert.equal(t.sha,c.sha);assert.deepEqual(t.errors,[]);
      assert.deepEqual([t.samples.length,t.cpu.length,t.grouped.length],[120,120,20]);
    }
    const metrics={};
    for(const k of methods){
      const r=timings.filter(t=>t.k===k);
      const select=records=>['samples','cpu','grouped'].map(s=>quant(records.flatMap(t=>t[s])));
      metrics[k]={all:select(r),forward:select(r.slice(0,4)),reverse:select(r.slice(4)),byRound:r.map(t=>select([t]))};
    }
    const files=['verify','timing','reverse'].map(k=>k+'-'+h+'.jsonl');
    const hashes=Object.fromEntries(files.map(f=>[f,sha(read(evidence+f))]));
    results.push({h,hashes,wait,quality,metrics});
  }
  return results;
}

if(process.argv[1]&&pathToFileURL(realpathSync(process.argv[1])).href===import.meta.url){
  if(process.argv[2]==='--run'){
    assert.equal(process.argv.length,5);
    await capture(process.argv[3],Number(process.argv[4]));
  }else{
    assert.equal(process.argv.length,2);
    const results=await audit();
    assert.deepEqual(results,JSON.parse(read(evidence+'summary.json')));
    console.log(JSON.stringify(results,null,2));
  }
}

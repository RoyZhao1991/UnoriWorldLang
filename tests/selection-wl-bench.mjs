// Measure one WL input, tick, four GPU reductions and a 16-byte readback.
// The point set, ray predicate and candidate count are identical.
// No rendering, timing through to the next display refresh or asset import.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir,cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT,overlay} from './util.mjs';

const count=Number(process.env.SAMPLES??51);
assert.ok(Number.isInteger(count)&&count>=3&&count<=1000);
const file=join(ROOT,'acceptance','09','09.01.wl');
const program=readFileSync(file,'utf8');
// The reference writes one candidate record for every instance, then
// reduces 64 -> 32 -> 512 per invocation. No full sort in either version.
const reference=program
  .replace('leaves:[vec4;65536]','leaves:[vec4;1048576]')
  .replace('blocks:[vec4;1024]','blocks:[vec4;16384]')
  .replace('batches:[vec4;32]','batches:[vec4;512]')
  .replace('for j in 0..16{','for j in 0..1{')
  .replace('let id=i*16+j','let id=i+j')
  .replace('0..32{h=s.nearest(h,batches[j])','0..512{h=s.nearest(h,batches[j])');
assert.ok(reference.includes('let id=i+j')&&reference.includes('0..512{'));
function variant(code,sizes){
  const c=compile(file,{readFile:overlay({[file]:code}),portable:true});
  assert.deepEqual(c.meta.compute.buffers.map(q=>q.count),sizes);
  assert.equal(c.meta.compute.jobs.filter(q=>q.rate==='tick').length,4);
  assert.equal(c.meta.compute.readbacks[0].words,4);
  return c;
}
const cases=[
  variant(reference,[1,1048576,1048576,16384,512,1]),
  variant(program,[1,1048576,65536,1024,32,1])
];

async function measure(start,n){
  const g=wl.world.compute,queue=wl.renderer.device.queue;
  const samples=[],answers=[];
  await queue.onSubmittedWorkDone();
  const reads=g.stats.downloaded,jobs=g.stats.dispatches;
  for(let j=start;j<start+n;j++){
    const x=(421*j)%1024-512,y=(277*j)%1024-512;
    const miss=j%5===0;
    const expected=miss?-1:(y+512)*1024+(x+512);
    const input={cursor:[(x+(miss?.4:0))/512,(y+(miss?.4:0))/512]};
    const t=performance.now();
    wl.io.write(input);await wl.step(1);
    const hit=wl.io.read().hit;
    samples.push(performance.now()-t);answers.push(hit);
    if(hit[0]!==expected)throw Error('Expected '+expected+' at query '+j+', got '+hit);
  }
  return {samples,answers,bytes:g.stats.bytes,read:g.stats.downloaded-reads,jobs:g.stats.dispatches-jobs,
    gpu:wl.renderer.info,errors:wl.renderer.errors};
}

async function run(){
  const dir=mkdtempSync(join(tmpdir(),'wl-selection-bench-'));
  const browser=await launch({width:320,height:320,developer:false});
  try{
    const pages=[],rows=[];
    for(const [k,c] of cases.entries()){
      const file=join(dir,k+'.html');
      writeFileSync(file,webPage(c));
      const page=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x320');
      pages.push(page);await page.ready(30000);
      const warm=await page.ev('('+measure+')(0,6)',60000);
      assert.equal(warm.gpu.fallback,false);
      rows.push({gpu:warm.gpu,bytes:warm.bytes,samples:[]});
    }
    // Alternate foreground order in short batches. Timings are taken inside
    // the foreground page, never around a DevTools call.
    for(let j=0;j<count;j+=5){
      const n=Math.min(5,count-j);
      let check;
      for(const k of j%2?[1,0]:[0,1]){
        const p=pages[k];
        await p.cdp('Page.bringToFront');
        const m=await p.ev('('+measure+')('+j+','+n+')',60000);
        assert.deepEqual(m.errors,[]);assert.deepEqual(p.errors(),[]);
        assert.equal(m.read,16*n);assert.equal(m.jobs,4*n);
        if(check)assert.deepEqual(m.answers,check);
        check=m.answers;
        rows[k].samples.push(...m.samples);
      }
    }
    for(const row of rows){
      const v=row.samples.slice().sort((a,b)=>a-b),at=q=>v[Math.ceil(v.length*q)-1];
      row.median=at(.5);row.p95=at(.95);row.p99=at(.99);
    }
    console.log(JSON.stringify({cpu:cpus()[0].model,units:'ms per input, tick and 16-byte GPU readback excluding rendering',
      triangles:1048576,count,ungrouped:rows[0],grouped:rows[1],medianRatio:rows[0].median/rows[1].median},null,2));
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
}
if(process.argv.includes('--check'))console.log('Both million-instance WL plans compiled');
else await run();

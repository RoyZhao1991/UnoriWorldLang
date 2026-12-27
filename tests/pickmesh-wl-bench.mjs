// Both programs use the same world, inverse transforms, actual triangles,
// exact hit predicate, reduction and readback. Remove only the box test.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir,cpus} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {overlay} from './util.mjs';
import {source,probes,reference} from './pickmesh-wl-reference.mjs';

const rounds=Number(process.env.ROUNDS??3);
assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=50);
const file=fileURLToPath(source),program=readFileSync(source,'utf8');
const full=program.replace('if !p.overlaps(local,limits[0].xyz,limits[1].xyz){return best}','if local.near>local.far{return best}');
assert.notEqual(full,program);
const variants=[full,program].map(code=>{
  const c=compile(file,{readFile:overlay({[file]:code}),portable:true});
  const {buffers,jobs,readbacks}=c.meta.compute;
  assert.equal(buffers.find(q=>q.name==='corners').count,1800);
  assert.deepEqual(jobs.map(j=>j.name),['intersect','group','nearest']);
  assert.deepEqual(readbacks.map(r=>r.words),[4]);
  return c;
});

async function measure(inputs){
  const g=wl.world.compute;
  await wl.renderer.device.queue.onSubmittedWorkDone();
  const before=g.stats.downloaded,dispatches=g.stats.dispatches,samples=[],answers=[];
  for(const input of inputs){
    const t=performance.now();
    wl.io.write(input);
    await wl.step(1);
    const hit=wl.io.read().hit;
    samples.push(performance.now()-t);
    answers.push(hit);
  }
  return {samples,answers,read:g.stats.downloaded-before,jobs:g.stats.dispatches-dispatches,
    gpu:wl.renderer.info,errors:wl.renderer.errors,bytes:g.stats.bytes};
}

async function run(){
  const expected=reference();
  const inputs=probes.map(([rayOrigin,rayVector,clip=[.001,256]])=>({free:true,rayOrigin,rayVector,clip}));
  const dir=mkdtempSync(join(tmpdir(),'wl-pickmesh-'));
  const browser=await launch({width:320,height:180,developer:false});
  try{
    const pages=[],rows=[];
    const query=(p,inputs)=>p.ev('('+measure+')('+JSON.stringify(inputs)+')',60000);
    for(const [k,c] of variants.entries()){
      const file=join(dir,k+'.html');
      writeFileSync(file,webPage(c));
      const page=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x180');
      pages.push(page);await page.ready(30000);
      const warm=await query(page,inputs.slice(0,5));
      assert.equal(warm.gpu.fallback,false);
      rows.push({gpu:warm.gpu,bytes:warm.bytes,samples:[],maxError:0});
    }
    for(let round=0;round<rounds;round++){
      for(let j=0;j<inputs.length;j+=5){
        const batch=inputs.slice(j,j+5);
        let check;
        for(const k of (j+round)%2?[1,0]:[0,1]){
          const p=pages[k],row=rows[k];
          await p.cdp('Page.bringToFront');
          const m=await query(p,batch);
          assert.deepEqual(m.errors,[]);assert.deepEqual(p.errors(),[]);
          assert.equal(m.read,16*batch.length);assert.equal(m.jobs,3*batch.length);
          if(check)assert.deepEqual(m.answers,check);
          check=m.answers;
          for(const [i,h] of m.answers.entries()){
            const e=expected[j+i];
            assert.deepEqual([h[0],h[2],h[3]],[e[0],e[2],e[3]]);
            row.maxError=Math.max(row.maxError,Math.abs(h[1]-e[1]));
            assert.ok(row.maxError<.0001);
          }
          row.samples.push(...m.samples);
        }
      }
    }
    for(const row of rows){
      const v=row.samples.slice().sort((a,b)=>a-b),at=q=>v[Math.ceil(v.length*q)-1];
      row.median=at(.5);row.p95=at(.95);row.p99=at(.99);
    }
    console.log(JSON.stringify({cpu:cpus()[0].model,units:'ms per input, tick and 16-byte GPU readback excluding rendering',
      instances:8192,triangles:4915200,probes:inputs.length,count:rounds*inputs.length,
      exhaustive:rows[0],bounds:rows[1],medianRatio:rows[0].median/rows[1].median},null,2));
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
}
if(process.argv.includes('--check'))console.log('Both 4,915,200-triangle WL plans compiled');
else await run();

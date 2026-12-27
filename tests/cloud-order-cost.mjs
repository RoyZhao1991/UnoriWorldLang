import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {runBatch,replay,stats} from './beam-cost.mjs';

// Each sequence is a permutation of exactly the same 4096 positions.
// Remove just the native WL option for the control build.
const file=join(ROOT,'acceptance/07/order.wl'),wl=readFileSync(file,'utf8');
const pages={},program={},compileMs={};
for(const key of ['boxes','gaps']){
  const source=key==='gaps'?wl:wl.replace('rayCloudGaps:true,','');
  const start=performance.now();
  const c=compile(file,{portable:true,verify:validate,readFile:overlay({[file]:source})});
  compileMs[key]=performance.now()-start;
  assert.ok(c.proof.ok&&c.meta.cinema.rayCloud);
  assert.equal(!!c.meta.cinema.rayCloudGaps,key==='gaps');
  pages[key]=webPage(c);
  program[key]={source:digest(source),page:digest(pages[key]),wasm:digest(c.wasm)};
}
const config={width:320,height:180,warmup:8,frames:32,name:'beam'};
// Rotate each possible pair of layout and traversal through all four
// positions. Reverse the latency/throughput order on consecutive visits.
const order=[0,1,3,2, 1,2,0,3, 2,3,1,0, 3,0,2,1];
const names=['boxes','gaps'];
async function measure(){
  const groups=[];
  await openPages(320,pages,async open=>{
    for(const [i,index] of order.entries()){
      const mode=index>>1,key=names[index&1];
      groups.push(await open(key,async p=>{
        if(mode){await p.key('KeyG',true);await p.key('KeyG',false);}
        await p.ev('wl.step(2)');
        assert.equal(await p.ev('wl.state("order.mode")'),mode);
        const batches=[];
        for(const n of (i>>2)%2?[8,1]:[1,8]){
          const run=await p.ev('('+runBatch+')('+JSON.stringify(config)+','+n+')',120000);
          batches.push({n,...run});
          console.error(i,mode,n,stats(run.rows.map(r=>r[1]/n)).median.toFixed(2));
        }
        const info=await p.ev(`({live:wl.world.cloud.stats.drawn,n:wl.world.cinema.stats.rayCloudPrimitives,
          bytes:wl.world.cinema.stats.rayCloudBytes,download:wl.world.compute.stats.downloaded})`);
        const checks=[];
        for(const n of [1,13,47]){
          const img=await p.ev('('+replay+')('+n+',320,180)');
          const v=Float32Array.from(await p.ev('wl.world.compute.read("xyz").then(a=>Array.from(a))'));
          assert.equal(v.length,4*4096);
          const sorted=new Float32Array(v.length);
          for(let j=0;j<4096;j++){
            const k=j>=4080||!mode?j:(j%2)*2040+(j>>1);
            sorted.set(v.subarray(4*j,4*j+4),4*k);
          }
          checks.push({...img,positions:digest(new Uint8Array(sorted.buffer))});
        }
        return {info,mode,key,batches,checks};
      }));
    }
  });
  return {config,program,compileMs,groups};
}
function checkFrames(){
  const {digest:sha,rows}=JSON.parse(readFileSync(join(ROOT,'evidence/cloud-gaps/checks.json')));
  assert.equal(sha,digest(readFileSync(join(ROOT,'tests/cloud-gaps.browser.test.mjs'))));
  const names=['sparse','interleaved','radius','radius','axis','axis','drag','drag','drag'];
  assert.deepEqual(rows.map(r=>r.gaps),names);
  assert.deepEqual(rows.map(r=>r.count),[64,64,2,2,2,2,73,73,73]);
  assert.deepEqual(rows.map(r=>r.step),[0,0,0,1,0,1,0,1,2]);
  for(const [i,r] of rows.entries()){
    assert.equal(r.n,320*180*3);
    assert.equal(r.downloaded,0);
    assert.ok(r.builds>0&&(!r.step||r.builds>rows[i-1].builds));
    assert.deepEqual(r.off,r.on);
    for(const key of ['hdr','rgba']){
      assert.match(r.off[key],/^[0-9a-f]{64}$/);
      if(r.step)assert.notEqual(r.off[key],rows[i-1].off[key]);
    }
    assert.ok(r.max<.012&&r.codes<=1&&r.displayMean<.002&&r.hdrMax<.002&&r.hdrMean<.0005);
    assert.equal(r.hdrMax,Math.abs(r.where.radiance-r.where.ref));
  }
  assert.deepEqual(rows[0].off,rows[1].off);
  assert.deepEqual(rows[6].on,rows[8].on);
  return {pairs:rows.length,channels:rows.reduce((s,r)=>s+r.n,0),
    max:Math.max(...rows.map(r=>r.hdrMax)),mean:rows.reduce((s,r)=>s+r.hdrMean,0)/rows.length,
    codes:Math.max(...rows.map(r=>r.codes))};
}
function summarize(data){
  assert.deepEqual(data.config,config);
  assert.deepEqual(data.program,program);
  assert.deepEqual(data.groups.map(g=>2*g.mode+names.indexOf(g.key)),order);
  const ref=data.groups[0];
  assert.equal(ref.checks.length,3);
  for(const shot of ref.checks)for(const key of ['positions','hdr','rgba'])assert.match(shot[key],/^[a-f0-9]{64}$/);
  for(const k of ['positions','hdr','rgba'])assert.equal(new Set(ref.checks.map(c=>c[k])).size,3);
  for(const [i,g] of data.groups.entries()){
    assert.deepEqual(g.info,{live:4096,n:4096,bytes:163840,download:0});
    assert.deepEqual(g.checks,ref.checks);
    assert.deepEqual(g.batches.map(b=>b.n),(i>>2)%2?[8,1]:[1,8]);
    for(const b of g.batches){
      assert.equal(b.frames,40);
      assert.equal(b.rows.length*b.n,32);
      for(const k of ['browser','bytes','triangles','adapter'])assert.deepEqual(b[k],ref.batches[0][k]);
      assert.ok(!b.adapter.fallback&&b.firstFrameMs>0&&b.bytes>0);
      for(const [sent,done] of b.rows)assert.ok(sent>=0&&done>0&&sent<=done);
    }
  }
  const result={gpu:ref.batches[0].bytes,compileMs:data.compileMs};
  for(const mode of [0,1])for(const key of names){
    const groups=data.groups.filter(g=>g.mode===mode&&g.key===key);
    const timings=n=>groups.flatMap(g=>g.batches.find(b=>b.n===n).rows.map(r=>r[1]));
    const waits=timings(1),queued=timings(8);
    assert.equal(waits.length,128);assert.equal(queued.length,16);
    result[(mode?'interleaved':'clustered')+'-'+key]={first:stats(groups.map(g=>g.batches[0].firstFrameMs)),single:stats(waits),
      missed:waits.filter(x=>x>1000/60).length,fps:8000*queued.length/queued.reduce((a,b)=>a+b,0)};
  }
  return result;
}
if(process.argv.includes('--run')){
  const data=await measure();
  summarize(data);
  console.log(JSON.stringify(data,null,2));
}else{
  const data=JSON.parse(readFileSync(join(ROOT,'evidence/cloud-gaps/order.json')));
  console.log(JSON.stringify({...summarize(data),optical:checkFrames()},null,2));
}

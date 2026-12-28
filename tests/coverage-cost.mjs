// Compare full 4x coverage encodings, with no instrumentation in the timed
// pages. A display mismatch is reported even when the original is unstable.
// This is a cost diagnostic, never an equivalence or speedup certificate.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile,flatEye} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats} from './beam-cost.mjs';

const [mode,size,file,variant]=process.argv.slice(2),width=Number(size);
assert.ok(!variant||['--flat','--original'].includes(variant));
assert.ok(['--run','--audit'].includes(mode)&&[1280,1920,3840].includes(width)&&file,
  'coverage-cost.mjs --run|--audit 1280|1920|3840 <file>');
const path=join(ROOT,'examples/courtyard/main.wl');
const start=performance.now(),built=compile(path,{portable:true,verify:validate});
const compileMs=performance.now()-start;
assert.ok(built.proof.ok);
const names=variant?[variant==='--flat'?'explicit':'baseline','flat']:['baseline','explicit'];
const pages={},emitMs={},details={};
let flatBuild;
if(variant){
  const t=performance.now();
  flatBuild=compile(path,{portable:true,verify:validate,[flatEye]:true});
  details.flatCompileMs=performance.now()-t;
  assert.ok(flatBuild.proof.ok);
  assert.notEqual(digest(flatBuild.wasm),digest(built.wasm));
}
for(const id of names){
  const t=performance.now();
  pages[id]=webPage(id==='flat'?flatBuild:built,undefined,{explicitCoverage:id==='explicit'});
  emitMs[id]=performance.now()-t;
}
assert.ok(pages[names[0]]!==pages[names[1]]);
const frames=64,warmup=8,span=frames+warmup;
const plan=[0,1,1,0,1,0,0,1].map((k,i)=>({
  id:names[k],order:(i+(i>>2))%2?[1,8]:[8,1]
}));
const header={...(variant?{flatWasm:digest(flatBuild.wasm)}:{}),width,frames,warmup,plan,source:digest(readFileSync(path)),wasm:digest(built.wasm),
  pages:names.map(id=>digest(pages[id])),probe:digest(sample.toString()+measure.toString())};

// Keep only known byte counts. In particular, these are logical allocation
// sizes, not peak VRAM, compressed storage, driver overhead or bandwidth.
async function sample(w,n,count,warm){
  const r=wl.renderer,q=r.device.queue,canvas=document.querySelector('canvas');
  const rows=[],states=[];
  if(!n&&(count||warm))throw Error('invalid readback schedule');
  await q.onSubmittedWorkDone();
  for(let i=-warm;i<count;i+=n){
    const t=performance.now();
    for(let j=0;j<n;j++){
      if(wl.step(1))throw Error('asynchronous step');
      r.redraw();
      if(!wl.frame(0))throw Error('missed frame');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0){
      rows.push([sent-t,performance.now()-t]);
      states.push(wl.hash());
    }
  }
  let rgba;
  if(!n){
    const view=await wl.pixels(0);
    if(view.length!==w*w*9/4)throw Error('invalid readback size');
    rgba=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',view)),
      x=>x.toString(16).padStart(2,'0')).join('');
  }
  if(wl.lost||wl.trap||r.errors.length||wl.renderScale!==1||
     canvas.width!==w||canvas.height!==w*9/16)throw Error('size, scale or device error');
  const gpu={targets:r.targetBytes,geometry:r.geometry.capacity,
    patches:r.patches.residentBytes+r.patches.indexBytes,
    textures:Object.values(r.textures?.stats??{}).reduce((s,v)=>s+v.bytes,0)};
  const bytes={gpu,host:r.geometry.hostBytes,wasm:wl.prog.mem.buffer.byteLength};
  const scene={state:wl.hash(),time:wl.state('main.t'),stats:wl.stats(),bytes,
    adapter:r.info,browser:navigator.userAgent};
  return n?{n,rows,states,scene,first:wl.firstFrameMs}:{rgba,scene};
}

async function measure(){
  const utc=new Date().toISOString(),runs=[],shots={};
  const call=(p,...args)=>p.ev('('+sample+')(...'+JSON.stringify([width,...args])+')',120000);
  for(let r=0;r<2;r++)await openPages(width,pages,async open=>{
    for(const {id,order} of plan.slice(4*r,4*r+4)){
      runs.push(await open(id,async p=>{
        const batches=[];
        for(const n of order)batches.push(await call(p,n,frames,warmup));
        return {id,batches};
      }));
    }
  });
  // A separate, equally stepped replay. Sample the beginning and four
  // checkpoints across the same two (8 + 64) tick intervals.
  await openPages(width,pages,async open=>{
    for(const id of names)shots[id]=await open(id,async p=>{
      const snapshots=[];
      for(let i=0;i<5;i++){
        if(i)await p.ev('for(let j=0;j<'+span/2+';j++){if(wl.step(1)||!wl.frame(0))throw Error("replay draw")}');
        snapshots.push(await call(p,0,0,0));
      }
      return snapshots;
    });
  });
  return {header,utc,compileMs,emitMs,runs,shots};
}

function audit(data){
  assert.deepEqual(data.header,header);
  const {runs,shots}=data,base=runs[0].batches[0].scene;
  assert.ok(base.adapter.fallback===false&&base.browser&&base.adapter.vendor);
  const {gpu,host,wasm}=base.bytes;
  assert.ok(host>0&&wasm>0&&gpu.targets>0&&gpu.geometry>0&&gpu.patches>0&&gpu.textures>=0);
  assert.ok(base.stats.views[0].triangles>0&&base.stats.views[4].triangles>0);
  assert.deepEqual(runs.map(r=>r.id),plan.map(x=>x.id));
  const traces=new Set(),controls=[{},{}],scenes=[];
  for(const [i,{batches}] of runs.entries()){
    assert.deepEqual(batches.map(b=>b.n),plan[i].order);
    assert.equal(batches[0].first,batches[1].first);
    for(const [j,{n,rows,states,scene,first}] of batches.entries()){
      assert.ok(first>0);
      assert.equal(rows.length,frames/n);assert.equal(states.length,rows.length);
      assert.ok(rows.every(([cpu,wall])=>cpu>=0&&wall>=cpu&&wall>0));
      const trace=JSON.stringify(rows);
      assert.ok(!traces.has(trace),'repeated measurements');traces.add(trace);
      assert.equal(new Set(states).size,states.length);
      assert.equal(scene.state,states.at(-1));
      assert.deepEqual(scene,scenes[j]??=scene);
      assert.deepEqual(states,controls[j][n]??=states);
      assert.deepEqual(scene.adapter,base.adapter);assert.equal(scene.browser,base.browser);
      assert.ok(Math.abs(scene.time-(j+1)*span/60)<1e-5);
    }
  }
  for(const c of controls)assert.deepEqual(c[8],c[1].filter((_,i)=>i%8===7));
  const result={width,compileMs:data.compileMs,emitMs:data.emitMs,bytes:base.bytes,
    gpuKnownBytes:Object.values(gpu).reduce((a,b)=>a+b,0),views:base.stats.views};
  assert.ok(data.compileMs>0);
  if(variant){assert.ok(data.flatCompileMs>0);result.flatCompileMs=data.flatCompileMs;}
  for(const id of names){
    assert.ok(data.emitMs[id]>0);
    const batches=runs.filter(r=>r.id===id).flatMap(r=>r.batches);
    const one=batches.filter(b=>b.n===1),many=batches.filter(b=>b.n===8);
    const fps=g=>1000*frames*g.length/g.flatMap(b=>b.rows).reduce((t,row)=>t+row[1],0);
    result[id]={latency:stats(one.flatMap(b=>b.rows.map(v=>v[1]))),
      cpu:stats(one.flatMap(b=>b.rows.map(v=>v[0]))),first:one.map(b=>b.first),
      fps:fps(many),rounds:[fps(many.slice(0,2)),fps(many.slice(2))]};
    assert.equal(shots[id].length,5);
    assert.equal(new Set(shots[id].map(v=>v.rgba)).size,5);
    for(const [j,{rgba,scene}] of shots[id].entries()){
      assert.match(rgba,/^[0-9a-f]{64}$/);
      assert.deepEqual(scene,shots[names[0]][j].scene);
      assert.deepEqual(scene.adapter,base.adapter);assert.equal(scene.browser,base.browser);
      assert.ok(Math.abs(scene.time-j*span/120)<1e-5);
      if(j===2||j===4)assert.deepEqual(scene,scenes[j/2-1]);
    }
  }
  result.rgbaMismatchTicks=shots[names[0]].flatMap(({rgba},i)=>rgba===shots[names[1]][i].rgba?[]:[i*span/2]);
  if(variant==='--flat')assert.deepEqual(result.rgbaMismatchTicks,[]);
  return result;
}
if(mode==='--run')writeFileSync(file,JSON.stringify({...await measure(),...details})+'\n',{flag:'wx'});
console.log(JSON.stringify(audit(JSON.parse(readFileSync(file)))));

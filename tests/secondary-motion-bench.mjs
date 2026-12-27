// Run alone on a hardware adapter. The input shader and Wasm are identical.
// node tests/secondary-motion-bench.mjs > evidence/secondary-motion.json
// node tests/secondary-motion-bench.mjs --check   # compile and Wasm only
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {cpus,tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile,defaultRead} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';

const cfg={width:640,height:360,frames:60,warmup:12,rounds:2,burst:4,step:.055,
  probes:[0,9,24,43,55],objects:6,triangles:2642,minimumReuses:45};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const source='acceptance/07/moving-mesh.wl';
const start=performance.now();
const c=compile(join(ROOT,source),{portable:true});
const compileMs=performance.now()-start;
// Optionally compare two geometry implementations with reuse enabled
// on BOTH pages. No other emitted byte, including WGSL and Wasm, may vary.
const geometryFile=process.env.WL_GEOMETRY_BASELINE;
const oldGeometry=geometryFile&&readFileSync(geometryFile,'utf8');
const newGeometry=readFileSync(join(ROOT,'runtime/ray-geometry.js'),'utf8');
if(geometryFile){
  assert.ok(oldGeometry&&oldGeometry!==newGeometry);
  cfg.compareGeometry=true;
}
function referencePage(html){
  if(geometryFile){
    assert.equal(html.split(newGeometry).length,2,'the runtime must be embedded once');
    const reference=html.replace(newGeometry,()=>oldGeometry);
    assert.equal(reference.replace(oldGeometry,()=>newGeometry),html);
    return reference;
  }
  const enabled='const reuseTopology=true;',disabled='const reuseTopology=false;';
  assert.equal(html.split(enabled).length,2,'expected one topology switch');
  assert.ok(!html.includes(disabled));
  const off=html.replace(enabled,disabled);
  assert.equal(off.replace(disabled,enabled),html);
  return off;
}
const original=webPage(c),reference=referencePage(original);
assert.equal(c.meta.universe.adaptive,false);
assert.equal(c.meta.cinema.rayMaterials,true);
assert.equal(c.meta.cinema.rayTriangles,cfg.triangles);
assert.equal(cfg.frames%cfg.burst,0);

// Inspect the emitted instances before any hardware run. Validate each
// target's motion on every measured step and its reflected coverage.
function inspect(){
  const p=instantiate(c);p.init();
  const io=ports(p).api,L=c.meta.layout;
  const centers={};
  let previous,minStep=Infinity,minMargin=Infinity,minRelativeStep=Infinity;
  const addr=k=>L[k].addr>>2;
  assert.equal(c.meta.nStatic,1);
  for(let step=-cfg.warmup;step<cfg.frames;step++){
    io.write({animate:false,phase:step*cfg.step});
    p.tick();p.view(0,cfg.width,cfg.height);
    assert.equal(p.i32[addr('n_dyn')],cfg.objects);
    assert.equal(p.i32[addr('stats')],1);
    assert.equal(p.i32[addr('stats')+1],2);
    const xyz=[],projected=[];
    let faces=0;
    for(let j=0;j<=cfg.objects;j++){
      const k=addr('insts')+16*j;
      const mesh=c.meta.meshes[c.meta.batches[p.i32[k+3]].mesh];
      assert.equal(p.f32[addr('ray_colors')+4*j+3],2);
      assert.ok(mesh.ray);
      faces+=mesh.lods[0][1]/3;
      if(!j)continue;
      const [x,y,z]=p.f32.subarray(k,k+3),r=p.f32[k+8],depth=1.996+z;
      assert.ok(z-r>2,'target entered the primary camera');
      // Virtual reflected eye and fov with tan(fov/2)=0.5.
      for(const [d,tan] of [[Math.abs(x),.5*cfg.width/cfg.height],[Math.abs(y),.5]])
        minMargin=Math.min(minMargin,(tan*depth-d)/Math.hypot(1,tan)-r);
      xyz.push([x,y,z]);
      projected.push([Math.round(cfg.width/2+cfg.height*x/depth),Math.round(cfg.height/2-cfg.height*y/depth)]);
    }
    assert.equal(faces,cfg.triangles);
    if(previous){
      const changes=xyz.map((p,i)=>p.map((x,j)=>x-previous[i][j]));
      for(const delta of changes)minStep=Math.min(minStep,Math.hypot(...delta));
      for(let i=1;i<changes.length;i++){
        const relative=changes[i].map((d,k)=>d-changes[0][k]);
        minRelativeStep=Math.min(minRelativeStep,Math.hypot(...relative));
      }
    }
    if(cfg.probes.includes(step))centers[step]=projected;
    previous=xyz;
  }
  assert.ok(minStep>0&&minRelativeStep>0&&minMargin>0,'static or clipped sphere');
  return {testedSteps:cfg.warmup+cfg.frames,minStep,minRelativeStep,minMargin,centers};
}
const report={...cfg,source,hostCPU:cpus()[0].model,node:process.version,
  compileMs,wasmBytes:c.wasm.byteLength,wasmSHA256:digest(c.wasm),layoutBytes:c.report.memoryBytes,
  htmlBytes:Buffer.byteLength(original),htmlSHA256:digest(original),referenceSHA256:digest(reference),
  ...(geometryFile?{geometrySHA256:[digest(oldGeometry),digest(newGeometry)]}:{}),
  change:geometryFile?'Only ray-geometry.js changes. Both pages reuse topology, with identical Wasm and shaders.':
    'Only the baseline page disables reuseTopology. Identical compiled Wasm and shaders.',
  check:inspect()};

// No per-frame CDP or pixel transfers here. The renderer's ordinary
// timestamp queries and asynchronous timing readbacks remain enabled
// on devices supporting them, equally for both configurations.
async function measure(cfg,round,reuse){
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const queue=wl.renderer.device.queue,canvas=document.querySelector('canvas');
  const metrics=()=>wl.world.metrics(),stats=wl.world.cinema.stats;
  const {adapter}=metrics();
  check(adapter.fallback===false&&!/swiftshader|llvmpipe/i.test(JSON.stringify(adapter)),'hardware adapter required');
  const size=()=>check(canvas.width===cfg.width&&canvas.height===cfg.height&&wl.renderScale===1,'wrong native size');
  size();
  function draw(i){
    wl.io.write({animate:false,phase:i*cfg.step});
    check(!wl.step(1)&&wl.frame(0),'skipped update or render');
  }
  const results={};
  for(const batch of round?[cfg.burst,1]:[1,cfg.burst]){
    for(let i=-cfg.warmup;i<0;i++)draw(i);
    await queue.onSubmittedWorkDone();
    const builds0=stats.rayBuilds,reuses0=stats.rayReuses,frames0=metrics().frames;
    const completed=[],submitted=[];
    for(let i=0;i<cfg.frames;i+=batch){
      const a=performance.now();
      for(let j=0;j<batch;j++)draw(i+j);
      const b=performance.now();
      await queue.onSubmittedWorkDone();
      const end=performance.now();
      completed.push((end-a)/batch);
      submitted.push((b-a)/batch);
    }
    const builds=stats.rayBuilds-builds0,reuses=stats.rayReuses-reuses0;
    const frames=metrics().frames-frames0;
    check(frames===cfg.frames&&builds===cfg.frames,'expected one BVH upload per frame: '+[frames,builds]);
    check((reuse||cfg.compareGeometry)?reuses>=cfg.minimumReuses&&reuses<=builds:reuses===0,'wrong number of BVH refits: '+reuses);
    check(stats.rayTriangles===cfg.triangles,'reduced ray geometry');
    const drawStats=wl.stats();
    check(drawStats.dynamic===cfg.objects&&drawStats.views[0].instances===1&&
      drawStats.views[0].triangles===2,'primary view must only see the mirror');
    size();
    results[batch]={batch,frames,builds0,reuses0,builds,reuses,fullRebuilds:builds-reuses,completed,submitted};
  }
  const m=metrics();
  check(!wl.trap&&!wl.lost&&!wl.renderer.errors.length,'render failure');
  return {adapter,browser:navigator.userAgent,firstFrameMs:wl.firstFrameMs,results,
    timing:{timestampQuery:wl.renderer.device.features.has('timestamp-query'),gpuSampleInterval:wl.renderer.gpuSampleInterval},
    resources:{triangles:stats.rayTriangles,rayCacheBytes:stats.rayCacheBytes,
      gpuKnownBytes:m.gpuKnownBytes,gpu:m.bytes,geometryHostBytes:m.geometryHostBytes,
      wasmLinearMemoryBytes:m.wasmBytes,jsHeapBytes:m.jsHeapBytes}};
}

function imageStats(buffer,previous,step){
  const {width,height}=cfg;
  assert.equal(buffer.length,width*height*4);
  let lit=0,colored=0,changed=0;
  for(let i=0;i<buffer.length;i+=4){
    const r=buffer[i],g=buffer[i+1],b=buffer[i+2],max=Math.max(r,g,b);
    if(max>40)lit++;
    if(max-Math.min(r,g,b)>20)colored++;
    if(previous&&Math.max(Math.abs(r-previous[i]),Math.abs(g-previous[i+1]),Math.abs(b-previous[i+2]))>16)changed++;
  }
  assert.ok(lit>5000&&colored>3000,'blank or uncolored image');
  if(previous)assert.ok(changed>width*height*.01,'insufficient relative motion');
  const centerPeaks=report.check.centers[step].map(([x,y])=>{
    let peak=0;
    for(let j=y-4;j<=y+4;j++)for(let k=x-4;k<=x+4;k++){
      const off=4*(j*width+k);
      peak=Math.max(peak,buffer[off],buffer[off+1],buffer[off+2]);
    }
    return peak;
  });
  assert.ok(centerPeaks.every(v=>v>25),'missing reflected target '+centerPeaks);
  return {step,sha256:digest(buffer),lit,colored,changedFromPrevious:previous?changed:null,centerPeaks};
}

function quantiles(values){
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  assert.ok(n&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((s,t)=>s+t,0)/n,median:(a[(n-1)>>1]+a[n>>1])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1]};
}

// Fresh page, same probe history, warmups and phase sequence. Read back
// only after the normal frame. A second view of that state must not alter
// the BVH. Per-frame fences here are deliberately outside the timing run.
async function replay(cfg,round){
  const stats=wl.world.cinema.stats,results={};
  function step(i){
    wl.io.write({animate:false,phase:i*cfg.step});
    if(wl.step(1))throw Error('unexpected asynchronous tick');
  }
  function draw(i){
    step(i);
    if(!wl.frame(0))throw Error('dropped replay frame '+i);
  }
  for(const i of cfg.probes){step(i);await wl.pixels(0);}
  for(const batch of round?[cfg.burst,1]:[1,cfg.burst]){
    for(let i=-cfg.warmup;i<0;i++)draw(i);
    await wl.renderer.device.queue.onSubmittedWorkDone();
    const builds0=stats.rayBuilds,reuses0=stats.rayReuses,hashes=[],rebuildAt=[];
    for(let i=0;i<cfg.frames;i++){
      const before=stats.rayReuses;
      draw(i);
      const builds=stats.rayBuilds,reuses=stats.rayReuses;
      if(builds!==builds0+i+1||stats.rayTriangles!==cfg.triangles)throw Error('wrong replay geometry at '+i);
      if(reuses===before)rebuildAt.push(i);
      const rgba=await wl.pixels(0);
      if(stats.rayBuilds!==builds||stats.rayReuses!==reuses)throw Error('capture changed the BVH at '+i);
      if(rgba.length!==cfg.width*cfg.height*4)throw Error('wrong image size');
      const bytes=await crypto.subtle.digest('SHA-256',rgba);
      hashes.push(Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join(''));
    }
    results[batch]={builds0,reuses0,builds:stats.rayBuilds-builds0,reuses:stats.rayReuses-reuses0,rebuildAt,hashes};
  }
  if(wl.trap||wl.lost||wl.renderer.errors.length)throw Error('replay render failure');
  return {adapter:wl.world.metrics().adapter,results};
}

const sceneFile=(dir,round,reuse)=>join(dir,'surface-'+round+'-'+reuse+'.html');
const open=(browser,file)=>browser.page(pathToFileURL(file).href+'?manual=1&quality=native&size='+cfg.width+'x'+cfg.height);

async function verifyTrajectories(browser,dir,runs){
  let hashes;
  for(const row of runs){
    const {round,reuse}=row,p=await open(browser,sceneFile(dir,round,reuse));
    try{
      await p.ready(45000);await p.settle();
      const proof=await p.ev('('+replay+')('+JSON.stringify(cfg)+','+round+')',90000);
      assert.deepEqual(proof.adapter,row.adapter);
      assert.deepEqual(p.errors(),[]);
      row.replay={};
      for(const batch of [1,cfg.burst]){
        const {hashes:frames,...counts}=proof.results[batch];
        for(const key of ['builds0','reuses0','builds','reuses'])
          assert.equal(counts[key],row.results[batch][key],'replay diverged from timed '+key);
        assert.equal(counts.rebuildAt.length,row.results[batch].fullRebuilds);
        row.replay[batch]=counts;
        hashes??=frames;
        assert.equal(frames.length,cfg.frames);
        for(const [i,hash] of frames.entries())assert.equal(hash,hashes[i],
          'RGBA digest mismatch at frame '+i+' round '+round+' batch '+batch+' reuse '+reuse);
        for(const {step,sha256} of row.images)assert.equal(frames[step],sha256,'probe mismatch at '+step);
      }
    }finally{await p.close();}
  }
  assert.equal(new Set(hashes).size,cfg.frames,'repeated animation frames');
  return hashes;
}

// Separate, untimed WL variant. Hold the even targets fixed, move the odd
// targets well outside the reflected field. The large jump inflates the
// old partition, the next edit rebuilds it, then a small edit refits again.
async function verifyRebuild(browser,dir,adapter){
  const entry=join(ROOT,source),program=defaultRead(entry);
  const stress=program.replace('position(i,t),NO_ROTATION',
    'position(i,0.0)+vec3(f32(i%2)*t,0.0,0.0),NO_ROTATION');
  assert.notEqual(stress,program);
  const alt=compile(entry,{portable:true,readFile:file=>file===entry?stress:defaultRead(file)});
  assert.equal(alt.wgsl,c.wgsl,'stress variant must keep the material shader');
  const html=webPage(alt),phases=[.125,4096,4097,4098],baseline=[],cases=[];
  for(const reuse of [false,true]){
    const file=join(dir,'jump-'+reuse+'.html');
    writeFileSync(file,reuse?html:referencePage(html));
    const p=await open(browser,file);
    try{
      await p.ready(45000);await p.settle();
      assert.deepEqual(await p.ev('wl.world.metrics().adapter'),adapter);
      const counters=()=>p.ev('(()=>{const s=wl.world.cinema.stats;return [s.rayBuilds,s.rayReuses,s.rayTriangles]})()');
      let previous=await counters();
      const refits=[],hashes=[];
      for(const [i,phase] of phases.entries()){
        await p.ev('wl.io.write({animate:false,phase:'+phase+'});wl.step(1)');
        const rgba=await p.pixels(0),now=await counters();
        assert.equal(rgba.length,cfg.width*cfg.height*4);
        assert.equal(now[0]-previous[0],1);
        assert.equal(now[2],cfg.triangles);
        refits.push(now[1]-previous[1]);
        previous=now;
        hashes.push(digest(rgba));
        if(!reuse)baseline.push(rgba);
        else assert.ok(rgba.equals(baseline[i]),'repartition changed RGBA at phase '+phase);
      }
      assert.deepEqual(refits,(reuse||geometryFile)?[1,1,0,1]:[0,0,0,0]);
      assert.notEqual(hashes[0],hashes[1],'the jump must change the reflection');
      assert.equal(new Set(hashes.slice(1)).size,1,'only off-screen targets should move after the jump');
      assert.deepEqual(await p.ev('[wl.trap,wl.lost,wl.renderer.errors]'),[null,0,[]]);
      assert.deepEqual(p.errors(),[]);
      cases.push({reuse,refits,hashes});
    }finally{await p.close();}
  }
  return {timed:false,change:'Odd targets translated along X by phase, all other poses fixed',
    sourceSHA256:digest(stress),wasmSHA256:digest(alt.wasm),phases,cases};
}

async function benchmark(){
  const dir=mkdtempSync(join(tmpdir(),'wl-moving-mesh-')),runs=[],baseline=[];
  let browser,measuredUTC,frameHashes,repartition;
  try{
    browser=await launch({width:cfg.width,height:cfg.height,developer:false});
    for(let round=0;round<cfg.rounds;round++)for(const reuse of round?[true,false]:[false,true]){
      const file=sceneFile(dir,round,reuse);
      writeFileSync(file,reuse?original:reference);
      const p=await open(browser,file);
      try{
        await p.ready(45000);await p.settle();
        const images=[];
        let previous;
        for(const [j,i] of cfg.probes.entries()){
          await p.ev('wl.io.write('+JSON.stringify({phase:i*cfg.step,animate:false})+');wl.step(1)');
          const rgba=await p.pixels(0);
          images.push(imageStats(rgba,previous,i));
          if(!runs.length)baseline.push(rgba);
          else assert.ok(baseline[j].equals(rgba),'RGBA mismatch at probe '+i+' round '+round+' reuse '+reuse);
          previous=rgba;
        }
        const r=await p.ev('('+measure.toString()+')('+JSON.stringify(cfg)+','+round+','+reuse+')',90000);
        assert.deepEqual(p.errors(),[]);
        if(runs.length){
          assert.deepEqual(r.adapter,runs[0].adapter);
          assert.deepEqual(r.timing,runs[0].timing);
        }
        runs.push({round,reuse,images,...r});
      }finally{await p.close();}
    }
    measuredUTC=new Date().toISOString();
    frameHashes=await verifyTrajectories(browser,dir,runs);
    repartition=await verifyRebuild(browser,dir,runs[0].adapter);
  }finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
  const summarize=reuse=>Object.fromEntries([1,cfg.burst].map(batch=>{
    const rows=runs.filter(r=>(r.optimized??r.reuse)===reuse).map(r=>r.results[batch]);
    return [batch,{completed:quantiles(rows.flatMap(r=>r.completed)),submitted:quantiles(rows.flatMap(r=>r.submitted))}];
  }));
  if(geometryFile){
    for(const row of [...runs,...repartition.cases]){
      row.optimized=row.reuse;
      row.reuse=true;
    }
    for(const r of runs)for(const batch of [1,cfg.burst]){
      assert.equal(r.results[batch].reuses,runs[0].results[batch].reuses);
      assert.deepEqual(r.replay[batch].rebuildAt,runs[0].replay[batch].rebuildAt);
    }
  }
  return {...report,measuredUTC,
    scope:'ms/frame including input, tick, view and all BVH updates, to CPU submission and GPU queue completion. Excludes presentation latency and pixel readback. Renderer timestamp sampling and asynchronous timing readbacks retain their device defaults.',
    quantiles:'Two balanced rounds. Batch 1 is per-frame. Batch 4 is contiguous groups of four divided by four, 30 samples per variant. P99 for groups is the maximum.',
    pixelCheck:'Five full-size RGBA probes byte-compared across all runs. Fresh-page replays followed the same probe, warmup and BVH update sequence. Full RGBA SHA-256 matched for every frame of both batches in both rounds. The separate repartition test byte-compared all four states. All checks untimed.',
    frameHashes,repartition,
    reference:summarize(false),optimized:summarize(true),runs};
}

console.log(JSON.stringify(process.argv.includes('--check')?report:await benchmark(),null,2));

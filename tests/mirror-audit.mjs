// Offline checks for the geometry, optics and partition measurements. Hashes recorded by the
// capture runs can be compared here, but cannot reconstruct full images.
// No compiler, browser, benchmark or writable files are required.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const evidence=name=>JSON.parse(read('evidence/'+name+'.json'));
const pair=name=>[1,2].map(i=>evidence('multiray/'+name+'-'+i));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// Commit 334966d recorded both the 5267332 baseline and its own
// runtime/ray-geometry.js. Hash those exact bytes without importing them.
const hashes=['5267332','334966d'].map(rev=>sha(read('evidence/multiray/geometry-'+rev+'.mjs')));
assert.notEqual(hashes[0],hashes[1]);
const core=pair('core'),initial=pair('hardware'),final=pair('updated');
const sources=['acceptance/07/moving-mesh.wl','examples/filament/main.wl'];
function same(a,b,keys){
  for(const k of keys)assert.deepEqual(a[k],b[k],k);
}
function sequence(a,b,n){
  assert.equal(a.length,n);
  assert.equal(new Set(a).size,n);
  for(const h of a)assert.match(h,/^[a-f0-9]{64}$/);
  assert.deepEqual(a,b);
}
function samples(a,n){
  assert.equal(a.length,n);
  assert.ok(a.every(x=>Number.isFinite(x)&&x>0));
}
function stats(values,mean=false){
  const a=values.toSorted((x,y)=>x-y),n=a.length;
  const out={n,median:(a[n/2-1]+a[n/2])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
  if(mean)out.mean=a.reduce((x,y)=>x+y,0)/n;
  return out;
}
const ratio=(a,b)=>Object.fromEntries(['median','p95','p99'].map(k=>[k,+(a[k]/b[k]).toFixed(5)]));
const recorded=new Set();
function distinct(raw){
  const digest=sha(JSON.stringify(raw));
  assert.ok(!recorded.has(digest),'duplicate timing trace');
  recorded.add(digest);
}
function checkCore(d){
  assert.deepEqual([d.oldSHA256,d.newSHA256],hashes);
  same(d,core[0],['cpu','node']);
  assert.deepEqual([d.warmup,d.frames,d.units],[90,120,'microseconds']);
  assert.deepEqual(d.orders,['AB','BA','BA','AB']);
  assert.deepEqual(d.scenes.map(s=>s.source),sources);
  return d.scenes.map((s,i)=>{
    const ref=core[0].scenes[i],faces=[2642,10756][i];
    assert.equal(s.triangles,faces);assert.equal(s.materials,faces);
    // One 64-byte leaf and one node per face, 24-byte box, 4-byte
    // ordinal and 112-byte attributes. The first node holds the header.
    assert.equal(s.oldCacheBytes,faces*(128+24+4+112));
    assert.equal(s.newCacheBytes,s.oldCacheBytes);
    assert.match(s.wasmSHA256,/^[a-f0-9]{64}$/);
    assert.equal(s.wasmSHA256,ref.wasmSHA256);
    sequence(s.frameHashes,ref.frameHashes,d.frames);
    assert.deepEqual(s.runs.map(r=>r.id),[...d.orders.join('')]);
    for(const {times:t} of s.runs){
      for(const a of [t.expand,t.refit,t.total])samples(a,d.frames);
      distinct(t.total);
      assert.ok(t.total.every((v,j)=>Math.abs(v-t.expand[j]-t.refit[j])<1e-8));
    }
    for(const id of ['A','B'])for(const key of ['expand','refit','total']){
      const raw=s.runs.filter(r=>r.id===id).flatMap(r=>r.times[key]);
      assert.deepEqual(stats(raw),s.summary[id][key]);
    }
    const {A,B}=s.summary;
    assert.equal(s.speedup,A.total.median/B.total.median);
    return {source:s.source,total:ratio(A.total,B.total)};
  });
}
function checkHardware(d,hardware){
  const first=hardware[0],base=first.runs[0];
  assert.equal(d.compareGeometry,true);assert.deepEqual(d.geometrySHA256,hashes);
  assert.equal(d.hostCPU,core[0].cpu);assert.equal(d.node,core[0].node);
  assert.ok(d.compileMs>0&&d.htmlBytes>0&&d.layoutBytes>0&&d.wasmBytes>0);
  for(const s of [d.htmlSHA256,d.referenceSHA256,d.wasmSHA256])assert.match(s,/^[a-f0-9]{64}$/);
  assert.notEqual(d.htmlSHA256,d.referenceSHA256);
  same(d,first,['htmlSHA256','referenceSHA256','wasmSHA256','layoutBytes','htmlBytes','wasmBytes','check','repartition']);
  assert.deepEqual([d.width,d.height,d.objects,d.triangles,d.source],[640,360,6,2642,sources[0]]);
  assert.deepEqual([d.frames,d.burst,d.warmup,d.rounds,d.step],[60,4,12,2,.055]);
  assert.equal(d.minimumReuses,45);
  assert.deepEqual(d.probes,[0,9,24,43,55]);
  assert.equal(d.check.testedSteps,d.frames+d.warmup);
  assert.ok(d.check.minStep>0&&d.check.minRelativeStep>0&&d.check.minMargin>0);
  sequence(d.frameHashes,first.frameHashes,d.frames);
  assert.deepEqual(d.runs.map(r=>[r.round,r.optimized]),[[0,false],[0,true],[1,true],[1,false]]);
  for(const run of d.runs){
    same(run,base,['browser','adapter','timing','images']);
    assert.ok(run.firstFrameMs>0&&run.reuse===true);
    assert.equal(run.adapter.fallback,false);
    assert.doesNotMatch(JSON.stringify(run.adapter),/swiftshader|llvmpipe/i);
    const m=run.resources;
    same(m,base.resources,['gpu','gpuKnownBytes','geometryHostBytes','wasmLinearMemoryBytes']);
    assert.equal(m.gpuKnownBytes,Object.values(m.gpu).reduce((a,b)=>a+b,0));
    assert.equal(m.triangles,d.triangles);assert.equal(m.rayCacheBytes,core[0].scenes[0].newCacheBytes);
    assert.deepEqual(run.images.map(p=>p.step),d.probes);
    for(const [i,p] of run.images.entries()){
      assert.equal(p.sha256,d.frameHashes[p.step]);
      assert.ok(p.lit>5000&&p.colored>3000&&p.centerPeaks.length===d.objects&&p.centerPeaks.every(v=>v>25));
      assert.ok(i?p.changedFromPrevious>d.width*d.height*.01:p.changedFromPrevious===null);
    }
    for(const [i,b] of (run.round?[4,1]:[1,4]).entries()){
      const r=run.results[b],q=run.replay[b];
      const warm=d.probes.length+d.warmup+i*(d.frames+d.warmup);
      assert.deepEqual([r.batch,r.frames,r.builds0,r.reuses0],[b,60,warm,warm-1]);
      assert.deepEqual([r.builds,r.reuses,r.fullRebuilds],[60,60,0]);
      same(q,r,['builds0','reuses0','builds','reuses']);
      assert.deepEqual(q.rebuildAt,[]);
      for(const a of [r.completed,r.submitted])samples(a,d.frames/b);
      distinct(r.completed);
      assert.ok(r.completed.every((v,j)=>r.submitted[j]<=v));
    }
  }
  const stress=d.repartition;
  assert.equal(stress.timed,false);
  const source=read(sources[0]).toString('utf8');
  const variant=source.replace('position(i,t),NO_ROTATION',
    'position(i,0.0)+vec3(f32(i%2)*t,0.0,0.0),NO_ROTATION');
  assert.notEqual(variant,source);
  assert.equal(stress.sourceSHA256,sha(variant));
  assert.deepEqual(stress.phases,[.125,4096,4097,4098]);
  assert.deepEqual(stress.cases.map(c=>c.optimized),[false,true]);
  for(const c of stress.cases){
    assert.equal(c.reuse,true);assert.deepEqual(c.refits,[1,1,0,1]);
    assert.deepEqual(c.hashes,stress.cases[0].hashes);
    assert.equal(c.hashes.length,4);assert.notEqual(c.hashes[0],c.hashes[1]);
    assert.equal(new Set(c.hashes.slice(1)).size,1);
  }
  const ratios={};
  for(const batch of [1,4])for(const key of ['submitted','completed']){
    for(const [optimized,table] of [[false,d.reference],[true,d.optimized]]){
      const raw=d.runs.filter(r=>r.optimized===optimized).flatMap(r=>r.results[batch][key]);
      assert.deepEqual(stats(raw,true),table[batch][key]);
    }
    ratios[batch+'-'+key]=ratio(d.reference[batch][key],d.optimized[batch][key]);
  }
  return ratios;
}
const cpu=core.map(checkCore);
const hardware=[...initial,...final];
const device=hardware.map((d,i)=>checkHardware(d,i<2?initial:final));
for(const [i,d] of hardware.entries()){
  if(i)assert.ok(Date.parse(hardware[i-1].measuredUTC)<Date.parse(d.measuredUTC));
  same(d,initial[0],['wasmSHA256','frameHashes','geometrySHA256','check','repartition']);
}

// The hardware workload and CPU benchmark use different packaging. Match
// hardware captures only to the earlier portable moving-mesh frames.
for(const suffix of ['','-repeat','-current','-current-repeat']){
  const old=evidence('secondary-motion'+suffix),d=hardware[0];
  same(old,d,['source','wasmSHA256','frames','triangles','objects','width','height','step']);
  sequence(old.frameHashes,d.frameHashes,d.frames);
  same(old.repartition,d.repartition,['sourceSHA256','wasmSHA256','phases']);
  for(const c of old.repartition.cases)assert.deepEqual(c.hashes,d.repartition.cases[0].hashes);
}
// Validate the standalone path timings from raw samples and their motion
// probes. Unlike the geometry benchmark, these are different scenes.
function checkWorkload(name,instrument){
  const d=evidence('multiray/'+name);
  const resolutions=instrument?[1280,1920]:[640,1920];
  const sources=instrument?['periscope']:['chain','layers'];
  assert.equal(d.runs.length,4*sources.length);
  assert.deepEqual([d.frames,d.warmup,d.batch],[100,12,4]);
  assert.equal(d.summary.length,4*sources.length);
  for(const width of resolutions)for(const mode of sources){
    const runs=d.runs.filter(r=>r.width===width&&r.mode===mode);
    assert.deepEqual(runs.map(r=>r.round),[0,1]);
    const source=instrument?'examples/periscope/main.wl':'acceptance/07/mirror-'+mode+'.wl';
    for(const row of runs){
      assert.equal(row.source,source);
      assert.equal(row.sourceSHA256,sha(read(source)));
      assert.equal(row.height,width*9/16);
      assert.equal(row.triangles,instrument?7126:8);
      assert.ok(row.firstFrameMs>0&&row.compileAndVerifyMs>0&&row.gpuKnownBytes>0&&row.wasmMemory>=row.wasmBytes);
      assert.equal(row.adapter.fallback,false);
      assert.ok(row.proof.std>8&&row.proof.colours>15);
      assert.match(row.imageSHA256,/^[a-f0-9]{64}$/);
      same(row,runs[0],['htmlSHA256','wasmSHA256','adapter','browser','imageSHA256','proof','gpuKnownBytes']);
    }
    for(const batch of [1,4]){
      const summary=d.summary.find(s=>s.width===width&&s.mode===mode&&s.batch===batch);
      for(const k of ['completed','submitted']){
        const raw=runs.flatMap(r=>r.samples[batch][k]);
        assert.ok(raw.length===200/batch&&raw.every(v=>Number.isFinite(v)&&v>=0));
        assert.deepEqual(stats(raw,true),summary[k]);
      }
    }
  }
}
checkWorkload('optics',false);
checkWorkload('instrument',true);
const checks=evidence('multiray/optical-samples');
for(const [frames,summary] of [[checks.optical,checks.summary],[checks.trials,checks.draftSummary]]){
  assert.equal(summary.frames,frames.length);
  assert.equal(summary.channels,frames.reduce((a,b)=>a+b.n,0));
  for(const k of ['hdrMax','hdrMean','max','codes','displayMean'])assert.equal(summary[k],Math.max(...frames.map(r=>r[k])));
  assert.ok(summary.hdrMax<.002&&summary.hdrMean<.0005&&summary.codes<=1&&summary.displayMean<.002&&summary.max<.012);
}
assert.equal(checks.summary.channels,1590162);
assert.equal(checks.draftSummary.channels,96768);
assert.equal(checks.before.distant.reduce((sum,r)=>sum+r.dark,0),35542);
const far=checks.optical.filter(r=>r.depth);
assert.equal(far.length,16);assert.ok(far.every(r=>!r.hdrMax&&!r.codes));
assert.deepEqual(checks.trials.slice(0,42),checks.trials.slice(42));


const beforeSplit=evidence('multiray/instrument');
for(const h of [720,1080]){
  const trial=evidence('multiray/split-'+h);
  assert.deepEqual([trial.width,trial.height,trial.frames,trial.warmup,trial.triangles],[h*16/9,h,40,8,7126]);
  const prev=beforeSplit.runs.find(r=>r.height===h);
  same(trial,prev,['source','sourceSHA256','wasmSHA256']);
  assert.equal(trial.html[0],prev.htmlSHA256);
  assert.notEqual(trial.html[0],trial.html[1]);
  assert.deepEqual(trial.html,evidence('multiray/split-720').html);
  sequence(trial.frameHashes,trial.frameHashes,80);
  assert.deepEqual(trial.runs.map(r=>[r.round,r.policy]),[[0,0],[0,1],[1,1],[1,0]]);
  for(const row of trial.runs){
    same(row,prev,['adapter','browser']);
    assert.equal(row.bytes,prev.gpuKnownBytes);
    for(const batch of [1,4]){
      const r=row.results[batch];
      assert.equal(r.builds,40);assert.equal(r.refits,40);
      samples(r.completed,40/batch);
      assert.ok(r.completed.every((t,i)=>r.submitted[i]>=0&&r.submitted[i]<=t));
    }
  }
  for(const batch of [1,4])for(const policy of [0,1]){
    const runs=trial.runs.filter(r=>r.policy===policy);
    const summary=trial.summary.find(r=>r.batch===batch&&r.policy===policy);
    for(const key of ['completed','submitted'])assert.deepEqual(stats(runs.flatMap(r=>r.results[batch][key]),true),summary[key]);
  }
}
console.log(JSON.stringify({geometrySHA256:hashes,ratios:'baseline / current at the same percentile',cpu,device,
  opticalChannels:checks.summary.channels,trialChannels:checks.draftSummary.channels,splitHeights:[720,1080]},null,2));

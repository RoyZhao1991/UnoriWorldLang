// A/B geometry partitions, eager vs deferred lighting, or BVH traversal.
// Independent replay hashes every RGBA byte at the same simulation steps.
import {join} from 'node:path';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {cpus,tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {validate} from '../verify/index.mjs';
import {compile} from '../src/compile.mjs';
import {compileArchive} from './mirror-archive.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const width=+(process.env.WIDTH??1280),height=width*9/16;
const projection=process.argv.includes('--projection');
const glow=projection||process.argv.includes('--glow');
const volume=process.argv.includes('--volume'),frost=glow||process.argv.includes('--frost');
assert.ok(!volume||!frost);
const lighting=process.argv.includes('--lighting'),traversal=frost||volume||process.argv.includes('--traversal');
const solstice=process.argv.includes('--solstice');
assert.ok(!(lighting&&traversal),'--lighting and --traversal are mutually exclusive');
assert.ok(!solstice||traversal,'--solstice requires --traversal');
assert.ok(!(volume||frost)||!solstice);
const source=frost?'examples/veil/main.wl':volume?'examples/lucid/main.wl':solstice?'examples/solstice/main.wl':'examples/periscope/main.wl',file=join(ROOT,source);
const started=performance.now();
const archive=process.argv.includes('--archive');
if(archive)assert.ok(process.argv.includes('--build-only'));
const c=(archive?compileArchive:compile)(file,{portable:true,verify:validate});
assert.ok(c.proof.ok);
const compileAndVerifyMs=performance.now()-started;
// Preserve previously recorded artifact hashes. Only --glow varies the
// compiler-proven unlit specialization, keeping identical Wasm on both arms.
let page=webPage(c,undefined,{specializeRays:glow,projectRays:projection});

// Fail closed if the renderer no longer has exactly one matching snippet.
// Reversing a substitution must recover every byte of the input page.
function swap(html,from,to){
  assert.equal(html.split(from).length,2,from.slice(0,80));
  const changed=html.replace(from,()=>to);
  assert.equal(changed.split(to).length,2,to.slice(0,80));
  assert.ok(changed!==html&&changed.replace(to,()=>from)===html);
  return changed;
}
function block(html,start,stop,to){
  const a=html.indexOf(start),z=html.indexOf(stop,a);
  assert.ok(a>0&&z>a&&html.lastIndexOf(start)===a&&html.lastIndexOf(stop)===z);
  return swap(html,html.slice(a,z)+stop,to+stop);
}
const axis='      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];';
const originalAxis=`      const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
      for(const tri of set)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],tri.lo[k]);hi[k]=Math.max(hi[k],tri.hi[k]);}
      const axis=[0,1,2].sort((a,b)=>(hi[b]-lo[b])-(hi[a]-lo[a]))[0];
`;
let reference;
if(lighting){
  assert.equal(c.meta.rayDeferred,true);
  const decision='if(canDefer&&sheetAlpha<0.0&&all(weight==vec3f(1.0)))';
  reference=swap(page,decision,decision.replace('canDefer','false'));
}else if(traversal){
  if(volume)assert.equal(c.meta.cinema.rayMediumDepth,2);
  else assert.ok(!c.meta.cinema.rayEnvironment,'expected rayEnvironment off in both variants');
  // Identical first-build timer on both arms. Excludes GPU execution and
  // never runs in the refit branch used by the timed motion sequence.
  function instrument(input){
    const initial=swap(input,'    const tris=[];\n    let faces=0;',
    '    const firstBuildStart=performance.now();\n    const tris=[];\n    let faces=0;');
    const publish='    publishGeometry(list,rows,corners);';
    return swap(initial,publish,publish+'\n    stats.firstBuildMs??=performance.now()-firstBuildStart;');
  }
  page=instrument(page);
  if(projection){
    assert.equal(c.report.rayUnlit,true);
    assert.equal(c.meta.cinema.rayRoughSamples,12);
    reference=instrument(webPage(c,undefined,{projectRays:false}));
    assert.ok(!reference.includes('fitRaySlabs(')&&page.includes('fitRaySlabs('));
  }else if(glow){
    assert.equal(c.report.rayUnlit,true);
    assert.equal(c.meta.cinema.rayRoughSamples,12);
    const cmp=webPage(c,undefined,{specializeRays:false,projectRays:false});
    const a='  if(s.unlit_){return RaySample(glow,',z='\n}\nfn returnedLight(';
    const before=cmp.slice(cmp.indexOf(a),cmp.indexOf(z,cmp.indexOf(a)));
    const start=before.indexOf('return RaySample(glow,');
    assert.ok(start>0&&before.includes('rayDirect('));
    const after='  '+before.slice(start,before.indexOf(';}\n',start)+1);
    assert.ok(swap(cmp,before,after)===webPage(c,undefined,{projectRays:false}));
    reference=swap(page,after,before);
  }else if(frost){
    assert.equal(c.meta.cinema.rayRoughSamples,12);
    // Same Wasm, roughness, strata and path budgets. The reference
    // retraces the identical initial segment and allocates its own tile.
    const gate='if(rough==0.){rayFirst=';
    assert.equal(c.meta.rayShader.split(gate).length,2);
    const original='cinemaShader(meta.rayShader,';
    reference=swap(page,original,"cinemaShader(meta.rayShader.replace('"+gate+"','if(false){rayFirst='),");
    reference=swap(reference,'meta.cinema?.rayRoughSamples?colors','false?colors');
  }else if(volume){
    reference=block(page,'    // For a refractive surface','    function flatten(set,depth=0){','');
    reference=block(reference,'      if(!mid&&costs&&','      if(mid===0){','');
    assert.ok(!reference.includes('splitByArea'));
  }else{
    // Restore only 9b058f3's split-axis, root span rule and slab test.
    // The Wasm, lighting and all other runtime code remain paired offline.
    reference=block(page,axis,'      const separateSpans=true;',originalAxis);
    reference=block(reference,'        // If an array of long, narrow faces','      }\n      if(mid===0){',`        const span=(hi[axis]-lo[axis])/16;
        const wide=[],small=[];
        for(const f of set){
          const a=f.lo,b=f.hi;
          (Math.max(b[0]-a[0],b[1]-a[1],b[2]-a[2])>=span?wide:small).push(f);
        }
        if(wide.length>=2&&wide.length*8<set.length){
          mid=wide.length;
          set=wide.concat(small);
        }
`);
    reference=block(reference,'      if(!any(parallel)){','      if(any(parallel&((p<node.a.xyz)|(p>node.b.xyz))))','');
  }
}else{
  // Original longest-axis median split, current slab test on both arms.
  reference=block(page,axis,'      const left=flatten(',originalAxis+`      const mid=set.length>>1;
      set.sort((a,b)=>a.lo[axis]+a.hi[axis]-b.lo[axis]-b.hi[axis]);
`);
}
const cfg={width,height,frames:40,warmup:8,triangles:frost?144:volume?220:solstice?868:7126};
const comparison=projection?'projected-slab':glow?'proven-unlit':frost?'first-hit-and-msaa':volume?'volume-area':lighting?'lighting':traversal?'traversal':'partition';
const report={...cfg,source,sourceSHA256:digest(readFileSync(file)),wasmSHA256:digest(c.wasm),
  compileAndVerifyMs,wasmBytes:c.wasm.byteLength,comparison,traversal,
  ...(frost?{samples:c.meta.cinema.rayRoughSamples,concurrent:process.env.CONCURRENT??'unspecified'}:volume?{traversalBaseline:'median',rayEnvironment:true,concurrent:process.env.CONCURRENT??'unspecified'}:traversal?{traversalBaseline:'9b058f3',rayEnvironment:false}:{}),
  host:cpus()[0].model,html:[digest(reference),digest(page)],runs:[],
  lighting,scope:'ms per WL tick plus render and queue fence. No readbacks in timings. Only the '+comparison+' policy changes, ABBA order. Fresh untimed replay for all states.'};
async function run({width,height,frames,warmup,triangles},round,verify){
  const q=wl.renderer.device.queue,c=wl.world.cinema.stats,canvas=document.querySelector('canvas');
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const {adapter}=wl.world.metrics();
  check(adapter.fallback===false&&!/swiftshader/i.test(JSON.stringify(adapter)),'hardware');
  const startup={...wl.load,coldLoadMs:wl.coldLoadMs,navigationMs:wl.navigationMs,
    firstDrawMs:wl.firstFrameMs-wl.coldLoadMs,firstGeometryBuildMs:c.firstBuildMs,
    partitions:c.rayPartitions,builds:c.rayBuilds,refits:c.rayReuses,triangles:c.rayTriangles};
  function step(){check(!wl.step(1)&&wl.frame(0),'frame');}
  let results={};
  for(const size of round?[4,1]:[1,4]){
    for(let i=0;i<warmup;i++)step();
    await q.onSubmittedWorkDone();
    const builds=c.rayBuilds,refits=c.rayReuses,partitions=c.rayPartitions,submitted=[],completed=[],hashes=[];
    for(let i=0;i<frames;i+=size){
      const a=performance.now();
      for(let j=0;j<size;j++){
        step();
        if(verify){
          const img=await wl.pixels(0);
          check(img.length===width*height*4,'pixel count');
          const buf=await crypto.subtle.digest('SHA-256',img);
          hashes.push(Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join(''));
        }
      }
      const b=performance.now();
      await q.onSubmittedWorkDone();
      const z=performance.now();
      if(!verify){submitted.push((b-a)/size);completed.push((z-a)/size);}
    }
    check(c.rayBuilds-builds===frames&&c.rayTriangles===triangles,'wrong geometry '+[c.rayBuilds-builds,c.rayTriangles]);
    check(canvas.width===width&&canvas.height===height&&wl.renderScale===1,'scale');
    results[size]={builds:c.rayBuilds-builds,refits:c.rayReuses-refits,partitions:c.rayPartitions-partitions,
      ...(verify?{hashes}:{submitted,completed})};
  }
  check(!wl.trap&&!wl.renderer.errors.length&&!wl.lost,'renderer error');
  const m=wl.world.metrics();
  const resources={geometryHostBytes:m.geometryHostBytes,rayCacheBytes:c.rayCacheBytes,wasmMemory:m.wasmBytes};
  return {adapter,firstFrameMs:wl.firstFrameMs,startup,...(c.raySlabs!==undefined?{slabs:c.raySlabs}:{}),browser:navigator.userAgent,bytes:m.gpuKnownBytes,
    ...(c.reusedTargetBytes!==undefined?{borrowed:c.reusedTargetBytes,targets:c.targetBytes,transient:GPUTextureUsage.TRANSIENT_ATTACHMENT??0}:{}),
    resources,jsHeapBytes:m.jsHeapBytes,results};
}
function summary(series){
  const a=series.toSorted((x,y)=>x-y),n=a.length;
  return {n,mean:a.reduce((x,y)=>x+y,0)/n,median:(a[n/2-1]+a[n/2])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
if(process.argv.includes('--build-only')){
  console.log(JSON.stringify(report));
  process.exit(0);
}
const dir=mkdtempSync(join(tmpdir(),'wl-split-'));
const b=await launch({width,height,developer:false});
try{
  const schedule=[[0,0],[0,1],[1,1],[1,0]];
  for(const verify of [false,true])for(const [round,policy] of verify?schedule.slice(0,2):schedule){
    const file=join(dir,'trial-'+round+'-'+policy+'-'+verify+'.html');
    writeFileSync(file,policy?page:reference);
    const p=await b.page(pathToFileURL(file).href+'?manual=1&quality=native&size='+width+'x'+height);
    try{
      await p.ready(45000);await p.settle();
      const r=await p.ev('('+run.toString()+')('+JSON.stringify(cfg)+','+round+','+verify+')',180000);
      assert.deepEqual(p.errors(),[]);
      if(projection)assert.ok(policy?r.slabs>0:r.slabs===undefined);
      if(frost)assert.equal(r.borrowed,(glow?1:policy)*width*height*32);
      if(report.runs.length){
        const a=report.runs[0];
        for(const key of ['adapter','browser','resources'])assert.deepEqual(r[key],a[key]);
        if(frost){
          assert.equal(r.transient,a.transient);
          assert.equal(r.targets+r.borrowed,a.targets+a.borrowed);
          assert.equal(r.bytes+r.borrowed,a.bytes+a.borrowed);
        }else assert.equal(r.bytes,a.bytes);
      }
      if(traversal){
        assert.equal(r.startup.triangles,cfg.triangles);
        assert.ok(r.startup.partitions>0&&r.startup.firstGeometryBuildMs>=0&&r.firstFrameMs>0);
      }
      if(lighting||traversal)for(const batch of [1,4]){
        assert.equal(r.results[batch].refits,cfg.frames);
        assert.equal(r.results[batch].partitions,0);
      }
      if(verify){
        const h=[...r.results[1].hashes,...r.results[4].hashes];
        assert.equal(new Set(h).size,cfg.frames*2);
        report.frameHashes??=h;
        if(volume||frost)(report.replay??=[]).push({policy,hashes:h});
        for(const [i,hash] of h.entries())assert.equal(hash,report.frameHashes[i],'replay frame '+i);
        for(const k of [1,4])assert.equal(r.results[k].refits,report.runs[policy].results[k].refits);
      }else{
        console.error(round,policy,summary(r.results[1].completed),summary(r.results[4].completed));
        report.runs.push({round,policy,...r});
      }
    }finally{await p.close();}
  }
}finally{await b.close();rmSync(dir,{recursive:true,force:true});}
report.summary=[];
for(const policy of [0,1])for(const batch of [1,4]){
  const all=k=>summary(report.runs.filter(r=>r.policy===policy).flatMap(r=>r.results[batch][k]));
  report.summary.push({policy,batch,completed:all('completed'),submitted:all('submitted')});
}
report.measuredUTC=new Date().toISOString();
console.log(JSON.stringify(report,null,2));

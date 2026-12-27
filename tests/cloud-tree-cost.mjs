// Compare the same reflected GPU buffer with and without spatial rejection.
// Both paths still build/refit the hierarchy on every frame. Only the
// per-ray candidate traversal changes, with the exact same leaf kernel.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {cloudTree} from '../runtime/ray-cloud.js';
import {ROOT} from './util.mjs';
import {replaceShader} from './mirror-archive.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats,replay} from './beam-cost.mjs';

export function exhaustive(shader,shape){
  const {count,start,stride}=shape;
  const at=shader.indexOf('fn cloudSegment(');
  const begin=shader.indexOf('  let parallel=',at);
  const leaf=shader.indexOf('        let k='+start+'u+'+stride+'u*i;',begin);
  const end=shader.indexOf('\n      }\n    }\n    node=',leaf);
  const output=shader.indexOf('  return vec4f(light,select(-1.,retain,found));',end);
  assert.ok(at>=0&&begin>at&&leaf>begin&&end>leaf&&output>end,'expected the point leaf kernel');
  const body=shader.slice(leaf,end);
  assert.ok(body.includes('cloudCoverage(')&&body.includes('light=mix(light,color,opacity)'));
  const loop='  for(var i=0u;i<'+count+'u;i++){\n'+body+'\n  }\n';
  const result=shader.slice(0,begin)+loop+shader.slice(output);
  assert.doesNotMatch(result.slice(at,result.indexOf('  return vec4f(light,',at)),/\b(?:node|base|lower|upper|parallel|zmax|pad)\b/);
  return result;
}

const files={grid:'acceptance/07/mirror-cloud.wl',orbits:'examples/orbits/main.wl'};
export function build(name){
  assert.ok(name==='grid'||name==='orbits');
  const file=files[name],entry=join(ROOT,file),start=performance.now();
  const tree=compile(entry,{portable:true,verify:validate});
  const compileMs=performance.now()-start;
  assert.ok(tree.proof.ok&&tree.meta.cinema.rayCloud);
  const shape=cloudTree(tree.meta.cloud);
  assert.equal(shape.count,name==='grid'?257:4096);
  const programs={tree};
  if(name==='grid')programs.linear=replaceShader(tree,s=>exhaustive(s,shape));
  const pages={},versions={};
  for(const [key,c] of Object.entries(programs)){
    pages[key]=webPage(c);
    versions[key]={page:digest(pages[key]),wasm:digest(c.wasm),bytes:c.wasm.length,shader:digest(c.meta.rayShader)};
  }
  const info={file,source:digest(readFileSync(entry)),shape,versions};
  return {pages,info,compileMs};
}

export function schedule(name,height,round){
  assert.ok([1,2].includes(round));
  const art=name==='orbits';
  assert.ok((art?[1080,2160]:[180,720]).includes(height));
  const [a,b]=round===1?['linear','tree']:['tree','linear'];
  const order=art?['tree','tree']:[a,b,b,a];
  return {name,height,width:height*16/9,round,order,warmup:8,frames:32};
}

async function batch({width,height,warmup,frames,name},n){
  const q=wl.renderer.device.queue,rows=[],cinema=wl.world.cinema.stats;
  const art=name==='orbits';
  const state=()=>({draws:cinema.frames,refits:cinema.rayCloudBuilds,dispatches:wl.world.compute.stats.dispatches,
    ticks:wl.world.metrics().ticks,...(art?{time:wl.state('main.frame'),active:wl.state('main.active'),
      held:wl.state('main.held'),planet:wl.state('main.planet'),direct:wl.state('main.direct')}:{} )});
  await q.onSubmittedWorkDone();
  const before=state();
  for(let i=-warmup;i<frames;i+=n){
    const t=performance.now();
    for(let j=0;j<n;j++){
      const pending=wl.step(1);
      if(pending)await pending;
      wl.renderer.redraw();
      if(!wl.frame(0))throw Error('missing draw');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0)rows.push([sent-t,performance.now()-t]);
  }
  const after=state(),canvas=document.querySelector('canvas'),m=wl.world.metrics();
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||m.paused||
     wl.lost||wl.trap||wl.renderer.errors.length)throw Error('invalid frame sequence');
  return {n,rows,before,after,firstFrameMs:wl.firstFrameMs,browser:navigator.userAgent,adapter:m.adapter,
    gpu:m.gpuKnownBytes,wasm:m.wasmBytes,geometryHost:m.geometryHostBytes,bytes:m.bytes,
    cloud:m.cloud.count,density:m.cloud.density,drawn:m.cloud.drawn,primitives:cinema.rayCloudPrimitives,
    treeBytes:cinema.rayCloudBytes,triangles:cinema.rayTriangles,downloaded:m.compute.downloaded};
}

export async function measure(config){
  const {name,width,height,order}=config,{pages,info,compileMs}=build(name);
  const runs=[];
  await openPages(width,pages,async open=>{
    for(const [i,key] of order.entries()){
      const run=await open(key,async p=>{
        const groups=[],shots=[];
        for(const n of (i+config.round)%2?[1,8]:[8,1]){
          const group=await p.ev('('+batch+')('+JSON.stringify(config)+','+n+')',180000);
          groups.push(group);
          console.error(name,height,config.round,key,n,JSON.stringify(stats(group.rows.map(v=>v[1]/n))));
        }
        for(const [ticks,keys] of name==='orbits'?[[1,[]],[11,[]],[23,[]]]:[[1,[]],[1,['ArrowRight','KeyC']],[1,['Space','KeyB']]]){
          for(const code of keys){await p.key(code,true);await p.key(code,false);}
          shots.push(await p.ev('('+replay+')('+ticks+','+width+','+height+')',60000));
        }
        return {key,groups,shots};
      });
      runs.push(run);
    }
  });
  return {config,info,compileMs,runs};
}


export function summarize(reports){
  const {config:{name,height},runs:[first],info}=reports[0];
  const art=name==='orbits',m=first.groups[0],result={};
  assert.deepEqual(info,build(name).info);
  assert.ok([1,2].includes(reports.length));
  if(reports.length===2)assert.deepEqual(reports.map(r=>r.config.round),[1,2]);
  assert.equal(first.shots.length,3);
  for(const k of ['hdr','rgba']){
    for(const s of first.shots)assert.match(s[k],/^[a-f0-9]{64}$/);
    assert.equal(new Set(first.shots.map(s=>s[k])).size,3);
  }
  for(const {config:c,info:metadata,compileMs,runs} of reports){
    assert.deepEqual(c,schedule(name,height,c.round));
    assert.deepEqual(metadata,info);
    assert.ok(compileMs>0);
    assert.deepEqual(runs.map(run=>run.key),c.order);
    for(const [i,{groups,shots}] of runs.entries()){
      assert.deepEqual(shots,first.shots);
      assert.deepEqual(groups.map(g=>g.n),(i+c.round)%2?[1,8]:[8,1]);
      assert.deepEqual(groups[0].after,groups[1].before);
      assert.equal(groups[0].before.ticks,0);
      for(const g of groups){
        for(const k of ['browser','adapter','gpu','wasm','geometryHost','bytes','triangles'])assert.deepEqual(g[k],m[k]);
        assert.ok(!g.adapter.fallback&&g.gpu>0&&g.wasm>0&&g.firstFrameMs>0&&g.triangles>0);
        assert.equal(g.gpu,Object.values(g.bytes).reduce((s,n)=>s+n,0));
        const {count,bytes}=info.shape;
        assert.deepEqual([g.cloud,g.density,g.drawn,g.primitives,g.treeBytes,g.downloaded],[count,1,count,count,bytes,0]);
        for(const k of ['draws','refits','ticks','dispatches']){
          assert.equal(g.after[k]-g.before[k],(k==='dispatches'?3:1)*(c.warmup+c.frames));
        }
        if(art)for(const s of [g.before,g.after]){
          assert.deepEqual([s.active,s.held,s.planet,s.direct,s.time],[1,0,1,0,s.ticks]);
        }
        assert.equal(g.rows.length*g.n,c.frames);
        for(const [sent,done] of g.rows)assert.ok(sent>=0&&done>=sent&&done>0);
      }
    }
  }
  for(const key of Object.keys(info.versions)){
    const visits=reports.flatMap(report=>report.runs.filter(r=>r.key===key));
    const samples=n=>visits.flatMap(r=>r.groups.find(g=>g.n===n).rows);
    const latency=samples(1),batch=samples(8);
    assert.equal(latency.length,64*reports.length);
    assert.equal(batch.length,8*reports.length);
    result[key]={first:stats(visits.map(r=>r.groups[0].firstFrameMs)),
      submit:stats(latency.map(r=>r[0])),single:stats(latency.map(r=>r[1])),
      overBudget:latency.filter(r=>r[1]>1000/60).length,
      batch:stats(batch.map(r=>r[1]/8)),fps:8000*batch.length/batch.reduce((s,a)=>s+a[1],0)};
  }
  return {compileMs:reports.map(r=>r.compileMs),gpu:m.gpu,wasm:m.wasm,geometryHost:m.geometryHost,
    treeBytes:m.treeBytes,triangles:m.triangles,count:m.primitives,result};
}

export function audit(){
  const results={};
  for(const [name,height] of [['grid',180],['grid',720],['orbits',1080],['orbits',2160]]){
    const id=name+'-'+height;
    const reports=[1,2].map(round=>JSON.parse(readFileSync(join(ROOT,'evidence/cloud-tree/'+id+'-'+round+'.json'))));
    assert.deepEqual([reports[0].config.name,reports[0].config.height],[name,height]);
    results[id]=summarize(reports);
  }
  return results;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [name,h,r]=process.argv.slice(2);
  if(!name)console.log(JSON.stringify(audit(),null,2));
  else{
    const report=await measure(schedule(name,+h,+r));
    summarize([report]);
    console.log(JSON.stringify(report,null,2));
  }
}

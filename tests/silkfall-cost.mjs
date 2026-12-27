// Paired end-to-end measurement. The archived WL variant streams the two
// matrices through readback and sample_field. The kernel bodies stay identical.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,src,mem} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {replay,stats} from './beam-cost.mjs';

export function reference(source){
  // WIDTH-1 is a power of two. Source clamping, rows and bilinear
  // weights agree at every pixel without dropping any solver samples.
  const old=source.replace('material Brocade {',`state baseGrid:[vec4;COUNT]=[vec4(0.0);COUNT]
state jointGrid:[vec4;COUNT]=[vec4(0.0);COUNT]
readback start -> baseGrid = loom[0]
readback tick -> jointGrid = joints[0]
material Brocade {`)
    .replace('    let u=fract(q)\n','')
    .replace('let i=row*WIDTH+i32(q)','let where=vec2(q/f32(WIDTH-1),f32(row)/f32(STRIPS-1))')
    .replace('mix(loom[i],loom[i+1],u)','sample_field(baseGrid,WIDTH,where)')
    .replace('mix(joints[i],joints[i+1],u)','sample_field(jointGrid,WIDTH,where)');
  assert.ok(old.includes('sample_field(jointGrid,WIDTH,where)'));
  return old;
}

export function silkBuild(){
  const source=readFileSync(join(ROOT,'examples/silkfall/main.wl'),'utf8');
  const forms={previous:reference(source),current:source},pages={},info={},compileMs={};
  for(const [key,code] of Object.entries(forms)){
    const start=performance.now();
    const c=compile(mem,{...src(code),portable:true,verify:validate});
    compileMs[key]=performance.now()-start;
    assert.ok(c.proof.ok);
    assert.equal(c.meta.nStatic,2);
    const html=webPage(c);
    pages[key]=html;
    info[key]={source:digest(code),wasm:digest(c.wasm),page:digest(html),sourceBytes:Buffer.byteLength(code),
      wasmBytes:c.wasm.byteLength,pageBytes:Buffer.byteLength(html),jobs:digest(JSON.stringify(c.meta.compute.jobs))};
    if(key==='previous'){
      assert.equal(c.meta.compute.readbacks.length,2);
      assert.equal(c.meta.rayCells,undefined);
    }else{
      assert.ok(!c.meta.compute.readbacks);
      assert.deepEqual(c.meta.rayCells,[0,1]);
    }
  }
  assert.equal(info.current.jobs,info.previous.jobs);
  return {forms,info,pages,compileMs};
}

async function batch({width,height,frames,warmup},n){
  const q=wl.renderer.device.queue,s=wl.world.compute.stats,c=wl.world.cinema;
  const rows=[],tick=()=>wl.state("main.frame");
  const start=c.stats.frames,first=tick();
  let uploaded,downloaded,dispatches;
  await q.onSubmittedWorkDone();
  for(let i=-warmup;i<frames;i+=n){
    if(i===0)({uploaded,downloaded,dispatches}=s);
    const t=performance.now();
    for(let j=0;j<n;j++){
      await wl.step(1);
      if(!wl.frame(0))throw Error('redraw');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0)rows.push([sent-t,performance.now()-t]);
  }
  const canvas=document.querySelector('canvas'),m=wl.world.metrics();
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||
    wl.trap||wl.lost||wl.renderer.errors.length||c.stats.frames-start!==frames+warmup||
    tick()-first!==frames+warmup)throw Error('invalid draw sequence');
  return {n,rows,tick:tick(),adapter:m.adapter,browser:navigator.userAgent,bytes:m.gpuKnownBytes,
    wasm:m.wasmBytes,firstFrameMs:wl.firstFrameMs,triangles:c.stats.rayTriangles,dispatches:s.dispatches-dispatches,
    uploaded:s.uploaded-uploaded,downloaded:s.downloaded-downloaded,bindings:c.stats.rayStorageBindings??0};
}

// Separate from timing. Track actual bytes to the raster field pool.
// Include a control tick so both the CPU and GPU links stay observable.
async function transfer(){
  const proto=GPUQueue.prototype,orig=proto.writeBuffer,writes=[];
  const s=wl.world.compute.stats;
  const {uploaded,downloaded}=s,fieldBytes=wl.world.metrics().bytes.fields??0;
  try{
    proto.writeBuffer=function(buffer,offset,a,first,count){
      if(fieldBytes&&buffer.size===fieldBytes&&(buffer.usage&GPUBufferUsage.STORAGE))
        writes.push({offset,bytes:count*a.BYTES_PER_ELEMENT});
      return orig.apply(this,arguments);
    };
    await wl.step(1);
    wl.frame(0);
    await wl.renderer.device.queue.onSubmittedWorkDone();
  }finally{proto.writeBuffer=orig;}
  return {writes,fieldBytes,uploaded:s.uploaded-uploaded,downloaded:s.downloaded-downloaded};
}
export function silkPlan(height,round){
  assert.ok([180,720,1080,2160].includes(height)&&[1,2].includes(round));
  const [a,b]=round===1?['previous','current']:['current','previous'];
  return {height,width:height*16/9,warmup:8,frames:height===180?8:48,round,order:[a,b,b,a]};
}

export async function measure(pages,config){
  const runs=[];
  const {width,height}=config;
  await openPages(width,pages,async open=>{
    for(const [i,key] of config.order.entries()){
      const run=await open(key,async p=>{
        const groups=[],shots=[];
        async function shot(){
          shots.push(await p.ev('('+replay+')(0,'+width+','+height+')',60000));
        }
        for(const n of i%2?[8,1]:[1,8]){
          groups.push(await p.ev('('+batch+')('+JSON.stringify(config)+','+n+')',120000));
          await shot();
        }
        const check=await p.ev('('+transfer+')()');
        await shot();
        return {key,groups,shots,check};
      });
      console.error(key,stats(run.groups.find(g=>g.n===1).rows.map(r=>r[1])).median,run.shots.map(g=>g.hdr.slice(0,8)));
      runs.push(run);
    }
  });
  return runs;
}

export function summarize(reports){
  const {config:c,runs:[first]}=reports[0];
  const shots=first.shots;
  assert.equal(new Set(shots.map(r=>r.hdr)).size,3);
  for(const {config,runs,compileMs,info} of reports){
    assert.deepEqual(config,silkPlan(c.height,config.round));
    assert.deepEqual(info,reports[0].info);
    assert.equal(info.current.jobs,info.previous.jobs);
    assert.ok(compileMs.current>0&&compileMs.previous>0);
    assert.deepEqual(runs.map(r=>r.key),config.order);
    for(const [i,{key,groups,shots:images,check}] of runs.entries()){
      const old=key==='previous';
      assert.deepEqual(images,shots);
      assert.deepEqual(groups.map(g=>g.n),i%2?[8,1]:[1,8]);
      assert.equal(check.uploaded,4);
      assert.equal(check.downloaded,old?41120:0);
      assert.equal(check.fieldBytes,old?82240:0);
      assert.deepEqual(check.writes,old?[{offset:41136,bytes:41088}]:[]);
      for(const [j,g] of groups.entries()){
        for(const k of ['browser','adapter'])assert.deepEqual(g[k],first.groups[0][k]);
        assert.ok(!g.adapter.fallback&&g.firstFrameMs>0&&g.bytes>0);
        assert.deepEqual([g.tick,g.dispatches,g.uploaded,g.downloaded,g.bindings,g.triangles],
          [(c.warmup+c.frames)*(j+1),c.frames,4*c.frames,check.downloaded*c.frames,old?0:2,4]);
        assert.equal(g.rows.length*g.n,c.frames);
        for(const [a,b] of g.rows)assert.ok(a>=0&&b>=a&&b>0);
      }
    }
  }
  const result={};
  for(const key of ['previous','current']){
    const groups=reports.flatMap(r=>r.runs.filter(q=>q.key===key).flatMap(r=>r.groups));
    const rows=n=>groups.filter(g=>g.n===n).flatMap(g=>g.rows);
    const one=rows(1),many=rows(8);
    const {bytes,wasm}=groups[0];
    for(const g of groups)assert.deepEqual([g.bytes,g.wasm],[bytes,wasm]);
    result[key]={bytes,wasm,submit:stats(one.map(r=>r[0])),latency:stats(one.map(r=>r[1])),
      overBudget:one.filter(r=>r[1]>1000/60).length,grouped:stats(many.map(r=>r[1]/8)),
      fps:8000*many.length/many.reduce((s,r)=>s+r[1],0)};
  }
  assert.equal(result.previous.bytes-result.current.bytes,3*41120);
  return result;
}

export async function checkFrames({pages,info}){
  const frames=113,images={};
  await openPages(320,pages,async open=>{
    for(const key of ['previous','current']){
      images[key]=await open(key,p=>p.ev('('+async function(shot,frames){
        const rows=[];
        for(let i=1;i<=frames;i++){
          await wl.step(1);
          const {rgba,hdr}=await shot(0,320,180);
          if(wl.state('main.frame')!==i)throw Error('bad tick');
          rows.push([i,rgba,hdr]);
        }
        return rows;
      }+')('+replay+','+frames+')',120000));
    }
  });
  assert.deepEqual(images.current,images.previous);
  assert.equal(new Set(images.current.map(s=>s[2])).size,frames);
  return {info,frames,images};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const b=silkBuild();
  if(process.argv[2]==='--frames')console.log(JSON.stringify(await checkFrames(b),null,2));
  else{
    const {pages,info,compileMs}=b,config=silkPlan(+process.argv[2],+process.argv[3]);
    const data={config,info,compileMs,runs:await measure(pages,config)};
    data.summary=summarize([data]);
    console.log(JSON.stringify(data,null,2));
  }
}

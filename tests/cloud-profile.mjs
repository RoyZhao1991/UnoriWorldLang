// GPU diagnostics only. Profile the identical portable WL page with
// one pair of native WebGPU timestamps per compute/render pass. Never
// remove a pass, resize the surface or substitute another shader.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {build} from './cloud-tree-cost.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats,replay} from './beam-cost.mjs';

// Only inside the dedicated diagnostic tab. Remember the shader entry
// points to identify a pass independently of its position in the schedule.
function install(){
  const labels=new WeakMap(),records=new WeakMap();
  for(const type of ['Compute','Render']){
    const device=GPUDevice.prototype;
    for(const suffix of ['','Async']){
      const name='create'+type+'Pipeline'+suffix,original=device[name];
      device[name]=function(desc){
        const entry=desc.compute?.entryPoint??desc.fragment?.entryPoint??desc.vertex?.entryPoint??'unnamed';
        const samples=desc.multisample?.count??1;
        const record=pipe=>{labels.set(pipe,{entry,samples});return pipe;};
        const p=original.call(this,desc);
        return suffix?p.then(record):record(p);
      };
    }
    const proto=type==='Compute'?GPUComputePassEncoder.prototype:GPURenderPassEncoder.prototype;
    const old=proto.setPipeline;
    proto.setPipeline=function(pipe){
      const active=records.get(this);
      if(active){
        const label=labels.get(pipe);
        if(!label)throw Error('untracked pipeline');
        const {entry,samples}=label;
        if(type==='Render'){
          if(active.samples&&active.samples!==samples)throw Error('mixed sample counts');
          active.samples=samples;
        }
        if(!active.entries.includes(entry))active.entries.push(entry);
      }
      return old.call(this,pipe);
    };
    const enc=GPUCommandEncoder.prototype,name='begin'+type+'Pass',begin=enc[name];
    enc[name]=function(desc={}){
      const frame=window.probe;
      if(!frame)return begin.call(this,desc);
      if(desc.timestampWrites)throw Error('conflicting native timestamp');
      const record={type,entries:[]};
      if(type==='Render')record.resolves=desc.colorAttachments.filter(a=>a?.resolveTarget).length;
      const first=frame.passes.length*2;
      const pass=begin.call(this,{...desc,timestampWrites:{querySet:frame.qs,
        beginningOfPassWriteIndex:first,endOfPassWriteIndex:first+1}});
      frame.passes.push(record);
      records.set(pass,record);
      return pass;
    };
  }
}

async function profile({width,height,frames,warmup,serial}){
  const renderer=wl.renderer,dev=renderer.device,q=dev.queue;
  if(!dev.features.has('timestamp-query'))throw Error('timestamp-query not available');
  const count=1024,bytes=count*8;
  const qs=dev.createQuerySet({type:'timestamp',count});
  const resolve=dev.createBuffer({size:bytes,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
  const read=dev.createBuffer({size:bytes,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const c=wl.world.cinema.stats,m=wl.world.metrics();
  const initial=wl.state('main.frame'),draws=c.frames,refit=c.rayCloudBuilds;
  const original=renderer.gpuSampleInterval;
  const rows=[];
  let plan;
  const draw=()=>{
    if(wl.step(1))throw Error('pending step');
    renderer.redraw();
    if(!wl.frame(0))throw Error('missing frame');
  };
  // Replace the renderer's optional whole-frame pair during profiling.
  renderer.gpuSampleInterval=0;
  try{
    for(let i=0;i<warmup;i++)draw();
    await q.onSubmittedWorkDone();
    for(let offset=0;offset<frames;offset+=8){
      const passes=[];
      window.probe={qs,passes};
      for(let i=0;i<8;i++){
        const start=passes.length;
        draw();
        if(serial)await q.onSubmittedWorkDone();
        const names=passes.slice(start);
        if(!plan)plan=names;
        if(JSON.stringify(plan)!==JSON.stringify(names))throw Error('unstable schedule '+JSON.stringify(names));
      }
      window.probe=null;
      const commands=dev.createCommandEncoder();
      commands.resolveQuerySet(qs,0,passes.length*2,resolve,0);
      commands.copyBufferToBuffer(resolve,0,read,0,passes.length*16);
      q.submit([commands.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const data=new BigUint64Array(read.getMappedRange());
      for(let i=0;i<8;i++){
        const first=i*plan.length*2,anchor=data[first];
        rows.push(Array.from(data.subarray(first,first+plan.length*2),t=>Number(t-anchor)));
      }
      read.unmap();
    }
    const cv=document.querySelector('canvas'),final=wl.state('main.frame');
    if(width!==cv.width||height!==cv.height||wl.renderScale!==1||wl.lost||wl.trap||m.paused||
        !wl.state('main.active')||final-initial!==frames+warmup||c.frames-draws!==frames+warmup||
        c.rayCloudBuilds-refit!==frames+warmup||wl.world.compute.stats.downloaded!==0||renderer.errors.length)
      throw Error('invalid profile');
    return {initial,final,adapter:m.adapter,browser:navigator.userAgent,features:[...dev.features],primitives:c.rayCloudPrimitives,
      triangles:c.rayTriangles,treeBytes:c.rayCloudBytes,plan,rows};
  }finally{
    window.probe=null;
    renderer.gpuSampleInterval=original;
    qs.destroy();resolve.destroy();read.destroy();
  }
}
export function instrument(){
  const {pages:{tree},info}=build('orbits');
  const traced=tree.replace('<head>',()=>'<head><script>('+install+')();</script>');
  assert.notEqual(traced,tree);
  return {pages:{traced},info:{...info,traced:digest(traced)}};
}
export async function measure(height,frames=64,serial=false){
  const width=height*16/9,config={width,height,frames,warmup:80-frames};
  if(serial)config.serial=true;
  const {pages,info}=instrument();
  let run;
  await openPages(width,pages,async open=>{
    run=await open('traced',async p=>{
      const data=await p.ev('('+profile+')('+JSON.stringify(config)+')',120000);
      const shots=[];
      for(const ticks of [1,11,23])shots.push(await p.ev('('+replay+')( '+ticks+','+width+','+height+')',60000));
      return {...data,shots};
    });
  });
  return {config,info,run};
}


// Pass starts on Metal can overlap even between dependent render passes.
// Do not add the pair durations. Keep each pair, and also report the time
// between completion marks in the ordered graphics chain. Compute work
// (including refit) overlaps that chain and is reported independently.
const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);
const dist=ns=>{
  const ms=ns.map(v=>v/1e6);
  return {...stats(ms),mean:ms.reduce((a,b)=>a+b,0)/ms.length,
    zeroCount:ms.filter(x=>x===0).length};
};
export function summarize({config:c,info,run:r},current=instrument().info){
  const {height,serial=false}=c;
  assert.ok([1080,2160].includes(height));
  assert.deepEqual(c,{width:height*16/9,height,frames:64,warmup:16,...(serial?{serial:true}:{})});
  assert.deepEqual(info,current);
  const ref=JSON.parse(readFileSync(join(ROOT,'evidence/cloud-tree/orbits-'+height+'-1.json')));
  assert.deepEqual(info.versions,ref.info.versions);
  assert.deepEqual(r.shots,ref.runs[0].shots);
  assert.deepEqual(r.adapter,ref.runs[0].groups[0].adapter);
  assert.ok(!r.adapter.fallback&&r.features.includes('timestamp-query'));
  assert.equal(r.browser,ref.runs[0].groups[0].browser);
  assert.deepEqual([r.primitives,r.triangles,r.treeBytes,r.initial,r.final],[4096,3972,163840,0,80]);
  const {rows,plan}=r;
  assert.equal(rows.length,c.frames);
  assert.deepEqual(plan.map(a=>a.entries.join('+')),[
    'advance','run','fs_3+fs_4+sky_fs','motion_fs_3+motion_fs_4','sources','shade','buildCloud+refitCloud',
    'transport','temporal','lens','half_fs','blur_fs',...Array(6).fill('down_fs'),'up_fs','grade_fs'
  ]);
  const graphics=plan.flatMap((p,i)=>p.type==='Render'?[2*i+1]:[]);
  assert.deepEqual(plan.flatMap((p,i)=>p.type==='Compute'?[i]:[]),[0,1,6]);
  assert.equal(graphics.length,17);
  // Foreground cloud sprites use the shade entry in a dedicated MSAA
  // pass. Keep it separate from both the reflected tree and transport.
  const front=plan.find(p=>p.entries.includes('shade'));
  assert.deepEqual([front.samples,front.resolves],[4,1]);
  for(const a of rows){
    assert.equal(a.length,2*plan.length);
    assert.ok(a[0]===0&&a.every(x=>Number.isSafeInteger(x)));
    // In a queued group a compute pass may complete before an earlier
    // encoded pass begins. Keep the signed offsets instead of clamping.
    for(let i=0;i<a.length;i+=2)assert.ok(a[i+1]>=a[i]);
    for(let i=1;i<graphics.length;i++)assert.ok(a[graphics[i]]>=a[graphics[i-1]]);
    if(serial)assert.ok(a.every(t=>t>=0));
  }
  const quantumNs=rows.flat().reduce(gcd,0);
  assert.ok(quantumNs>0);
  const pairs=plan.map(({type,entries},i)=>({type,entries,...dist(rows.map(a=>a[i*2+1]-a[i*2]))}));
  const elapsed=(a,b)=>dist(rows.map(row=>row[b]-row[a]));
  const end=k=>2*plan.findIndex(stage=>stage.entries.includes(k))+1;
  const primary=end('sky_fs'),motion=end('motion_fs_3'),source=end('sources'),cloud=end('shade'),transport=end('transport');
  const temporal=end('temporal'),lens=end('lens'),half=end('half_fs'),up=end('up_fs'),grade=end('grade_fs');
  const periods={
    firstComputeToGrade:elapsed(0,grade),primaryStartToGrade:elapsed(primary-1,grade),
    primary:elapsed(primary-1,primary),motionAfterPrimary:elapsed(primary,motion),
    sourcesAfterMotion:elapsed(motion,source),cloudAfterSources:elapsed(source,cloud),
    transportAfterCloud:elapsed(cloud,transport),
    temporalAfterTransport:elapsed(transport,temporal),lensAfterTemporal:elapsed(temporal,lens),
    halfAfterLens:elapsed(lens,half),blurPyramidAfterHalf:elapsed(half,up),gradeAfterUpscale:elapsed(up,grade),
    allAfterTransport:elapsed(transport,grade)
  };
  return {quantumNs,negativeOffsetFrames:rows.filter(row=>row.some(t=>t<0)).length,
    overlappingTransportStarts:rows.filter(row=>row[transport-1]<row[cloud]).length,
    periods,pairs};
}
export function audit(){
  const {info}=instrument(),results={};
  for(const height of [1080,2160])for(const mode of ['serial','queued']){
    const id=mode+'-'+height;
    const report=JSON.parse(readFileSync(join(ROOT,'evidence/cloud-profile/'+id+'.json')));
    assert.equal(report.config.height,height);
    assert.equal(!!report.config.serial,mode==='serial');
    results[id]=summarize(report,info);
  }
  return results;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [height,mode]=process.argv.slice(2);
  if(!height)console.log(JSON.stringify(audit(),null,2));
  else{
    assert.ok(['serial','queued'].includes(mode)&&[1080,2160].includes(+height));
    const report=await measure(+height,64,mode==='serial');
    summarize(report);
    console.log(JSON.stringify(report,null,2));
  }
}

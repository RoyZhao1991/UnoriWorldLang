// Diagnostic only. Independent timestamps cover offscreen passes as well as
// the scene, across multiple command buffers. Run performance trials separately.
import {launch} from './browser.mjs';
import {at} from './nightport-view.mjs';
import {PROBE,MEMORY} from './probe.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

function names(){
  const map=window.pipelineNames=new WeakMap();
  for(const key of ['createRenderPipeline','createRenderPipelineAsync','createComputePipeline','createComputePipelineAsync']){
    const old=GPUDevice.prototype[key];
    GPUDevice.prototype[key]=function(d){
      const save=p=>map.set(p,(d.fragment||d.compute||d.vertex).entryPoint);
      const pipeline=old.call(this,d);
      if(key.endsWith('Async'))pipeline.then(save,()=>{});
      else save(pipeline);
      return pipeline;
    };
  }
}
async function capture(route,count){
  const street=['close','orbit','route','city'].includes(route);
  const press=(kind,y=0,x=0)=>wl.push('pointer',kind,0,0,x,y,0);
  if(route==='near')press(3,-10);
  if(route==='move')press(1);
  const frames=[];
  window.routeFrames=count;
  for(let i=-30;i<count;i++){
    if(street)at(i,route);
    else{
      if(route==='move')press(0,0,(Math.sin((i+30)/37)-Math.sin((i+29)/37))*.38);
      wl.step(1);
    }
    const {work,gpuMs,passes}=await probe.frame({alpha:street ? .42 : .5,compute:true});
    if(i<0)continue;
    const stages={};
    for(const p of passes){
      const label=p.depthOnly?'shadow':p.label||'empty';
      stages[label]=(stages[label]??0)+p.ms;
    }
    frames.push({work,gpuMs,stages});
  }
  return {frames,stats:wl.textures?.stats,trap:wl.trap,errors:wl.renderer.errors,live:memory()};
}
const [before,after,routes='static,near,move',resolution='1920x1080',ticks='180']=process.argv.slice(2);
assert.ok(after&&+ticks>0&&+ticks<=1800);
const [width,height]=resolution.split('x').map(Number);
const builds={base:before,current:after};
const report={time:new Date().toISOString(),resolution,hashes:{},runs:[]};
for(const [k,path] of Object.entries(builds))report.hashes[k]=createHash('sha256').update(readFileSync(path)).digest('hex');
const b=await launch({width,height,flags:['--disable-dawn-features=timestamp_quantization']});
try{
  for(const route of routes.split(',')){
    assert.ok(['static','move','near','city','close','orbit','route'].includes(route));
    for(const version of ['base','current','current','base']){
      const p=await b.page(pathToFileURL(builds[version]).href+'?manual=1&size='+resolution);
      await p.ready(45000);await p.settle();
      await p.ev(MEMORY);
      await p.ev(`(${names})();wl.restart()`,45000);await p.settle();
      await p.ev('wl.prog.sections.detail?.all().then(()=>true)');
      const info=await p.ev('wl.renderer.info');
      assert.equal(info.fallback,false);report.gpu??=info;assert.deepEqual(info,report.gpu);
      await p.ev(PROBE);
      const r=await p.ev(`window.at=${at};(${capture})('${route}',${+ticks})`,120000);
      assert.deepEqual(p.errors(),[]);assert.deepEqual(r.errors,[]);assert.equal(r.trap,null);
      const active=r.frames.filter(f=>f.work.passes);
      assert.ok(active.length);
      for(const f of active)assert.ok(f.gpuMs>0&&Math.abs(f.gpuMs-Object.values(f.stages).reduce((s,v)=>s+v,0))<1e-6);
      const released=await p.ev('wl.renderer.destroy();memory()');
      assert.ok(!Object.values(released).some(Boolean));
      report.runs.push({version,route,...r});
      console.error(route,version,active.length,active[0].stages);
      await p.close();
    }
  }
  console.log(JSON.stringify(report));
}finally{await b.close()}

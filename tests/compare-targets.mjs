// Use the same moving vector card, material inputs and camera in each path.
// Wall time includes paint, uploads, main draw and waiting for the queue.
// GPU timestamps cover the renderer's main command buffer only.
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir,cpus} from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {mem,src,ROOT} from './util.mjs';

const card=`use s from "std/stock"
texture Ink[512,512] {
  rect(vec2(0.0),vec2(512.0),vec4(0.21,0.32,0.62,1.0),0.0)
  circle(vec2(250.0+100.0*sin(now()),260.0),113.0,vec4(1.0,0.68,0.25,1.0))
  text(vec2(31.0,41.0),24.0,vec4(1.0),LEFT,"FREQUENCY")
}
material Card display {
  surface(f){
    let c=sample2d(Ink,f.uv)
    return Surface{albedo:c.xyz,normal:f.normal,unlit:true,glow:c.xyz}
  }
}
world {place s.Panel with Card at translate(vec3(0.0))}
on view(_a) {
  camera{eye:vec3(0.0,0.0,0.55),look:vec3(0.0),fov:90deg}
  grade{bloom:0.0,vignette:0.0}
}`;
const versions={
  scene:card.replace('Card display','Card'),
  direct:card,
  mixed:card+'\nworld {place s.Panel with s.Brushed at Transform{pos:vec3(0.0,0.0,-0.05),scale:vec3(1.2)}}'
};
const temp=mkdtempSync(join(tmpdir(),'wl-compare-'));
const files=Object.fromEntries(Object.entries(versions).map(([name,code])=>{
  const f=join(temp,name+'.html');
  writeFileSync(f,webPage(compile(mem,{...src(code),portable:true})));
  return [name,f];
}));
files.tides=join(ROOT,'examples/tides/index.html');
const info={date:new Date().toISOString(),cpu:cpus()[0].model,warm:18,samples:150,builds:{},runs:[]};
for(const [name,f] of Object.entries(files))
  info.builds[name]=createHash('sha256').update(readFileSync(f)).digest('hex');
async function bench(n,warm){
  const r=wl.renderer,dev=r.device,samples=[],idle=[];
  if(r.info.fallback||!dev.features.has('timestamp-query'))throw Error('hardware timestamps required');
  for(let i=-warm;i<n;i++){
    r.gpuTimes.length=0;
    const start=performance.now();
    wl.step(1);
    const drawn=wl.frame(.5);
    const cpu=performance.now()-start;
    if(!drawn){if(i>=0)idle.push(i);continue;}
    await dev.queue.onSubmittedWorkDone();
    const wall=performance.now()-start;
    while(!r.gpuTimes.length){
      if(performance.now()-start>3000)throw Error('timestamp timeout');
      await new Promise(ok=>setTimeout(ok,0));
    }
    if(i>=0)samples.push([cpu,+r.gpuTimes.at(-1).toFixed(5),+wall.toFixed(4)]);
  }
  return {adapter:r.info,output:r.output,samples,idle,stats:wl.textures.stats,errors:r.errors,trap:wl.trap};
}
const b=await launch({width:1280,height:720});
try{
  for(const size of ['512x512','1024x1024','1280x720']){
    const names=size==='1280x720'?['tides']:Object.keys(versions);
    for(const name of names.concat([...names].reverse())){
      const p=await b.page(pathToFileURL(files[name]).href+'?manual=1&size='+size);
      await p.ready(25000);await p.settle();
      const result=await p.ev(`(${bench})(${info.samples},${info.warm})`,60000);
      assert.deepEqual(p.errors(),[]);assert.deepEqual(result.errors,[]);assert.equal(result.trap,null);
      assert.equal(result.output,name==='tides'?'mixed':name);
      assert.equal(result.samples.length+result.idle.length,info.samples);
      if(name!=='tides')assert.equal(result.idle.length,0);
      console.error(size,name,result.samples.length);
      info.runs.push({size,name,...result});
      await p.ev('wl.renderer.destroy()');
    }
  }
  console.log(JSON.stringify(info));
}finally{await b.close();rmSync(temp,{recursive:true,force:true});}

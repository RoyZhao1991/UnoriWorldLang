// Optional same-machine benchmark. External engine packages live in a separate
// directory. No code from either dependency is bundled in WorldLang.
// WL_CHROMA=1 DENSE=2 (or 4) runs the separate full-colour vertex workload.
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import {launch,diff,stats} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';
import {png} from '../src/image.mjs';
import assert from 'node:assert/strict';

import {probe,intervals,presentation,latencyProbe} from './engine-probe.mjs';
// --latency appends a separate timestamped replay. Do not pool its data
// with release measurements or mix in the other diagnostic experiments.
const latency=process.argv.includes('--latency');
const profile=latency||process.env.PROFILE==='1';
const modules=resolve(process.argv[2]??'node_modules');
const version=p=>JSON.parse(readFileSync(join(modules,p,'package.json'),'utf8')).version;
// DENSE scales the camera distance, viewport and grid together. Use the
// vertex track alone above the dynamic draw capacity of the CPU track.
const chroma=process.env.WL_CHROMA==='1';
const scale=Number(process.env.DENSE??(chroma?2:1));
if(chroma)assert.ok(scale===2||scale===4,'WL_CHROMA requires DENSE=2 or 4');
assert.ok([1,2,4].includes(scale),'DENSE must be 1, 2 or 4');
const width=960*scale,height=540*scale,X=80*scale,Y=48*scale,count=X*Y,eye=(scale===1?10:12.5)*scale;
// Exact binary spacing, box extents and phase coefficients for the dense
// grids prevent minute differences in setup math at pixel boundaries.
const grid=scale===1?[.2,.077,.05,.05,.66,.8,.6]:[.25,.09375,.0625,.0625,.625,.5,.5];
const [spacing,sx,sy,sz,amp,fx,fy]=grid;
const reference=scale===1?'world':'worldGPU';
// Diagnostic crossover for the same uninstrumented chroma pages.
const queueTest=process.argv.includes('--queue')?await import('./engine-queue.mjs'):null;
const round=Number(process.env.QUEUE_ROUND??1);
if(queueTest){
  assert.ok(chroma&&!profile&&!process.env.ORDER&&!process.env.SAMPLES&&
    !process.env.INTERVALS&&!process.env.PRESENT&&!process.env.WL_INTERVAL,
    'use --queue on its own with WL_CHROMA=1 and QUEUE_ROUND=1..6');
  queueTest.schedule(round);
}
const frames=queueTest?6*queueTest.config.blockSize:Number(process.env.SAMPLES??120);
assert.ok(Number.isSafeInteger(frames)&&frames>0);
if(latency){
  assert.ok(frames<=128,'--latency reserves eight timestamp pairs per frame, up to 128 frames');
  assert.ok(!process.env.INTERVALS&&!process.env.PRESENT&&!process.env.WL_INTERVAL,'run --latency separately');
}
const opt=process.env.WL_OPT!=='0',packStatic=process.env.WL_PACK_STATIC!=='0';
const varyingDirect=process.env.WL_VARYING!=='0';
const identityDirect=process.env.WL_IDENTITY==='1';
const transientDepth=process.env.WL_TRANSIENT==='1';
const source=readFileSync(new URL('./fixtures/direct-grid.wl',import.meta.url),'utf8').trimEnd();
const buildStats={};
function compileWL(key,code){
  const c=compile(mem,{...src(code),portable:true,opt,packStatic,varyingDirect,identityDirect,transientDepth});
  const html=webPage(c);
  buildStats[key]={compileMs:c.ms.total,sourceBytes:Buffer.byteLength(code),
    wasmBytes:c.wasm.byteLength,htmlBytes:Buffer.byteLength(html),
    wasmMemoryBytes:c.report.memoryBytes,geometryBytes:c.report.geometry.backingBytes,layout:c.report.direct,
    staticUploadBytes:c.meta.nStatic*(c.report.direct?.gpuBytesPerStatic??64)};
  return html;
}
const wl=scale===1&&compileWL('world',source);
// Shader track: bake transforms and use one clock for vertex displacement.
// The CPU track above and below updates all transforms every frame.
// Chroma uses raw instance xy, never a CPU-generated colour or phase.
// The two low bits select yellow, cyan, magenta or green. For these
// dyadic grid coordinates the spatial keys and palette endpoints are exact.
const shade=chroma?`varying(v){
   let key=floor(v.tint.x*2.0)+2.0*floor(v.tint.y*2.0)+floor(timeNow*24.0)
   let low=fract(key*0.5)*2.0
   let high=floor(fract(key*0.25)*2.0)
   let r=1.0-low
   return vec4(r,1.0-high*r,abs(low-high),1.0)
 }
 surface(f){return Surface{albedo:f.attr.xyz,normal:f.normal}}`:
  'surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}';
const material=chroma?'Chroma':'White';
const procedural=`use f from "std/form"
program "Procedural grid" {tick_rate:60hz}
input seconds:f32=0.0
uniform timeNow:f32=0.0
mesh Cell {f.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(${amp},0.001)}
material ${material} display {
 displace(v){return vec3(0.0,v.local.y*${sy*amp}*sin(timeNow+v.tint.x*${fx}+v.tint.y*${fy}),0.0)}
 ${shade}
}
world {
 for i in 0..${count}{
   let x=(f32(i%${X})-${(X-1)/2})*${spacing}
   let y=(f32(i/${X})-${(Y-1)/2})*${spacing}
   place Cell with ${material} at Transform{pos:vec3(x,y,0.0),scale:vec3(${sx},${sy},${sz})} tint vec4(x,y,0.0,1.0)
 }
}
on view(_a){
 timeNow=seconds
 camera{eye:vec3(0.0,0.0,${eye.toFixed(1)}),look:vec3(0.0),near:0.1,range:100.0,fov:0.927295218}
}`;
const wlGPU=compileWL('worldGPU',procedural);
const setup=async function(engine,count,X,eye,grid,profile,chroma) {
  const midX=(X-1)/2,midY=(count/X-1)/2;
  const [spacing,sx,sy,sz,amp,fx,fy]=grid;
  const c=document.querySelector('canvas');
  const matrix=new Float32Array(16*count);
  const update=t=>{
    for(let i=0;i<count;i++){
      const j=i*16,x=(i%X-midX)*spacing,y=(Math.floor(i/X)-midY)*spacing;
      matrix[j]=2*sx;matrix[j+5]=.1+.066*Math.sin(t+x*.8+y*.6);
      matrix[j+10]=2*sz;matrix[j+12]=x;matrix[j+13]=y;matrix[j+15]=1;
    }
  };
  update(0);
  let draw,queue,device;
  const vertex=engine.endsWith('GPU');
  if(vertex)for(let i=0;i<count;i++)matrix[i*16+5]=2*sy;
  if(engine.startsWith('three')){
    const T=await import('/three/build/three.webgpu.js');
    const r=new T.WebGPURenderer({canvas:c,antialias:false,alpha:false});
    await r.init();r.setSize(c.width,c.height,false);r.setClearColor(0,1);
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(.927295218*180/Math.PI,c.width/c.height,.1,100);
    camera.position.z=eye;
    const geo=new T.BoxGeometry(1,1,1);
    const mat=vertex?new T.MeshBasicNodeMaterial({color:0xffffff}):new T.MeshBasicMaterial({color:0xffffff});
    let clock;
    if(vertex){
      const {uniform,positionGeometry,positionLocal,sin,attribute,vec3}=T.TSL;
      clock=uniform(0);
      let angle;
      if(chroma){
        const {floor,fract,abs,varying}=T.TSL;
        const coords=new Float32Array(count*2);
        for(let i=0;i<count;i++){coords[2*i]=matrix[16*i+12];coords[2*i+1]=matrix[16*i+13];}
        geo.setAttribute('gridXY',new T.InstancedBufferAttribute(coords,2));
        const xy=attribute('gridXY','vec2');
        angle=clock.add(xy.x.mul(fx)).add(xy.y.mul(fy));
        const key=floor(xy.x.mul(2)).add(floor(xy.y.mul(2)).mul(2)).add(floor(clock.mul(24)));
        const low=fract(key.mul(.5)).mul(2),high=floor(fract(key.mul(.25)).mul(2));
        const red=low.oneMinus();
        mat.colorNode=varying(vec3(red,high.mul(red).oneMinus(),abs(low.sub(high))));
      }else{
        const phase=Float32Array.from({length:count},(_,i)=>matrix[16*i+12]*fx+matrix[16*i+13]*fy);
        geo.setAttribute('phase',new T.InstancedBufferAttribute(phase,1));
        angle=clock.add(attribute('phase','float'));
      }
      const dy=positionGeometry.y.mul(amp).mul(sin(angle));
      mat.positionNode=positionLocal.add(vec3(0,dy,0));
    }
    const mesh=new T.InstancedMesh(geo,mat,count);
    mesh.frustumCulled=false;mesh.instanceMatrix.array=matrix;if(!vertex)mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);device=r.backend.device;queue=device.queue;
    draw=t=>{if(vertex)clock.value=t;else{update(t);mesh.instanceMatrix.needsUpdate=true;}r.render(scene,camera);};
  }else{
    const {WebGPUEngine}=await import('/@babylonjs/core/Engines/webgpuEngine.js');
    const {Scene}=await import('/@babylonjs/core/scene.js');
    const {FreeCamera}=await import('/@babylonjs/core/Cameras/freeCamera.js');
    const {Vector3}=await import('/@babylonjs/core/Maths/math.vector.js');
    const {Color3,Color4}=await import('/@babylonjs/core/Maths/math.color.js');
    const {CreateBox}=await import('/@babylonjs/core/Meshes/Builders/boxBuilder.js');
    const {StandardMaterial}=await import('/@babylonjs/core/Materials/standardMaterial.js');
    await import('/@babylonjs/core/Meshes/thinInstanceMesh.js');
    const r=new WebGPUEngine(c,{antialias:false,powerPreference:'high-performance',enableAllFeatures:false,...(profile?{deviceDescriptor:{requiredFeatures:['timestamp-query']}}:{})});
    await r.initAsync();r.setSize(c.width,c.height,true);
    const scene=new Scene(r);scene.useRightHandedSystem=true;scene.clearColor=new Color4(0,0,0,1);
    const camera=new FreeCamera('eye',new Vector3(0,0,eye),scene);
    camera.setTarget(Vector3.Zero());camera.fov=.927295218;camera.minZ=.1;camera.maxZ=100;
    const mesh=CreateBox('tiles',{size:1},scene);
    let mat;
    if(vertex){
      const {ShaderMaterial}=await import('/@babylonjs/core/Materials/shaderMaterial.js');
      const varying=chroma?'varying vChroma:vec3f;\n':'';
      const color=chroma?`
 let key=floor(b.x*2.0)+2.0*floor(b.y*2.0)+floor(uniforms.clock*24.0);
 let low=fract(key*0.5)*2.0;
 let high=floor(fract(key*0.25)*2.0);
 let red=1.0-low;
 vertexOutputs.vChroma=vec3f(red,1.0-high*red,abs(low-high));`:'';
      const vertexSource=`attribute position:vec3f;
attribute world0:vec4f;
attribute world1:vec4f;
attribute world2:vec4f;
attribute world3:vec4f;
uniform viewProjection:mat4x4f;
uniform clock:f32;
${varying}@vertex fn main(input:VertexInputs)->FragmentInputs {
 let b=input.world3;${color}
 let a=mat4x4f(input.world0,input.world1,input.world2,b)*vec4f(input.position,1.0);
 let dy=input.position.y*${2*sy*amp}*sin(uniforms.clock+b.x*${fx}+b.y*${fy});
 vertexOutputs.position=uniforms.viewProjection*(a+vec4f(0.0,dy,0.0,0.0));
}`;
      const fragmentSource=`${varying}@fragment fn main(input:FragmentInputs)->FragmentOutputs {
 fragmentOutputs.color=${chroma?'vec4f(input.vChroma,1.0)':'vec4f(1.0)'};
}`;
      mat=new ShaderMaterial('moving',scene,{vertexSource,fragmentSource},{
        attributes:['position'],uniforms:['viewProjection','clock'],shaderLanguage:1});
    }else{
      mat=new StandardMaterial('white',scene);mat.disableLighting=true;mat.emissiveColor=Color3.White();
    }
    mesh.material=mat;mesh.alwaysSelectAsActiveMesh=true;
    mesh.thinInstanceSetBuffer('matrix',matrix,16,false);
    device=r._device;queue=device.queue;
    draw=t=>{if(vertex)mat.setFloat('clock',t);else{update(t);mesh.thinInstanceBufferUpdated('matrix');}r.beginFrame();scene.render();r.endFrame();};
    draw(0);await scene.whenReadyAsync();
  }
  draw(0);await queue.onSubmittedWorkDone();
  return {draw,queue,device};
};
const other=`<!doctype html><style>body{margin:0}canvas{display:block}</style>
<canvas width="${width}" height="${height}"></canvas>
<script type="module">window.setup=${setup}</script>`;
// Record exact payloads before starting any timers. Include the fixture
// and driver so a series cannot silently mix different draw schedules.
const sha=data=>createHash('sha256').update(data).digest('hex');
const builds={driver:sha(readFileSync(new URL(import.meta.url))),other:sha(other),
  worldGPU:sha(wlGPU),...(wl?{world:sha(wl)}:{})};
if(queueTest)queueTest.pageGate(builds,height);
if(process.argv.includes('--builds')){
  console.log(JSON.stringify(builds));
  process.exit(0);
}
const srv=createServer((req,res)=>{
  const key=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  res.setHeader('Content-Security-Policy',"default-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' data: blob:");
  if(key==='/world'||key==='/other'||key==='/worldGPU'){
    res.setHeader('content-type','text/html; charset=utf-8');res.end(key==='/world'?wl:key==='/worldGPU'?wlGPU:other);return;
  }
  const path=resolve(modules,'.'+key);
  if(path.startsWith(modules+sep)&&key.endsWith('.js')&&(key.startsWith('/three/')||key.startsWith('/@babylonjs/core/'))){
    try{res.setHeader('content-type','application/javascript');res.end(readFileSync(path));return;}catch{}
  }
  res.writeHead(204);res.end();
});
await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
const b=await launch({width,height,developer:profile,flags:profile?['--disable-dawn-features=timestamp_quantization']:[]});
const report={builds,buildStats,packStatic,varyingDirect,identityDirect,transientDepth,setupMs:{},width,height,count,profile,opt,eye,grid,backend:'WebGPU',three:version('three'),babylon:version('@babylonjs/core'),frames,
  description:`single unlit white material, ${X}x${Y} dynamic boxes, no MSAA or post, fixed resolution, all visible, one instanced draw per scene`,
  timings:{},quality:{}};
const shots={},captureTimes=[.123,1.9,3.87];
if(latency)report.latency={probe:sha(readFileSync(new URL('./engine-probe.mjs',import.meta.url))),
  analysis:sha(readFileSync(new URL('./engine-latency.mjs',import.meta.url))),traces:{}};
if(chroma){
  report.chroma=true;
  report.description=`single unlit dynamic four-colour material, ${X}x${Y} moving boxes, no MSAA or post, fixed resolution, all visible, one instanced draw per scene`;
  report.palette={rgb:['ffff00','00ffff','ff00ff','00ff00'],captureTimes,
    index:'(floor(2*x) + 2*floor(2*y) + floor(24*t)) modulo 4, computed in each vertex shader'};
}
report.variants={world:'CPU transforms',three:'CPU instance matrices',babylon:'CPU thin instance matrices',worldGPU:'WL baked placement + vertex displacement',threeGPU:'TSL instanced position node',babylonGPU:'WGSL thin instance vertex shader'};
if(chroma)for(const key of ['worldGPU','threeGPU','babylonGPU'])report.variants[key]+=' + dynamic vertex colour';
if(scale>1)for(const key of ['world','three','babylon'])delete report.variants[key];
if(queueTest){
  report.experiment={round,config:queueTest.config,code:{
    trial:sha(readFileSync(new URL('./engine-queue.mjs',import.meta.url))),capture:sha(String(queueTest.capture))}};
  report.queue={};
  delete report.timings;
}
report.order=queueTest?queueTest.orders[round-1]:process.env.ORDER?.split(',')??Object.keys(report.variants);
assert.deepEqual(report.order.slice().sort(),Object.keys(report.variants).sort());
try{
  for(const engine of report.order){
    console.error('preparing',engine);
    const setupStart=performance.now();
    const page=await b.page('http://127.0.0.1:'+srv.address().port+(engine.startsWith('world')?'/'+engine+`?manual=1&size=${width}x${height}`:'/other'));
    try{
      if(engine.startsWith('world')){
        await page.ready(30000);
        await page.ev('window.ctxBench={device:wl.renderer.device,queue:wl.renderer.device.queue,draw:t=>{wl.io.write({seconds:t});wl.step(1);wl.frame(0)}};true');
        report.gpu=await page.ev('wl.renderer.info');
        if(process.env.WL_INTERVAL){
          report.interval=Number(process.env.WL_INTERVAL);
          assert.ok(Number.isSafeInteger(report.interval)&&report.interval>0);
          await page.ev('wl.renderer.gpuSampleInterval='+report.interval);
        }
      }else{
        if(!(await page.until('!!window.setup')))throw Error('No setup');
        await page.ev('window.setup("'+engine+'",'+count+','+X+',' +eye+','+JSON.stringify(grid)+','+profile+','+chroma+').then(v=>{window.ctxBench=v;return true})',60000);
      }
      report.setupMs[engine]=performance.now()-setupStart;
      report.devices??={};
      report.devices[engine]=await page.ev('(()=>{const info=ctxBench.device.adapterInfo;return {vendor:info.vendor,architecture:info.architecture,fallback:info.isFallbackAdapter}})()');
      assert.equal(report.devices[engine].fallback,false);
      report.canvas??={};
      report.canvas[engine]=await page.ev(`(()=>{
        const c=document.querySelector('canvas');
        const {format,alphaMode}=c.getContext('webgpu').getConfiguration();
        const depthUsage=window.wl?.renderer?.directDepthUsage;
        const transientBit=GPUTextureUsage.TRANSIENT_ATTACHMENT??0;
        return {format,alphaMode,width:c.width,height:c.height,...(depthUsage===undefined?{}:
          {depthUsage,transientBit,transientDepth:!!(depthUsage&transientBit)})};
      })()`);
      assert.equal(report.canvas[engine].width,width);
      assert.equal(report.canvas[engine].height,height);
      if(engine.startsWith('world'))assert.equal(report.canvas[engine].transientDepth,
        transientDepth && !!report.canvas[engine].transientBit);
      if(queueTest){
        const {capture,schedule,config}=queueTest;
        const data=await page.ev('('+capture+')('+JSON.stringify(schedule(round))+','+JSON.stringify(config)+')',120000);
        report.browser=data.browser;
        report.queue[engine]=data;
      }else{
        const run=async n=>{
          const {draw,queue}=window.ctxBench;
          for(let j=0;j<60;j++)draw(j*.057);
          await queue.onSubmittedWorkDone();
          const samples=[],cpu=[];
          for(let i=0;i<n;i++){
            const t=performance.now();draw((i+1)*.047);cpu.push(performance.now()-t);
            await queue.onSubmittedWorkDone();samples.push(performance.now()-t);
          }
          const grouped=[];
          for(let j=0;j<20;j++){
            const t=performance.now();
            for(let i=0;i<16;i++)draw((j*16+i)*.047);
            await queue.onSubmittedWorkDone();grouped.push((performance.now()-t)/16);
          }
          return {samples,cpu,grouped,userAgent:navigator.userAgent};
        };
        const {samples,cpu,grouped,userAgent}=await page.ev('('+run+')('+frames+')',90000);
        report.browser=userAgent;
        const summary=arr=>{const a=arr.map(v=>+v.toFixed(4)).sort((a,b)=>a-b);return {median:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1],p99:a[Math.ceil(a.length*.99)-1],ms:a};};
        report.timings[engine]={endToEnd:summary(samples),submit:summary(cpu),batched:summary(grouped)};
        if(latency){
          const {summarize}=await import('./engine-latency.mjs');
          const replay=await page.ev('('+latencyProbe+')('+frames+')',90000);
          // The ordinary pass returns both arrays before independent
          // sorting. Its wall frames have no corresponding GPU queries.
          const control=samples.map((completeMs,i)=>({frame:i+1,submitMs:cpu[i],completeMs}));
          const trace={control,replay};
          report.latency.traces[engine]={...trace,summary:summarize(trace,frames)};
        }else if(profile){
          const {gpu,counts}=await page.ev('('+probe+')()',30000);
          report.timings[engine].render=summary(gpu);
          report.timings[engine].perFrame=counts;
        }
        if(process.env.INTERVALS==='1' && engine.startsWith('world')){
          report.timings[engine].intervals=await page.ev('('+intervals+')()',60000);
        }
        if(process.env.PRESENT==='1' && engine.startsWith('world')){
          report.timings[engine].presentation=await page.ev('('+presentation+')()',60000);
        }
      }
      shots[engine]=[];
      for(const t of captureTimes){
        await page.ev('ctxBench.draw('+t+');ctxBench.queue.onSubmittedWorkDone()');
        await b.wait(85);
        const s=await page.shot(),img=png(s);
        assert.deepEqual([img.width,img.height],[width,height]);
        shots[engine].push(img.rgba);
        if(process.env.SAVE)writeFileSync(join(process.env.SAVE,engine+t+'.png'),s);
      }
      if(engine.startsWith('world')){
        report[engine+'Statistics']=await page.ev('wl.stats()');
        assert.equal(report[engine+'Statistics'].triangles,12*count);
        assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
      }
      if(!queueTest)console.error(engine,report.timings[engine].endToEnd.median,report.timings[engine].batched.median,stats(shots[engine][0]).mean);
      assert.deepEqual(page.errors(),[]);
    }catch(e){console.error(page.errors().slice(0,4));throw e;}finally{await page.close();}
  }
  // Test every box independently of the WL screenshot. At 1080p and
  // 4K the smallest front face is still >2 pixels high. Its projected
  // centre is inside it for every animation phase.
  function checkPalette(engine,images){
    const palette=[[255,255,0],[0,255,255],[255,0,255],[0,255,0]];
    const histograms=[];
    const last=new Uint8Array(count);
    for(const [j,rgba] of images.entries()){
      const t=captureTimes[j],bins=[0,0,0,0];
      let changed=0;
      for(let i=0;i<count;i++){
        const x=(i%X-(X-1)/2)*spacing,y=(Math.floor(i/X)-(Y-1)/2)*spacing;
        const u=Math.floor(width/2+height*x/(eye-sz)),v=Math.floor(height/2-height*y/(eye-sz));
        const k=4*(v*width+u);
        const id=(Math.floor(2*x)+2*Math.floor(2*y)+Math.floor(24*t))&3;
        const [r,g,b]=palette[id];
        if(rgba[k]!==r||rgba[k+1]!==g||rgba[k+2]!==b)
          throw Error('wrong dynamic colour at '+JSON.stringify({engine,t,i,u,v,id,rgb:Array.from(rgba.slice(k,k+3))}));
        bins[id]++;
        if(j&&id!==last[i])changed++;
        last[i]=id;
      }
      assert.ok(bins.every(n=>n===count/4));
      if(j)assert.equal(changed,count);
      // Every palette entry has at least one unit channel. Compare
      // foreground masks separately so a static grid cannot pass by
      // changing only its colours.
      let maskChanges=0;
      if(j){
        const prev=images[j-1];
        for(let k=0;k<rgba.length;k+=4){
          const a=(rgba[k]|rgba[k+1]|rgba[k+2])>127;
          const b=(prev[k]|prev[k+1]|prev[k+2])>127;
          if(a!==b)maskChanges++;
        }
        assert.ok(maskChanges>width*height*.05,engine+' has insufficient motion');
      }
      histograms.push({t,bins,changed,maskChangePct:100*maskChanges/(width*height)});
    }
    return histograms;
  }
  for(const [engine,images] of Object.entries(shots)){
    report.quality[engine]={visual:stats(images[0]),change:diff(images[0],images[1]),frames:images.map((s,j)=>diff(s,shots[reference][j]))};
    if(chroma)report.quality[engine].palette=checkPalette(engine,images);
  }
  for(const v of Object.values(report.devices))assert.deepEqual(v,report.devices[reference]);
  report.comparable=Object.values(report.quality).every(x=>x.visual.std>50&&x.change.pctOver16>5&&x.frames.every(d=>d.max===0));
  if(latency){
    // A diagnostic file deliberately cannot be pooled by engine-series.
    report.latency.controlTimings=report.timings;
    delete report.timings;
  }
  if(queueTest)queueTest.verify(report);
  console.log(JSON.stringify(report,null,queueTest?0:2));assert.ok(report.comparable);
}finally{await b.close();srv.close();srv.closeAllConnections();}

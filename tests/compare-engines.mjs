// Optional same-machine benchmark. External engine packages live in a separate
// directory. No code from either dependency is bundled in WorldLang.
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import {launch,diff,stats} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';
import {png} from '../src/image.mjs';
import assert from 'node:assert/strict';

const modules=resolve(process.argv[2]??'node_modules');
const version=p=>JSON.parse(readFileSync(join(modules,p,'package.json'),'utf8')).version;
const width=960,height=540,X=80,Y=48,count=X*Y;
const frames=Number(process.env.SAMPLES??120);
const source=`use s from "std/stock"
program "Grid" {tick_rate:60hz}
input seconds:f32=0.0
material White display {surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}
on view(_a){
 camera{eye:vec3(0.0,0.0,10.0),look:vec3(0.0),near:0.1,range:100.0,fov:0.927295218}
 for i in 0..${count}{
   let x=(f32(i%${X})-39.5)*0.2
   let y=(f32(i/${X})-23.5)*0.2
   let h=0.1+0.066*sin(seconds+x*0.8+y*0.6)
   draw s.Block with White at Transform{pos:vec3(x,y,0.0),scale:vec3(0.077,h*0.5,0.05)}
 }
}`;
const wl=webPage(compile(mem,{...src(source),portable:true}));
// Shader track: bake transforms and use one clock for vertex displacement.
// The CPU track above and below updates all transforms every frame.
const procedural=`use f from "std/form"
program "Procedural grid" {tick_rate:60hz}
input seconds:f32=0.0
uniform timeNow:f32=0.0
mesh Cell {f.box(vec3(0.0),vec3(1.0),NO_ROTATION);displaced(0.66,0.001)}
material White display {
 displace(v){return vec3(0.0,v.local.y*0.033*sin(timeNow+v.tint.x*0.8+v.tint.y*0.6),0.0)}
 surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}
}
world {
 for i in 0..${count}{
   let x=(f32(i%${X})-39.5)*0.2
   let y=(f32(i/${X})-23.5)*0.2
   place Cell with White at Transform{pos:vec3(x,y,0.0),scale:vec3(0.077,0.05,0.05)} tint vec4(x,y,0.0,1.0)
 }
}
on view(_a){
 timeNow=seconds
 camera{eye:vec3(0.0,0.0,10.0),look:vec3(0.0),near:0.1,range:100.0,fov:0.927295218}
}`;
const wlGPU=webPage(compile(mem,{...src(procedural),portable:true}));
const setup=async function(engine,count,X) {
  const c=document.querySelector('canvas');
  const matrix=new Float32Array(16*count);
  const update=t=>{
    for(let i=0;i<count;i++){
      const j=i*16,x=(i%X-39.5)*.2,y=(Math.floor(i/X)-23.5)*.2;
      matrix[j]=.154;matrix[j+5]=.1+.066*Math.sin(t+x*.8+y*.6);
      matrix[j+10]=.10;matrix[j+12]=x;matrix[j+13]=y;matrix[j+15]=1;
    }
  };
  update(0);
  let draw,queue;
  const vertex=engine.endsWith('GPU');
  if(vertex)for(let i=0;i<count;i++)matrix[i*16+5]=.10;
  if(engine.startsWith('three')){
    const T=await import('/three/build/three.webgpu.js');
    const r=new T.WebGPURenderer({canvas:c,antialias:false,alpha:false});
    await r.init();r.setSize(c.width,c.height,false);r.setClearColor(0,1);
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(.927295218*180/Math.PI,c.width/c.height,.1,100);
    camera.position.z=10;
    const geo=new T.BoxGeometry(1,1,1);
    const mat=vertex?new T.MeshBasicNodeMaterial({color:0xffffff}):new T.MeshBasicMaterial({color:0xffffff});
    let clock;
    if(vertex){
      const {uniform,positionGeometry,positionLocal,sin,attribute,vec3}=T.TSL;
      const phase=Float32Array.from({length:count},(_,i)=>matrix[16*i+12]*.8+matrix[16*i+13]*.6);
      geo.setAttribute('phase',new T.InstancedBufferAttribute(phase,1));
      clock=uniform(0);
      const dy=positionGeometry.y.mul(.66).mul(sin(clock.add(attribute('phase','float'))));
      mat.positionNode=positionLocal.add(vec3(0,dy,0));
    }
    const mesh=new T.InstancedMesh(geo,mat,count);
    mesh.frustumCulled=false;mesh.instanceMatrix.array=matrix;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);queue=r.backend.device.queue;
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
    const r=new WebGPUEngine(c,{antialias:false,powerPreference:'high-performance',enableAllFeatures:false});
    await r.initAsync();r.setSize(c.width,c.height,true);
    const scene=new Scene(r);scene.useRightHandedSystem=true;scene.clearColor=new Color4(0,0,0,1);
    const camera=new FreeCamera('eye',new Vector3(0,0,10),scene);
    camera.setTarget(Vector3.Zero());camera.fov=.927295218;camera.minZ=.1;camera.maxZ=100;
    const mesh=CreateBox('tiles',{size:1},scene);
    let mat;
    if(vertex){
      const {ShaderMaterial}=await import('/@babylonjs/core/Materials/shaderMaterial.js');
      const vertexSource=`attribute position:vec3f;
attribute world0:vec4f;
attribute world1:vec4f;
attribute world2:vec4f;
attribute world3:vec4f;
uniform viewProjection:mat4x4f;
uniform clock:f32;
@vertex fn main(input:VertexInputs)->FragmentInputs {
 let b=input.world3;
 let a=mat4x4f(input.world0,input.world1,input.world2,b)*vec4f(input.position,1.0);
 let dy=input.position.y*0.066*sin(uniforms.clock+b.x*0.8+b.y*0.6);
 vertexOutputs.position=uniforms.viewProjection*(a+vec4f(0.0,dy,0.0,0.0));
}`;
      const fragmentSource=`@fragment fn main(input:FragmentInputs)->FragmentOutputs {
 fragmentOutputs.color=vec4f(1.0);
}`;
      mat=new ShaderMaterial('moving',scene,{vertexSource,fragmentSource},{
        attributes:['position'],uniforms:['viewProjection','clock'],shaderLanguage:1});
    }else{
      mat=new StandardMaterial('white',scene);mat.disableLighting=true;mat.emissiveColor=Color3.White();
    }
    mesh.material=mat;mesh.alwaysSelectAsActiveMesh=true;
    mesh.thinInstanceSetBuffer('matrix',matrix,16,false);
    queue=r._device.queue;
    draw=t=>{if(vertex)mat.setFloat('clock',t);else{update(t);mesh.thinInstanceBufferUpdated('matrix');}r.beginFrame();scene.render();r.endFrame();};
    draw(0);await scene.whenReadyAsync();
  }
  draw(0);await queue.onSubmittedWorkDone();
  return {draw,queue};
};
const other=`<!doctype html><style>body{margin:0}canvas{display:block}</style>
<canvas width="${width}" height="${height}"></canvas>
<script type="module">window.setup=${setup}</script>`;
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
const b=await launch({width,height,developer:false});
const report={width,height,count,backend:'WebGPU',three:version('three'),babylon:version('@babylonjs/core'),frames,
  description:'single unlit white material, 80x48 dynamic boxes, no MSAA or post, fixed resolution, all visible, one instanced draw per scene',
  timings:{},quality:{}};
const shots={};
report.order=(process.env.ORDER??'world,three,babylon,worldGPU,threeGPU,babylonGPU').split(',');
report.variants={world:'CPU transforms',three:'CPU instance matrices',babylon:'CPU thin instance matrices',worldGPU:'WL baked placement + vertex displacement',threeGPU:'TSL instanced position node',babylonGPU:'WGSL thin instance vertex shader'};
assert.deepEqual(report.order.slice().sort(),Object.keys(report.variants).sort());
try{
  for(const engine of report.order){
    console.error('preparing',engine);
    const page=await b.page('http://127.0.0.1:'+srv.address().port+(engine.startsWith('world')?'/'+engine+'?manual=1&size=960x540':'/other'));
    try{
      if(engine.startsWith('world')){
        await page.ready(30000);
        await page.ev('window.ctxBench={queue:wl.renderer.device.queue,draw:t=>{wl.io.write({seconds:t});wl.step(1);wl.frame(0)}};true');
        report.gpu=await page.ev('wl.renderer.info');
      }else{
        if(!(await page.until('!!window.setup')))throw Error('No setup');
        await page.ev('window.setup("'+engine+'",'+count+','+X+').then(v=>{window.ctxBench=v;return true})',60000);
      }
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
      const summary=arr=>{const a=arr.map(v=>+v.toFixed(4)).sort((a,b)=>a-b);return {median:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1],ms:a};};
      report.timings[engine]={endToEnd:summary(samples),submit:summary(cpu),batched:summary(grouped)};
      shots[engine]=[];
      for(const t of [.123,1.9,3.87]){
        await page.ev('ctxBench.draw('+t+');ctxBench.queue.onSubmittedWorkDone()');
        await b.wait(85);
        const s=await page.shot(),{rgba}=png(s);shots[engine].push(rgba);
        if(process.env.SAVE)writeFileSync(join(process.env.SAVE,engine+t+'.png'),s);
      }
      if(engine.startsWith('world')){
        report[engine+'Statistics']=await page.ev('wl.stats()');
        assert.equal(report[engine+'Statistics'].triangles,12*count);
        assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
      }
      console.error(engine,report.timings[engine].endToEnd.median,report.timings[engine].batched.median,stats(shots[engine][0]).mean);
      assert.deepEqual(page.errors(),[]);
    }catch(e){console.error(page.errors().slice(0,4));throw e;}finally{await page.close();}
  }
  for(const [engine,images] of Object.entries(shots)){
    report.quality[engine]={visual:stats(images[0]),change:diff(images[0],images[1]),frames:images.map((s,j)=>diff(s,shots.world[j]))};
  }
  report.comparable=Object.values(report.quality).every(x=>x.visual.std>50&&x.change.pctOver16>5&&x.frames.every(d=>d.max===0));
  console.log(JSON.stringify(report,null,2));assert.ok(report.comparable);
}finally{await b.close();srv.close();srv.closeAllConnections();}

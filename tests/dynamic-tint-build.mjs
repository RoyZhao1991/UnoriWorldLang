import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {root,sha} from './engine-queue.mjs';
export const read=file=>readFileSync(new URL(file,root),'utf8');
export const patch=read('evidence/dynamic-tint/tint.patch');
export const source=read('tests/fixtures/dynamic-tint.wl');
export const keys=['world','three','babylon','columns'];
export const order=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[0,2,1],[1,0,2]].map(a=>a.map(i=>keys[i]));
export const paired=['world','columns','columns','world','columns','world','world','columns'];
export const params={X:80,Y:48,eye:12.5,sx:.09375,sz:.0625,spacing:.25};
export const count=params.X*params.Y;
function candidate(){
  const modules=new Map();
  for(const block of patch.split(/^--- a\//m).slice(1)){
    const [header,...hunks]=block.split(/^@@ -\d+,\d+ \+\d+,\d+ @@\n/m);
    const file=header.split('\n')[0];
    let src=read(file);
    for(const hunk of hunks){
      const lines=hunk.slice(0,-1).split('\n');
      const part=skip=>lines.filter(s=>s[0]!==skip).map(s=>s.slice(1)+'\n').join('');
      const before=part('+');
      assert.ok(before&&src.includes(before)&&src.indexOf(before)===src.lastIndexOf(before));
      src=src.replace(before,()=>part('-'));
    }
    modules.set(new URL(file+'?tint',root).href,src);
  }
  assert.equal(modules.size,3);
  return modules;
}
export async function compilers(){
  const current=await import('../src/compile.mjs');
  const modules=candidate();
  const hook=registerHooks({resolve(specifier,ctx,next){
    const result=next(specifier,ctx);
    if(modules.has(ctx.parentURL)&&modules.has(result.url+'?tint'))return {...result,url:result.url+'?tint'};
    return result;
  },load(url,ctx,next){
    return modules.has(url)?{format:'module',source:modules.get(url),shortCircuit:true}:next(url,ctx);
  }});
  try{return {world:current.compile,columns:(await import('../src/compile.mjs?tint')).compile};}
  finally{hook.deregister();}
}
export async function build(){
  const {webPage}=await import('../src/web.mjs');
  const pages={},meta={};
  for(const [k,compile] of Object.entries(await compilers())){
    const c=compile(new URL('tests/fixtures/dynamic-tint.wl',root).pathname,{portable:true});
    const html=webPage(c);
    pages[k]=html;
    meta[k]={html:sha(html),wasm:sha(c.wasm),wgsl:sha(c.wgsl),layout:c.report.direct,
      memory:c.report.memoryBytes,wasmBytes:c.wasm.length,htmlBytes:Buffer.byteLength(html),compileMs:c.ms.total};
    assert.equal(c.meta.output,'direct');assert.equal(c.meta.nStatic,0);assert.equal(c.meta.batches.length,1);
  }
  return {pages,meta};
}

// All renderers evaluate the same two integer triangle waves on the CPU.
// No precomputed matrices, colours or per-frame readback in timed runs.
export async function peer(engine,{X,Y,eye,sx,sz,spacing}){
  const canvas=document.querySelector('canvas'),width=canvas.width,height=canvas.height;
  const count=X*Y,matrices=new Float32Array(16*count);
  function update(phase){
    for(let i=0;i<count;i++){
      const col=i%X,row=Math.floor(i/X),j=i*16;
      const x=(col-(X-1)/2)*spacing,y=(row-(Y-1)/2)*spacing;
      const p=Math.abs((col+phase)%22-11),q=Math.abs((row+phase)%26-13);
      const h=(6+(p+q)%9)/128;
      matrices[j]=2*sx;matrices[j+5]=2*h;matrices[j+10]=2*sz;
      matrices[j+12]=x;matrices[j+13]=y;matrices[j+15]=1;
    }
  }
  update(0);
  let draw,device;
  if(engine==='three'){
    const T=await import('/three/build/three.webgpu.js');
    const r=new T.WebGPURenderer({canvas,antialias:false,alpha:false});
    await r.init();r.setSize(width,height,false);r.setClearColor(0,1);
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(.927295218*180/Math.PI,width/height,.1,100);
    camera.position.z=eye;
    const geo=new T.BoxGeometry(1,1,1);
    const mat=new T.MeshBasicNodeMaterial({color:0xffffff});
    const {uniform,attribute,vec3,floor,fract,abs,varying}=T.TSL,clock=uniform(0);
    const coords=new Float32Array(count*2);
    for(let i=0;i<count;i++){coords[2*i]=matrices[16*i+12];coords[2*i+1]=matrices[16*i+13];}
    geo.setAttribute('gridXY',new T.InstancedBufferAttribute(coords,2));
    const xy=attribute('gridXY','vec2');
    const key=floor(xy.x.mul(2)).add(floor(xy.y.mul(2)).mul(2)).add(clock);
    const low=fract(key.mul(.5)).mul(2),high=floor(fract(key.mul(.25)).mul(2));
    const red=low.oneMinus();
    mat.colorNode=varying(vec3(red,high.mul(red).oneMinus(),abs(low.sub(high))));
    const mesh=new T.InstancedMesh(geo,mat,count);
    mesh.frustumCulled=false;mesh.instanceMatrix.array=matrices;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);device=r.backend.device;
    draw=t=>{update(t);mesh.instanceMatrix.needsUpdate=true;clock.value=t;r.render(scene,camera);};
  }else{
    const {WebGPUEngine}=await import('/@babylonjs/core/Engines/webgpuEngine.js');
    const {Scene}=await import('/@babylonjs/core/scene.js');
    const {FreeCamera}=await import('/@babylonjs/core/Cameras/freeCamera.js');
    const {Vector3}=await import('/@babylonjs/core/Maths/math.vector.js');
    const {Color4}=await import('/@babylonjs/core/Maths/math.color.js');
    const {CreateBox}=await import('/@babylonjs/core/Meshes/Builders/boxBuilder.js');
    const {ShaderMaterial}=await import('/@babylonjs/core/Materials/shaderMaterial.js');
    await import('/@babylonjs/core/Meshes/thinInstanceMesh.js');
    const r=new WebGPUEngine(canvas,{antialias:false,powerPreference:'high-performance',enableAllFeatures:false});
    await r.initAsync();r.setSize(width,height,true);
    const scene=new Scene(r);scene.useRightHandedSystem=true;scene.clearColor=new Color4(0,0,0,1);
    const camera=new FreeCamera('eye',new Vector3(0,0,eye),scene);
    camera.setTarget(Vector3.Zero());camera.fov=.927295218;camera.minZ=.1;camera.maxZ=100;
    const mesh=CreateBox('tiles',{size:1},scene);
    const vertexSource=`attribute position:vec3f;
attribute world0:vec4f;
attribute world1:vec4f;
attribute world2:vec4f;
attribute world3:vec4f;
uniform viewProjection:mat4x4f;
uniform clock:f32;
varying vChroma:vec3f;
@vertex fn main(input:VertexInputs)->FragmentInputs {
 let b=input.world3;
 let key=floor(b.x*2.0)+2.0*floor(b.y*2.0)+uniforms.clock;
 let low=fract(key*0.5)*2.0;
 let high=floor(fract(key*0.25)*2.0);
 let red=1.0-low;
 vertexOutputs.vChroma=vec3f(red,1.0-high*red,abs(low-high));
 let a=mat4x4f(input.world0,input.world1,input.world2,b)*vec4f(input.position,1.0);
 vertexOutputs.position=uniforms.viewProjection*a;
}`;
    const fragmentSource=`varying vChroma:vec3f;
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
 fragmentOutputs.color=vec4f(input.vChroma,1.0);
}`;
    const mat=new ShaderMaterial('moving',scene,{vertexSource,fragmentSource},{
      attributes:['position'],uniforms:['viewProjection','clock'],shaderLanguage:1});
    mesh.material=mat;mesh.alwaysSelectAsActiveMesh=true;
    mesh.thinInstanceSetBuffer('matrix',matrices,16,false);
    device=r._device;
    draw=t=>{update(t);mesh.thinInstanceBufferUpdated('matrix');mat.setFloat('clock',t);r.beginFrame();scene.render();r.endFrame();};
    draw(0);await scene.whenReadyAsync();
  }
  draw(0);await device.queue.onSubmittedWorkDone();
  return {draw,device};
}
export function peerPage(w,h){
  return `<!doctype html><style>body{margin:0}canvas{display:block}</style>
<canvas width="${w}" height="${h}"></canvas>
<script type="module">window.setup=${peer}</script>`;
}

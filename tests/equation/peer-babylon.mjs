// Browser entry for the Echo Field compute comparison. All imports live
// inside the function so the harness can embed it without a bundler.
export async function babylon(canvas,code,n,groups){
 const [{WebGPUEngine},{ComputeShader},{StorageBuffer}]=await Promise.all([
  import('/@babylonjs/core/Engines/webgpuEngine.js'),
  import('/@babylonjs/core/Compute/computeShader.js'),
  import('/@babylonjs/core/Buffers/storageBuffer.js'),
  import('/@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader.js')
 ]);
 const version=WebGPUEngine.Version;
 if(version!=='8.30.0')throw Error('Unexpected Babylon.js '+version);
 const shape=code.match(/@compute\s+@workgroup_size\((\d+)\)\s+fn\s+run\b/);
 if(!shape||groups*Number(shape[1])!==n||!code.includes('id.x<'+n+'u')||!code.includes('i32(id.x)*2i'))
  throw Error('Expected one invocation per pair of output records');
 // The generated clock declaration is unused. Automatic pipeline layout
 // only exposes the storage bindings reached from the run entry point.
 const bindingsMapping={};
 for(const [name,binding,type] of [['dst',1,'read_write> dst:array<vec4f>'],
  ['wl_cell_0',2,'read> wl_cell_0:array<vec2f>'],['wl_cell_1',3,'read> wl_cell_1:array<vec4f>']]){
  if(!code.includes('@group(0) @binding('+binding+') var<storage,'+type+';'))throw Error('Unexpected '+name+' binding');
  bindingsMapping[name]={group:0,binding};
 }
 const engine=new WebGPUEngine(canvas,{antialias:false,powerPreference:'high-performance',enableAllFeatures:false});
 await engine.initAsync();
 const device=engine._device;
 if(!engine.getCaps().supportComputeShaders||device.adapterInfo.isFallbackAdapter)
  throw Error('Hardware WebGPU compute required');
 const drive=new StorageBuffer(engine,8,undefined,'drive');
 const magnet=new StorageBuffer(engine,16,undefined,'magnet');
 // Match WL's alternating destination buffers. Both contexts share the
 // compiled compute effect, each retaining its own stable bind group.
 const pair=[0,1].map(i=>{
  const dst=new StorageBuffer(engine,n*32,undefined,'scales '+i);
  const shader=new ComputeShader('bend',engine,{computeSource:code},{entryPoint:'run',bindingsMapping});
  shader.setStorageBuffer('dst',dst);
  shader.setStorageBuffer('wl_cell_0',drive);
  shader.setStorageBuffer('wl_cell_1',magnet);
  return {dst,shader};
 });
 const deadline=performance.now()+30000;
 while(!pair.every(p=>p.shader.isReady())){
  if(performance.now()>deadline)throw Error('Babylon compute readiness timeout');
  await new Promise(ok=>setTimeout(ok,5));
 }
 let slot=0;
 function run(flow,hand){
  drive.update(flow);
  magnet.update(hand);
  slot^=1;
  const {shader}=pair[slot];
  if(!shader.dispatch(groups,1,1))throw Error('Babylon compute dispatch failed');
  shader.fastMode=true;
  // dispatch encodes the pass. Submit now so the caller's queue fence
  // observes exactly this run, without rendering or deferring to read().
  engine.flushFramebuffer();
 }
 async function read(){
  return pair[slot].dst.read(0,n*32,new Float32Array(n*8),true);
 }
 return {device,run,read,version};
}

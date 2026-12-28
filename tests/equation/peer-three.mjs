// Test-only Three r180 TSL adapter for the grouped Echo Field compute job.
// This compares submission of a common kernel, not a second solver or rendered frames.
export async function three(canvas,code,n,groups){
 const {WebGPURenderer,StorageBufferAttribute,REVISION:version,TSL}=await import('/three/build/three.webgpu.js');
 if(version!=='180')throw Error('Unexpected Three revision '+version);
 const entry=code.match(/@compute @workgroup_size\((\d+)\) fn run\(@builtin\(global_invocation_id\) id:vec3u\)(\{[\s\S]*\})\s*$/);
 if(!entry||groups*Number(entry[1])!==n||!entry[2].includes('id.x<'+n+'u')||!entry[2].includes('i32(id.x)*2i'))
  throw Error('Expected one invocation per pair of output records');
 // TSL owns binding declarations and the entry point. Its storage arrays
 // have a single "value" field. Keep all arithmetic and control flow intact.
 const declarations=[
  '@group(0) @binding(0) var<uniform> stamp:Stamp;',
  '@group(0) @binding(1) var<storage,read_write> dst:array<vec4f>;',
  '@group(0) @binding(2) var<storage,read> wl_cell_0:array<vec2f>;',
  '@group(0) @binding(3) var<storage,read> wl_cell_1:array<vec4f>;'
 ].join('\n');
 const lib=code.slice(0,entry.index).replace(declarations,'');
 if(lib.includes('@group')||/\bstamp\b/.test(lib)||!code.includes(declarations))
  throw Error('Expected two control inputs, one output and an unused clock');
 const source=lib.replace(/\b(dst|wl_cell_[01])\[/g,'$1.value[');
 const renderer=new WebGPURenderer({canvas,antialias:false,powerPreference:'high-performance'});
 await renderer.init();
 const device=renderer.backend.device;
 if(!renderer.backend.isWebGPUBackend||device.adapterInfo.isFallbackAdapter)
  throw Error('Hardware WebGPU compute required');
 const drive=new StorageBufferAttribute(1,2),magnet=new StorageBufferAttribute(1,4);
 const flowNode=TSL.storage(drive,'vec2',1).setName('wl_cell_0').toReadOnly();
 const handNode=TSL.storage(magnet,'vec4',1).setName('wl_cell_1').toReadOnly();
 // Match the two alternating destinations used by the WorldLang runtime.
 const pair=[0,1].map(()=>{
  const dst=new StorageBufferAttribute(n*2,4);
  const outNode=TSL.storage(dst,'vec4',n*2).setName('dst');
  const module=TSL.wgsl(source,[outNode,flowNode,handNode]);
  const invoke=TSL.wgslFn('fn run(id:vec3u) -> void '+entry[2],[module]);
  const kernel=TSL.compute(invoke(TSL.globalId),n,[Number(entry[1])]);
  return {dst,kernel};
 });
 let slot=0;
 function run(flow,hand){
  drive.array.set(flow); drive.needsUpdate=true;
  magnet.array.set(hand); magnet.needsUpdate=true;
  slot^=1;
  renderer.compute(pair[slot].kernel);
 }
 async function read(){
  return new Float32Array(await renderer.getArrayBufferAsync(pair[slot].dst));
 }
 return {device,run,read,version};
}

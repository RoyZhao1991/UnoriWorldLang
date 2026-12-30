// CPU models of driver callbacks. Does not load any shaders or run a GPU.
import {gpuPrograms} from '../runtime/programs.js';
import {textureBank} from '../runtime/textures.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as step} from 'node:timers/promises';
globalThis.GPUTextureUsage={COPY_DST:1,TEXTURE_BINDING:2,STORAGE_BINDING:4,RENDER_ATTACHMENT:8};
const texture={kind:'image',filter:'mipmap',id:0,name:'image',space:'linear',width:2,height:2};
const layout=Object.fromEntries(['frame','count','first','visible','insts','bounds'].map((n,i)=>[n,{addr:256*i}]));
function program(three){
 const i32=new Int32Array(512),f32=new Float32Array(i32.buffer);
 i32[layout.count.addr/4]=1;
 f32[24]=1; f32[27]=128;
 const textures=three?[texture,{...texture,id:1,name:'gamma',space:'srgb'},{...texture,id:2,name:'letter',kind:'paint',constant:true}]:[texture];
 return {i32,f32,meta:{layout,materials:[{textures:[0]}],meshes:[{}],batches:[{mesh:0,mat:0}],
    textures,lodLevels:1,samplers:[{filter:'mipmap',address:'repeat'}]},image:()=>new Uint8Array(16)};
}
function mock(){
 const gate=Promise.withResolvers(),loss=Promise.withResolvers(),samplers=[];
 let registrations=0,after=0;
 const dev={
   get lost(){registrations++;return loss.promise;},
   createShaderModule:()=>({}),
   createComputePipelineAsync:()=>gate.promise,
   createRenderPipelineAsync:()=>gate.promise,
   createSampler(){
     const api=gpuPrograms.devices.get(dev);
     samplers.push(api===main?'original':api?'new':'none');
     if(main.closed)after++;
     return {};
   },
   createBindGroup:d=>d,
   createTexture({size,format,mipLevelCount}){
     const value={format,width:size[0],height:size[1],mipLevelCount,
        alive:true,destroy(){value.alive=false;},createView(){return {texture:value};}};
     return value;
   },queue:{writeTexture(){}}
 };
 const main=gpuPrograms(dev,{limit:8});
 return {gate,loss,main,dev,report:()=>({registrations,after,samplers,live:gpuPrograms.devices.has(dev),main:main.report()})};
}
for(const reason of ['ok','release','loss','loss-reject','withdraw'])test('texture setup / '+reason,async()=>{
 const {dev,main,gate,loss,report}=mock();
 const lease={closed:false};
 const bank=textureBank(dev,program(true),{},main.createShaderModule({code:''}),lease);
 if(reason==='withdraw')lease.closed=true;
 assert.equal(main.report().pending,3);
 if(reason==='release')main.close();
 if(reason.startsWith('loss')){loss.resolve({reason:'unknown'});await step();}
 if(reason==='loss-reject')gate.reject(Error('late rejection'));else gate.resolve({});
 const result=await bank.then(x=>{x.destroy();return 'delivered';},e=>e.message);
 const info=report();
 assert.equal(result,reason==='ok'?'delivered':reason==='loss-reject'?'late rejection':'Texture owner closed during setup');
 assert.equal(info.registrations,1);
 assert.equal(info.after,0);
 assert.equal(info.main.pending,0);
 assert.equal(info.live,reason==='ok'||reason==='withdraw');
 assert.deepEqual(info.samplers,reason==='ok'?['original','original','original']:[]);
 loss.resolve({reason:'destroyed'});await step();assert.equal(gpuPrograms.devices.has(dev),false);
});
test('destroy discards any mip commands left by a failed draw',async()=>{
 const {dev,main,gate,loss}=mock();
 gate.resolve({getBindGroupLayout:()=>({})});
 const bank=await textureBank(dev,program(false),{},main.createShaderModule({code:''}));
 assert.ok(bank.flush(true));
 // Simulate a failed bind between flush and encode. This direct call is
 // a lifetime probe, not an assertion of a normal runtime redraw.
 bank.destroy();
 let pass=0,deadViews=0;
 bank.encode(null,()=>({setPipeline(){},setBindGroup(_n,bg){
    for(const {resource:{texture}}of bg.entries)if(texture&&!texture.alive)deadViews++;
  },dispatchWorkgroups(){pass++;},end(){}}));
 assert.equal(pass,0);
 assert.equal(deadViews,0);
 loss.resolve({reason:'destroyed'});await step();
});

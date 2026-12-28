// Preserve the original four hardware samples. Run a separate, read-only
// compute probe after the application's own passes and hardware resolves.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {build,session,peers,capture,bind,hash,folder} from './build.mjs';
import {pathToFileURL} from 'node:url';
import {sequence,quality,passes,checkSetup} from './verify.mjs';

function inspect(){
  const d=GPUDevice.prototype,create=d.createTexture;
  const X=GPUTextureUsage;
  d.createTexture=function(t){
    if(t.sampleCount===4&&['rg11b10ufloat','rg16float','depth32float'].includes(t.format))
      t={...t,usage:t.usage&~(X.TRANSIENT_ATTACHMENT??0)|X.TEXTURE_BINDING};
    return create.call(this,t);
  };
  const vp=GPUTexture.prototype,view=vp.createView,views=new WeakMap();
  vp.createView=function(...args){
    const v=view.apply(this,args);views.set(v,this);return v;
  };
  const cp=GPUCommandEncoder.prototype,begin=cp.beginRenderPass;
  let sources=null;
  cp.beginRenderPass=function(desc){
    const [a,b]=desc.colorAttachments;
    if(views.get(a?.view)?.format==='rg11b10ufloat'&&views.get(b?.view)?.format==='rg16float'&&desc.depthStencilAttachment){
      const depth=desc.depthStencilAttachment;
      sources=[a.view,b.view,depth.view];
      if(!sources.every(v=>views.get(v).sampleCount===4))throw Error('Expected 4x main');
      desc={...desc,colorAttachments:desc.colorAttachments.map(t=>({...t,storeOp:'store'})),
        depthStencilAttachment:{...depth,depthStoreOp:'store'}};
    }
    return begin.call(this,desc);
  };
  const code=`
    @group(0) @binding(0) var rgb:texture_multisampled_2d<f32>;
    @group(0) @binding(1) var z:texture_multisampled_2d<f32>;
    @group(0) @binding(2) var depth:texture_depth_multisampled_2d;
    @group(0) @binding(3) var<storage,read_write> out:array<vec4f>;
    @group(0) @binding(4) var<uniform> origin:vec2i;
    @compute @workgroup_size(4,3,3)
    fn probe(@builtin(local_invocation_id) k:vec3u){
      let p=origin+vec2i(k.yz)-vec2i(1);
      let sample=i32(k.x);
      let index=2u*((k.z*3u+k.y)*4u+k.x);
      out[index]=textureLoad(rgb,p,sample);
      out[index+1u]=vec4f(textureLoad(depth,p,sample),textureLoad(z,p,sample).rg,0.);
    }`;
  globalThis.readSamples=async(x,y)=>{
    const device=app.device,usage=GPUBufferUsage,size=9*4*32;
    const module=device.createShaderModule({code});
    const pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'probe'}});
    const buf=device.createBuffer({size,usage:usage.COPY_SRC|usage.STORAGE});
    const coord=device.createBuffer({size:8,usage:usage.COPY_DST|usage.UNIFORM});
    const map=device.createBuffer({size,usage:usage.MAP_READ|usage.COPY_DST});
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:[...sources,{buffer:buf},{buffer:coord}].map((resource,binding)=>({binding,resource}))});
    try{
      device.queue.writeBuffer(coord,0,new Int32Array([x,y]));
      const encoder=device.createCommandEncoder();
      const compute=encoder.beginComputePass();
      compute.setPipeline(pipeline);compute.setBindGroup(0,group);compute.dispatchWorkgroups(1);compute.end();
      encoder.copyBufferToBuffer(buf,0,map,0,size);device.queue.submit([encoder.finish()]);
      await map.mapAsync(GPUMapMode.READ);
      const values=new Float32Array(map.getMappedRange());
      const native=[];
      for(let i=0;i<values.length;i+=8)native.push([...values.slice(i,i+7)]);
      map.unmap();
      const w=views.get(sources[0]).width,i=y*w+x;
      const pixel=[orbitPixels.hdr[i],new Uint32Array(orbitPixels.rgba.buffer)[i]];
      let state=null;
      if(globalThis.wl){
        const {f32,meta}=wl.prog;
        const slice=(k,n)=>Array.from(f32.slice(meta.layout[k].addr/4,meta.layout[k].addr/4+n));
        state={camera:slice('frame',32),uniform:slice('uniforms',4),morph:[...new Set(slice('morph',meta.nStatic))]};
      }
      return {native,pixel,state};
    }finally{buf.destroy();map.destroy();coord.destroy();}
  };
}

async function record(w,header,pages){
  const data={header,utc:new Date().toISOString(),runs:{}};
  const {at,x,y}=header;
  await session(w,pages,async open=>{
    for(const id of peers)await open(id,async(p,start)=>{
      const setup=await bind(id,p,w,start);
      checkSetup(id,setup);await p.ev('work();true');
      const frames=[];
      for(let i=0;i<=at+32;i++){
        const k=sequence[i];
        if(i===at||i===at+32){
          const frame=await capture(p,w,k);
          const observed=await p.ev(`readSamples(${x},${y})`);
          frames.push({i,frame,...observed});
        }else await p.ev('app.draw('+JSON.stringify(k)+');app.device.queue.onSubmittedWorkDone().then(()=>true)');
        passes(w,id,await p.ev('work()'));
      }
      const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
      assert.deepEqual(errors,[]);
      data.runs[id]={setup,frames,errors};
      console.log(id,w,frames[0].pixel);
    });
  },process.env.WL_PEER_MODULES);
  return data;
}
export async function samples(w,mode='audit',dir=folder,arithmetic='explicit',compose=build){
  assert.ok(['explicit','source'].includes(arithmetic)||compose!==build);
  const gate=await quality(w,false,dir,arithmetic,compose);
  const {frame,x,y}=gate.summary.three.hdr;
  const {pages,info}=compose(w,true,arithmetic);
  const header={info,probe:hash(inspect.toString()),archive:hash(gate.data),at:frame-1,x,y};
  for(const id of peers)pages[id]=pages[id].replace('<head>',`<head><script>(${inspect})()</script>`);
  const stem=arithmetic==='explicit'?'samples-':'samples-'+arithmetic+'-';
  const path=join(dir,stem+w+'.json');
  if(mode==='record'){
    mkdirSync(dir,{recursive:true});assert.ok(!existsSync(path));
    const data=await record(w,header,pages);
    writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(path));assert.deepEqual(data.header,header);
  const differences=[],replay=[];
  for(const id of peers){
    const r=data.runs[id];
    checkSetup(id,r.setup);
    assert.deepEqual(r.setup.device,gate.data.engines[id].device);
    assert.deepEqual(r.errors,[]);
    assert.deepEqual(r.frames.map(f=>f.i),[header.at,header.at+32]);
    for(const [n,f] of r.frames.entries()){
      const ref=gate.data.engines[id].frames[f.i];
      assert.deepEqual(f.frame.state,ref.state);
      const match=f.frame.hdr===ref.hdr&&f.frame.rgba===ref.rgba;
      replay.push({id,i:f.i+1,match});
      if(match&&n===0){
        const baseline=id==='world'?'three':id;
        for(const [j,channel] of ['hdr','rgba'].entries()){
          const v=gate.summary[baseline][channel];
          if(v.x===x&&v.y===y&&v.frame===frame)assert.equal(f.pixel[j],v.words[+(id!=='world')]);
        }
      }
      assert.equal(f.native.length,36);
      for(const row of f.native)assert.ok(row.length===7&&row.every(Number.isFinite)&&row[3]===1&&row[4]>=0&&row[4]<=1);
      if(id==='world'){
        const s=f.frame.state;
        assert.deepEqual(f.state.uniform,[s[6],s[1],s[2],s[3]]);
        assert.deepEqual(f.state.morph,[0]);
      }else{
        const ref=data.runs.world.frames[n].native;
        for(let slot=0;slot<4;slot++){
          const a=ref[16+slot],b=f.native[16+slot];
          if(hash(a)!==hash(b))differences.push({id,i:f.i+1,slot,world:a,peer:b});
        }
      }
    }
  }
  return {data,replay,differences};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,dir=folder,arithmetic='explicit']=process.argv.slice(2);
  assert.ok(['record','audit'].includes(mode));
  for(const w of [1920,3840]){
    const {replay,differences}=await samples(w,mode,dir,arithmetic);
    console.log(JSON.stringify({w,replay,differences}));
  }
}

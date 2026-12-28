// Store the multi-sampled attachments for a separate read-only pass.
// Fragment code, resolves, depth tests and rasterization remain intact.
// Never time these pages. See patch-stability and patch-resume for full RGBA.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {coverageAt,coveragePoints,courtyardScene,sampleDepths} from './patch-coverage-reference.mjs';

function observe(){
  const create=GPUDevice.prototype.createTexture,begin=GPUCommandEncoder.prototype.beginRenderPass;
  const tiles={};
  GPUDevice.prototype.createTexture=function(d){
    if(d.sampleCount!==4||d.size[0]!==1280||d.size[1]!==720)return create.call(this,d);
    return tiles[d.format]=create.call(this,{...d,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
  };
  GPUCommandEncoder.prototype.beginRenderPass=function(d){
    if(d.colorAttachments.length!==2||!d.depthStencilAttachment)return begin.call(this,d);
    return begin.call(this,{...d,colorAttachments:d.colorAttachments.map(a=>({...a,storeOp:'store'})),
      depthStencilAttachment:{...d.depthStencilAttachment,depthStoreOp:'store'}});
  };
  globalThis.readTiles=async(points,n)=>{
    const dev=wl.renderer.device;
    const resources=[tiles.rg11b10ufloat??tiles.rgba16float,tiles.rg16float,tiles.depth32float];
    const code=`
      @group(0) @binding(0) var hdr:texture_multisampled_2d<f32>;
      @group(0) @binding(1) var view:texture_multisampled_2d<f32>;
      @group(0) @binding(2) var z:texture_depth_multisampled_2d;
      @group(0) @binding(3) var<storage,read_write> data:array<f32>;
      @compute @workgroup_size(4) fn read(@builtin(global_invocation_id) i:vec3u){
        let p=array<vec2i,${points.length}>(${points.map(p=>'vec2i('+p+')').join(',')})[i.x/4];
        let s=i.x%4;let j=i.x*6;let color=textureLoad(hdr,p,s);let d=textureLoad(view,p,s);
        data[j]=color.x;data[j+1]=color.y;data[j+2]=color.z;
        data[j+3]=d.x;data[j+4]=d.y;data[j+5]=textureLoad(z,p,s);
      }`;
    const module=dev.createShaderModule({code});
    const pipeline=await dev.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'read'}});
    const size=points.length*4*6*4;
    const dst=dev.createBuffer({size,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.STORAGE});
    const read=dev.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const entries=resources.map((t,binding)=>({binding,resource:t.createView()}));
    entries.push({binding:3,resource:{buffer:dst}});
    const group=dev.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries});
    const state=wl.hash(),patterns=[],trace=[];
    try{
      for(let i=0;i<n;i++){
        const px=await wl.pixels(0);
        if(px.length!==1280*720*4||wl.hash()!==state||wl.lost||wl.trap)throw Error('state');
        const enc=dev.createCommandEncoder(),pass=enc.beginComputePass();
        pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(points.length);pass.end();
        enc.copyBufferToBuffer(dst,0,read,0,size);dev.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const key=JSON.stringify(Array.from(new Float32Array(read.getMappedRange())));
        read.unmap();
        if(!patterns.includes(key))patterns.push(key);
        trace.push(patterns.indexOf(key));
      }
    }finally{read.destroy();dst.destroy();}
    return {state,points,formats:resources.map(t=>t.format),browser:navigator.userAgent,adapter:wl.renderer.info,
      patterns:patterns.map(s=>JSON.parse(s)),trace};
  };
}
async function sample(p,moved,n){
  await p.ev('wl.step(60)');
  const keys=moved?['Space','KeyM','KeyM','KeyG','KeyM','KeyM','KeyL','KeyL']:['Space','KeyG','KeyM','KeyM','KeyG'];
  for(const k of keys){
    await p.key(k,true);await p.key(k,false);
    await p.ev('wl.step(1);wl.frame(0)');await p.settle();
  }
  if(moved){
    await p.mouse('mousePressed',500,300,{button:'left',buttons:1});
    await p.mouse('mouseMoved',800,490,{button:'left',buttons:1});
    await p.mouse('mouseReleased',800,490,{button:'left'});
    await p.ev('wl.step(2)');
  }
  await p.ev('wl.renderer.device.queue.onSubmittedWorkDone()');
  await p.ev('new Promise(done=>setTimeout(()=>done(true),500))');await p.settle();
  return p.ev('readTiles('+JSON.stringify(coveragePoints(moved))+','+n+')',120000);
}
import {target} from './patch-target.mjs';
const {flat,compileOpts,args}=target(process.argv.slice(2));
const [mode,path=join(ROOT,flat?'evidence/msaa/flat/samples.json':'evidence/msaa/samples.json')]=args;
assert.ok(['--audit','--run'].includes(mode));
const c=compile(join(ROOT,'examples/courtyard/main.wl'),{portable:true});
const names=[flat?'flat':'default','explicit'],pages={},header={frames:192,probe:digest(sample.toString())};
for(const name of names){
  const build=name==='flat'?compile(join(ROOT,'examples/courtyard/main.wl'),compileOpts):c;
  const original=webPage(build,undefined,{explicitCoverage:name==='explicit'});
  const page=original.replace('<head>','<head><script>('+observe+')()</script>');
  assert.notEqual(page,original);
  header[name]={original:digest(original),probe:digest(page)};
  pages[name]=page;
}
assert.notEqual(header[names[0]].original,header.explicit.original);
if(mode==='--run'){
  const reads=[];
  await openPages(1280,pages,async visit=>{
    for(const moved of [false,true])for(const name of names){
      const data=await visit(name,p=>sample(p,moved,header.frames));
      reads.push({name,moved,...data});
    }
  });
  writeFileSync(path,JSON.stringify({header,reads})+'\n',{flag:'wx'});
}
const data=JSON.parse(readFileSync(path));
assert.deepEqual(data.header,header);
assert.equal(data.reads.length,4);
// A split is observable only if the adjacent triangles do not quantise
// to the same (HDR, view-depth) tuple. Check the independent centre-depth
// prediction as well. No tolerance is allowed on group equality or Z bits.
const seen=new Set(),reference=new Map();
for(const {name,moved,points,state,trace,patterns,browser,adapter,formats} of data.reads){
  const id=[name,moved].join('/');
  assert.ok(!seen.has(id)&&names.includes(name));seen.add(id);
  const scene=courtyardScene(moved);
  assert.equal(state,scene.state);assert.deepEqual(points,coveragePoints(moved));
  assert.equal(browser,data.reads[0].browser);assert.deepEqual(adapter,data.reads[0].adapter);
  assert.ok(browser&&adapter.vendor&&!adapter.fallback);
  assert.deepEqual(formats,data.reads[0].formats);
  assert.deepEqual(formats.slice(1),['rg16float','depth32float']);
  assert.ok(['rg11b10ufloat','rgba16float'].includes(formats[0]));
  assert.equal(trace.length,header.frames);
  assert.deepEqual([...new Set(trace)],patterns.map((_,i)=>i));
  assert.equal(new Set(patterns.map(p=>JSON.stringify(p))).size,patterns.length);
  const probes=points.map(p=>{
    const ref=coverageAt(scene,...p);
    return {...ref,depth:sampleDepths(scene,ref)};
  });
  let total=0;
  const reports=patterns.map((pattern,j)=>{
    assert.equal(pattern.length,points.length*24);
    assert.ok(pattern.every(Number.isFinite));
    const hardware=pattern.filter((_,k)=>k%6===5);
    if(!reference.has(moved))reference.set(moved,hardware);
    assert.deepEqual(hardware,reference.get(moved),'device depth changed');
    const skipped=[],mismatches=[];
    let maxZ=0,maxView=0;
    for(const [i,{x,y,masks,uncertain,depth}] of probes.entries()){
      if(uncertain){skipped.push([x,y,'edge']);continue;}
      if(!masks.length){skipped.push([x,y,'no Branch']);continue;}
      assert.ok(depth.every(Boolean));
      // A single-face control behind an independent foreground draw.
      // Reverse-Z is larger for the nearer draw on all four samples.
      if(masks.length===1){
        assert.ok(depth.every((d,k)=>hardware[4*i+k]>d.device+.001));
        skipped.push([x,y,'occluded']);continue;
      }
      const groups=new Map();
      for(let k=0;k<4;k++){
        const s=4*i+k,o=6*s;
        const key=JSON.stringify(pattern.slice(o,o+5));
        groups.set(key,(groups.get(key)??0)|(1<<k));
        maxView=Math.max(maxView,Math.abs(pattern[o+3]+pattern[o+4]-depth[k].view));
        maxZ=Math.max(maxZ,Math.abs(hardware[s]-depth[k].device));
      }
      const actual=[...groups.values()].sort((a,b)=>a-b);
      if(String(actual)!==String(masks))mismatches.push({x,y,masks,actual});
    }
    assert.deepEqual(skipped,moved?[[214,442,'no Branch']]:[[45,162,'occluded'],[29,153,'edge']]);
    const frames=trace.filter(x=>x===j).length;
    if(mismatches.length)total+=frames;
    // Sanity bounds on the independent projection and packed view-depth
    // scale. Not equality thresholds for colour, coverage or device depth.
    assert.ok(maxZ<2**-20);
    if(name!=='default'){
      assert.deepEqual(mismatches,[]);
      assert.ok(maxView<=2**-11,'exceeds a full binary16 interval below 1');
    }
    return {frames,maxZ,maxView,skipped,mismatches};
  });
  if(name!=='default')assert.equal(patterns.length,1);
  if(flat&&name==='explicit')assert.deepEqual(patterns,data.reads.find(x=>x.moved===moved&&x.name==='flat').patterns);
  console.log(JSON.stringify({id,state,incorrectFrames:total,drift:trace.filter(Boolean).length,reports}));
}

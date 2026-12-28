// Diagnostic only. Allow copying the resolved view distance and the two
// ambient-occlusion intermediates. No shader, render target or sample change.
import {build,hash,bind,session,controls,folder,capture,peers} from './build.mjs';
import {passes,checkSetup,compare} from './verify.mjs';
import {checkMotion} from '../industry-orbit/verify.mjs';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const keys=['','Space','','','','ArrowRight','','KeyT','','KeyL','','ArrowLeft','','KeyR','','Space'];
function trace(w,h){
  const all=new WeakMap(),rows=[];
  const gp=GPUDevice.prototype,make=gp.createTexture;
  gp.createTexture=function(d){
    if(d.format==='rg16float'&&(d.sampleCount??1)===1)d={...d,usage:d.usage|GPUTextureUsage.COPY_SRC};
    return make.call(this,d);
  };
  const tp=GPUTexture.prototype,view=tp.createView;
  tp.createView=function(...args){const v=view.apply(this,args);all.set(v,this);return v;};
  const cp=GPUCommandEncoder.prototype,pass=cp.beginRenderPass;
  cp.beginRenderPass=function(d){
    for(const a of d.colorAttachments){
      const t=all.get(a?.resolveTarget??a?.view);
      if(t?.format==='rg16float'&&t.sampleCount===1)rows.push(t);
    }
    return pass.call(this,d);
  };
  globalThis.inspectStages=async(device,reset=false)=>{
    const list=rows.splice(0);
    if(reset)return true;
    if(list.length!==3)throw Error('Unexpected rg16 target count');
    const sums=[];
    for(const [i,texture] of list.entries()){
      const ratio=i===0?1:2,width=w/ratio,height=h/ratio;
      if(texture.width!==width||texture.height!==height||width%64)throw Error('Unexpected probe dimensions');
      const buffer=device.createBuffer({size:width*height*4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
      try{
        const e=device.createCommandEncoder();
        e.copyTextureToBuffer({texture},{buffer,bytesPerRow:4*width},[width,height]);
        device.queue.submit([e.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const raw=buffer.getMappedRange();
        const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
        sums.push(Array.from(sha,u=>u.toString(16).padStart(2,'0')).join(''));
        buffer.unmap();
      }finally{buffer.destroy();}
    }
    const [distance,ambient,bilateral]=sums;
    let camera,grade;
    if(globalThis.wl){
      const data=wl.prog.f32,k=wl.prog.meta.layout.frame.addr/4;
      camera=Array.from(data.slice(k,k+32));grade=Array.from(data.slice(k+48,k+56));
    }
    return {distance,ambient,bilateral,camera,grade};
  };
}
const counters=['distance','ambient','bilateral','hdr','rgba'];
async function collect(w,pages,header){
  const data={header,utc:new Date().toISOString(),runs:{}};
  await session(w,pages,async open=>{
    for(const id of peers)await open(id,async(p,t)=>{
      const setup=await bind(id,p,w,t);checkSetup(id,setup);
      await p.ev('work();inspectStages(app.device,true)');
      const frames=[],deltas=[];
      for(const [i,key] of keys.entries()){
        // Explicit redraw even when the renderer could reuse the previous image.
        if(id==='world')await p.ev('wl.renderer.redraw();true');
        const snap=await capture(p,w,key);
        passes(w,id,await p.ev('work()'));
        const stage=await p.ev('inspectStages(app.device)',60000);
        frames.push({...snap,...stage});
        if(i&&(!key||key==='Space'&&i===1||key==='KeyR')){
          const delta=await p.ev('('+compare+')(prior,orbitPixels)');
          deltas.push({i,...delta});
        }
        await p.ev('globalThis.prior=orbitPixels;true');
      }
      const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
      data.runs[id]={setup,frames,deltas,errors};
      console.log(id,w,frames.length);
    });
  },process.env.WL_PEER_MODULES);
  return data;
}
function verify(w,data,header){
  assert.deepEqual(data.header,header);
  const h=w*9/16,world=data.runs.world.frames,summary={w};
  for(const id of peers){
    const {setup,frames,deltas,errors}=data.runs[id],tick=controls();
    checkSetup(id,setup);assert.deepEqual(setup.device,data.runs.world.setup.device);
    assert.deepEqual(errors,[]);assert.equal(frames.length,keys.length);
    const drift=[],mismatch={};
    for(const channel of counters)mismatch[channel]=0;
    for(const [i,x] of frames.entries()){
      assert.deepEqual(checkMotion(x.state),tick(keys[i]));
      assert.deepEqual(x.state,world[i].state);
      if(id==='world'){
        assert.deepEqual(x.camera,[2*h/w,0,0,0, 0,2,0,0, 0,0,0,.1, 0,0,-1,7,
          0,0,7,0, w/(2*h),0,0,w, 0,.5,0,h, 0,0,-1,.1].map(Math.fround));
        assert.deepEqual(x.grade,[1,0,0,1,1,1,1,0]);
      }
      for(const channel of counters){
        assert.match(x[channel],/^[0-9a-f]{64}$/);
        if(x[channel]!==world[i][channel])mismatch[channel]++;
      }
      const held=i>0&&(!keys[i]||i===1||keys[i]==='KeyR');
      const delta=deltas.find(d=>d.i===i);
      assert.equal(!!delta,held);
      if(!held)continue;
      const last=frames[i-1];
      for(const j of [0,1,2,3,6,7,8,9,10])assert.equal(x.state[j],last.state[j]);
      for(const ch of ['hdr','rgba'])assert.equal(x[ch]!==last[ch],delta[ch].pixels>0);
      const changed=counters.filter(c=>x[c]!==last[c]);
      if(changed.length)drift.push({frame:i+1,changed,hdr:delta.hdr.pixels,rgba:delta.rgba.pixels});
    }
    summary[id]={held:deltas.length,drift,mismatch};
  }
  return summary;
}
const [mode,dir=folder]=process.argv.slice(2);
assert.ok(['record','audit'].includes(mode));
for(const w of [1920,3840]){
  const name=join(dir,'hold-'+w+'.json');
  const {pages,info}=build(w,true,'explicit');
  const header={info,keys,trace:hash(trace.toString()),compare:hash(compare.toString())};
  if(mode==='record'){
    mkdirSync(dir,{recursive:true});assert.ok(!existsSync(name));
    for(const id of peers)pages[id]=pages[id].replace('<head>',`<head><script>(${trace})(${w},${w*9/16})</script>`);
    const data=await collect(w,pages,header);
    writeFileSync(name,JSON.stringify(data)+'\n',{flag:'wx'});
  }
  console.log(JSON.stringify(verify(w,JSON.parse(readFileSync(name)),header)));
}

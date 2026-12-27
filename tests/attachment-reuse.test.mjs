import test from 'node:test';
import assert from 'node:assert/strict';
import {createCinema} from '../runtime/cinema.js';

// Record real pass descriptors and byte counts without creating a GPU device.
const hdr='rgba16float';
const texture=(width,height,format,{ms=1}={})=>({
  width,height,format,sampleCount:ms,createView(){return {texture:this};}
});
async function fixture(t,solid,oit){
  for(const key of ['GPUShaderStage','GPUBufferUsage','GPUTextureUsage']){
    if(key in globalThis)continue;
    globalThis[key]={};
    t.after(()=>{delete globalThis[key];});
  }
  const materials=[];
  if(solid)materials.push({entry:{fs:true}});
  if(oit)materials.push({entry:{fs:true},blend:true});
  const meta={nStatic:0,materials,cinema:{oit,rayRoughSamples:8,rayMaterials:true,reflectionLayers:2}};
  const dev={createBuffer:x=>x,createBindGroupLayout(){},createBindGroup:x=>x,createPipelineLayout(){},
    createRenderPipelineAsync:async()=>({}),createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})})};
  const cine=await createCinema({dev,meta,B:{insts:{size:64}},needed:materials.keys(),
    pipes:materials.map(()=>({})),tex:texture,dirty(){}});
  return (w,h,tiles)=>{
    const pool=Array.from({length:tiles},()=>texture(w,h,hdr,{ms:4}).createView());
    const all=pool.map(v=>v.texture);
    const depth=texture(w,h,'depth32float',{ms:4});
    cine.resize(w,h,all,depth,{}, {},tiles===undefined?undefined:pool);
    const passes=[];
    cine.encode({copyBufferToBuffer(){}},d=>passes.push(d),()=>{},()=>{});
    assert.equal(passes.length,Number(solid)+Number(oit));
    const resolved=new Set();
    for(const {colorAttachments:attachments,depthStencilAttachment:z} of passes){
      assert.equal(z.view.texture,depth);
      assert.equal(z.depthReadOnly,true);
      const formats=attachments.length===3?[hdr,hdr,'rgba8unorm']:[hdr,'r16float'];
      assert.equal(new Set(attachments.map(a=>a.view.texture)).size,formats.length);
      for(const [i,{view,resolveTarget,loadOp,storeOp}] of attachments.entries()){
        assert.equal(loadOp,'clear');assert.equal(storeOp,'discard');
        const tile=view.texture,dst=resolveTarget.texture;
        assert.deepEqual([tile.width,tile.height,tile.format,tile.sampleCount],[w,h,formats[i],4]);
        assert.deepEqual([dst.width,dst.height,dst.format,dst.sampleCount],[w,h,formats[i],1]);
        assert.ok(all.includes(tile)&&all.includes(dst));
        if(formats[i]===hdr&&i<pool.length)assert.equal(view,pool[i]);
        else assert.ok(!pool.includes(view));
        assert.ok(!resolved.has(dst));resolved.add(dst);
      }
    }
    assert.equal(new Set(all).size,all.length,'a texture should have one owner on resize');
    const bytes=all.slice(pool.length).reduce((s,d)=>s+(!d.format?0:
      d.width*d.height*d.sampleCount*(d.format===hdr?8:d.format==='r16float'?2:4)),0);
    const {targetBytes,reusedTargetBytes}=cine.api.stats;
    assert.equal(targetBytes,bytes);
    return {bytes,reusedTargetBytes};
  };
}
test('07.03 MSAA attachment reuse preserves resolves, formats and pass lifetimes on resize',async t=>{
  for(const [solid,oit] of [[true,false],[false,true],[true,true],[false,false]]){
    const measure=await fixture(t,solid,oit);
    for(const [w,h] of [[3840,2160],[321,179]]){
      const initial=measure(w,h);
      assert.equal(initial.reusedTargetBytes,0);
      for(const tiles of [1,2,3,0]){
        const next=measure(w,h,tiles);
        const count=(solid?Math.min(tiles,2):0)+(oit&&tiles?1:0);
        assert.equal(next.reusedTargetBytes,w*h*8*4*count);
        assert.equal(initial.bytes-next.bytes,next.reusedTargetBytes);
      }
    }
  }
});

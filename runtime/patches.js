import {gpuPrograms} from './programs.js';
/*patchrays:start*/import {decodeOct} from './ray-geometry.js';
/*patchrays:end*/export async function patchCache(dev, module, meta, counts/*patchrays:start*/,reserveGeometry/*patchrays:end*/) {
  const programs=gpuPrograms(dev);
  const pipeline = await programs.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'grid_vertices'}});
  const layout = pipeline.getBindGroupLayout(0), G = GPUBufferUsage;
  const indices = new Map(), resident = new Map(), slots = [];
  const batchStride = meta.batches.length * meta.lodLevels;
  const refs = [];
  const stats = {generated:0, residentBytes:0, indexBytes:0, triangles:0, draws:0};/*patchrays:start*/
  let raySources, rayIndices;/*patchrays:end*/
  let frame = 0;
  for (const [i,b] of meta.batches.entries()) {
    const m=meta.meshes[b.mesh];
    if (!m.grids) continue;
    m.grids.forEach(({u,v},l)=>refs.push({slot:i*meta.lodLevels+l,key:b.mesh*meta.lodLevels+l,u,v,m}));
  }
  function init(data, usage) {
    const buffer=dev.createBuffer({size:data.byteLength,usage,mappedAtCreation:true});
    new data.constructor(buffer.getMappedRange()).set(data);
    buffer.unmap();
    return buffer;
  }
  // Every patch with the same resolution shares its index grid.
  function index(u,v,[su,sv]) {
    const id=[u,v,su,sv].join('/');
    if (!indices.has(id)) {
      const a=new Uint16Array(u*v*6);
      let i=0;
      for(let y=0;y<v;y++) for(let x=0;x<u;x++) {
        const p=(y+Math.floor(y*sv/v))*(u+su)+x+Math.floor(x*su/u), q=p+u+su;
        a[i++]=p; a[i++]=p+1; a[i++]=q;
        a[i++]=q; a[i++]=p+1; a[i++]=q+1;
      }
      indices.set(id,init(a,G.INDEX));/*patchrays:start*/
      rayIndices?.set(indices.get(id),a);/*patchrays:end*/
      stats.indexBytes+=a.byteLength;
    }
    return indices.get(id);
  }
  function prepare(encoder,track,shadows,reflection/*patchrays:start*/,capture/*patchrays:end*/) {
    frame++;
    let pass;
    stats.triangles=0;
    stats.draws=0;
    for(const {slot,key,u,v,m} of /*patchrays:start*/capture??/*patchrays:end*/refs) {
      let n=/*patchrays:start*/capture?1:/*patchrays:end*/counts[slot];
      if(shadows) for(let k=1;k<=3;k++) n+=counts[k*batchStride+slot];
      if(reflection) n+=counts[4*batchStride+slot];
      if(!n)continue;
      stats.triangles+=2*u*v*n;
      let item=resident.get(key);
      if (!item) {
        if (!pass) {
          pass=encoder.beginComputePass(track({}));
          pass.setPipeline(pipeline);
        }
        const size=(u+m.spans[0])*(v+m.spans[1]);
        const vb=dev.createBuffer({size:size*48,usage:G.VERTEX|G.STORAGE/*patchrays:start*/|(capture?G.COPY_SRC:0)/*patchrays:end*/});
        const l=slot%meta.lodLevels, next=m.grids[l+1];
        const args=init(new Uint32Array([u,v,m.patch,m.variant,...m.spans,
          next?.u??u,next?.v??v,next?l+1:0,0,0,0]),G.UNIFORM);
        const group=dev.createBindGroup({layout,entries:[
          {binding:9,resource:{buffer:args}}, {binding:8,resource:{buffer:vb}}
        ]});
        pass.setBindGroup(0,group);
        pass.dispatchWorkgroups(Math.ceil(size/64));
        item={vb,ib:index(u,v,m.spans),args};
        resident.set(key,item);
        stats.generated++;
        stats.residentBytes+=vb.size+args.size;
      }
      /*patchrays:start*/if(!capture)/*patchrays:end*/slots[slot]=item;
      item.used=frame;
    }
    pass?.end();
    // Never evict a range used by the current command buffer. After a zoom,
    // discard old levels when the total exceeds the idle-cache budget.
    if (stats.residentBytes>16*1024*1024) {
      for(const [key,item] of resident) if (item.used!==frame) {
        stats.residentBytes-=item.vb.size+item.args.size;
        item.vb.destroy(); item.args.destroy(); resident.delete(key);
      }
    }
  }/*patchrays:start*/
  // Each pure patch is immutable. Generate its finest grid once even if
  // every instance starts outside the camera. Read the actual raster
  // vertices, preserving the two separate normals at a declared fold.
  function unpack(buffer,offset,item) {
    const size=item.vb.size/48;
    const data=new Float32Array(buffer,offset,size*12);
    const codes=new Int16Array(buffer,offset,size*24);
    const points=new Float32Array(size*8),normals=new Float32Array(size*3);
    const f=Math.fround;
    for(let i=0;i<size;i++){
      const k=12*i,j=8*i;
      points[j]=data[k];points[j+1]=data[k+1];points[j+2]=data[k+2];
      points[j+6]=data[k+4];points[j+7]=data[k+5];
      // The primary endpoint carries a full snorm16x2. The low three bits
      // of the parent normal carry a level and are deliberately ignored.
      const ox=f(Math.max(-1,codes[k*2+6]/32767)),oy=f(Math.max(-1,codes[k*2+7]/32767));
      decodeOct(ox,oy,normals,3*i);
    }
    return {indices:rayIndices.get(item.ib),points,normals};
  }
  if(meta.rayPatches){
    const finest=new Map(),grids=new Set(),batches=[];
    for(const ref of refs)if(ref.slot%meta.lodLevels===0)finest.set(ref.key/meta.lodLevels,ref);
    const limit=Math.min(4*1024*1024,dev.limits.maxBufferSize);
    let bytes=0,batch;
    for(const id of new Set(meta.rayPatches)){
      const ref=finest.get(id);
      if(!ref)throw Error('Missing secondary patch grid '+id);
      const {u,v,m:{spans:[su,sv]}}=ref;
      const vertices=(u+su)*(v+sv),size=vertices*48;
      if(size>limit)throw RangeError('Secondary patch grid exceeds readback capacity');
      const key=[u,v,su,sv].join('/');
      if(!grids.has(key)){grids.add(key);bytes+=u*v*12;}
      bytes+=vertices*44;
      if(!batch||batch.size+size>limit){
        batch={size:0,refs:[]};batches.push(batch);
      }
      batch.refs.push(ref);batch.size+=size;
    }
    const budget=meta.universe?.geometryHostBytes??Infinity;
    if(bytes>budget)throw RangeError('Secondary patches require '+bytes+' host bytes, geometryHostBytes limit '+budget);
    reserveGeometry?.(bytes);
    stats.raySourceBytes=bytes;
    stats.rayReadbacks=stats.rayReadbackBytes=stats.rayReadbackPeak=0;
    raySources=new Map();rayIndices=new Map();
    async function captureBatch(batch){
      const encoder=dev.createCommandEncoder();
      prepare(encoder,x=>x,false,false,batch.refs);
      const staging=dev.createBuffer({size:batch.size,usage:G.COPY_DST|G.MAP_READ});
      try{
        let offset=0;
        for(const {key} of batch.refs){
          const {vb}=resident.get(key);
          encoder.copyBufferToBuffer(vb,0,staging,offset,vb.size);
          offset+=vb.size;
        }
        dev.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const buffer=staging.getMappedRange();
        offset=0;
        for(const {key} of batch.refs){
          const item=resident.get(key);
          raySources.set(key/meta.lodLevels,unpack(buffer,offset,item));
          offset+=item.vb.size;
        }
        stats.rayReadbacks++;stats.rayReadbackBytes+=batch.size;
        stats.rayReadbackPeak=Math.max(stats.rayReadbackPeak,batch.size);
      }finally{
        staging.destroy();
      }
    }
    try{
      for(const batch of batches)await captureBatch(batch);
    }catch(error){
      // A rejected readback aborts initialization. No renderer will
      // inherit these grid buffers or reclaim them after a later zoom.
      for(const item of resident.values()){item.vb.destroy();item.args.destroy();}
      for(const buffer of indices.values())buffer.destroy();
      throw error;
    }
    rayIndices=undefined;
    stats.triangles=0;
  }/*patchrays:end*/
  return {prepare,slots,stats/*patchrays:start*/,raySources/*patchrays:end*/};
}

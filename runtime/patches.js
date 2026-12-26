// Patch functions are ordinary checked WL functions, lowered to WGSL. A grid
// cache entry belongs to one device, surface, variant and resolution.
export function patchKernel(patches) {
  if (!patches) return '';
  return `
struct PatchGrid { resolution: vec2u, kind: u32, variant: u32, spans: vec2u }
@group(0) @binding(7) var<uniform> grid: PatchGrid;
@group(0) @binding(8) var<storage, read_write> vertices: array<vec4f>;
fn sample_patch(uv: vec2f) -> vec3f {
  switch grid.kind {
    ${patches.map(p=>`case ${p.id}u: { return ${p.fn}(${p.indexed?'i32(grid.variant), ':''}uv.x, uv.y); }`).join('\n')}
    default: {return vec3f(0.0);}
  }
}
@compute @workgroup_size(64) fn grid_vertices(@builtin(global_invocation_id) id: vec3u) {
  // Adjacent spans share exact positions but have separate edge normals.
  let dims = grid.resolution + grid.spans;
  if (id.x >= dims.x*dims.y) {return;}
  let xy = vec2u(id.x%dims.x, id.x/dims.x);
  let span = xy / (grid.resolution/grid.spans + vec2u(1));
  let uv = vec2f(xy-span) / vec2f(grid.resolution);
  let lo = vec2f(span)/vec2f(grid.spans);
  let hi = vec2f(span+vec2u(1))/vec2f(grid.spans);
  let h = vec2f(0.0005,0.0);
  let du = sample_patch(min(uv+h.xy,hi)) - sample_patch(max(uv-h.xy,lo));
  let dv = sample_patch(min(uv+h.yx,hi)) - sample_patch(max(uv-h.yx,lo));
  let n = safe_normalize3(cross(du,dv));
  vertices[2u*id.x] = vec4f(sample_patch(uv),n.x);
  vertices[2u*id.x+1u] = vec4f(n.yz,uv);
}`;
}

export async function patchCache(dev, module, meta, counts) {
  const pipeline = await dev.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'grid_vertices'}});
  const layout = pipeline.getBindGroupLayout(0), G = GPUBufferUsage;
  const indices = new Map(), resident = new Map(), slots = [];
  const batchStride = meta.batches.length * meta.lodLevels;
  const refs = [];
  const stats = {generated:0, residentBytes:0, indexBytes:0, triangles:0, draws:0};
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
      indices.set(id,init(a,G.INDEX));
      stats.indexBytes+=a.byteLength;
    }
    return indices.get(id);
  }
  function prepare(encoder,timing,shadows,reflection) {
    frame++;
    let pass;
    stats.triangles=0;
    stats.draws=0;
    for(const {slot,key,u,v,m} of refs) {
      let n=counts[slot];
      if(shadows) for(let k=1;k<=3;k++) n+=counts[k*batchStride+slot];
      if(reflection) n+=counts[4*batchStride+slot];
      if(!n)continue;
      stats.triangles+=2*u*v*n;
      let item=resident.get(key);
      if (!item) {
        if (!pass) {
          pass=encoder.beginComputePass(timing);
          pass.setPipeline(pipeline);
        }
        const size=(u+m.spans[0])*(v+m.spans[1]);
        const vb=dev.createBuffer({size:size*32,usage:G.VERTEX|G.STORAGE});
        const args=init(new Uint32Array([u,v,m.patch,m.variant,...m.spans,0,0]),G.UNIFORM);
        const group=dev.createBindGroup({layout,entries:[
          {binding:7,resource:{buffer:args}}, {binding:8,resource:{buffer:vb}}
        ]});
        pass.setBindGroup(0,group);
        pass.dispatchWorkgroups(Math.ceil(size/64));
        item={vb,ib:index(u,v,m.spans),args};
        resident.set(key,item);
        stats.generated++;
        stats.residentBytes+=vb.size+args.size;
      }
      slots[slot]=item;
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
    return !!pass;
  }
  return {prepare,slots,stats};
}

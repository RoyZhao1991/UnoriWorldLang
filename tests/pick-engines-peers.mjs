// Compute equivalents for peer engines only. Each owns the actual dispatch,
// bindings, buffer updates and readback. No renderer-independent GPU job.
export const sizes={query:1, centers:1048576, leaves:65536, blocks:1024, batches:32, winner:1};
export const targets=['leaves','blocks','batches','winner'];
export const groupSizes=[16,64,32,32];

// This camera has an identity basis and a 90 degree field of view. Preserve
// f32 evaluation order. The CPU build check compares all rays to the real WL
// tick using std/mechanics before allowing hardware measurement.
export function screenRay([x,y]){
  const f=Math.fround;
  x=f(x);y=f(y);
  const scale=f(1/f(Math.sqrt(f(f(f(x*x)+f(y*y))+1))));
  return [f(x*scale),f(y*scale),-scale,1];
}

// These numeric functions are shared by Babylon ComputeShader and Three's
// WGSL function nodes. The WL arm uses the checked
// library in lib/selection.wl. Test cases include equal distance and misses.
const nearest=`fn pickNearest(a:vec4f,b:vec4f)->vec4f{
  if(b.x<0.){return a;}
  if(a.x<0.||b.y<a.y||(b.y==a.y&&b.x<a.x)){return b;}
  return a;
}`;
const triangle=`fn pickTriangle(idx:u32,center:vec4f,ray:vec4f)->vec4f{
  let none=vec4f(-1.,0.,0.,0.);
  let a=vec3f(-.45,-.45,0.);
  let ab=vec3f(.45,-.45,0.)-a;
  let ac=vec3f(0.,.45,0.)-a;
  let d=ray.xyz;
  let n=cross(d,ac);
  let det=dot(ab,n);
  if(abs(det)<=1e-7*length(ab)*length(n)){return none;}
  let q=(vec3f(0.,0.,512.)-center.xyz)-a;
  let u=dot(q,n)/det;
  if(u<0.||u>1.){return none;}
  let k=cross(q,ab);
  let v=dot(d,k)/det;
  if(v<0.||u+v>1.){return none;}
  let t=dot(ac,k)/det;
  if(t<.1||t>2048.){return none;}
  return vec4f(f32(idx),t,u,v);
}`;
const seed=overlap=>`fn pickSeed(idx:u32)->vec4f{
  ${overlap?`if(idx==1048575u){return vec4f(0.,0.,0.,1.);}
  if(idx==1048574u){return vec4f(.9375,0.,32.,1.);}`:''}
  return vec4f(f32(idx%1024u)-512.,f32(idx/1024u)-512.,0.,1.);
}`;

export function threeGraph(T,overlap){
  const {Fn,If,Loop,storage,instanceIndex,vec4,uint,wgslFn}=T.TSL;
  const attrs={},cells={};
  for(const [k,n] of Object.entries(sizes)){
    const a=attrs[k]=new T.StorageBufferAttribute(n,4);
    a.name='pick-'+k;
    cells[k]=storage(a,'vec4',n);
  }
  const initialize=wgslFn(seed(overlap)),test=wgslFn(triangle),choose=wgslFn(nearest);
  const id=instanceIndex;
  const stage=(n,body)=>Fn(()=>{If(id.lessThan(uint(n)),body);})().compute(n,[64]);
  const init=stage(sizes.centers,()=>{cells.centers.element(id).assign(initialize(id));});
  const jobs=targets.map((out,i)=>stage(sizes[out],()=>{
    const best=vec4(-1,0,0,0).toVar();
    const group=groupSizes[i],source=cells[i?targets[i-1]:'centers'];
    const reduce=()=>Loop(group,({i:j})=>{
      const idx=overlap&&i===3?uint(31).sub(uint(j)):id.mul(uint(group)).add(uint(j));
      const record=source.element(idx);
      best.assign(choose(best,i?record:test(idx,record,cells.query.element(uint(0)))));
    });
    if(i===0)If(cells.query.element(uint(0)).w.notEqual(0),()=>{reduce();});
    else reduce();
    cells[out].element(id).assign(best);
  }));
  return {attrs,init,jobs};
}

export function babylonGraph(overlap){
  return ['centers',...targets].map((out,k)=>{
    const i=k-1;
    const args=k===0?[]:i===0?['centers','query']:[targets[i-1]];
    const bindings=[out,...args];
    const declarations=bindings.map((name,b)=>`@group(0) @binding(${b}) var<storage,${b?'read':'read_write'}> buf_${name}:array<vec4f>;`);
    const input=i===0?'pickTriangle(j,buf_centers[j],buf_query[0])':'buf_'+args[0]+'[j]';
    const group=groupSizes[i];
    const algorithm=`var best=vec4f(-1.,0.,0.,0.);
  ${i===0?'if(buf_query[0].w==0.){buf_leaves[idx]=best;return;}':''}
  for(var n=0u;n<${group}u;n++){
    let j=${overlap&&i===3?'31u-n':'idx*'+group+'u+n'};
    best=pickNearest(best,${input});
  }
  buf_${out}[idx]=best;`;
    const code=`${declarations.join('\n')}
${k===0?seed(overlap):nearest+(i===0?'\n'+triangle:'')}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u){
  let idx=gid.x;
  if(idx>=${sizes[out]}u){return;}
  ${k===0?'buf_centers[idx]=pickSeed(idx);':algorithm}
}`;
    return {out,bindings,code,groups:Math.ceil(sizes[out]/64)};
  });
}

export async function setup(name,overlap){
  const canvas=document.querySelector('canvas');
  if(name==='three'){
    const T=await import('/three/build/three.webgpu.js');
    const renderer=new T.WebGPURenderer({canvas,antialias:false,powerPreference:'high-performance'});
    await renderer.init();
    if(!renderer.backend.isWebGPUBackend)throw Error('Three requires WebGPU');
    const {attrs,init,jobs}=threeGraph(T,overlap);
    renderer.compute(init);
    const read=async k=>new Float32Array(await renderer.getArrayBufferAsync(attrs[k]));
    return {device:renderer.backend.device,read,query(point){
      attrs.query.array.set(screenRay(point));
      attrs.query.needsUpdate=true;
      renderer.compute(jobs);
      return read('winner');
    }};
  }
  if(name!=='babylon')throw Error(name);
  const {WebGPUEngine}=await import('/@babylonjs/core/Engines/webgpuEngine.js');
  await import('/@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader.js');
  const {ComputeShader}=await import('/@babylonjs/core/Compute/computeShader.js');
  const {StorageBuffer}=await import('/@babylonjs/core/Buffers/storageBuffer.js');
  const engine=new WebGPUEngine(canvas,{antialias:false,powerPreference:'high-performance',enableAllFeatures:false});
  await engine.initAsync();
  if(!engine.getCaps().supportComputeShaders)throw Error('Babylon requires compute');
  const cells={};
  for(const [k,n] of Object.entries(sizes))cells[k]=new StorageBuffer(engine,16*n,undefined,'pick-'+k);
  const jobs=babylonGraph(overlap).map(({out,bindings,code,groups})=>{
    const bindingsMapping=Object.fromEntries(bindings.map((key,binding)=>['buf_'+key,{group:0,binding}]));
    const shader=new ComputeShader('pick-'+out,engine,{computeSource:code},{bindingsMapping});
    for(const key of bindings)shader.setStorageBuffer('buf_'+key,cells[key]);
    return {shader,groups};
  });
  // Resolve shader readiness before running a single common first query.
  const input=new Float32Array(4);
  const deadline=performance.now()+30000;
  while(!jobs.map(j=>j.shader.isReady()).every(Boolean)){
    if(performance.now()>=deadline)throw Error('Babylon compute readiness timeout');
    await new Promise(ok=>setTimeout(ok,5));
  }
  const init=jobs.shift();
  if(!init.shader.dispatch(init.groups,1,1))throw Error('seed dispatch refused');
  const read=k=>cells[k].read(0,16*sizes[k],new Float32Array(4*sizes[k]),true);
  return {device:engine._device,read,query(point){
    input.set(screenRay(point));cells.query.update(input);
    for(const {shader,groups} of jobs){
      if(!shader.dispatch(groups,1,1))throw Error('dispatch refused');
      if(!shader.fastMode)shader.fastMode=true; // all bindings are stable
    }
    return read('winner');
  }};
}

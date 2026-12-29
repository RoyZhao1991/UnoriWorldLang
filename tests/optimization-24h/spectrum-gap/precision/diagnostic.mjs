// Observe selected raw interpolants and radiance before color attachment
// conversion. This runs in an isolated diagnostic clone, never in a timed
// page. The ordinary native pages, shader files and attachments stay intact.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {compile,defaultRead} from '../ref/src/compile.mjs';
import {validate} from '../ref/verify/index.mjs';
import {ROOT} from '../ref/tests/util.mjs';
import {build,hash,session,bind,capture,keys} from '../ref/tests/mesh-relief/build.mjs';
import {passes} from '../ref/tests/mesh-relief/verify.mjs';
import {masked} from '../ref/tests/relief-cold/coverage.mjs';
import {evidence} from './physical.mjs';
const entry=join(ROOT,'tests/mesh-relief/main.wl');
const compiled=compile(entry,{portable:true,verify:validate});
const sid=compiled.prog.fns.findIndex(s=>s.name==='surface_Ripple');
const surface='f_'+sid+'_surface_Ripple';
const wl=masked(true);
const [action='check',label='raw',order='world,three,babylon',size='1920',kind='separate']=process.argv.slice(2);
const width=Number(size);
assert.ok(['check','audit','record'].includes(action));assert.ok([1920,3840].includes(width));
assert.ok(['separate','same'].includes(kind));assert.match(label,/^[a-z0-9-]+$/);
const sourcePath=['redundant','concrete'].includes(label)?label+'.wgsl':join(ROOT,'tests/mesh-relief/lighting.wgsl');
const lighting=readFileSync(sourcePath,'utf8');
assert.ok(sid>=0&&wl.includes('fn '+surface+'('),JSON.stringify(compiled.prog.fns.map(x=>x.name).filter(t=>t?.includes('surface'))));
const old=evidence('relief-cold/samples-opaque-'+width);
const {x,y,at}=old.header;
const cap=128;
const load=(name,w=width)=>evidence('relief-cold/quality-'+name+'-'+w);
const baseline=load('opaque');
process.env.WL_PROFILE_CADENCE='64';
const store=group=>`
struct Log {
 n:atomic<u32>,
 payload:array<vec4f>
}
@group(${group}) @binding(0) var<storage,read_write> logData:Log;
fn keep(p:vec4f,point:vec3f,attr:vec4f,local:vec3f,eye:vec4f,param:vec4f,rgb:vec3f,other:vec3f){
 let loc=vec2i(p.xy)-vec2i(${x},${y});
 if(all(abs(loc)<=vec2i(1))){
  let i=atomicAdd(&logData.n,1u);
  if(i<${cap}u){
   let off=i*7u;
   logData.payload[off]=p;
   logData.payload[off+1]=vec4f(point,local.x);
   logData.payload[off+2]=attr;
   logData.payload[off+3]=eye;
   logData.payload[off+4]=param;
   logData.payload[off+5]=vec4f(rgb,local.y);
   logData.payload[off+6]=vec4f(other,local.z);
  }
 }
}
`;
function material(key,kind){
 if(key==='world'){
   const expression=label==='swapped'?'alternative':kind==='same'?'lighting(o.world,o.attr,o.local,U[0],F[4]).rgb':'s.glow_';
   return wl+'\n'+(kind==='same'?lighting:'')+`
@fragment fn emit(o:VOut)->Porous{
${label==='swapped'?' let alternative=lighting(o.world,o.attr,o.local,U[0],F[4]).rgb;\n':''} let dx=dpdx(o.world); let dy=dpdy(o.world);
 let radius=max(length(dx),length(dy));
 let ray=F[4].xyz-o.world; let d=length(ray);let v=ray/d;
 let s=${surface}(S_core_Fragment(o.world,o.local,normalize(o.normal),v,o.tint,o.uv,F[4].w,d,o.attr,radius,dx,dy));
 let z=clamp(1.0/max(o.pos.w,0.000016),0.0,62000.0);
 let base=shade(o,s,v,d,normal_variance(o.normal));
 keep(o.pos,o.world,o.attr,o.local,F[4],U[0],base.rgb,${expression});
 return Porous(vec4f(base.rgb,1.0),vec4f(floor(z),fract(z),0.,0.),coverage_mask(s.opacity_));
}`;
 }
 const b=key==='babylon',w=b?6:2;
 return `
 @group(${b?1:0}) @binding(${b?1:0}) var<uniform> u:array<vec4f,${w}>;
 ${lighting}
 struct Out{@location(0) color:vec4f,@location(1) range:vec4f,@builtin(sample_mask) mask:u32}
 @fragment fn emit(@location(0) p:vec3f,
      @location(${b?1:2}) local:vec3f,
      @location(${b?2:1}) n:vec4f,@builtin(position) at:vec4f)->Out{
   let radiance=lighting(p,n,local,u[0],u[${w-1}]);
   let z=clamp(1./max(.000016,at.w),0.,62000.);
   keep(at,p,n,local,u[${w-1}],u[0],radiance.rgb,radiance.rgb);
   return Out(radiance,vec4f(floor(z),fract(z),0.,0.),0xffffffffu);
 }`;
}
function install({code,stores,cap}){
 const d=GPUDevice.prototype,layouts=new WeakMap(),pipes=new WeakMap();
 const create=d.createPipelineLayout;
 let log,device;
 globalThis.instrument={layouts:[],draws:0};
 globalThis.contractCount=0;
 d.createPipelineLayout=function(desc){
   const out=create.call(this,desc);
   layouts.set(out,desc.bindGroupLayouts.slice());return out;
 };
 for(const key of ['createRenderPipeline','createRenderPipelineAsync']){
   const original=d[key];
   d[key]=function(spec){
     const list=spec.fragment?.targets;
     if(!(list?.length===2&&list[0].format==='rg11b10ufloat'&&list[1].format==='rg16float'&&
       spec.multisample?.count===4&&spec.depthStencil?.depthWriteEnabled))return original.call(this,spec);
     const groups=layouts.get(spec.layout);
     if(!groups||groups.length>=this.limits.maxBindGroups)throw Error('No spare fragment observation slot '+groups?.length);
     const group=groups.length;
     const layout=this.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.FRAGMENT,buffer:{type:'storage'}}]});
     const U=GPUBufferUsage;
     log??=this.createBuffer({size:(cap*28+4)*4,usage:U.COPY_SRC|U.COPY_DST|U.STORAGE});
     device=this;
     const binding=this.createBindGroup({layout,entries:[{binding:0,resource:{buffer:log}}]});
     const pipelineLayout=this.createPipelineLayout({bindGroupLayouts:[...groups,layout]});
     const module=this.createShaderModule({code:code+stores[group]});
     const fragment={...spec.fragment,entryPoint:'emit',module};
     const out=original.call(this,{...spec,layout:pipelineLayout,fragment});
     const remember=pipe=>{pipes.set(pipe,{group,binding});return pipe;};
     instrument.layouts.push(group);contractCount++;
     return out.then?out.then(remember):remember(out);
   };
 }
 for(const p of [GPURenderPassEncoder.prototype,GPURenderBundleEncoder.prototype]){
   const set=p.setPipeline;
   p.setPipeline=function(pipe){
     const outcome=set.call(this,pipe);
     if(pipes.has(pipe)){
       const {group,binding}=pipes.get(pipe);
       this.setBindGroup(group,binding);instrument.draws++;
     }
     return outcome;
   };
 }
 globalThis.clearRaw=()=>{
   if(!log)throw Error('No material journal');
   device.queue.writeBuffer(log,0,new Uint32Array(1));
   return true;
 };
 globalThis.readRaw=async()=>{
   const b=device.createBuffer({size:log.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
   const e=device.createCommandEncoder();e.copyBufferToBuffer(log,0,b,0,b.size);
   device.queue.submit([e.finish()]);await b.mapAsync(GPUMapMode.READ);
   try{
     const data=b.getMappedRange(),n=new Uint32Array(data)[0];
     if(n>cap)throw Error('bad records '+n);
     const bits=new Uint32Array(data,16);
     return Array.from({length:n},(_,i)=>Array.from(bits.slice(i*28,i*28+28)));
   }finally{b.unmap();b.destroy();}
 };
}
const {pages}=build(width,true);
pages.world=masked(false);
const read=path=>JSON.parse(readFileSync(path));
for(const key of order.split(',')){
 assert.ok(['world','three','babylon'].includes(key));
 const original=pages[key],code=material(key,kind);
 const source={code,cap,stores:Array.from({length:4},(_,i)=>store(i))};
 const addition='<script>('+install+')('+JSON.stringify(source)+');</script>';
 const page=original.replace('</head>',addition+'</head>');
 const header={label,key,kind,width,x,y,at,source:hash(original),page:hash(page),shader:hash(code),keys:keys.slice(0,at+1)};
 assert.notEqual(page,original);
 const out=[label,key,width].join('-')+'.json';
 if(action==='check'){ console.log(header);continue; }
 if(action==='record'){
   assert.ok(!existsSync(out)&&Date.now()>=Number(process.env.START_MS)&&Date.now()<Number(process.env.END_MS)-12000);
   const run={header,utc:new Date().toISOString(),frames:[]};
   await session(width,{[key]:page},async open=>open(key,async(p,start)=>{
     const ready=await bind(key,p,width,start);
     Object.assign(run,ready);
     await p.ev('work();true');
     for(const input of header.keys){
       await p.ev('clearRaw()');
       const frame=await capture(p,width,input);
       const work=await p.ev('work()');passes(width,key,work);
       const raw=await p.ev('readRaw()');
       run.frames.push({frame,raw,trace:hash(work)});
     }
     run.errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
     run.capture=await p.ev('instrument');run.end=new Date().toISOString();
   }),process.env.WL_PEER_MODULES);
   writeFileSync(out,JSON.stringify(run)+'\n',{flag:'wx'});
 }
 const r=read(out);assert.deepEqual(r.header,header);
 assert.deepEqual(r.errors,[]);
 for(const [i,v] of r.frames.entries()){
    const ref=baseline.engines[key].frames[i];
    assert.deepEqual(v.frame.state,ref.state);
    console.log(key,width,i,v.raw.length,v.frame.hdr===ref.hdr,v.frame.rgba===ref.rgba,r.capture);
 }
}

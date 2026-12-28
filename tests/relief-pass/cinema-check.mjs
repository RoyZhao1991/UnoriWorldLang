// Standalone correctness check. Run from an unpatched tree. Never time
// instrumented pages. --cpu only verifies compilation, guards and bundling.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {ROOT,overlay} from '../util.mjs';
import {openPages,digest} from '../scatter-beam.mjs';
import {press} from '../resident-rays.mjs';

const width=320,height=180,patch=join(ROOT,'tests/relief-pass/cinema.patch');
const entry=join(ROOT,'tests/relief-pass/main.wl');
const light={position:[0.15,0.2,1.7],color:[5,1.2,0.48],radius:3};
const program=String.raw`use s from "std/stock"
program "Opaque transitions" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}
state x:f32=0.0
state gain:f32=1.0
uniform paint:f32=1.0
on key "ArrowRight" down {x+=0.09}
on key "ArrowLeft" down {x-=0.09}
on key "KeyT" down {gain=1.25-gain}
material Wall {surface(f){return Surface{normal:f.normal,albedo:vec3(0.21,0.42,0.28),rough:0.8}}}
material Front {surface(f){
  let pulse=0.6+0.4*sin(12.0*f.world.x)
  return Surface{normal:f.normal,albedo:vec3(0.4,0.14,0.04),rough:0.53,glow:vec3(3.5,0.28,0.07)*paint*pulse}
}}
world {place s.Panel with Wall at Transform{pos:vec3(0.0,0.0,-0.04),scale:vec3(3.8,2.1,1.0)}}
sky(d){return vec3(0.02,0.04,0.09)*(1.0+0.5*d.y)}
on view(_alpha){
  paint=gain
  camera{eye:vec3(0.0,0.0,2.5),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.3,0.4,1.0),color:vec3(0.38,0.45,0.76),ambient:0.12}
  grade{bloom:0.08,vignette:0.0}
  draw s.Block with Front at transform(vec3(x,0.0,0.10),NO_ROTATION,vec3(1.12,0.9,0.2))
}`;
const table=program.replace('cinema {',`state used:i32=0
state lamps:[vec4;2]=[vec4(0.0);2]
on start {
  lamps[0]=vec4(0.15,0.2,1.7,3.0)
  lamps[1]=vec4(5.0,1.2,0.48,0.0)
}
on key "KeyL" down {used=1-used}
cinema {lights:"lamps",lightCount:"used",`);

async function build(){
  const dir=mkdtempSync(join(tmpdir(),'wl-opaque-')),pages={};
  try{
    for(const name of ['src','runtime','lib','verify','package.json']){
      cpSync(join(ROOT,name),join(dir,name),{recursive:true});
    }
    const patches=process.argv.includes('--combined')?
      ['shadows','bloom','cinema'].map(n=>join(ROOT,'tests/relief-pass',n+'.patch')):[patch];
    execFileSync('git',['apply',...patches],{cwd:dir,env:{...process.env,GIT_CEILING_DIRECTORIES:dir}});
    const fast=await import(pathToFileURL(join(dir,'src/web.mjs')));
    const {opaqueCinema}=await import(pathToFileURL(join(dir,'runtime/cinema.js')));
    for(const [name,source] of Object.entries({host:program,wl:table})){
      const c=compile(entry,{readFile:overlay({[entry]:source}),portable:true,verify:validate});
      assert.deepEqual(c.diags.json(),[]);
      assert.ok(c.proof.ok&&!c.meta.emptyDepth&&opaqueCinema(c.meta));
      assert.equal(!!c.meta.cinemaLights,name==='wl');
      for(const key of ['emptyDepth','cloud','reflection','transparent','rayShader','rayCells','rayImages','rayMedia']){
        assert.equal(opaqueCinema({...c.meta,[key]:true}),false,key);
      }
      for(const key of ['display','blend','medium','reflect']){
        assert.equal(opaqueCinema({...c.meta,materials:[{...c.meta.materials[0],[key]:true}]}),false,key);
      }
      assert.equal(opaqueCinema({...c.meta,cinema:{...c.meta.cinema,oit:true}}),false);
      for(const [label,make] of Object.entries({original:webPage,patch:fast.webPage})){
        const html=make(c),module=html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
        assert.ok(module);
        execFileSync(process.execPath,['--input-type=module','--check'],{input:module});
        assert.equal(module.includes('function opaqueCinema('),label==='patch');
        assert.ok(!module.includes('screen.deferred=')&&!module.includes('/*opaquehdr:'));
        const probe='<script>('+observe+')()</script>';
        pages[name+'-'+label]=html.replace('<head>','<head>'+probe);
      }
      console.log(JSON.stringify({name,wasm:digest(c.wasm),patches:patches.map(p=>digest(readFileSync(p)))}));
    }
    return pages;
  }finally{rmSync(dir,{recursive:true,force:true});}
}

// In both variants read the real textures consumed by the grade pass. Its
// binding 2 consumes RGB only. Single transport keeps view distance in A
// for the next temporal frame. Ordinary lens writes 1 there instead.
function observe(){
  const dev=GPUDevice.prototype,tex=GPUTexture.prototype;
  const create=dev.createTexture,view=tex.createView,group=dev.createBindGroup;
  const X=GPUTextureUsage,views=new WeakMap();
  let targets,msaa=false;
  dev.createTexture=function(d){
    if(d.format==='rg16float'&&d.sampleCount===4)msaa=true;
    if((d.sampleCount??1)===1&&['rgba16float','rg16float'].includes(d.format)&&
        d.usage&X.RENDER_ATTACHMENT&&!(d.usage&(X.TRANSIENT_ATTACHMENT??0))){
      d={...d,usage:d.usage|X.COPY_SRC};
    }
    return create.call(this,d);
  };
  tex.createView=function(...args){
    const v=view.apply(this,args);
    views.set(v,this);
    return v;
  };
  dev.createBindGroup=function(d){
    const b=group.call(this,d);
    const t=i=>views.get(d.entries.find(e=>e.binding===i)?.resource);
    const z=t(5),hdr=t(2),ao=t(3);
    if(z?.format==='rg16float'&&hdr?.format==='rgba16float'&&hdr.width===z.width&&
       ao?.width===(z.width>>1)&&ao.height===(z.height>>1))targets={z,hdr,ao};
    return b;
  };
  const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),
    n=>n.toString(16).padStart(2,'0')).join('');
  async function read(t){
    const d=wl.renderer.device,w=t.width,h=t.height,span=w*(t.format==='rgba16float'?8:4);
    const stride=Math.ceil(span/256)*256;
    const out=d.createBuffer({size:stride*h,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    try{
      const e=d.createCommandEncoder();
      e.copyTextureToBuffer({texture:t},{buffer:out,bytesPerRow:stride},[w,h]);
      d.queue.submit([e.finish()]);
      await out.mapAsync(GPUMapMode.READ);
      const src=new Uint8Array(out.getMappedRange()),bytes=new Uint8Array(span*h);
      for(let j=0;j<h;j++)bytes.set(src.subarray(j*stride,j*stride+span),j*span);
      return bytes;
    }finally{out.destroy();}
  }
  function rgb(bytes){
    const all=new Uint16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2);
    const colors=new Uint16Array(all.length*3/4);
    for(let j=0,k=0;j<all.length;j+=4){
      colors[k++]=all[j];colors[k++]=all[j+1];colors[k++]=all[j+2];
    }
    return colors;
  }
  globalThis.checkpoint=async name=>{
    const s=await wl.world.snapshot();
    if(name)globalThis[name]=s;
    const {patch,list,temporal:t}=s.cinema;
    const info={patch,list,state:wl.hash(),ticks:s.ticks};
    if(!t)return info;
    if(t.next!==(t.age&1)||t.image.byteLength!==8*t.w*t.h||t.poses.byteLength!==64+t.slots*64)
      throw Error('invalid temporal payload');
    const values=new Float16Array(t.image.buffer,t.image.byteOffset,t.image.byteLength/2);
    let near=Infinity,far=0;
    for(let i=3;i<values.length;i+=4){
      near=Math.min(near,values[i]);far=Math.max(far,values[i]);
    }
    if(!(near>0&&near<4&&far>61000&&Number.isFinite(far)))throw Error('missing geometry or sky depth');
    return {...info,age:t.age,next:t.next,time:t.time,jitter:t.jitter,w:t.w,h:t.h,slots:t.slots,
      near,far,poses:await hash(t.poses),history:await hash(t.image),rgb:await hash(rgb(t.image))};
  };
  globalThis.frameProbe=async()=>{
    const rgba=await wl.pixels(),w=targets.hdr.width,h=targets.hdr.height;
    if(!msaa||rgba.length!==w*h*4||wl.lost||wl.trap||wl.renderScale!==1||wl.world.metrics().adapter.fallback)
      throw Error('invalid adapter, size or coverage');
    const [image,z,ao]=await Promise.all([read(targets.hdr),read(targets.z),read(targets.ao)]);
    const channels=rgb(image),values=new Float16Array(channels.buffer);
    let peak=0;
    for(const v of values)peak=Math.max(peak,v);
    if(!(peak>0&&Number.isFinite(peak)))throw Error('invalid radiance');
    const c=wl.world.cinema.stats;
    const data={w,h,peak,display:await hash(rgba),rgb:await hash(channels),z:await hash(z),ao:await hash(ao),
      state:wl.hash(),ticks:wl.world.metrics().ticks,age:c.history+c.restoredHistory,
      lights:c.extraLights,drops:c.historyDrops};
    return {data,passes:c.passes,bytes:c.targetBytes};
  };
}

async function run(p,kind,fast){
  const active=[],typed=kind==='wl';
  const save=name=>p.ev('checkpoint('+JSON.stringify(name)+')');
  const set=options=>p.ev('wl.world.cinema.set('+JSON.stringify(options)+');true');
  const restore=name=>p.ev('wl.world.restore(structuredClone('+name+'));true');
  async function size(w){
    await p.ev("(()=>{const c=document.getElementById('gpu');c.width="+w+";c.height="+w*9/16+";return true})()");
  }
  async function draw(label,compact,lights=0,key=''){
    if(key)await press(p,key);
    const {data,passes,bytes}=await p.ev('frameProbe()');
    const small=compact&&fast;
    assert.deepEqual([passes,bytes,data.lights,data.drops],[small?1:5,data.w*data.h*(small?8:140),lights,0],label);
    active.push({label,...data});
    return data;
  }
  async function toggle(on){
    if(typed)await press(p,'KeyL');
    else await p.ev('wl.world.cinema.lights('+JSON.stringify(on?[light]:[])+');true');
  }
  await p.ev('wl.world.cinema.reset();true');
  const first=await draw('plain',true);
  assert.ok(first.peak>1);
  const moved=await draw('move',true,0,'ArrowRight');
  assert.notEqual(first.display,moved.display);
  assert.notEqual(first.z,moved.z);
  const last=typed?moved:await draw('return',true,0,'ArrowLeft');
  assert.ok(!(await save('plainSnapshot')).history);
  await set({taa:0.65,shutter:0.18});
  const initial=await save('temporalSnapshot');
  assert.deepEqual([initial.age,initial.jitter,initial.rgb],[typed?2:3,[0,0],last.rgb]);
  assert.ok(initial.slots>0);
  async function sequence(){
    const trace=[];
    for(const key of ['KeyT','ArrowRight','KeyT']){
      trace.push([await draw('temporal '+key,false,0,key),await save(null)]);
    }
    assert.notEqual(trace[0][1].history,initial.history);
    return trace;
  }
  const history=await sequence();
  await restore('temporalSnapshot');
  assert.deepEqual(await save(null),initial);
  assert.deepEqual(await sequence(),history);
  // Return to neutral controls. Expansion remains valid until resize.
  await restore('plainSnapshot');
  const back=await draw('neutral',false);
  assert.equal(back.rgb,last.rgb);
  await size(256);
  const off=await draw('small',true);
  assert.equal(off.w,256);
  await toggle(true);
  const on=await draw('lit',false,1);
  assert.notEqual(off.rgb,on.rgb);
  assert.notEqual(off.display,on.display);
  assert.equal(off.z,on.z);
  const lit=await save('litSnapshot');
  assert.equal(lit.list.length,1);
  await toggle(false);
  const dark=await draw('lights off',false);
  assert.equal(dark.rgb,off.rgb);
  await size(width);
  await draw('large',true);
  await restore('temporalSnapshot');
  assert.deepEqual(await save(null),initial);
  assert.deepEqual(await draw('hot load',false,0,'KeyT'),history[0][0]);
  await restore('plainSnapshot');
  await size(256);
  await draw('before lamp load',true);
  await restore('litSnapshot');
  const loaded=await draw('lamp load',false,1);
  assert.deepEqual([loaded.rgb,loaded.display,loaded.state],[on.rgb,on.display,on.state]);
  return {active,initial,history,lit};
}
const pages=await build();
if(!process.argv.includes('--cpu')){
  await openPages(width,pages,async open=>{
    for(const kind of ['host','wl']){
      const a=await open(kind+'-original',p=>run(p,kind,false));
      const b=await open(kind+'-patch',p=>run(p,kind,true));
      assert.deepEqual(b,a);
      console.log(JSON.stringify({kind,frames:b.active.length,passCount:[5,1],bytesPerPixel:[140,8],
        age:b.initial.age,depth:[b.initial.near,b.initial.far],trace:digest(JSON.stringify(b))}));
    }
  });
}

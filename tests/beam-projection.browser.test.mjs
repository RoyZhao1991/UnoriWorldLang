import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {mem,src,rng} from './util.mjs';
import {priorBeam} from './mirror-archive.mjs';
import {openPages,digest} from './scatter-beam.mjs';

// The mirror faces a black stop behind the camera. The shutter stays outside
// all viewing rays. Changes in image energy must come from the light paths.
const source='\n'+readFileSync(new URL('../acceptance/07/mirror-shutter.wl',import.meta.url),'utf8').trim();

const seed=0x718635,rand=rng(seed);
const defaults={shift:[0,0,0],lampPos:[-2.8,.64,5.1],lampDir:[1,-.2,-.05],
  reach:6.8,aperture:.18,span:1.6,paneY:.52,side:-1,cut:1,indexOfGlass:1};
const needle={aperture:.008,lampDir:[1,-.2,0],lampPos:[-2.8,.64,5]};
const cases=[
  ['clear',{cut:0}],['opaque',{}],['translucent',{cut:2}],
  ['negative',{side:1,lampPos:[2.8,.64,5.1],lampDir:[-1,-.2,-.05]}],
  ['thin',{span:.025,lampPos:[-2.8,.64,5]}],['clipped',{reach:2.1}],
  ['glass',{indexOfGlass:1.24,cut:2}],
  ['outside',{lampPos:[-2.8,.64,6.9],lampDir:[1,-.2,-.68],indexOfGlass:1.1}],
  ['translated',{shift:[-128,64,4]}],
  ['axial',{lampPos:[-2.8,.52,5],lampDir:[1,0,0]}],
  ['collinear',{lampPos:[-.004295,.004295,5],lampDir:[0,0,-1]}],
  ['needle clear',{...needle,cut:0}],
  ...[-.00001,0,.00001].map(offset=>['edge '+offset,{...needle,paneY:.58+offset}]),
  ...Array.from({length:12},(_,i)=>{
    const side=i%2?1:-1,y=rand()*1.6-.8,z=rand()-.5;
    return ['moving '+i,{side,cut:i%3===0?2:1,lampPos:[side*2.8,y,5+z],
      paneY:y*.79+.24*(rand()-.5),lampDir:[-side,-y/2.8,-z/2.8],
      aperture:.04+.23*rand(),span:1+1.4*rand(),reach:3+4*rand()}];
  }),
  ['restore',{}]
].map(([label,patch])=>[label,{...defaults,...patch}]);

async function capture(cases){
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    x=>x.toString(16).padStart(2,'0')).join('');
  const rows={};
  for(const [label,input] of cases){
    wl.io.write(input);
    wl.step(1);
    const rgba=await wl.pixels(0),c=wl.world.cinema,frames=c.stats.frames;
    if(c.save().patch.taa!==0)throw Error('jitter');
    // Snapshot the existing linear attachment, without drawing a TAA frame.
    let copy;
    c.set({taa:.5});
    try{copy=c.snapshot();}finally{c.set({taa:0});}
    const {w,h,image}=(await copy).temporal;
    if(wl.renderScale!==1||w!==320||h!==180||rgba.length!==w*h*4||image.length!==w*h*8||
      c.stats.frames!==frames||wl.trap||wl.lost||wl.renderer.errors.length)throw Error('bad readback '+label);
    const hdr=new Float16Array(image.buffer,image.byteOffset,image.byteLength/2);
    let energy=0;
    for(let i=0;i<hdr.length;i+=4)energy+=hdr[i]+hdr[i+1]+hdr[i+2];
    if(!Number.isFinite(energy))throw Error('nonfinite radiance '+label);
    rows[label]={energy,hdr:await hash(image),rgba:await hash(rgba)};
  }
  return rows;
}

test('projected scattering bounds preserve full linear and display frames through moving shutters',async t=>{
  const pages={};
  let probe;
  for(const steps of [1,32]){
    const code=source.replace('rayScatterSteps:32','rayScatterSteps:'+steps);
    const c=compile(mem,{...src(code),portable:true,verify:validate});
    assert.ok(c.proof.ok);
    const previous=priorBeam(c);
    assert.match(c.meta.rayShader,/let u=a-lamp;/);
    assert.doesNotMatch(previous.meta.rayShader,/let u=a-lamp;/);
    if(steps===32)probe=probeShader(previous.meta.rayShader,c.meta.rayShader);
    pages['before'+steps]=webPage(previous);
    pages['after'+steps]=webPage(c);
    t.diagnostic(JSON.stringify({steps,seed,source:digest(code),before:digest(previous.wasm),after:digest(c.wasm)}));
  }
  await openPages(320,pages,async open=>{
    const stats=await open('after32',p=>p.ev('('+checkHits+')('+JSON.stringify(probe)+')',30000));
    t.diagnostic(JSON.stringify(stats));
    assert.equal(stats.lost,0,JSON.stringify(stats));
    assert.ok(stats.hits>2400&&stats.grazes>100&&stats.pruned>200);
    for(const mode of [0,1,2,3,6])assert.equal(stats.byMode[mode],512);
    const run=key=>open(key,p=>p.ev('('+capture+')('+JSON.stringify(cases)+')',60000));
    for(const steps of [1,32]){
      const expected=await run('before'+steps),actual=await run('after'+steps);
      for(const [label,input] of cases)assert.deepEqual(actual[label],expected[label],JSON.stringify({steps,label,input}));
      const {opaque,clear,translucent,restore}=actual;
      assert.deepEqual(opaque,restore);
      assert.ok(opaque.energy<translucent.energy&&translucent.energy<clear.energy,JSON.stringify(actual));
      assert.notEqual(opaque.rgba,clear.rgba);
      assert.ok(actual['needle clear'].energy>0);
      const distinct=new Set(Object.values(actual).map(r=>r.hdr)).size;
      t.diagnostic(JSON.stringify({steps,frames:cases.length,distinct,before:digest(JSON.stringify(expected)),after:digest(JSON.stringify(actual)),
        clear:clear.energy,filtered:translucent.energy,opaque:opaque.energy}));
      assert.ok(distinct>=20);
    }
  });
});

// Compare the candidate masks before any tone mapping or integration.
// Each lane has a private one-leaf tree. An unrestricted rayBeamOpaque
// call decides whether that triangle actually blocks a quadrature ray.
function probeShader(before,after){
  const candidates=s=>s.slice(s.indexOf('fn rayCandidates('),s.indexOf('fn rayBeamOpaque('));
  const edges=readFileSync(new URL('../runtime/cinema.js',import.meta.url),'utf8')
    .match(/fn rayAxes\([\s\S]*?fn rayEdge\([^}]+\}/)[0];
  return `
struct Node {a:vec4f,b:vec4f,c:vec4f,color:vec4f}
var<private> rayScene:array<Node,2>;
fn rayLayerMode(id:u32)->u32{return id;}
${edges}
${candidates(before).replace('rayCandidates','previousCandidates')}
${candidates(after)}
${after.slice(after.indexOf('fn rayBeamOpaque('),after.indexOf('fn rayBeam('))}
@group(0) @binding(0) var<storage,read_write> results:array<vec4u>;
@compute @workgroup_size(64) fn compare(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  let z=f32(i%97u)/96.;
  let t=f32(i%67u)/66.;
  let mode=i%8u;
  let count=select(32.,1.,mode==1u);
  let span=.02+8.*z;
  let dt=span/count;
  let interval=vec2f(t,t+span);
  let step=min(count-1.,f32((i/8u)%32u));
  let origin=select(vec3f(-.5,z,-t),vec3f(1536.,-256.,32.),i%5u==0u);
  let d=select(normalize(vec3f(z*2.-1.,t-.6,-1.)),vec3f(0.,0.,1.),mode<4u);
  let x=origin+d*(interval.x+(step+.5)*dt);
  var lamp=origin+vec3f(4.-7.*t,1.+z,-2.);
  if(mode==0u){lamp=origin-d;}
  if(mode==2u){lamp=origin-d+vec3f(1e-6,-1e-6,0.);}
  if(mode==3u){lamp=x+vec3f(-2.,0.,0.);}
  let delta=lamp-x;
  let l=normalize(delta);
  let base=select(vec3f(0.,1.,0.),vec3f(1.,0.,0.),abs(l.y)>.8);
  let u=normalize(cross(l,base))*(.01+.15*t);
  let v=cross(l,u);
  var p=mix(x,lamp,.02+.96*z);
  // Exact vertex, nearly grazing edge, then deliberate AABB false positives.
  var a=p-u-v;
  if(mode==4u){a=p;}
  if(mode==5u){a=p-u-v*.000001;}
  if(mode==7u){
    p=mix(x,lamp,.5)+normalize(cross(d,l))*.29;
    a=p-u-v;
  }
  rayScene[0].a.x=2.;
  rayScene[1]=Node(vec4f(a,0.),vec4f(p+u,0.),vec4f(p+v,0.),vec4f(1.));
  let hit=rayBeamOpaque(x,l,length(delta),vec2u(1u,1u));
  let old=previousCandidates(origin,d,interval,dt,lamp);
  let now=rayCandidates(origin,d,interval,dt,lamp);
  results[i]=vec4u(hit,old.y,now.y,mode);
}`;
}

async function checkHits(code){
  const dev=wl.renderer.device,G=GPUBufferUsage,size=4096*16;
  const pipeline=await dev.createComputePipelineAsync({layout:'auto',
    compute:{module:dev.createShaderModule({code}),entryPoint:'compare'}});
  const out=dev.createBuffer({size,usage:G.STORAGE|G.COPY_SRC});
  const read=dev.createBuffer({size,usage:G.MAP_READ|G.COPY_DST});
  try{
    const group=dev.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:out}}]});
    const enc=dev.createCommandEncoder(),pass=enc.beginComputePass();
    pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(64);pass.end();
    enc.copyBufferToBuffer(out,0,read,0,size);
    dev.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data=new Uint32Array(read.getMappedRange());
    const stats={rays:data.length/4,hits:0,grazes:0,pruned:0,lost:0,byMode:Array(8).fill(0)};
    for(let k=0;k<data.length;k+=4){
      const [hit,old,now,mode]=data.subarray(k,k+4);
      if(old&&!now)stats.pruned++;
      if(!hit)continue;
      stats.hits++;
      stats.byMode[mode]++;
      if(hit===2)stats.grazes++;
      if(!old||!now){stats.lost++;stats.first??=k/4;}
    }
    read.unmap();
    return stats;
  }finally{out.destroy();read.destroy();}
}

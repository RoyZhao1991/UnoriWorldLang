import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-particle.wl',import.meta.url);
const scene=readFileSync(file,'utf8');
const defaults={phaseBias:.35,copper:.68,ice:.56,beam:1,daylight:1,fill:.25,ripple:true,radius:5};
const roi=[136,72,184,108];
const digest=b=>createHash('sha256').update(b).digest('hex');
const key=async(p,code)=>{await p.key(code,true);await p.key(code,false);};
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const unit=a=>a.map(x=>x/Math.hypot(...a));
const clamp=(x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x));
const over=(base,top,alpha)=>base.map((v,i)=>v+alpha*(top[i]-v));
const sun=[.9,1.2,1.6],lamp=[18,12,7],ambient=[.125,.25,.5],glow=[.018,.012,.022];
const axis=unit([1.4,0,1]);
function gain(g,mu){
  g=clamp(g,-.95,.95);
  const k=clamp(1.55*g-.55*g**3,-.999,.999);
  return (1-k*k)/Math.max(.001,1-k*mu)**2;
}
function spotWeight(light){
  const outer=Math.cos(14*Math.PI/180);
  const t=clamp(4*(dot(axis,light)-outer)/(1-outer));
  return t*t*(3-2*t);
}
function hitsBlock(origin,d){
  // Intersect the three slabs of the closed blocker. The local lamp
  // and sun both lie beyond it. The test crop keeps eye rays clear.
  let lo=0,hi=Infinity;
  for(const [i,c] of [.7,0,4.5].entries()){
    const offset=c-origin[i];
    if(!d[i]){if(Math.abs(offset)>.175)return false;continue;}
    const t=offset/d[i],extent=.175/Math.abs(d[i]);
    lo=Math.max(lo,t-extent);hi=Math.min(hi,t+extent);
  }
  return lo<hi;
}
function opacity([x,y,z],v){
  const wave=3.6*y+1.4*Math.cos(1.8*x+z)+.55*Math.sin(5.3*x+.8*y);
  const a=.5+.5*Math.cos(wave),thread=.78+.22*Math.sin(3.8*wave+1.3*Math.sin(5.6*x-6.2*y));
  return (z===4?v.copper:v.ice)*(v.ripple ? .04+.96*a*a*thread : 1);
}

// Unfold the camera across Z=0. Integrate the two finite sheets from
// back to front. Visibility to a lamp uses its own crossings, generally
// at different density coordinates than the corresponding eye ray.
function expected(x,y,v){
  const dx=(x-159.5)*(v.direct?-1:1)/180,dy=(89.5-y)/180;
  const path=unit([dx,dy,1]);
  const solar=v.reverse?axis.map(a=>-a):axis;
  let result=[.012,.025,.06];
  for(const z of v.rear?[5,4]:[4]){
    const p=[dx*(z+1.996),dy*(z+1.996),z];
    const albedo=z===4?[.95,.48,.26]:[.23,.68,.95];
    function trans(d){
      if(v.direct)return 1;
      if(v.blocked&&hitsBlock(p,d))return 0;
      const step=(9-2*z)/d[2];
      if(!v.rear||step<=0)return 1;
      return 1-opacity([p[0]+d[0]*step,p[1]+d[1]*step,9-z],v);
    }
    const toLight=[2.1-p[0],-p[1],5.5-z],dir=unit(toLight),r2=dot(toLight,toLight);
    const distanceWeight=Math.max(0,1-(r2/v.radius**2)**2)**2/(r2+.35);
    const local=v.beam*gain(v.phaseBias,dot(path,dir))*distanceWeight*trans(dir)*(v.spot?spotWeight(dir):1)/8;
    const day=v.daylight*gain(v.phaseBias,dot(path,solar))*trans(solar)/4;
    const fill=v.environment?v.fill:0;
    const light=albedo.map((c,i)=>glow[i]+c*(ambient[i]*fill+sun[i]*day+lamp[i]*local));
    result=over(result,light,opacity(p,v));
  }
  return result;
}

async function capture(p,patch,rect=roi){
  const input={...defaults,...patch};
  await p.ev('wl.io.write('+JSON.stringify(input)+');wl.step(1)');
  const image=await linearFrame(p,rect);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return image;
}
async function check(t,p,patch={},mode={}){
  const v={rear:true,spot:true,direct:false,blocked:false,environment:true,...defaults,...patch,...mode};
  const image=await capture(p,patch,v.blocked?[148,78,172,102]:roi);
  const [x0,y0,x1,y1]=image.rect;
  const hash=digest(image.rgba);
  checkLinear(t,image,(x,y)=>expected(x,y,v),{patch,mode,hash},(x1-x0)*(y1-y0)*3);
  return hash;
}

test('07.03 suspended particles scatter sun, point and spot lights on both sides of a WL mesh',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const initial=await check(t,p);
    await key(p,'KeyL');
    const single={rear:false};
    const solar={ripple:false,beam:0,fill:0};
    for(const phaseBias of [-.95,-.35,0,.35,.95])await check(t,p,{...solar,phaseBias},single);
    await key(p,'Space');await check(t,p,solar,{...single,reverse:true});await key(p,'Space');
    const local={daylight:0,fill:0};
    const focus=await check(t,p,local,single);
    await key(p,'KeyP');
    assert.notEqual(await check(t,p,local,{...single,spot:false}),focus);
    await check(t,p,{...local,radius:1.3},{...single,spot:false});
    await key(p,'KeyB');
    await check(t,p,local,{...single,spot:false,blocked:true});
    await key(p,'KeyP');
    await check(t,p,local,{...single,blocked:true});
    await check(t,p,solar,{...single,blocked:true});
    await key(p,'KeyB');await key(p,'KeyL');
    await check(t,p,{ripple:false,copper:.43,ice:.68});
    await key(p,'Space');await check(t,p,{beam:0,phaseBias:-.26},{reverse:true});await key(p,'Space');
    assert.equal(await check(t,p),initial);
  });
});

test('07.03 particle phase, light falloff and environment agree with an unfolded primary camera',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await key(p,'KeyL');
    for(const patch of [{daylight:0},{daylight:0,beam:0,fill:1},{daylight:0,phaseBias:-.41,beam:.65}]){
      await check(t,p,patch,{rear:false});
      await key(p,'KeyD');
      await check(t,p,patch,{rear:false,direct:true});
      await key(p,'KeyD');
    }
  });
  await run({source:scene.replace('rayEnvironment:true','rayEnvironment:false')},async p=>{
    await check(t,p,{daylight:0,beam:0,fill:1},{environment:false});
  });
});

test('07.03 spherical mean cancels odd sky lobes and the up-facing light volume reaches particles',async t=>{
  const run=await harness(t);
  const source=scene.replace('sky(_d,lighting)','sky(d,lighting)')
    .replace('{vec3(0.125,0.25,0.5)}','{vec3(0.125,0.25,0.5)+d.z*vec3(0.08,0.17,0.33)*g}');
  const dark={beam:0,daylight:0,ripple:false,copper:.85,fill:0};
  await run({source},async p=>{
    await key(p,'KeyL');
    // An odd function of Z has zero spherical mean. A cosine lookup in
    // the triangle normal's hemisphere would produce a different colour.
    // The mean is a finite quadrature over a filtered octahedral map.
    // Keep its two signed errors, then test cancellation across the pair.
    for(const direct of [false,true]){
      const settings={...dark,fill:1};
      const a=await capture(p,{...settings,phaseBias:.95});
      const b=await capture(p,{...settings,phaseBias:-.95});
      const target=expected(160,90,{...defaults,...settings,rear:false,spot:true,direct,environment:true});
      let max=0,residual=0;
      for(const [i,c] of a.hdr.entries()){
        const ref=target[i%3],other=b.hdr[i];
        max=Math.max(max,Math.abs(c-ref),Math.abs(other-ref));
        residual=Math.max(residual,Math.abs(.5*(c+other)-ref));
      }
      t.diagnostic(JSON.stringify({sky:true,direct,target,plus:a.hdr.slice(0,3),minus:b.hdr.slice(0,3),max,residual,n:a.hdr.length*2}));
      assert.ok(max<.0015&&residual<.0004);
      await key(p,'KeyD');
    }
  });
  const grid='use field from "std/light"\n'+scene.replace('world {',`world {
  field.volume(vec3(-1.5,-1.5,3.0),vec3(1.5,1.5,6.0),0.125)
  field.source(vec3(0.25,0.4,4.0),vec3(0.06,0.06,0.06),vec3(1.35,0.48,0.14))`);
  await run({source:grid},async p=>{
    await key(p,'KeyL');
    const mirror=await capture(p,dark);
    await key(p,'KeyD');
    const direct=await capture(p,dark);
    // Reversing the camera's Z direction also reverses raster X. An
    // asymmetric volume makes incorrect handedness or lookup bias visible.
    let max=0,sum=0,codes=0,n=0,peak=0;
    for(let y=roi[1];y<roi[3];y++)for(let x=roi[0];x<roi[2];x++)for(let i=0;i<3;i++){
      const ui=(y-roi[1])*(roi[2]-roi[0]);
      const a=mirror.hdr[(ui+x-roi[0])*3+i];
      const b=direct.hdr[(ui+roi[2]-1-x)*3+i];
      const err=Math.abs(a-b);
      max=Math.max(max,err);sum+=err;n++;
      peak=Math.max(peak,a);
      codes=Math.max(codes,Math.abs(mirror.rgba[(y*320+x)*4+i]-direct.rgba[(y*320+319-x)*4+i]));
    }
    const mean=sum/n;
    t.diagnostic(JSON.stringify({field:true,n,max,mean,codes,peak}));
    assert.ok(n===5184&&max<.002&&mean<.0005&&codes<=2&&peak>.12);
  });
  await run({source:grid.replace('rayEnvironment:true','rayEnvironment:false')},async p=>{
    await key(p,'KeyL');
    await check(t,p,dark,{rear:false,environment:false});
  });
});

test('07.03 a published particle scene responds to keyboard controls and restores its initial image',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev('!wl.prog'));
    async function sample(mode){
      const v={...defaults,rear:true,spot:true,environment:true,...mode};
      const frame=await linearFrame(p,roi,png(await p.shot()).rgba);
      const hash=digest(frame.rgba);
      checkLinear(t,frame,(x,y)=>expected(x,y,v),{release:true,mode,hash},5184);
      return hash;
    }
    async function tap(code){
      await key(p,code);
      await new Promise(resolve=>setTimeout(resolve,120));
    }
    const initial=await sample({});
    await tap('Space');assert.notEqual(await sample({reverse:true}),initial);
    await tap('KeyL');await sample({reverse:true,rear:false});
    await tap('KeyL');await tap('Space');
    assert.equal(await sample({}),initial);
  },true);
});

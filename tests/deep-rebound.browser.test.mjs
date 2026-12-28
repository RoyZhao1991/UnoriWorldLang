// The second reflector is optically deep. A local contribution and an
// already integrated sky lobe must survive any unused path budget.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const full=[0,0,320,180],channels=320*180*3;
const hash=a=>createHash('sha256').update(a).digest('hex');
const sky=[.5,.25,.125],key=[.75,.5,.375],width=.48,index=2.5,bubbles=.125;
const scene=(bounces,samples)=>`use s from "std/stock"
program "Deep rebound" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayEnvironment:true,
  reflectionLayers:2,reflectionBounces:${bounces},rayTriangles:6,curve:"linear"${samples?',rayRoughSamples:'+samples:''}}
input strength:f32=1.0
input card:i32=0
input faint:bool=false
uniform onlyGlint:bool=false
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0,ao:0.0}}
}
material Water medium deep {
  surface(f){
    let body=if onlyGlint {0.0} else {1.0}
    return Medium{normal:f.normal,rough:0.48,ior:2.5,pixel_variance:0.0,
      absorption:body*vec3(0.7,0.8,0.6),scattering:body*vec3(0.3,0.2,0.4),foam:body*0.125}
  }
}
material Chart {
  surface(f){
    let u=f.world.z-5.004
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,
      glow:vec3(0.4+0.2*u,0.45+0.4*f.world.y,0.7-0.1*u)}
  }
}
sky(_d){return vec3(0.5,0.25,0.125)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(0.38,0.22,1.0)) radiance vec3(0.5,0.25,0.125)
  place s.Panel with Water at transform(vec3(0.0,0.0,5.004),yaw(135deg),vec3(4.0,3.0,1.0))
}
on view(_a){
  onlyGlint=faint
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.0999167914}
  grade{bloom:0.0,vignette:0.0}
  let power=if faint {0.0078125} else {1.0}
  sun{dir:vec3(0.0,1.0,-1.0),color:power*vec3(0.75,0.5,0.375),ambient:strength}
  let target=transform(vec3(3.0,0.0,5.004),yaw(-90deg),vec3(4.0,3.0,1.0))
  if card==1 {draw s.Panel with Chart at target}
  if card==2 {draw s.Panel with Chart at target radiance vec3(0.0)}
}`;

// Integrate a white GGX hemisphere using spherical caps and the G2/G1
// ratio. Only the four contributing grid points are required per query.
// This reconstruction never reads compiler tables or shader output.
const samples=new Map();
function response(i,j){
  const id=32*j+i;
  if(samples.has(id))return samples.get(id);
  const nv=(i/31)**2,sinV=Math.sqrt(1-nv*nv);
  const alpha=(.06+.94*j/31)**2;
  const theta=Math.atan2(alpha*sinV,nv);
  const lambda=c=>(Math.hypot(1,alpha*Math.sqrt(1/c**2-1))-1)/2;
  let energy=0,bias=0;
  for(let k=0;k<1024;k++){
    const z=1-(1+Math.cos(theta))*(k+.5)/1024;
    const phi=k*Math.PI*(3-Math.sqrt(5)),r=Math.sqrt(1-z*z);
    const x=alpha*(Math.sin(theta)+r*Math.cos(phi)),y=alpha*r*Math.sin(phi);
    const h=z+Math.cos(theta),len=Math.hypot(x,y,h);
    const vh=(sinV*x+nv*h)/len,nl=2*vh*h/len-nv;
    if(nl<=0)continue;
    const visible=(1+lambda(nv))/(1+lambda(nv)+lambda(nl));
    energy+=visible;
    bias+=visible*(1-vh)**5;
  }
  const pack=x=>Math.round(255*x)/255;
  const pair=[pack(energy/1024),pack(Math.sqrt(bias/1024))];
  samples.set(id,pair);
  return pair;
}
function integrated(nv){
  const x=31*Math.sqrt(nv),y=31*(width-.06)/.94;
  const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
  const interpolate=c=>(1-b)*((1-a)*response(i,j)[c]+a*response(i+1,j)[c])+
    b*((1-a)*response(i,j+1)[c]+a*response(i+1,j+1)[c]);
  const f0=((index-1)/(index+1))**2;
  return f0*interpolate(0)+(1-f0)*interpolate(1)**2;
}

// Virtual eye (0,0,-1.996), entry plane z=5.004+x and normal (1,0,-1).
// The reflected direction is proportional to (1,v,u). At x=3 the ray
// lands on the chart at (3,10v,5.004+10u). The sun aims across the chart.
function reference(x,y,{card=0,faint=false}){
  const u=(x-159.5)/1800,v=(89.5-y)/1800,len=Math.hypot(1,u,v);
  const nv=(1-u)/(Math.SQRT2*len),nl=.5;
  const vh=Math.sqrt(.5*(1+(1-v)/(Math.SQRT2*len))),nh=(nv+nl)/(2*vh);
  const ct=Math.sqrt(1-(1-vh**2)/index**2);
  const rs=(vh-index*ct)/(vh+index*ct),rp=(ct-index*vh)/(ct+index*vh);
  const power=.5*(rs**2+rp**2);
  const smith=c=>Math.sqrt(c*c+width**4*(1-c*c));
  const piD=width**4/(1+(width**4-1)*nh*nh)**2;
  const shine=power*piD*nl/(2*(nl*smith(nv)+nv*smith(nl)));
  if(faint)return key.map(c=>c*shine/128);
  const reflected=card===1?[.4+2*u,.45+4*v,.7-u]:card===2?[0,0,0]:sky;
  const mu=Math.sqrt(1-(1-nv*nv)/index**2),F=integrated(nv);
  return [.3,.2,.4].map((albedo,i)=>{
    const volume=albedo*(sky[i]/(1+1.5*mu)+.25*nl*key[i]/(1+mu/nl));
    const foam=sky[i]+key[i]*(nl+.36*bubbles*(.25-nl));
    return (1-bubbles)*(volume*(1-F)+key[i]*shine+F*reflected[i])+.81*bubbles*foam;
  });
}

async function capture(p,settings){
  await p.ev('wl.io.write('+JSON.stringify(settings)+');wl.step(1)');
  const result=await linearFrame(p,full);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return result;
}
function verify(t,frame,settings){
  const hdr=hash(new Float32Array(frame.hdr));
  checkLinear(t,frame,(x,y)=>reference(x,y,settings),{...settings,hdr,hash:hash(frame.rgba)},channels);
}

test('07.03 a second mirror segment replaces only the deep sky contribution',async t=>{
  const run=await harness(t);
  await run({source:scene(2,0)},async p=>{
    for(const card of [0,1,2]){
      const settings={kind:'chart',card};
      verify(t,await capture(p,{card}),settings);
    }
  });
});

test('07.03 a sampled deep reflection with no receiver retains the integrated environment',async t=>{
  const run=await harness(t);
  const frames=[];
  for(const bounces of [1,2])await run({source:scene(bounces,2)},async p=>{
    const frame=await capture(p,{card:0});
    frames.push(frame);
    verify(t,frame,{kind:'miss',bounces,samples:2});
  });
  assert.equal(hash(new Float32Array(frames[0].hdr)),hash(new Float32Array(frames[1].hdr)));
  assert.deepEqual(frames[0].rgba,frames[1].rgba);
});

test('07.03 a black receiver protects a faint local glint from a bright hidden probe',async t=>{
  const run=await harness(t);
  await run({source:scene(2,0)},async p=>{
    const frames=[];
    for(const strength of [0,65536]){
      const settings={card:2,faint:true,strength};
      const frame=await capture(p,settings);
      frames.push(frame);
      verify(t,frame,{kind:'bright',...settings});
    }
    let lost=0,changed=0,max=0;
    for(let i=0;i<channels;i++){
      const a=frames[0].hdr[i],b=frames[1].hdr[i];
      if(a>0&&b===0)lost++;
      if(a!==b)changed++;
      max=Math.max(max,Math.abs(a-b));
    }
    t.diagnostic(JSON.stringify({kind:'cancellation',n:channels,changed,lost,max}));
    assert.equal(changed,0);
    assert.deepEqual(frames[0].rgba,frames[1].rgba);
  });
});

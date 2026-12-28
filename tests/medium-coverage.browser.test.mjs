// Resolve four independent sample histories in double precision. All
// comparisons include every pixel, before and after the display transfer.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-perforated.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const hash=b=>createHash('sha256').update(b).digest('hex');
const full=[0,0,320,180],channels=320*180*3;
const write=(p,inputs)=>p.ev('wl.io.write('+JSON.stringify(inputs)+');wl.step(1)');
async function key(p,code){
  await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');
}
async function verify(t,p,reference,info){
  const frame=await linearFrame(p,full);
  const rgba=hash(frame.rgba),hdr=hash(new Float32Array(frame.hdr));
  checkLinear(t,frame,reference,{...info,hash:rgba,hdr},channels);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return rgba;
}

// The sample bits are nested. At a half-way value round to the even
// sample count. In particular, two half panes cover the same two rays.
function mask(x){
  const n=Math.max(0,Math.min(4,x*4)),k=Math.floor(n);
  return [0,1,9,13,15][n-k===.5?k+(k&1):Math.round(n)];
}
const lanes=[1,2,4,8];
const amber=[.16,2.2,5.6],blue=[4.8,.85,.125],film=[.25,.04,.48],foil=[.08,.74,.52];
function sheets(x,y,v){
  const dx=x-159.5,dy=89.5-y,u=dx/180,w=dy/180;
  const length=.5*Math.hypot(1,u,w);
  // The two authored masks use a 1/8-pixel lattice. All sample centres
  // fall exactly on integer lattice coordinates at this resolution.
  function pane(side,a){
    if(v.patterned){
      const r2=(dx-side*(44+v.spread))**2+(dy-side*8)**2;
      const band=Math.floor(r2/1050)%8;
      a+=.5-.25*Math.abs(band-4);
    }
    return mask(a);
  }
  const left=v.left?pane(-1,v.first):0,right=v.right?pane(1,v.second):0;
  const front=v.swap?blue:amber,rear=v.swap?amber:blue,cut=v.foil?mask(v.cut):0;
  const spot=s=>Math.exp(-.16*((8*u-2*s)**2+(8*w-.4*s)**2));
  const a=spot(1),b=spot(-1);
  const background=[.015+.76*a+.91*b,.025+.83*a+.82*b,.065+.86*a+.64*b];
  const rgb=[0,0,0];
  for(let c=0;c<3;c++){
    const t0=Math.exp(-length*front[c]),t1=Math.exp(-length*rear[c]);
    for(const bit of lanes){
      let q=cut&bit?foil[c]:background[c];
      if(right&bit)q*=t1;
      if(v.film)q+=(film[c]-q)*v.opacity;
      if(left&bit)q*=t0;
      rgb[c]+=.25*q;
    }
  }
  return rgb;
}
const initial={patterned:true,left:true,right:true,film:true,foil:false,swap:false,spread:0};
const inputs={first:.5,second:.5,opacity:.25,cut:.5};

test('07.03 paired glass apertures preserve coverage, blend film and back-facing foil',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const state={...initial};
    async function read(action,patch={},knobs={}){
      if(action)await key(p,action);
      Object.assign(state,patch);
      const controls={...inputs,...knobs};
      await write(p,controls);
      const v={...state,...controls};
      return verify(t,p,(x,y)=>sheets(x,y,v),{kind:'sheet',action:action??null,...v});
    }
    const start=await read();
    const patterns=[
      ['ArrowRight',{spread:4}],['KeyC',{swap:true}],['KeyS',{foil:true}],
      ['KeyA',{left:false}],['KeyB',{right:false}]
    ];
    let last=start;
    for(const [action,patch] of patterns){
      const current=await read(action,patch);
      assert.notEqual(current,last);
      last=current;
    }
    assert.equal(await read('KeyR',initial),start);
    await read('Space',{patterned:false});
    const both=await read('KeyF',{film:false});
    const pairs=[[0,0],[1,0],[0,1],[1,1],[.25,.75],[.75,.25],[.125,.625],[.375,.875],[-.25,1.25]];
    const probes=[];
    for(const [first,second] of pairs)probes.push(await read(null,{}, {first,second}));
    assert.notEqual(probes[0],both);
    assert.notEqual(probes[3],both);
    assert.equal(probes[2],probes.at(-1));
    await read('KeyS',{foil:true},{first:.25,second:.75,cut:.5});
    await read('KeyF',{film:true},{first:.75,second:.5,cut:.25,opacity:.375});
    assert.equal(await read('KeyR',initial),start);
  });
});

// At zero roughness a rough-enabled traversal must agree with the
// analytic sheet path, even when a sample skips an entrance entirely.
test('07.03 smooth panes retain their masks on the sampled interface path',async t=>{
  const run=await harness(t);
  await run({source:source.replace('rayMedia:true','rayMedia:true,rayRoughSamples:2')},async p=>{
    const v={...initial,...inputs};
    await verify(t,p,(x,y)=>sheets(x,y,v),{kind:'smooth',samples:2});
  });
});

const optical=(options,definitions,draw,fov=.927295218)=>`use s from "std/stock"
use form from "std/form"
program "Masked optics" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,
  rayTriangles:16,curve:"linear",${options}}
input amount:f32=0.5
input index:f32=1.0
input aperture:f32=0.25
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}}
${definitions}
world {place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:${fov}}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  ${draw}
}`;

function opticalTerms(cosine,n){
  const ct=Math.sqrt(1-(1-cosine*cosine)/(n*n));
  const s=(cosine-n*ct)/(cosine+n*ct),p=(n*cosine-ct)/(n*cosine+ct);
  return {ct,F:.5*(s*s+p*p)};
}

// Intersect z=x+8. Uncovered samples travel directly to z=15. Covered
// samples can refract to that target or reflect to the green card x=12.
// A separate two-sided blue mask intercepts only the latter branch.
const fork=tree=>optical('reflectionBounces:2'+(tree?',reflectionBranches:2':''),`
material Split medium {
  surface(f){return Medium{normal:f.normal,rough:0.0,ior:f.tint.x,coverage:f.tint.w}}
}
material Card {
  surface(f){
    let r=0.58+0.03*f.world.x
    let g=0.6+0.04*(f.world.z-8.0)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(r,g,0.0)*f.tint.xyz}
  }
}
material Mark two_sided {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.0,0.0,0.875),opacity:f.tint.w}}
}`,`
  draw s.Panel with Split at transform(vec3(0.0,0.0,8.0),yaw(135deg),vec3(6.5,2.6,1.0)) tint vec4(index,0.0,0.0,amount)
  draw s.Panel with Card at transform(vec3(0.0,0.0,15.0),yaw(180deg),vec3(26.0,10.0,1.0)) tint vec4(1.0,0.0,0.0,1.0)
  draw s.Panel with Mark at transform(vec3(9.0,0.0,8.0),yaw(-90deg),vec3(14.0,8.0,1.0)) tint vec4(aperture)
  draw s.Panel with Card at transform(vec3(12.0,0.0,8.0),yaw(-90deg),vec3(14.0,8.0,1.0)) tint vec4(0.0,1.0,0.0,1.0)`,.199337305);
function branches(x,y,{amount,index,aperture}){
  const u=(x-159.5)/900,v=(89.5-y)/900,L=Math.hypot(1,u,v);
  const ci=(1-u)/(Math.SQRT2*L),{ct,F}=opticalTerms(ci,index);
  const h=9.996*u/(1-u),sx=(1+u)/(Math.SQRT2*L*index);
  const xThrough=h+(7-h)*(sx-ct)/(sx+ct);
  const glass=mask(amount),mark=mask(aperture),rgb=[0,0,0];
  for(const bit of lanes){
    if(!(glass&bit)){rgb[0]+=.25*(.58+.03*16.996*u);continue;}
    rgb[0]+=.25*(1-F)*(.58+.03*xThrough);
    if(mark&bit)rgb[2]+=.25*F*.875;
    else rgb[1]+=.25*F*(.6+.04*21.996*u);
  }
  return rgb;
}

test('07.03 transmitted and reflected directions retain the same admitted sample bits',async t=>{
  const run=await harness(t);
  const single=[];
  for(const tree of [false,true])await run({source:fork(tree)},async p=>{
    for(const [i,amount] of [0,.25,.5,.75,1].entries()){
      const v={amount,index:2.42,aperture:.25};
      await write(p,v);
      const digest=await verify(t,p,(x,y)=>branches(x,y,v),{kind:'split',tree,...v});
      if(tree)assert.equal(digest,single[i]);else single.push(digest);
    }
  });
});

// A complete closed path crosses two interfaces. The incident angle at
// the exit is the transmitted angle at the entrance. An open sample
// bypasses both. The exit must not create a new solid on an open path.
const closed=opposite=>optical('rayMediumDepth:1',`
mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(6.75,3.8,0.625),NO_ROTATION)}
material Solid medium two_sided {
  surface(f){
    let a=${opposite?'if f.world.z<4.5 {f.tint.w} else {1.0-f.tint.w}':'f.tint.w'}
    return Medium{normal:f.normal,boundary:true,ior:f.tint.x,rough:0.0,
      absorption:vec3(0.125,0.5,1.25),coverage:a}
  }
}
material Target {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.875,0.5,0.75)}}
}`,`
  draw Cell with Solid at transform(vec3(0.0,0.0,4.5),NO_ROTATION,vec3(1.0)) tint vec4(index,0.0,0.0,amount)
  draw s.Panel with Target at transform(vec3(0.0,0.0,6.004),yaw(180deg),vec3(15.0,9.0,1.0))`);
function solid(x,y,{amount,index}){
  const ci=1/Math.hypot(1,(x-159.5)/180,(89.5-y)/180);
  const {F,ct}=opticalTerms(ci,index),bits=mask(amount);
  return [.875,.5,.75].map((c,k)=>{
    const path=(1-F)**2*Math.exp(-[.125,.5,1.25][k]*1.25/ct);
    let sum=0;
    for(const bit of lanes)sum+=bits&bit?path:1;
    return c*sum*.25;
  });
}
test('07.03 closed glass exits only samples admitted by its entrance',async t=>{
  const run=await harness(t);
  const same=[];
  for(const opposite of [false,true])await run({source:closed(opposite)},async p=>{
    for(const [i,amount] of [0,.25,.5,.75,1].entries()){
      const v={amount,index:i===2?1:1.58};
      await write(p,v);
      const digest=await verify(t,p,(x,y)=>solid(x,y,v),{kind:'solid',opposite,...v});
      if(opposite)assert.equal(digest,same[i]);else same.push(digest);
    }
  });
});

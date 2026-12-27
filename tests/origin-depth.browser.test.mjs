import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const rear=[0,.51,.89],front=[.9,0,0],black=[0,0,0];
const area=[142,80,178,100],samples=36*20*3;
const start=.004;
const nested={depth:8,budget:8,layers:8,segments:1};
const defaults={filled:8,reverse:false,flip:false,spare:0,targetZ:9,gain:1};

// Camera and mirror are both inside every occupied solid. No glass crosses
// the primary view. The one-sided emitter faces the mirror, even for
// the short path at z=.04 where a .004 origin offset matters.
// Spare placements beyond the opaque emitter each contribute two
// crossings to the probe, one candidate and zero occupied levels.
function scene({depth,budget,layers,segments,branches,tilt,overlap}){
  return `use s from "std/stock"
use f from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:${depth},rayOriginSolids:${budget},
  reflectionLayers:${layers},reflectionBounces:${segments},${branches?'reflectionBranches:'+branches+',':''}
  ${overlap?'rayOverlap:true,':''}rayTriangles:400,curve:"linear"}
input filled:i32=8
input reverse:bool=false
input flip:bool=false
input spare:i32=0
input targetZ:f32=9.0
input gain:f32=1.0
mesh Cell {crease(45deg);f.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}}
material Solid medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:f.tint.w,boundary:true,rough:0.0,absorption:f.tint.xyz}}
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(12.0)) radiance vec3(${front.map(v=>v.toFixed(2))})
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw s.Panel with s.Lamp at transform(vec3(0.0,0.0,targetZ),yaw(180deg),vec3(18.0)) radiance vec3(${rear.map(v=>v.toFixed(2))})
  for i in 0..8 {
    if i<filled {
      let j=if reverse {filled-1-i} else {i}
      let k=f32(j)
      let w=4.0+0.5*k
      let h=${tilt?'3.5*cos(0.34)':'3.0+0.5*k'}
      let r=${tilt?'yaw(if j==0 {0.34} else {-0.34})':'NO_ROTATION'}
      let sx=if flip && j%3==0 {-w} else {w}
      let sz=if flip && j%3==1 {-h} else {h}
      let eta=if j%2==0 {2.15-k*0.08} else {1.10+k*0.06}
      let dye=vec3(0.037+0.022*k,0.17-0.013*k,0.062+0.009*k)*gain
      draw Cell with Solid at transform(vec3(0.0),r,vec3(sx,w,sz)) tint vec4(dye,eta)
    }
  }
  for i in 0..25 {
    if i<spare {
      let pos=vec3(0.0,0.0,12.0+2.0*f32(i))
      draw Cell with Solid at transform(pos,NO_ROTATION,vec3(4.0,4.0,0.5)) tint vec4(0.0,0.0,0.0,1.6)
    }
  }
}`;
}

const index=i=>i%2?1.10+.06*i:2.15-.08*i;
const loss=i=>[.037+.022*i,.17-.013*i,.062+.009*i];
function fresnel(n,m,c,d){
  return .5*(((n*c-m*d)/(n*c+m*d))**2+((m*c-n*d)/(m*c+n*d))**2);
}

// With parallel faces the conserved tangential optical momentum determines
// every angle. The spatial interval alone gives the active index and dye,
// including when a reflected child returns across a previously exited plane.
function parallel(u,v,{filled,gain,targetZ},{layers,segments,branches}){
  const n=Array.from({length:filled+1},(_,i)=>i===filled?1:index(i));
  const p2=n[0]**2*(u*u+v*v)/(1+u*u+v*v);
  const c=n.map(m=>Math.sqrt(1-p2/(m*m)));
  const result=[0,0,0];
  let left=branches??0;
  function visit(z,i,dir,bounce,sheets,power){
    const face=3+.5*(dir>0?i:i-1);
    const end=dir>0?i===filled||targetZ<face:i===0;
    const dest=end?(dir>0?targetZ:0):face;
    const path=Math.abs(dest-z)/c[i];
    const dye=i===filled?black:loss(i);
    const beam=power.map((w,k)=>w*Math.exp(-path*gain*dye[k]));
    if(end){
      (dir>0?rear:front).forEach((light,k)=>result[k]+=light*beam[k]);
      return;
    }
    if(sheets===layers)return;
    const j=i+dir,F=fresnel(n[i],n[j],c[i],c[j]);
    if(bounce<segments&&left>0){
      left--;
      visit(face,i,-dir,bounce+1,0,beam.map(w=>w*F));
    }
    visit(face,j,dir,bounce,sheets+1,beam.map(w=>w*(1-F)));
  }
  visit(start,0,1,1,0,[1,1,1]);
  return result;
}

// The planes z ± tan(.34)*x = 3.5 exchange order across x=0. From
// x=2u the probe passes through x=0 at the eye and continues to the
// opposite half. The reflected ray stays on its original half, so the
// first actual exit is buried. Only the farther exit changes the index.
function crossed(u,v){
  const i=u>0?1:0,n=index(i);
  const s=(i?-1:1)*Math.sin(.34),c=Math.cos(.34);
  const ci=(s*u+c)/Math.hypot(u,v,1),ct=Math.sqrt(1-n*n*(1-ci*ci));
  const path=((3.5-start)*c-2*u*s)/ci;
  const T=1-fresnel(n,1,ci,ct);
  return loss(i).map((a,k)=>rear[k]*T*Math.exp(-path*a));
}

test('07.03 mirror origin resolves nested placements, finite budgets, re-entry and opposite exit orders',async t=>{
  const run=await harness(t);
  async function verify(opts,changes){
    await run({source:scene(opts)},async p=>{
      for(const patch of changes){
        const data={...defaults,...patch};
        await p.ev('wl.io.write('+JSON.stringify(data)+');wl.step(1)');
        const frame=await linearFrame(p,area);
        const owners=data.filled+data.spare;
        const blocked=owners>opts.budget||data.filled>opts.depth||(opts.tilt&&!opts.overlap);
        checkLinear(t,frame,(x,y)=>{
          const u=(x-159.5)/900,v=(89.5-y)/900;
          return blocked?black:opts.tilt?crossed(u,v):parallel(u,v,data,opts);
        },{...opts,...patch},samples);
        assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[owners*12+4,[]]);
      }
    });
  }
  await verify(nested,[{}, {reverse:true}, {flip:true}, {targetZ:.04,gain:100}, {targetZ:2.5}, {targetZ:4.25,gain:2},
    {filled:0,spare:8}, {filled:7,spare:1}, {spare:1,targetZ:2.5}]);
  await verify({...nested,budget:9},[{spare:1}]);
  await verify({...nested,budget:32},[{spare:24},{spare:25},{reverse:true,flip:true,spare:24}]);
  await verify({...nested,depth:7},[{targetZ:2.5},{filled:7}]);
  await verify({...nested,layers:7},[{}, {targetZ:2.5}]);
  for(const [segments,branches] of [[2,1],[2,2],[4,6]])
    await verify({...nested,segments,branches},[{reverse:true,flip:true}]);
  const tilted={depth:2,budget:2,layers:2,segments:1,tilt:true};
  await verify({...tilted,overlap:true},[{filled:2},{filled:2,reverse:true,flip:true}]);
  await verify(tilted,[{filled:2}]);
});

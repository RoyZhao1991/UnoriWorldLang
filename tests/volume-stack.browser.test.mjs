import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const rear=[.93,.55,.21],front=[.13,.37,.91];
const index=[1,1.95,1.07,2.1,1.18,1.85,1.12,1.69,1.31];
const dye=n=>[.011*n,.015*(9-n),n%2===0?.077:.004];
const area=[143,79,177,101];
const samples=(area[2]-area[0])*(area[3]-area[1])*3;

function stack({depth,segments,branches,limit=depth}){
  const count=depth*12+4;
  const cells=Array.from({length:depth},(_,i)=>`
  place Cell with Solid at transform(vec3(0.0,0.0,10.0),NO_ROTATION,vec3(7.0,7.0,${(4-i*.5).toFixed(1)})) tint vec4(${dye(i+1)},${index[i+1]})`);
  return `use s from "std/stock"
use f from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:${limit},
  reflectionLayers:16,reflectionBounces:${segments},${branches?'reflectionBranches:'+branches+',':''}
  rayTriangles:${count},curve:"linear"}
mesh Cell {crease(45deg);f.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}}
material Solid medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:f.tint.w,boundary:true,rough:0.0,absorption:f.tint.xyz}}
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(12.0)) radiance vec3(${front})
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,17.0),yaw(180deg),vec3(12.0)) radiance vec3(${rear})
  ${cells.join('')}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.099916791}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
}

// Treat the stack as a one-dimensional sequence of interfaces. Tangential
// optical momentum is invariant across the parallel planes. There is no
// mutable volume stack, ray intersection or transport code shared with WL.
function reference(x,y,{depth,segments,branches}){
  const u=(x-159.5)/1800,v=(89.5-y)/1800;
  const momentum=(u*u+v*v)/(1+u*u+v*v);
  const z=Array.from({length:2*depth},(_,i)=>i<depth?6+i*.5:14-(2*depth-1-i)*.5);
  const cos=index.map(n=>Math.sqrt(1-momentum/n**2));
  let left=branches??Infinity;
  const result=[0,0,0];
  function walk(i,sign,level,segment,sheets,child,power){
    if(i<0||i===z.length){
      const source=i<0?front:rear;
      source.forEach((c,j)=>result[j]+=c*power[j]);
      return;
    }
    if(sheets===16)return;
    const j=sign>0?i+1:i;
    const next=Math.min(j,2*depth-j);
    const a=index[level]*cos[level],b=index[next]*cos[next];
    const c=index[next]*cos[level],d=index[level]*cos[next];
    const F=.5*(((a-b)/(a+b))**2+((c-d)/(c+d))**2);
    function leave(dir,medium,weight,bounce,pass,extra){
      const len=medium?Math.abs(z[i+dir]-z[i])/cos[medium]:0;
      const loss=dye(medium);
      walk(i+dir,dir,medium,bounce,pass,extra,power.map((v,k)=>v*weight*Math.exp(-len*loss[k])));
    }
    if(segment<segments&&left>0&&(!child||branches)){
      left--;
      leave(-sign,level,F,segment+1,0,true);
    }
    leave(sign,next,1-F,segment,sheets+1,child);
  }
  walk(0,1,0,1,0,false,[1,1,1]);
  return result;
}
test('07.03 actual eight-deep nesting and reflected continuations preserve occupied volumes',async t=>{
  const run=await harness(t);
  const cases=[
    {depth:8,segments:1},{depth:8,limit:7,segments:1},
    {depth:2,segments:5},{depth:2,segments:5,branches:1},
    {depth:2,segments:5,branches:3},{depth:2,segments:5,branches:12},
    {depth:2,segments:8,branches:128}
  ];
  for(const opts of cases){
    await run({source:stack(opts)},async p=>{
      const frame=await linearFrame(p,area);
      const overflow=opts.limit<opts.depth;
      checkLinear(t,frame,overflow?()=>[0,0,0]:(x,y)=>reference(x,y,opts),opts,samples);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),12*opts.depth+4);
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    });
  }
});

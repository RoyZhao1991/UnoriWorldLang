import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// Deliberately remove buried owners from the middle, front and end.
// All placements have the same mesh, optical program and two-sided mode.
const spans=[[5,13],[6,17],[7,11],[8,14],[9,20],[10,15],[10.5,16],[10.75,12]];
const colors=[[.89,.47,.21],[.08,.42,.94]];
const ior=[1,1.87,1.03,1.65,1.14,1.52,1.11,1.91,1.25];
const dye=id=>id?[.006*id,.009*(9-id),id%2?.019:.083]:[0,0,0];
const range=[144,78,176,102];

function source({depth,limit=depth,segments=1,branches}){
  const cells=spans.slice(0,depth).map(([a,b],i)=>`
  place Box with Dye at transform(vec3(0.0,0.0,${((a+b)/2).toFixed(3)}),NO_ROTATION,vec3(${i%2?'-':''}9.0,9.0,${((b-a)/2).toFixed(3)})) tint vec4(${dye(i+1)},${ior[i+1]})`);
  return `use s from "std/stock"
use f from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:${limit},rayOverlap:true,
  reflectionLayers:16,reflectionBounces:${segments},${branches?'reflectionBranches:'+branches+',':''}
  rayTriangles:${depth*12+4},curve:"linear"}
mesh Box {crease(45deg);f.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}}
material Dye medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:f.tint.w,boundary:true,rough:0.0,absorption:f.tint.xyz}}
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(12.0)) radiance vec3(${colors[1]})
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,24.0),yaw(180deg),vec3(12.0)) radiance vec3(${colors[0]})
  ${cells.join('')}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.099916791}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
}

// The sorted face sequence and tangential optical momentum are fixed.
// Use a dictionary of arrival times, not mutable stack slot indices.
// When a ray reverses it can enter a previously exited volume again.
function reference({depth,segments=1,branches}){
  const events=spans.slice(0,depth).flatMap(([a,b],i)=>[{z:a,id:i+1},{z:b,id:i+1}]).sort((a,b)=>a.z-b.z);
  const output=[0,0,0];
  const owner=entries=>entries.reduce((id,t,j)=>t>entries[id]?j:id,0);
  return (x,y)=>{
    const r=((x-159.5)**2+(y-89.5)**2)/1800**2;
    const cos=ior.map(n=>Math.sqrt(1-r/(1+r)/(n*n)));
    let remaining=branches??Infinity;
    output.fill(0);
    function step(i,sign,seen,stamp,segment,sheets,child,energy){
      const event=events[i];
      if(!event){
        const light=colors[Number(i<0)];
        for(let k=0;k<3;k++)output[k]+=light[k]*energy[k];
        return;
      }
      if(sheets===16)return;
      const changed=seen.with(event.id,seen[event.id]?0:stamp);
      const a=owner(seen),b=owner(changed);
      const p=ior[a]*cos[a],q=ior[b]*cos[b],m=ior[b]*cos[a],n=ior[a]*cos[b];
      const R=.5*(((p-q)/(p+q))**2+((m-n)/(m+n))**2);
      function visit(dir,live,material,w,seg,count,kid){
        const other=events[i+dir],len=other?Math.abs(event.z-other.z)/cos[material]:0;
        const extinction=dye(material);
        const power=energy.map((v,k)=>w*v*Math.exp(-len*extinction[k]));
        step(i+dir,dir,live,stamp+1,seg,count,kid,power);
      }
      if(R>0&&remaining>0&&segment<segments&&(!child||branches)){
        remaining--;
        visit(-sign,seen,a,R,segment+1,0,true);
      }
      visit(sign,changed,b,1-R,segment,sheets+1,child);
    }
    step(0,1,Array(depth+1).fill(0),1,1,0,false,[1,1,1]);
    return output;
  };
}
test('07.03 eight interleaved owners, bounded branches and re-entries after reflection',async t=>{
  const run=await harness(t);
  for(const opts of [{depth:8},{depth:8,limit:7},{depth:3,segments:5},
    {depth:3,segments:5,branches:1},{depth:3,segments:5,branches:6},
    {depth:4,segments:7,branches:32},{depth:8,segments:8,branches:128}]){
    await run({source:source(opts)},async p=>{
      const frame=await linearFrame(p,range);
      checkLinear(t,frame,opts.limit<opts.depth?()=>[0,0,0]:reference(opts),opts,2304);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),opts.depth*12+4);
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    });
  }
});

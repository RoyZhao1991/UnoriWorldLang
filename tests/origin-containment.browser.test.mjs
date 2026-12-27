import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const rect=[130,68,190,112];
const colors=[.71,.52,.33];
const loss=[.03,.18,.09];
// One owner can have multiple disconnected components. The nearest
// crossing alone classifies the start. Reverse the face emission order
// to reject any accidental dependence on the order of the BVH leaves.
function scene({contains,reverse,solid=true,rough=false,gradient=false}){
  const parts=[contains?[0,5]:[6,1],[11,2],[15,1]];
  if(reverse)parts.reverse();
  const mesh=parts.map(([z,d])=>'f.box(vec3(0.0,0.0,'+z+'.0),vec3(5.0,5.0,'+d+'.0),NO_ROTATION)').join('\n  ');
  const coefficient=gradient?'sample2d(Dye,f.uv).xyz':'vec3('+loss+')';
  return `use s from "std/stock"
use f from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMedia:true,rayMaterials:true,rayMediumDepth:1,
  rayOriginSolids:1,reflectionLayers:1,${rough?'rayRoughSamples:4,':''}rayTriangles:40,curve:"linear"}
mesh Many {crease(45deg)
  ${mesh}
}
${gradient?'texture Dye[8,8] mipmap repeat {rect(vec2(0.0),vec2(8.0),vec4(1.0,1.0,1.0,1.0),0.0)}':''}
material Bath medium two_sided {
  surface(f){
    let dye=if f.world.z>8.0 {vec3(2.0)} else {${gradient?coefficient+'*vec3('+loss+')':coefficient}}
    return Medium{normal:f.normal,ior:1.43,rough:0.0,absorption:dye,boundary:${solid}}
  }
}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(6.0)) radiance vec3(0.0)
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,3.0),yaw(180deg),vec3(8.0)) radiance vec3(${colors})
  place Many with Bath at Transform{}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
}
test('07.03 nearest component wins independently of face order and characterizes material behind an emitter',async t=>{
  const run=await harness(t);
  const seen=new Map();
  for(const opts of [{contains:true},{contains:true,reverse:true},
    {contains:false},{contains:false,reverse:true},
    {contains:true,solid:false},{contains:false,solid:false,rough:true},
    {contains:true,rough:true,gradient:true},{contains:true,gradient:true,reverse:true}]){
    await run({source:scene(opts)},async p=>{
      const frame=await linearFrame(p,rect);
      const occupied=opts.contains&&opts.solid!==false;
      checkLinear(t,frame,(x,y)=>{
        const length=(3-.004)*Math.hypot(1,(x-159.5)/450,(89.5-y)/450);
        return colors.map((c,i)=>occupied?c*Math.exp(-length*loss[i]):c);
      },{opts,occupied},60*44*3);
      if(seen.has(occupied))assert.deepEqual(frame.hdr,seen.get(occupied));
      else seen.set(occupied,frame.hdr);
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    });
  }
});

// A probe with x=y passes through the corner of a box beyond the
// emitter. Either side of that diagonal is outside at the mirror too.
// Swapping X and Y reverses which of the two grazing faces is seen first.
test('07.03 a probe grazing a silhouette behind the eye does not start in glass',async t=>{
  const run=await harness(t);
  for(const swap of [false,true]){
    const xy=swap?'1.375,-1.625':'-1.625,1.375';
    const source=scene({contains:false}).replace(/mesh Many[^}]+}/,
      `mesh Many {crease(45deg);f.box(vec3(${xy},7.5),vec3(1.5,1.5,4.0),NO_ROTATION)}`);
    await run({source},async p=>{
      const frame=await linearFrame(p,[166,54,196,84]);
      checkLinear(t,frame,()=>colors,{swap},30*30*3);
    });
  }
});

// Both placements are beyond the emitter. Their material can change
// between thin and solid at run time, so both reserve a candidate slot.
test('07.03 dynamically disabled boundaries occupy the static candidate budget',async t=>{
  const run=await harness(t);
  for(const capacity of [1,2]){
    const source=scene({contains:false,solid:'f.tint.x<0.0'})
      .replace('rayTriangles:40','rayTriangles:76')
      .replace('rayOriginSolids:1','rayOriginSolids:'+capacity)
      .replace('place Many with Bath at Transform{}',m=>m+'\n  place Many with Bath at transform(vec3(0.0,0.0,20.0),NO_ROTATION,vec3(1.0))');
    await run({source},async p=>{
      const frame=await linearFrame(p,rect);
      checkLinear(t,frame,()=>capacity===1?[0,0,0]:colors,{capacity},60*44*3);
    });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const base=readFileSync(new URL('../acceptance/07/lighting-reflection.wl',import.meta.url),'utf8');
const scene=base.replace('cinema {','cinema {rayMedia:true,rayMediumDepth:2,reflectionLayers:4,')
  .replace('material Sheet {',`use form from "std/form"
input rail:f32=0.6
input nested:bool=true
input indices:vec2=vec2(1.48,2.03)
input shell:vec3=vec3(1.7,0.08,0.6)
input core:vec3=vec3(0.13,2.2,0.4)
mesh Cell {
  crease(45deg)
  form.box(vec3(0.0),vec3(1.0),NO_ROTATION)
}
material Glass medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,ior:f.tint.w,rough:0.0,absorption:f.tint.xyz}}
}
material Sheet {`)
  .replace(/    draw s.Block[^\n]+/,`    let center=vec3(rail,0.0,5.0-rail)
    let turn=yaw(-0.26)
    draw Cell with Glass at transform(center,turn,vec3(0.35,0.26,0.21)) tint vec4(shell,indices.x)
    if nested {
      draw Cell with Glass at transform(center,turn,vec3(0.27,0.21,0.1)) tint vec4(core,indices.y)
    }`);

const area=[156,86,164,94];
const defaults={block:true,rail:.6,nested:true,indices:[1.48,2.03],shell:[1.7,.08,.6],core:[.13,2.2,.4]};
const clear=[0,0,0];
const cases=[
  {nested:false},{},{indices:[1,1]},{indices:[1.48,1.48]},
  {shell:clear,core:clear},{shell:clear,core:clear,indices:[1,1]},
  {indices:[1.62,1.19],shell:[.02,1.9,.2],core:[2.6,.4,.03]},
  // The straight connection is beyond the critical angle on outer exit.
  {indices:[2.5,2.5]}
];

function transmission(n1,n2,ci){
  const sin2=(n1/n2)**2*(1-ci*ci);
  if(sin2>=1)return 0;
  const ct=Math.sqrt(1-sin2);
  const s=(n1*ci-n2*ct)/(n1*ci+n2*ct);
  const p=(n2*ci-n1*ct)/(n2*ci+n1*ct);
  return 1-(s*s+p*p)/2;
}

// The reflected camera sees the sheet at Z=5, behind the actual eye.
// The light connection advances along the boxes' local -Z axis at rate ci.
// The shadow stays straight, so each exit sees the original angle, with
// a reversed index ratio. Snell's transmitted cosine only enters Fresnel.
function ratio(x,y,sun,{rail,nested,indices:[n,m],shell,core}){
  const px=(x-159.5)*6.996/180,py=(89.5-y)*6.996/180;
  const s=Math.sin(.26),c=Math.cos(.26);
  const length=sun?Math.SQRT2:Math.hypot(1-px,py,1);
  const dx=(sun?1:1-px)/length,dy=sun?0:-py/length,dz=-1/length;
  const ci=s*dx-c*dz;
  const start=s*px-(s+c)*rail,end=sun?Infinity:(s+c)*(1-rail);
  // Even the nearest corner is outside the entire reflected probe cone.
  assert.ok(rail-.35*c-.21*s>Math.abs(px)&&start<-.21);
  function face(q,a,b,w,h){
    if(q>=end)return 1;
    const t=(q-start)/ci;
    const tangent=(px+t*dx-rail)*c+(t*dz+rail)*s;
    assert.ok(t>0&&Math.abs(tangent)<w&&Math.abs(py+t*dy)<h,'shadow ray meets a side face');
    return transmission(a,b,ci);
  }
  let power=face(-.21,1,n,.35,.26)*face(.21,n,1,.35,.26);
  if(nested)power*=face(-.1,n,m,.27,.21)*face(.1,m,n,.27,.21);
  // Clip the physical chords at the source. The core replaces an equal
  // length of shell, including when the light itself lies inside the core.
  const chord=h=>Math.max(0,Math.min(h,end)+h)/ci;
  const inside=nested?chord(.1):0,outside=chord(.21)-inside;
  return shell.map((loss,k)=>power*Math.exp(-outside*loss-inside*core[k]));
}

test('07.03 finite and nested solids cast colored shadows in a mirror up to the light position',async t=>{
  const run=await harness(t);
  await run({source:scene},async p=>{
    for(const sun of [false,true]){
      const frame=async patch=>{
        const inputs={...defaults,...patch,intensity:sun?0:1,sunlight:sun ? .5 : 0};
        await p.ev('wl.io.write('+JSON.stringify(inputs)+');wl.step(1)');
        const image=await linearFrame(p,area);
        const triangles=4+(inputs.block?(inputs.nested?24:12):0);
        assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[triangles,[]]);
        return image;
      };
      const open=await frame({block:false});
      assert.ok(Math.min(...open.hdr)>.002);
      // Move the lamp relative to the glass from the far shell to the
      // core, the near shell and air. Repeat the midpoint with one box.
      const clipped=[{rail:.87},{rail:1},{rail:1.13},{rail:1.25},{rail:1,nested:false}];
      for(const patch of sun?cases:[...cases,...clipped]){
        const image=await frame(patch);
        checkLinear(t,image,(x,y)=>{
          const at=((y-area[1])*(area[2]-area[0])+x-area[0])*3;
          return ratio(x,y,sun,{...defaults,...patch}).map((r,k)=>open.hdr[at+k]*r);
        },{sun,patch},(area[2]-area[0])*(area[3]-area[1])*3);
      }
      assert.deepEqual(await frame({block:false}),open);
    }
  });
});

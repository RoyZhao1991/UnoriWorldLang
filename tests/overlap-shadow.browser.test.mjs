import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// Look into the mirror at Z=0. The receiver (Z=5), both filters and the
// point light (Z=4) are behind the camera (Z=2). The centre crop only sees
// the receiver. Its shadows exercise the mirror's secondary lighting path.
const base=readFileSync(new URL('../acceptance/07/lighting-reflection.wl',import.meta.url),'utf8');
const source=base.replace('cinema {','cinema {rayMedia:true,rayMediumDepth:2,rayOverlap:true,reflectionLayers:4,')
  .replace('rough:0.05','rough:0.0')
  .replace('material Sheet {',`use form from "std/form"
input rail:f32=0.0
input extension:f32=0.0
input swap:bool=false
input indices:vec2=vec2(1.54,1.92)
input dyeA:vec3=vec3(2.3,0.02,0.11)
input dyeB:vec3=vec3(0.05,2.6,0.57)
mesh Cell {
  crease(45deg)
  form.box(vec3(0.0),vec3(1.0),NO_ROTATION)
}
material Glass medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,rough:0.0,ior:f.tint.w,absorption:f.tint.xyz}}
}
material Sheet {`)
  .replace(/    draw s.Block[^\n]+/,`    for i in 0..2{
      let first=(i==0)!=swap
      let tilt=if first {0.3} else {0.92}
      let q=rail+if first {0.57} else {0.74}
      let offset=if first {extension} else {0.0}
      let center=vec3(q,0.0,5.0-q)+offset*vec3(sin(tilt),0.0,-cos(tilt))
      let h=if first {0.2+offset} else {0.18}
      let glass=if first {vec4(dyeA,indices.x)} else {vec4(dyeB,indices.y)}
      draw Cell with Glass at transform(center,yaw(-tilt),vec3(0.34,0.22,h)) tint glass
    }`);
const rect=[156,86,164,94],channels=8*8*3;
const clear=[0,0,0];
const defaults={rail:0,extension:0,swap:false,indices:[1.54,1.92],dyeA:[2.3,.02,.11],dyeB:[.05,2.6,.57]};

// Fresnel power transmittance on each physical interface. The connection
// to the source is straight, so use the original direction on each plane.
function transmit(ci,from,to){
  const b=to*to-from*from*(1-ci*ci);
  if(b<=0)return 0;
  const ct=Math.sqrt(b)/to;
  const s=(from*ci-to*ct)/(from*ci+to*ct);
  const p=(to*ci-from*ct)/(to*ci+from*ct);
  return 1-(s*s+p*p)/2;
}
function attenuation(x,y,sun,{rail,extension,indices:[n,m],dyeA,dyeB}){
  // Unfold the eye at -1.996 and intersect its ray with the receiver.
  const px=(x-159.5)*6.996/180,py=(89.5-y)*6.996/180;
  const distance=sun?Math.SQRT2:Math.hypot(1-px,py,1);
  const dx=(sun?1:1-px)/distance,dy=sun?0:-py/distance,dz=-1/distance;
  const stop=sun?Infinity:distance;
  function slab(q,tilt,h,extra){
    q+=rail;
    const s=Math.sin(tilt),c=Math.cos(tilt);
    const origin=s*px-(s+c)*q,ci=s*dx-c*dz;
    // Moving only the buried exit of A cannot change the final colour.
    const lo=(-h-origin)/ci,hi=(h+2*extra-origin)/ci;
    assert.ok(q-.34*c-h*s>Math.abs(px),'filter touches the reflected view ray');
    for(const t of [lo,hi]){
      const tangent=c*(px+t*dx-q)+s*(t*dz+q);
      assert.ok(Math.abs(tangent)<.34&&Math.abs(py+t*dy)<.22,'unexpected side intersection');
    }
    return {lo,hi,ci};
  }
  const a=slab(.57,.3,.2,extension),b=slab(.74,.92,.18,0);
  assert.ok(0<a.lo&&a.lo<b.lo&&b.lo<a.hi&&a.hi<b.hi,'expected A+ B+ A- B-');
  // No optical event at A-. B replaces A at B+ and remains active up
  // to the lamp or B-. A stack pop at A- would change all three channels.
  const pass=(stop>a.lo?transmit(a.ci,1,n):1)*(stop>b.lo?transmit(b.ci,n,m):1)*
    (stop>b.hi?transmit(b.ci,m,1):1);
  const pathA=Math.max(0,Math.min(stop,b.lo)-a.lo);
  const pathB=Math.max(0,Math.min(stop,b.hi)-b.lo);
  return dyeA.map((k,i)=>pass*Math.exp(-pathA*k-pathB*dyeB[i]));
}

test('07.03 mirror illumination ignores the buried exit of overlapping glass and clips at the light',async t=>{
  const run=await harness(t);
  await run({source},async p=>{
    for(const sun of [false,true]){
      const render=async (patch={})=>{
        const inputs={...defaults,direct:false,block:true,intensity:sun?0:1,sunlight:sun ? .5 : 0,...patch};
        await p.ev('wl.io.write('+JSON.stringify(inputs)+');wl.step(1)');
        const image=await linearFrame(p,rect);
        assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[inputs.block?28:4,[]]);
        return image;
      };
      await p.ev('wl.world.cinema.set({reflection:0});true');
      const primary=await render({block:false});
      assert.deepEqual((await render()).hdr,primary.hdr,'filters modified primary lighting');
      await p.ev('wl.world.cinema.set({reflection:1});true');
      const open=await render({block:false});
      assert.ok(Math.min(...open.hdr)>.002);
      assert.notDeepEqual(primary.hdr,open.hdr);
      const cases=[{},{swap:true},{extension:.04},{extension:-.025},
        {indices:[1,1]},{indices:[1.62,1.62]},{dyeA:clear,dyeB:clear},
        {indices:[1,1],dyeA:clear,dyeB:clear},{indices:[1.54,2.5]},
        {indices:[2.17,1.13],dyeA:[.03,1.1,2.3],dyeB:[2,.25,.07]}];
      // Move the point light endpoint from B alone to the overlap, A
      // alone, then outside both, without moving the mirrored receiver.
      if(!sun)for(const rail of [.2,.34,.48,.65])cases.push({rail});
      for(const patch of cases){
        const frame=await render(patch);
        checkLinear(t,frame,(x,y)=>{
          const i=3*((y-rect[1])*8+x-rect[0]);
          return attenuation(x,y,sun,{...defaults,...patch}).map((r,k)=>open.hdr[i+k]*r);
        },{sun,patch},channels);
      }
      assert.deepEqual(await render({block:false}),open);
    }
  });
  // Without overlap semantics A- is a mismatched exit. With only three
  // crossings available B- is out of budget. Neither permits light to
  // leak through, but a light reached before A- still illuminates the sheet.
  for(const [mode,variant] of [
    ['strict',source.replace('rayOverlap:true','rayOverlap:false')],
    ['three layers',source.replace('reflectionLayers:4','reflectionLayers:3')]
  ]){
    assert.notEqual(variant,source);
    await run({source:variant},async p=>{
      await p.ev('wl.io.write({block:true,rail:0.34});wl.step(1)');
      assert.ok(Math.min(...(await linearFrame(p,rect)).hdr)>.001);
      await p.ev('wl.io.write({rail:0});wl.step(1)');
      checkLinear(t,await linearFrame(p,rect),()=>clear,{mode},channels);
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    });
  }
});

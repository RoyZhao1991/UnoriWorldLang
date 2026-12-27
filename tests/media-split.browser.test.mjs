import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// The viewer sees the white front mirror. The glass plane Z=X+8 behind
// the eye transmits to the card at Z=14 and reflects towards X=5.
// Neither target can physically intersect the other branch in this ROI.
// Even at the far edges of the filter (Z=10) and side card (Z=10.75)
// a ray that misses the glass has X <= (Z+1.996)/3 < 4.15 and 5, resp.
// Thus both are invisible across the whole frame on a one-segment budget.
const scene=bounces=>`use s from "std/stock"
program "07.03 · Split light" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:1,
  ${bounces>1?'reflectionBounces:'+bounces+',':''}rayTriangles:10,curve:"linear"}
input ior:f32=1.62
input slide:f32=0.0
input gain:f32=1.0
input loss:vec3=vec3(0.033,0.08,0.014)
input side:bool=true
input rear:bool=true
input film:bool=false
input explicit:bool=false
input matched:bool=false
uniform indexOfGlass:f32=1.62
uniform extinction:vec3=vec3(0.0)
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
material Glass medium {
  surface(f){return Medium{normal:f.normal,rough:0.0,ior:indexOfGlass,absorption:extinction}}
}
material Rear {
  surface(f){
    let c=vec3(0.08+0.51*f.uv.x,0.27+0.53*f.uv.y,0.37+0.43*f.uv.x)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:c,unlit:true}
  }
}
material Side {
  surface(f){
    let c=vec3(0.89-0.4*f.uv.x,0.11+0.54*f.uv.y,0.05+0.23*f.uv.x)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:f.tint.xyz*c,unlit:true}
  }
}
material Filter blend {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.58,0.87,0.06),opacity:0.18+0.65*f.uv.x,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.6,1.0,1.0))
  place s.Panel with Glass at transform(vec3(0.0,0.0,8.0),yaw(135deg),vec3(4.5,3.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.37069590}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  indexOfGlass=ior
  extinction=loss
  let constant=vec3(0.71,0.32,0.58)
  if rear{
    let pose=transform(vec3(-2.8,0.0,14.0),yaw(180deg),vec3(12.0,5.0,1.0))
    if matched{draw s.Panel with Rear at pose radiance constant}
    else{draw s.Panel with Rear at pose}
  }
  if side{
    let pose=transform(vec3(5.0,0.0,8.0+slide),yaw(-90deg),vec3(5.5,4.0,1.0))
    if explicit||matched{draw s.Panel with Side at pose radiance constant*gain}
    else{draw s.Panel with Side at pose tint vec4(vec3(gain),1.0)}
  }
  if film{
    draw s.Panel with Filter at transform(vec3(4.15,0.0,8.0),yaw(-90deg),vec3(4.0,3.0,1.0))
  }
}`;

const defaults={ior:1.62,slide:0,gain:1,loss:[.033,.08,.014],side:true,rear:true,film:false,explicit:false,matched:false};
const region=[106,56,214,124];
const constant=[.71,.32,.58];
const black=[0,0,0];

// Intersect the analytical planes from the unfolded virtual camera.
// Refraction uses the two tangential components scaled by 1/n. Reflection
// at a 45 degree interface simply interchanges world X and Z.
function expected(x,y,o,bounces){
  const u=(x-159.5)/480,v=(89.5-y)/480,norm=Math.hypot(u,v,1);
  const L=9.996/(1-u),px=L*u,py=L*v,pz=8+px;
  assert.ok(Math.abs(px)*Math.SQRT2<2.25&&Math.abs(py)<1.5&&px<2);
  const n=o.ior,ci=(1-u)/(Math.SQRT2*norm);
  const a=(1+u)/(Math.SQRT2*norm*n),b=v/(norm*n);
  const ct=Math.sqrt(1-a*a-b*b);
  const rs=(ci-n*ct)/(ci+n*ct),rp=(n*ci-ct)/(n*ci+ct);
  const F=(rs*rs+rp*rp)/2;
  const path=(14-pz)*Math.SQRT2/(ct+a);
  const tx=px+path*(a-ct)/Math.SQRT2,ty=py+path*b;
  const rearU=.5-(tx+2.8)/12,rearV=.5-ty/5;
  assert.ok(path>0&&tx<2&&rearU>0&&rearU<1&&rearV>0&&rearV<1);
  const rear=o.rear?(o.matched?constant:[.08+.51*rearU,.27+.53*rearV,.37+.43*rearU]):black;
  const sideU=.5+(14.996*u-o.slide)/5.5,sideV=.5-14.996*v/4;
  assert.ok(sideU>0&&sideU<1&&sideV>0&&sideV<1&&8+14.996*u<14);
  const side=o.side?(o.explicit||o.matched?constant:[.89-.4*sideU,.11+.54*sideV,.05+.23*sideU]):black;
  const filmU=.5+14.146*u/4;
  assert.ok(filmU>0&&filmU<1&&Math.abs(14.146*v)<1.5);
  const alpha=o.film ? .18+.65*filmU : 0;
  return rear.map((value,k)=>{
    const reflected=alpha*[.58,.87,.06][k]+(1-alpha)*o.gain*side[k];
    return value*(1-F)*Math.exp(-o.loss[k]*path)+(bounces>=2?F*reflected:0);
  });
}

async function sample(t,p,bounces,patch={}){
  const options={...defaults,...patch};
  await p.ev('wl.io.write('+JSON.stringify(options)+');wl.step(1)');
  const image=await linearFrame(p,region);
  assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),
    [4+2*(Number(options.side)+Number(options.rear)+Number(options.film)),[]]);
  checkLinear(t,image,(x,y)=>expected(x,y,options,bounces),{options,bounces},108*68*3);
  return image;
}

function unchanged(image,baseline){
  for(const [key,channels,x0,y0,width] of [['rgba',4,0,0,320],['hdr',3,region[0],region[1],region[2]-region[0]]]){
    const actual=image[key],expected=baseline[key];
    assert.equal(actual.length,expected.length);
    let changed=0,max=0,sum=0,where;
    for(let i=0;i<actual.length;i++){
      if(actual[i]===expected[i])continue;
      const delta=Math.abs(actual[i]-expected[i]);
      changed++;sum+=delta;
      if(delta>max){
        const pixel=Math.floor(i/channels);
        max=delta;
        where={x:x0+pixel%width,y:y0+Math.floor(pixel/width),channel:i%channels,actual:actual[i],expected:expected[i]};
      }
    }
    assert.equal(changed,0,JSON.stringify({key,changed,max,mean:sum/actual.length,where}));
  }
}

test('07.03 offscreen Medium splits power between separate refracted and reflected WL targets',async t=>{
  const run=await harness(t);
  await run({source:scene(2)},async p=>{
    await p.settle();
    const baseline=await sample(t,p,2);
    const reflection=await sample(t,p,2,{rear:false});
    const transmission=await sample(t,p,2,{side:false});
    for(const [i,c] of baseline.hdr.entries()){
      assert.ok(Math.abs(c-reflection.hdr[i]-transmission.hdr[i])<.001,'branch sum');
    }
    for(const patch of [
      {slide:.57},{slide:-.48,gain:.22},{explicit:true},{ior:1.33},{ior:2.5},
      {film:true},{film:true,side:false},{film:true,rear:false,ior:2.3},
      {rear:false,side:false},{ior:1,loss:black},{ior:1,rear:false},
      {matched:true,loss:black,ior:2.37},{matched:true,loss:black,ior:1.1}
    ])await sample(t,p,2,patch);
    unchanged(await sample(t,p,2),baseline);
  });
});

test('07.03 one segment preserves Fresnel transmission but cannot reach the reflection target',async t=>{
  const run=await harness(t);
  await run({source:scene(1)},async p=>{
    const baseline=await sample(t,p,1);
    unchanged(await sample(t,p,1,{side:false}),baseline);
    unchanged(await sample(t,p,1,{film:true,slide:.52}),baseline);
    await sample(t,p,1,{rear:false,film:true});
  });
});

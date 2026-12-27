import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// The camera and mirror are inside A. Sunlight reaches each sample from
// +X and the mirror sends the eye ray towards +Z. The front and rear
// panels terminate reflected and transmitted paths with different colours.
const scene=`
use s from "std/stock"
use f from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:2,
  rayOriginSolids:2,rayOverlap:true,rayScatterSteps:4,reflectionLayers:4,
  reflectionBounces:2,reflectionBranches:1,rayTriangles:32,curve:"linear"}
input overlap:bool=false
input sheet:bool=false
input width:f32=1.5
input glass:f32=1.7
input pane:f32=2.5
input diffuse:bool=false
input daylight:vec3=vec3(3.6,3.1,3.2)
uniform film:vec4=vec4(0.0)
mesh Cell {crease(45deg);f.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}}
material First medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,ior:f.tint.w,rough:0.0,
    scattering:vec3(0.24,0.017,0.1),absorption:vec3(0.03,0.03,0.05),phase:-0.33}}
}
material Second medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,ior:f.tint.w,rough:0.0,
    scattering:vec3(0.01,0.31,0.17),absorption:vec3(0.07,0.02,0.01),phase:0.15}}
}
material Film medium {
  surface(f){
    let loss=vec3(0.24,0.11,0.42)
    return Medium{normal:f.normal,ior:film.x,thickness:film.y,rough:0.0,
      scattering:film.z*loss,absorption:(1.0-film.z)*loss}
  }
}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.11,0.07,0.21)
  place s.Panel with Silver at transform(vec3(0.0,0.0,10.0),yaw(180deg),vec3(8.0)) radiance vec3(0.22,0.18,0.09)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(1.0,0.0,0.0),color:daylight,ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  film=vec4(pane,width,if diffuse {1.0} else {0.0},0.0)
  draw Cell with First at transform(vec3(0.0,0.0,1.0),NO_ROTATION,vec3(2.25,3.5,5.0)) tint vec4(1.0,1.0,1.0,glass)
  if overlap {
    draw Cell with Second at transform(vec3(0.0,0.0,5.5),NO_ROTATION,vec3(4.0,3.5,2.5)) tint vec4(1.0,1.0,1.0,glass)
  }
  if sheet {
    draw s.Panel with Film at transform(vec3(0.0,0.0,3.0),yaw(180deg),vec3(8.0))
  }
}`;

const rect=[130,70,190,110],channels=60*40*3;
const base={overlap:false,sheet:false,width:1.5,glass:1.7,pane:2.5,diffuse:false,daylight:[3.6,3.1,3.2]};
const A={edge:2.25,haze:[.24,.017,.1],loss:[.27,.047,.15],phase:-.33};
const B={edge:4,haze:[.01,.31,.17],loss:[.08,.33,.18],phase:.15};
const front=[.11,.07,.21],rear=[.22,.18,.09],filmLoss=[.24,.11,.42];
function fresnel(a,b,ci,ct){
  return .5*(((a*ci-b*ct)/(a*ci+b*ct))**2+((a*ct-b*ci)/(a*ct+b*ci))**2);
}
const phi=t=>-Math.expm1(-t)/t;

// Independent plane geometry and closed-form geometric series. With a
// lateral sun, each midpoint moves dx*dt closer to the light. The ratio
// between consecutive cells is exp(-loss*(1-dx)*dt). No ray queries.
function reference(x,y,{overlap,sheet,width,glass,pane,daylight}){
  const u=(x-159.5)/450,v=(89.5-y)/450;
  const dz=1/Math.hypot(1,u,v),dx=u*dz,sin2=1-dz*dz;
  const transmitted=b=>Math.sqrt(1-sin2*(glass/b)**2);
  const R=fresnel(glass,1,dz,transmitted(1));
  const pass=1-fresnel(glass,1,1,1);
  return daylight.map((sun,k)=>{
    let X=2*u,power=1,result=0;
    function region(m,dzSpan,extra=0){
      const D=dzSpan/dz,sigma=m.loss[k],q=sigma*D;
      const g=m.phase,h=1.55*g-.55*g**3;
      const phase=(1-h*h)/(1-h*dx)**2;
      const beam=pass*Math.exp(-sigma*(m.edge-X-dx*D/8)-extra);
      const integral=D*phi(q/4)*phi(q*(1-dx))/phi(q*(1-dx)/4);
      result+=power*sun*.25*phase*m.haze[k]*beam*integral;
      power*=Math.exp(-q);
      X+=dx*D;
    }
    const start=.004;
    if(sheet){
      region(A,3-start);
      const ct=transmitted(pane),r=fresnel(glass,pane,dz,ct);
      // The one split is spent at the film. Its reflected child returns
      // through A. Only the continuation is attenuated inside the film.
      const savedX=X,savedPower=power;
      power*=r;
      region(A,3);
      result+=power*front[k];
      const thickness=width/ct;
      X=savedX+dx*(glass/pane)*thickness;
      power=savedPower*(1-r)*Math.exp(-filmLoss[k]*thickness);
      region(A,3-width);
      return result+power*(1-R)*rear[k];
    }
    if(overlap){
      // Equal indices remove Fresnel terms at all internal boundaries.
      // +Z sees B on [3,8], even when A ends at 6. The return enters A
      // at 6 and remains in A when B ends at 3. In the returning overlap,
      // each solar connection traverses A and then the outer strip of B.
      region(A,3-start);
      region(B,3);
      region(B,2);
      result+=power*(1-R)*rear[k];
      power*=R;
      region(B,2);
      region(A,3,B.loss[k]*(B.edge-A.edge));
      region(A,3);
    }else{
      region(A,6-start);
      result+=power*(1-R)*rear[k];
      power*=R;
      region(A,6);
    }
    return result+power*front[k];
  });
}

test('07.03 interior scattering follows overlap priority, return paths and suspended finite films',async t=>{
  const run=await harness(t);
  let extinctionOnly;
  await run({source:scene},async page=>{
    await page.settle();
    async function measure(patch){
      const opts={...base,...patch};
      await page.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
      const frame=await linearFrame(page,rect);
      assert.deepEqual(await page.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),
        [16+(opts.overlap?12:0)+(opts.sheet?2:0),[]]);
      checkLinear(t,frame,(x,y)=>reference(x,y,opts),patch,channels);
      return frame.hdr;
    }
    const initial=await measure({});
    await measure({daylight:[0,0,0]});
    // At index 1.7 a reciprocal-multiply can round n/n below one. A
    // spurious split at entry then steals the one real reflection at Z=8.
    const crossed=await measure({overlap:true});
    extinctionOnly=await measure({overlap:true,daylight:[0,0,0]});
    assert.ok(crossed.some((x,i)=>Math.abs(x-initial[i])>.05));
    await measure({overlap:true,glass:1});
    await measure({overlap:true,glass:2.2});
    const film=await measure({sheet:true});
    assert.deepEqual(await measure({sheet:true,diffuse:true}),film);
    await measure({sheet:true,pane:1.05,width:.4});
    await measure({sheet:true,pane:1.05,width:2.65,diffuse:true});
    assert.deepEqual(await measure({}),initial);
  });

  // Keep the sun on but omit the integration option. Matching the dark
  // control requires the same real reflected branch at the exterior face.
  const noScatter=scene.replace('rayScatterSteps:4,','');
  assert.notEqual(noScatter,scene);
  await run({source:noScatter},async page=>{
    await page.settle();
    await page.ev('wl.io.write({overlap:true});wl.step(1)');
    const frame=await linearFrame(page,rect);
    const opts={...base,overlap:true,daylight:[0,0,0]};
    checkLinear(t,frame,(x,y)=>reference(x,y,opts),{overlap:true,glass:1.7,scatter:false},channels);
    assert.deepEqual(frame.hdr,extinctionOnly);
    assert.deepEqual(await page.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[28,[]]);
  });
});

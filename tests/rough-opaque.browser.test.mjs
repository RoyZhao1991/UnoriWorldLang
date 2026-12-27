import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// The eye sees only the first mirror. A 45-degree off-camera mirror at
// Z=X+5 folds the ray onto a chart perpendicular to X, with no other light.
const scene=`use s from "std/stock"
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:2,rayMaterials:true,rayTriangles:6,curve:"linear"}
input first:f32=0.0
input second:f32=0.0
input gain:f32=1.0
uniform finish:vec2=vec2(0.0)
uniform power:f32=1.0
material Front {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:finish.x,albedo:vec3(1.0)}}
}
material Fold {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:finish.y,albedo:vec3(1.0)}}
}
material Chart {
  surface(f){
    let a=6.5*(f.world.z-5.0)+3.1*f.world.y
    let color=vec3(0.35+0.22*cos(a),0.31+0.22*cos(5.0*f.world.y),0.52)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:color*power}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Front at Transform{}
  place s.Panel with Fold at transform(vec3(0.0,0.0,5.0),yaw(135deg),vec3(12.0,12.0,1.0))
  place s.Panel with Chart at transform(vec3(4.0,0.0,5.0),yaw(-90deg),vec3(16.0,16.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  finish=vec2(first,second)
  power=gain
}`;
const area=[130,67,190,113],channels=60*46*3;
const unit=v=>{const length=Math.hypot(...v);return v.map(c=>c/length);};
const cos45=Math.SQRT1_2;

// Fix the 8-sample strata and per-pixel phases independently of the
// production sampler. The two mirrors have analytic tangent frames, with
// local Z normal to each plane. The second mirror permutes radial strata.
function angle(x,y,event,k){
  let bits=1973*x+9277*y+26699*event+1013;
  bits=Math.imul(bits^(bits>>>16),0x85ebca77);
  bits=Math.imul(bits^(bits>>>13),0xc2b2ae3d);
  return 2*Math.PI*((bits>>>12)/2**20+(k-(event?1:0))*(Math.sqrt(5)-1)/2);
}
function turn(local,rough,x,y,lane,fold){
  const [a,b,c]=local;
  if(!rough)return {direction:[a,b,-c],weight:1};
  const k=fold?[5,2,1,0,6,3,4,7][lane]:lane;
  const alpha=rough**2,phi=angle(x,y,fold?17:0,k);
  // The solid angle of a cap is proportional to its height. Solve for
  // the polar angle of this stratum, then unstretch the normal bisector.
  const [u,v,w]=unit([-alpha*a,-alpha*b,-c]);
  const theta=Math.acos(1-(1+w)*(k+.5)/8);
  const normal=unit([alpha*(u+Math.sin(theta)*Math.cos(phi)),
    alpha*(v+Math.sin(theta)*Math.sin(phi)),w+Math.cos(theta)]);
  const projection=a*normal[0]+b*normal[1]+c*normal[2];
  const direction=local.map((component,i)=>component-2*projection*normal[i]);
  assert.ok(-c>0&&direction[2]>0);
  const lambda=z=>(Math.hypot(1,alpha*Math.tan(Math.acos(z)))-1)/2;
  const mask=(1+lambda(-c))/(1+lambda(-c)+lambda(direction[2]));
  const r=Math.max(0,(rough-.15)/.7);
  return {direction,weight:mask*(1-r*r*(3-2*r))};
}

function expected(x,y,{first,second,gain}){
  const u=(x-159.5)/900,v=(89.5-y)/900;
  const incident=unit([u,v,-1]),rgb=[0,0,0];
  for(let lane=0;lane<8;lane++){
    const front=turn(incident,first,x,y,lane,false);
    const [a,b,c]=front.direction;
    // Primary surface origin includes the eye-depth scaled .004 bias.
    const t=(5+2*u-.004)/(c-a);
    const X=2*u+t*a,Y=2*v+t*b;
    assert.ok(t>0&&X<4&&Math.abs(X)<6*cos45&&Math.abs(Y)<6);
    const fold=turn([b,(a+c)*cos45,(a-c)*cos45],second,x,y,lane,true);
    const [e,f,g]=fold.direction;
    const distance=(4-X)/((f+g)*cos45);
    const z=X+distance*(f-g)*cos45,h=Y+distance*e;
    assert.ok(distance>0&&Math.abs(z)<8&&Math.abs(h)<8);
    const light=gain*front.weight*fold.weight/8;
    rgb[0]+=light*(.35+.22*Math.cos(6.5*z+3.1*h));
    rgb[1]+=light*(.31+.22*Math.cos(5*h));
    rgb[2]+=light*.52;
  }
  return rgb;
}

test('07.03 independent primary and off-camera rough mirrors resolve a chart through a 45-degree fold',async t=>{
  const run=await harness(t);
  let sharp;
  await run({source:scene},async p=>{sharp=await linearFrame(p,area);});
  const source=scene.replace('cinema {','cinema {rayRoughSamples:8,');
  await run({source},async p=>{
    const render=async(first=0,second=0,gain=1)=>{
      const settings={first,second,gain};
      await p.ev('wl.io.write('+JSON.stringify(settings)+');wl.step(1)');
      const frame=await linearFrame(p,area);
      checkLinear(t,frame,(x,y)=>expected(x,y,settings),settings,channels);
      assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),[6,[]]);
      return frame;
    };
    const baseline=await render();
    assert.ok(baseline.rgba.equals(sharp.rgba));
    assert.deepEqual(baseline.hdr,sharp.hdr);
    const front=await render(.125),fold=await render(0,.125);
    const both=await render(.125,.125);
    for(const result of [front,fold,both]){
      const changed=result.hdr.filter((c,i)=>Math.abs(c-baseline.hdr[i])>.025).length;
      assert.ok(changed>channels/4);
    }
    assert.ok(!front.rgba.equals(fold.rgba));
    await render(.0625,.1875);
    const dark=await render(.125,.125,0);
    assert.ok(dark.hdr.every(c=>c===0));
    assert.ok((await render(.125,.125)).rgba.equals(both.rgba));
    assert.ok((await render()).rgba.equals(sharp.rgba));
  });
});

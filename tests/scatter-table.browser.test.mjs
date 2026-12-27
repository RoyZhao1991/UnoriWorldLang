import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// The eye sees only a silver mirror. Behind the eye the reflected path crosses
// Z=4..6 and terminates on a black card. An opaque shutter at X=.65 can
// intercept the lamps without touching a viewing ray. Every contributing
// sphere covers the full viewing segment, including the outermost pixels.
const source=table=>`
use s from "std/stock"
use f from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  rayScatterSteps:8,reflectionLayers:2,rayTriangles:18,curve:"linear"
  ${table?'lights:"lamps",lightCount:"used"':''}
}
input used:i32=1
input slot:i32=0
input atZ:f32=5.0
input reach:f32=3.5
input rgb:vec3=vec3(4.5,2.2,1.5)
input multi:bool=false
input shutter:bool=false
fn primary()->vec3{return vec3(1.25,0.1,atZ)}
const GREEN:vec3=vec3(1.32,-0.42,4.8)
const BLUE:vec3=vec3(1.41,0.19,9.0)
${table?`
state lamps:[vec4;8192]=[vec4(0.0);8192]
on tick(_dt){
  for i in 0..used{
    // Bright decoys are out of range on different spatial axes.
    let b=if i%3==0 {vec3(25.0,0.0,5.0)} else {if i%3==1 {vec3(0.0,-26.0,5.0)} else {vec3(0.0,0.0,37.0)}}
    lamps[2*i]=vec4(b,0.12)
    lamps[2*i+1]=vec4(100.0)
    if i==slot{
      lamps[2*i]=vec4(primary(),reach)
      lamps[2*i+1]=vec4(rgb,0.0)
    }else if multi && i==slot+1{
      lamps[2*i]=vec4(GREEN,3.5)
      lamps[2*i+1]=vec4(0.0,5.0,0.0,0.0)
    }else if multi && i==slot+33{
      lamps[2*i]=vec4(BLUE,7.5)
      lamps[2*i+1]=vec4(0.0,0.0,32.0,0.0)
    }
  }
}
on start {lamps[0]=vec4(primary(),reach);lamps[1]=vec4(rgb,0.0)}`:''}
mesh Cell {crease(45deg);f.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Glass medium two_sided {
  surface(h){return Medium{normal:h.normal,boundary:true,ior:1.25,rough:0.0,
    scattering:vec3(0.16,0.24,0.32),absorption:vec3(0.05,0.02,0.07),phase:0.16}}
}
material Silver {
  surface(h){return Surface{normal:h.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}
}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0)) radiance vec3(0.0)
  place Cell with Glass at transform(vec3(0.0,0.0,5.0),NO_ROTATION,vec3(8.0,7.0,1.0))
  place s.Panel with Silver at transform(vec3(0.0,0.0,14.0),quat(0.0,1.0,0.0,0.0),vec3(6.0)) radiance vec3(0.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.049989587}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  if shutter{
    draw s.Panel with Silver at transform(vec3(0.65,0.0,6.5),yaw(90deg),vec3(8.0,4.0,1.0)) radiance vec3(0.0)
  }
  ${table?'':`if slot<used{light{at:primary(),color:rgb,radius:reach}}
  if multi && slot+1<used{light{at:GREEN,color:vec3(0.0,5.0,0.0),radius:3.5}}
  if multi && slot+33<used{light{at:BLUE,color:vec3(0.0,0.0,32.0),radius:7.5}}`}
}`;

const defaults={used:1,slot:0,atZ:5,reach:3.5,rgb:[4.5,2.2,1.5],multi:false,shutter:false};
const external={used:65,slot:64,atZ:9,reach:7.5,rgb:[23,15,31]};
const triple={multi:true,slot:31,rgb:[5,0,0]};
const cases=[
  ...[1,32,33,64,65,1025,4096].map(used=>['last '+used,{used,slot:used-1}]),
  ['no active lights',{used:0}],['decoys only',{used:33,slot:33}],
  ['inner colour',{used:65,slot:32,rgb:[1,4,2]}],
  ['inner blocked',{used:33,slot:32,shutter:true}],
  ['external',external],['external half',{...external,rgb:[11.5,7.5,15.5]}],
  ['external reduced range',{...external,reach:5.75}],['external blocked',{...external,shutter:true}],
  ...[65,64,33,32,31].map(used=>['prefix '+used,{...triple,used}]),
  ['restore prefix 65',{...triple,used:65}]
];
// Double-precision reference for the mirror and a plane-parallel slab.
// The light path to a point outside the glass crosses only its far face.
function pass(a,b,ci){
  const ct2=1-(a/b)**2*(1-ci*ci);
  if(ct2<=0)return 0;
  const ct=Math.sqrt(ct2);
  return 1-.5*(((a*ci-b*ct)/(a*ci+b*ct))**2+((a*ct-b*ci)/(a*ct+b*ci))**2);
}
function reference({slot,used,multi,shutter,atZ,reach,rgb}){
  const lights=[];
  if(slot<used)lights.push([1.25,.1,atZ,reach,rgb]);
  if(multi&&slot+1<used)lights.push([1.32,-.42,4.8,3.5,[0,5,0]]);
  if(multi&&slot+33<used)lights.push([1.41,.19,9,7.5,[0,0,32]]);
  const loss=[.21,.26,.39],scatter=[.16,.24,.32],k=.16*(1.55-.55*.16**2);
  return (x,y)=>{
    const sum=[0,0,0];
    if(shutter||!lights.length)return sum;
    const u=(x-159.5)/3600,v=(89.5-y)/3600,ci=1/Math.hypot(u,v,1);
    const dx=u*ci/1.25,dy=v*ci/1.25,dz=Math.sqrt(1-dx*dx-dy*dy);
    const dt=2/(dz*8),entry=pass(1,1.25,ci);
    for(let j=0;j<8;j++){
      const s=(j+.5)*dt;
      // The reflected ray starts .004 above the mirror.
      const X=5.996*u+dx*s,Y=5.996*v+dy*s,Z=4+dz*s;
      for(const [lx,ly,lz,r,c] of lights){
        const D=Math.hypot(lx-X,ly-Y,lz-Z);
        assert.ok(D<r,'a point must illuminate the entire integration interval');
        const mu=(dx*(lx-X)+dy*(ly-Y)+dz*(lz-Z))/D;
        const gain=(1-k*k)/(1-k*mu)**2;
        const fall=(1-(D/r)**4)**2/(D*D+.35);
        const cosine=(lz-Z)/D,travel=lz>6?(6-Z)/cosine:D;
        const T=lz>6?pass(1.25,1,cosine):1;
        for(let a=0;a<3;a++){
          const weight=Math.exp(-loss[a]*(j*dt+travel))*(-Math.expm1(-loss[a]*dt))/loss[a];
          sum[a]+=.25*entry*gain*fall*T*c[a]*scatter[a]*weight;
        }
      }
    }
    return sum;
  };
}
const sha=x=>createHash('sha256').update(x).digest('hex');
test('07.03 volumetric light tables match local points across masks, media and active prefixes',async t=>{
  const run=await harness(t),points=[];
  for(const table of [false,true])await run({source:source(table)},async p=>{
    await p.settle();
    let priorBins=0;
    for(const [i,[label,patch]] of cases.entries()){
      const spec={...defaults,...patch};
      await p.ev('wl.io.write('+JSON.stringify(spec)+');wl.step(1)');
      const frame=await linearFrame(p,[0,0,320,180]);
      const [stats,...health]=await p.ev('[wl.world.cinema.stats,wl.renderScale,wl.lost,wl.trap,wl.renderer.errors]');
      assert.deepEqual(health,[1,0,null,[]]);
      assert.equal(stats.extraLights??0,table?spec.used:0);
      assert.equal(stats.rayTriangles,spec.shutter?18:16);
      const bins=stats.rayLightBins??0;
      assert.equal(bins>priorBins,table&&spec.used>32,label);
      priorBins=bins;
      const match={rgba:sha(frame.rgba),hdr:sha(new Float32Array(frame.hdr))};
      if(!table)points.push(match);
      else{
        assert.deepEqual(match,points[i],label);
        checkLinear(t,frame,reference(spec),{label,used:spec.used,bins,...match},320*180*3);
      }
    }
  });
});

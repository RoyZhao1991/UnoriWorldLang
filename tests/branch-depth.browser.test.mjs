import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const head=(bounces,branches,layers)=>`use s from "std/stock"
program "07.03 · Glass cavities" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,curve:"linear",rayMaterials:true,rayMedia:true,rayTriangles:20,
  reflectionBounces:${bounces},reflectionBranches:${branches},reflectionLayers:${layers}}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
sky(_d){return vec3(0.0)}`;
const black=`sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}`;

// Four corners in the XZ plane turn the centre ray +Z,+X,-Z,-X,+Z.
// The first outbound ray sees the back of the fourth, one-sided pane.
// Every transmission exits a finite slab before hitting its own UV chart.
const square=(bounces,branches,layers)=>`${head(bounces,branches,layers)}
input veil:bool=false
input fourth:bool=true
input ior:f32=24.0
uniform indexOfGlass:f32=24.0
material Pane medium {
  surface(f){
    return Medium{normal:f.normal,rough:0.0,ior:indexOfGlass,absorption:f.tint.xyz,thickness:f.tint.w}
  }
}
material Chart {
  surface(f){
    let power=0.32+0.46*f.uv.x+0.22*f.uv.y
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:power*f.tint.xyz}
  }
}
material Veil blend {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.72,0.06,0.93),opacity:0.58}
  }
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(0.10,0.068,1.0))
  let glass=vec3(5.6,3.0,1.0)
  place s.Panel with Pane at transform(vec3(0.0,0.0,14.0),yaw(135deg),glass) tint vec4(0.19,0.02,0.13,0.42)
  place s.Panel with Pane at transform(vec3(8.0,0.0,14.0),yaw(-135deg),glass) tint vec4(0.08,0.18,0.03,0.63)
  place s.Panel with Pane at transform(vec3(8.0,0.0,6.0),yaw(-45deg),glass) tint vec4(0.02,0.21,0.12,0.84)
  place s.Panel with Pane at transform(vec3(0.0,0.0,6.0),yaw(45deg),glass) tint vec4(0.12,0.05,0.23,1.05)
  let size=vec3(5.8,3.6,1.0)
  place s.Panel with Chart at transform(vec3(0.0,0.0,17.0),yaw(180deg),size) tint vec4(0.86,0.08,0.14,1.0)
  place s.Panel with Chart at transform(vec3(11.0,0.0,14.0),yaw(-90deg),size) tint vec4(0.09,0.79,0.21,1.0)
  place s.Panel with Chart at transform(vec3(8.0,0.0,3.0),NO_ROTATION,size) tint vec4(0.12,0.33,0.73,1.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.124837620}
  ${black}
  indexOfGlass=ior
  let size=vec3(5.8,3.6,1.0)
  if fourth{
    draw s.Panel with Chart at transform(vec3(-3.0,0.0,6.0),yaw(90deg),size) tint vec4(0.85,0.53,0.2,1.0)
  }
  if veil{
    draw s.Panel with Veil at transform(vec3(10.55,0.0,14.0),yaw(-90deg),size)
  }
}`;

function fresnel(c,n){
  const q=Math.sqrt(n*n-1+c*c);
  return .5*(((c-q)/(c+q))**2+((n*n*c-q)/(n*n*c+q))**2);
}
const targets=[[.86,.08,.14],[.09,.79,.21],[.12,.33,.73],[.85,.53,.2]];
const loss=[[.19,.02,.13],[.08,.18,.03],[.02,.21,.12],[.12,.05,.23]];
const region=[130,72,190,108];

// Unfold the square. The nth hit is at axial distance (15.996+8n)/(1-s)
// from the biased virtual eye. Local transverse axes cycle +X,-Z,-X,+Z.
// In this frame the pane is always z=x. An exit restores the initial slope,
// leaving the usual parallel-slab offset thickness * (1-cos(i)/(n*cos(t))).
function squarePower(x,y,count,layers,{ior,veil,fourth}){
  const u=(x-159.5)/1440,v=(89.5-y)/1440,norm=Math.hypot(1,u,v);
  const result=[0,0,0];
  let power=1;
  for(let j=0;j<count;j++){
    const k=j%4,s=j%2?-u:u,L=15.996+8*j,hit=L/(1-s);
    assert.ok(Math.abs(hit*s)*Math.SQRT2<2.8&&Math.abs(hit*v)<1.5);
    const c=(1-s)/(Math.SQRT2*norm),F=fresnel(c,ior);
    const q=Math.sqrt(ior*ior-1+c*c),w=.21*(k+2);
    const offset=w*(1-c/q)/Math.SQRT2,path=w*ior/q;
    const px=(L+3)*s-offset*(1+s),py=(L+3)*v-offset*v;
    const a=.5-px/5.8,b=.5-py/3.6;
    assert.ok(a>0&&a<1&&b>0&&b<1);
    const filtered=veil&&k===1;
    // The second layer can cut this transmission, never the reflected
    // child already launched by the first layer, nor another corner.
    if((k!==3||fourth)&&(!filtered||layers>=2)){
      for(let i=0;i<3;i++){
        const chart=targets[k][i]*(.32+.46*a+.22*b);
        const light=filtered?.58*[.72,.06,.93][i]+.42*chart:chart;
        result[i]+=power*(1-F)*Math.exp(-path*loss[k][i])*light;
      }
    }
    power*=F;
  }
  return result;
}

test('07.03 eight glass segments unwind seven saved transmissions with independent layer limits',async t=>{
  const run=await harness(t);
  const images=[];
  for(const [bounces,branches,layers] of [[7,128,1],[8,6,1],[8,128,1],[8,128,2]]){
    const count=Math.min(bounces,branches+1);
    await run({source:square(bounces,branches,layers)},async p=>{
      const patches=count<8?[{}]:[{}, {veil:true}, {fourth:false}, {ior:1.52,veil:true}];
      for(const patch of patches){
        const opts={ior:24,veil:false,fourth:true,...patch};
        await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
        const frame=await linearFrame(p,region);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),16+2*Number(opts.veil)+2*Number(opts.fourth));
        assert.equal(await p.ev('wl.renderer.errors.length'),0);
        checkLinear(t,frame,(x,y)=>squarePower(x,y,count,layers,opts),
          {bounces,branches,layers,patch},60*36*3);
        if(patch===patches[0])images.push(frame.hdr);
      }
    });
  }
  const [seven,limited,eight,extraLayer]=images;
  for(let i=0;i<seven.length;i++){
    assert.ok(Math.abs(seven[i]-limited[i])<.0005,'six splits permit seven segments');
    assert.ok(Math.abs(eight[i]-extraLayer[i])<.0005,'an unused layer changed the image');
    if(i%3===0)assert.ok(eight[i]-seven[i]>.012,'eighth segment lost its red contribution');
  }
});

// The square reaches maximum depth but needs only seven splits. Four
// parallel, two-sided sheets can actually exhaust a 128-split budget.
// Limit the expensive trace to a small patch of mirror, about 30x20 pixels.
// A one-sided, fully opaque blend card is invisible on the way in and catches
// every return before it can reach the mirror. All pieces are authored in WL.
const stack=branches=>`${head(8,branches,4)}
material Pane medium two_sided {
  surface(f){return Medium{normal:f.normal,rough:0.0,ior:3.0,thickness:0.16}}
}
material Catch blend {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.83,0.03,0.22),opacity:1.0}
  }
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(0.125,0.085,1.0))
  let size=vec3(4.0,3.6,1.0)
  place s.Panel with Catch at transform(vec3(0.0,0.0,3.0),NO_ROTATION,size)
  for i in 0..4{
    place s.Panel with Pane at transform(vec3(0.0,0.0,4.0+f32(i)),NO_ROTATION,size)
  }
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,8.0),yaw(180deg),size) tint vec4(0.07,0.79,0.55,1.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.37069590}
  ${black}
}`;

// Enumerate the entire unbudgeted tree once. Each sheet exit restores the
// incident direction. Reflections reverse only Z, so the Fresnel power is
// the same at every visit. Each leaf contributes F^r (1-F)^t at its card
// exactly when its last reflection's preorder number fits the pixel budget.
function enumerate(){
  const leaves=[];
  let order=0;
  function visit(i,d,path,r,last){
    if(i<0||i>=4){
      leaves.push({path,r,t:path.length-r,last,near:i<0});
      return;
    }
    if(r<7)visit(i-d,-d,path+'R',r+1,++order);
    visit(i+d,d,path+'T',r,last);
  }
  visit(0,1,'',0,0);
  return leaves;
}
const tree=enumerate(),near=[.83,.03,.22],far=[.07,.79,.55];
function stackPower(x,y,limit){
  const F=fresnel(1/Math.hypot(1,(x-159.5)/480,(y-89.5)/480),3);
  let a=0,b=0;
  for(const leaf of tree){
    if(leaf.last>limit)continue;
    const energy=F**leaf.r*(1-F)**leaf.t;
    if(leaf.near)a+=energy;else b+=energy;
  }
  return near.map((c,i)=>c*a+far[i]*b);
}

test('07.03 four parallel panes use exactly 128 of 635 possible secondary reflections',async t=>{
  const run=await harness(t),rect=[150,84,170,96];
  assert.equal(tree.length,636);
  assert.equal(tree.find(leaf=>leaf.last===128).path,'TTRTT');
  const images=[];
  for(const limit of [127,128]){
    await run({source:stack(limit)},async p=>{
      const frame=await linearFrame(p,rect);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),14);
      assert.equal(await p.ev('wl.renderer.errors.length'),0);
      checkLinear(t,frame,(x,y)=>stackPower(x,y,limit),{limit},20*12*3);
      images.push(frame.hdr);
    });
  }
  // Number 128 transmits twice, reflects at pane three and transmits
  // twice on the return. It contributes to the near card only. The
  // remaining primary transmission must survive even with no slots left.
  const [before,after]=images;
  for(let y=84;y<96;y++)for(let x=150;x<170;x++){
    const F=fresnel(1/Math.hypot(1,(x-159.5)/480,(y-89.5)/480),3);
    for(let k=0;k<3;k++){
      const i=((y-84)*20+x-150)*3+k;
      const delta=after[i]-before[i];
      assert.ok(Math.abs(delta-near[k]*F*(1-F)**4)<.001,'wrong 128th contribution');
    }
  }
});

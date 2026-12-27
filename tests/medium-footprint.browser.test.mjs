import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const scene=readFileSync(new URL('../acceptance/07/mirror-medium.wl',import.meta.url),'utf8');
const rect=[122,64,198,116];
const samples=(rect[2]-rect[0])*(rect[3]-rect[1])*3;
const cases=[
  {tilt:.29,ior:1.5,thickness:0},
  {tilt:-.43,ior:1.8,thickness:2.1},
  {tilt:.35,ior:1.5,thickness:12.5},
  {tilt:-.29,ior:1,thickness:.95},
];

// Unfold the primary mirror into a pinhole at z=-2 plus the .004 ray bias.
// Evaluate three complete paths, without using renderer ray differentials.
const along=(p,d,t)=>p.map((a,i)=>a+t*d[i]);
function trace(x,y,{tilt,ior,thickness}){
  const u=(x-159.5)/180,v=(89.5-y)/180;
  const d=[u,v,1].map(a=>a/Math.hypot(u,v,1));
  const n=[-Math.sin(tilt),0,-Math.cos(tilt)];
  const ci=-n[0]*d[0]-n[2]*d[2],ct=Math.sqrt(1-(1-ci*ci)/(ior*ior));
  const entry=along([0,0,-1.996],d,-10.996*n[2]/ci);
  const inside=along(d.map(a=>a/ior),n,ci/ior-ct);
  const distance=Math.min((14-entry[2])/inside[2],thickness>0?thickness/ct:Infinity);
  const exit=along(entry,inside,distance);
  const target=along(exit,d,(14-exit[2])/d[2]);
  const rs=(ci-ior*ct)/(ci+ior*ct),rp=(ior*ci-ct)/(ior*ci+ct);
  assert.ok(Math.abs(entry[0]/n[2])<5&&Math.abs(entry[1])<3);
  assert.ok(Math.abs(target[0])<8.5&&Math.abs(target[1])<5);
  return {entry,target,distance,power:1-(rs*rs+rp*rp)/2};
}

function reference(x,y,options,plane,filter){
  const hit=trace(x,y,options);
  const delta=p=>p[plane].map((a,i)=>a-hit[plane][i]);
  const dx=delta(trace(x+1,y,options)),dy=delta(trace(x,y+1,options));
  const span=Math.max(Math.hypot(...dx),Math.hypot(...dy));
  if(plane==='target')return [4*dx[0],-4*dy[1],3*span+4*dx[1]].map(a=>a*hit.power);
  // Each downsampled stripe pair contains one opaque and one transparent
  // texel, so every mip except level zero has alpha 128/255.
  let alpha=128/255;
  if(filter==='nearest'){
    // Local X is reversed on the back-facing panel. A small UV offset
    // keeps the complete comparison region clear of exact texel edges.
    const texel=((.5-hit.entry[0]/(10*Math.cos(options.tilt)))*24+.015)*64;
    assert.ok(Math.abs(texel-Math.round(texel))>.002);
    alpha=1-Math.floor(texel)%2;
  }
  return [dx[0],-dy[1],span].map(a=>.75*hit.power*Math.exp(-hit.distance*(2*a+.1*alpha)));
}

const stripes=`texture Stripes[64,64] mipmap repeat {
  for i in 0..32 {rect(vec2(f32(i)*2.0,0.0),vec2(1.0,64.0),vec4(1.0),0.0)}
}
`;
for(const [plane,filter] of [['target',null],['entry','mipmap'],['entry','nearest']]){
  test('07.03 reflected glass preserves '+(plane==='target'?'refracted receiver gradients':'material gradients and transformed UV filtering with '+filter),async t=>{
    const run=await harness(t);
    const glow=plane==='target'?'vec3(4.0*f.worldDx.x,-4.0*f.worldDy.y,3.0*f.pixelSpan+4.0*f.worldDx.y)':'vec3(0.75)';
    let source=scene.replace(/material Chart [^]*?\nsky\(/,`material Chart {
      surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:${glow}}}
    }
    sky(`);
    if(plane==='entry'){
      source=source.replace('material Glass medium',stripes.replace('mipmap',filter)+'material Glass medium')
        .replace('absorption:f.tint.xyz','absorption:2.0*vec3(f.worldDx.x,-f.worldDy.y,f.pixelSpan)+vec3(0.1*sample2d(Stripes,f.uv*24.0+vec2(0.015)).w)');
    }
    await run({source},async p=>{
      for(const options of cases){
        await p.ev('wl.io.write('+JSON.stringify({animate:false,absorption:[0,0,0],...options})+');wl.step(1)');
        const frame=await linearFrame(p,rect);
        checkLinear(t,frame,(x,y)=>reference(x,y,options,plane,filter),{plane,filter,...options},samples);
      }
    });
  });
}

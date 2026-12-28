// A transparent, index-matched second pane is optically neutral both at
// and just beyond the virtual exit of a finite refracting slab.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const source=(sampled,coverage)=>`use s from "std/stock"
program "Contact between slabs" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMedia:true,rayMaterials:true,reflectionLayers:2,rayTriangles:8,
  curve:"linear"${sampled?',rayRoughSamples:2':''}}
input second:bool=false
input gap:f32=0.0
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),rough:0.0,metal:1.0}}
}
material Plate medium {
  surface(f){return Medium{normal:f.normal,ior:f.tint.x,rough:0.0,thickness:f.tint.y${coverage==='full'?'':',coverage:f.tint.w'}${coverage==='first'?',absorption:vec3(f.tint.z)':''}}}
}
material Card {
  surface(f){
    let c=vec3(0.5+0.05*f.world.x,0.5+0.075*f.world.y,0.5)
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:c}
  }
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let back=quat(0.0,1.0,0.0,0.0)
  let size=vec3(15.0,9.0,1.0)
  draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  draw s.Panel with Plate at transform(vec3(0.0,0.0,3.004),back,size) tint vec4(1.5,1.0,0.0,0.5)
  if second {
    draw s.Panel with Plate at transform(vec3(0.0,0.0,4.004+gap),back,size) tint vec4(${coverage==='first'?'1.35,0.5,2.0,0.0':'1.0,0.5,0.0,0.5'})
  }
  draw s.Panel with Card at transform(vec3(0.0,0.0,6.004),back,size)
}`;

// The virtual eye is at -1.996. Along the optical axis, a covered
// sample travels five air units, one glass unit, then two air units.
// Uncovered samples advance eight air units. Only the entrance of the
// finite slab consumes Fresnel energy in the authored sheet model.
function reference(x,y,coverage){
  const u=(x-159.5)/180,v=(89.5-y)/180;
  const ci=1/Math.hypot(1,u,v),n=1.5,ct=Math.sqrt(1-(1-ci*ci)/(n*n));
  const s=(ci-n*ct)/(ci+n*ct),p=(n*ci-ct)/(n*ci+ct);
  const transmission=1-.5*(s*s+p*p);
  const distance=7+ci/(n*ct);
  const fraction=coverage==='full'?1:.5;
  return [.05*u,.075*v,0].map(d=>(1-fraction)*(.5+8*d)+fraction*transmission*(.5+distance*d));
}

// 'full' omits the coverage field entirely. In 'first' a strongly
// absorbing, refracting second pane must never enter a sample history
// because its coverage is zero. Keep both original half-pane cases first.
for(const coverage of ['half','full','first'])for(const sampled of [false,true]){
  test('07.03 touching panes restore the incident direction on the '+(sampled?'sampled':'analytic')+' path'+(coverage==='half'?'':' ('+coverage+')'),async t=>{
    const run=await harness(t);
    await run({source:source(sampled,coverage)},async p=>{
      let control;
      for(const [mode,second,gap] of [['disabled',false,0],['separated',true,.001],['contact',true,0]]){
        await p.ev('wl.io.write('+JSON.stringify({second,gap})+');wl.step(1)');
        const f=await linearFrame(p,[0,0,320,180]);
        control??=f;
        let change=0;
        for(let i=0;i<f.hdr.length;i++)change=Math.max(change,Math.abs(f.hdr[i]-control.hdr[i]));
        const hash=createHash('sha256').update(f.rgba).digest('hex');
        checkLinear(t,f,(x,y)=>reference(x,y,coverage),{mode,sampled,coverage,change,hash},172800);
        assert.ok(change<.001,'the second pane displaced the card');
      }
    });
  });
}

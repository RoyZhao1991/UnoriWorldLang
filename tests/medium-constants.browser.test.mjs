import assert from 'node:assert/strict';
import test from 'node:test';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const medium=(color,phase)=>`Medium{normal:vec3(0.0,0.0,1.0),rough:0.0,ior:1.15,boundary:true,
  absorption:vec3(0.01,0.04,0.02),scattering:${color},phase:${phase}}`;
const red=medium('vec3(0.22,0.03,0.02)','0.24');
const blue=medium('vec3(0.03,0.04,0.36)','-0.18');
const first='material Unplaced medium two_sided {surface(f){return DYES[0]}}';

// The unplaced material reads the original array first. In the nested case
// the visible material reads both the original and a reordered copy, with
// an index selected at runtime. Direct construction is the control.
function scene(kind){
  const direct=kind==='direct',nested=kind.startsWith('nested'),onlyNested=kind==='nested only';
  const arrays=direct?'':`const DYES:[Medium;2]=[${red},${blue}]
${nested?'const REVERSED:[Medium;2]=[DYES[1],DYES[0]]':''}
${onlyNested?'':first}`;
  const choose=direct?`var m=${red}
    if f.tint.x>0.5 {m=${blue}}`:onlyNested?'var m=REVERSED[1-i32(f.tint.x)]':nested?`var m=DYES[i32(f.tint.x)]
    if f.tint.x>0.5 {m=REVERSED[1-i32(f.tint.x)]}`:`var m=DYES[i32(f.tint.x)]`;
  return `use s from "std/stock"
use form from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:2,
  reflectionLayers:4,rayScatterSteps:4,rayTriangles:16,curve:"linear"}
input dye:f32=0.0
input power:f32=1.0
${arrays}
mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}}
material Glass medium two_sided {
  surface(f){
    ${choose}
    m.normal=f.normal
    return m
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0)) radiance vec3(0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.6,0.0,0.8),color:vec3(2.0)*power,ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw Cell with Glass at transform(vec3(0.0,0.0,6.0),NO_ROTATION,vec3(8.0,6.0,2.0)) tint vec4(dye,1.0,1.0,1.0)
}`;
}

test('07.03 cached and nested constant media match direct construction in the mirror',async t=>{
  const run=await harness(t);
  let control;
  for(const kind of ['direct','shared','nested','nested only'])await run({source:scene(kind)},async p=>{
    await p.settle();
    const results=[];
    for(const [dye,power] of [[0,1],[1,1],[1,0],[0,1]]){
      await p.ev('wl.io.write('+JSON.stringify({dye,power})+');wl.step(1)');
      const frame=await linearFrame(p,[128,72,192,108]);
      assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.lost,wl.trap,wl.renderer.errors]'),[14,0,null,[]]);
      assert.ok(frame.hdr.every(Number.isFinite));
      results.push(frame.hdr);
    }
    const [a,b,dark,restored]=results;
    assert.deepEqual(restored,a);
    assert.ok(Math.max(...dark)<.001);
    assert.ok(a[0]>a[2]+.05&&b[2]>b[0]+.02);
    if(control)assert.deepEqual(results,control,kind);
    else control=results;
    t.diagnostic(kind+' channels per frame='+a.length+' red='+a[0]+' blue='+b[2]);
  });
});

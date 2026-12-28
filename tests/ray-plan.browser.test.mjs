// Differential checks complement the independent optical references. Build
// both complete pages with the compiler. No shader patching or pixel masks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webPage} from '../src/web.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {mem,src} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {replay} from './beam-cost.mjs';

const scene=name=>readFileSync(new URL('../acceptance/07/mirror-'+name+'.wl',import.meta.url),'utf8');
function build(source,options={},pageOptions={}){
  const c=compile(mem,{portable:true,verify:validate,...src(source),...options});
  assert.ok(c.proof.ok);
  assert.deepEqual(c.diags.json(),[]);
  const page=webPage(c,undefined,pageOptions);
  return {page,meta:c.meta,report:c.report,info:{source:digest(source),wasm:digest(c.wasm),
    shader:digest(c.meta.rayShader),html:digest(page)}};
}

const pairs={
  deep(){
    const source=scene('deep');
    const fast=build(source),general=build(source,{terminalDeep:false});
    assert.ok(fast.meta.rayDeep&&fast.meta.rayGradients);
    assert.doesNotMatch(fast.meta.rayShader,/var exitAt=/);
    assert.match(general.meta.rayShader,/var exitAt=/);
    return {fast,general,keys:[null,'KeyF','Digit2','ArrowRight','Space','KeyR']};
  },
  glass(){
    // One layer per segment, two segments in total. Only the first
    // interface may fork, so the full work list needs exactly one slot.
    const source=scene('branches').replace('reflectionBounces:3','reflectionBounces:2')
      .replace('reflectionBranches:2,','');
    const bounded=source.replace('cinema {','cinema {reflectionBranches:1,');
    const fast=build(bounded),general=build(bounded,{forkMode:'median'}),trial=build(bounded,{forkMode:'inline'});
    assert.equal(fast.info.shader,general.info.shader);
    assert.ok(fast.meta.rayForkArea&&!general.meta.rayForkArea);
    assert.equal(trial.info.shader,build(source).info.shader);
    assert.match(trial.meta.rayShader,/fn rayRebound\(/);
    assert.match(general.meta.rayShader,/struct RayContinuation/);
    return {fast,general,trial,keys:[null,'KeyW','Digit2','Space','KeyR']};
  },
  footprint(){
    // An ulp in the path length can cross a high frequency band.
    // Also exercise holes, finite exit distances and colour extinction.
    const source=scene('branches').replace('reflectionBounces:3','reflectionBounces:2')
      .replace('ior:f.tint.x','ior:f.tint.x,coverage:0.75,thickness:0.45,absorption:vec3(0.06,0.05,0.04)')
      .replace('glow:rgb','glow:rgb*(0.7+0.3*sin(500000.0*(f.pixelSpan+abs(f.worldDy.y))))');
    const fast=build(source),general=build(source,{forkMode:'median'}),trial=build(source,{forkMode:'inline'});
    assert.ok(fast.meta.rayGradients&&fast.meta.rayForkArea);
    assert.equal(fast.info.shader,general.info.shader);
    assert.match(fast.meta.rayShader,/let childTravel=rayTravel\+\(h.w\+\.0002\)/);
    assert.match(trial.meta.rayShader,/fn rayRebound\(/);
    return {fast,general,trial,keys:[null,'KeyW','KeyK','Digit2','Space','KeyR']};
  },
  frost(){
    // The camera mirror and ground glass both sample GGX directions.
    // Only the chart reaches the regular Surface dispatch in the mirror.
    const source=scene('frost').replace('metal:1.0,rough:0.0','metal:1.0,rough:0.19');
    assert.match(source,/metal:1\.0,rough:0\.19/);
    const fast=build(source),general=build(source,{},{specializeRays:false});
    assert.ok(fast.report.rayUnlit&&fast.meta.cinema.rayRoughSamples===16);
    assert.equal(fast.info.wasm,general.info.wasm);
    assert.match(fast.meta.rayShader,/fn rayFacet\(/);
    return {fast,general,keys:[null,'Digit1','Digit2','Space','KeyR']};
  },
  cloud(){
    // The layer budget is identical. A dormant placement with automatic
    // glass keeps the complete absorption signature in the general page.
    const source=scene('cloud').replace('rayTriangles:4','rayTriangles:6,rayMedia:true,reflectionLayers:2')
      .replace('on view(_a){',`input reserve:bool=false
material Pane medium {surface(f){return Medium{normal:f.normal,ior:1.2,thickness:0.1}}}
on view(_a){
  if reserve {draw s.Panel with Pane at Transform{}}
`);
    const fast=build(source.replace('Pane at Transform{}','Pane at Transform{} radiance vec3(0.0)'));
    const general=build(source);
    assert.ok(!fast.meta.rayMedia&&general.meta.rayMedia);
    assert.match(fast.meta.rayShader,/fn cloudSegment\(.*eye:CloudLens\)/);
    assert.match(general.meta.rayShader,/fn cloudSegment\(.*eye:CloudLens,loss:/);
    return {fast,general,keys:[null,'KeyC','KeyB','ArrowRight','Space','KeyR']};
  },
  scattering(){
    // The volume and the suspended layer use phase and visibility together.
    // A dormant footprint consumer forces the general Fresnel evaluation
    // even though the active closed medium has a matched index.
    const source=scene('scatter').replace('reflectionLayers:2','reflectionLayers:3')
      .replace('on view(_a){',`input reserve:bool=false
state veil:bool=true
on key "KeyP" down {veil=!veil}
material Dust blend two_sided {
  surface(f){return Surface{normal:f.normal,particle:true,phase:f.tint.x,
    albedo:vec3(0.32,0.53,0.75),glow:vec3(0.04,0.01,0.02),opacity:0.3}}
}
material Ruler {
  surface(f){return Surface{normal:f.normal,unlit:true,glow:vec3(f.pixelSpan),albedo:vec3(0.0)}}
}
on view(_a){
  if reserve {draw s.Panel with Ruler at Transform{}}
  if veil {draw s.Panel with Dust at transform(vec3(0.0,0.0,3.5),NO_ROTATION,vec3(6.0)) tint vec4(g)}
`);
    const fast=build(source.replace('Ruler at Transform{}','Ruler at Transform{} radiance vec3(0.0)'));
    const general=build(source);
    assert.ok(!fast.meta.rayGradients&&general.meta.rayGradients);
    for(const {meta} of [fast,general]){
      assert.ok(meta.rayParticle&&meta.rayMedia);
      assert.match(meta.rayShader,/fn rayScatter\(/);
      assert.equal(meta.rayShader.match(/fn phase_k\(/g).length,1);
    }
    assert.match(fast.meta.rayShader,/if\(v.change!=0&&v.eta==1\.\)/);
    assert.doesNotMatch(general.meta.rayShader,/if\(v.change!=0&&v.eta==1\.\)/);
    return {fast,general,keys:[null,'KeyP','KeyB','Space','KeyP','KeyR']};
  }
};

for(const [name,pair] of Object.entries(pairs)){
  test('07.03 ray plan and general transport agree across interaction: '+name,async t=>{
    const {fast,general,trial,keys}=pair();
    assert.notEqual(fast.info.html,general.info.html);
    await openPages(320,{fast:fast.page,general:general.page,...(trial?{trial:trial.page}:{})},async open=>{
      const visit=async p=>{
        const adapter=await p.ev('wl.world.metrics().adapter');
        assert.equal(adapter.fallback,false);
        const frames=[];
        for(const key of keys){
          if(key){await p.key(key,true);await p.key(key,false);}
          const shot=await p.ev('('+replay+')(1,320,180)',60000);
          const faces=await p.ev('wl.world.cinema.stats.rayTriangles');
          assert.ok(faces>0);
          const state=await p.ev('wl.hash()');
          frames.push({key,faces,state,...shot});
        }
        return {adapter,frames};
      };
      const a=await open('fast',visit),b=await open('general',visit);
      assert.deepEqual(a,b);
      if(trial)assert.deepEqual(await open('trial',visit),a);
      for(const channel of ['hdr','rgba']){
        const hashes=a.frames.map(r=>r[channel]);
        assert.equal(hashes[0],hashes.at(-1),'reset '+channel);
        assert.ok(new Set(hashes).size>=4,'insufficient variation '+channel);
      }
      t.diagnostic(JSON.stringify({name,width:320,height:180,fast:fast.info,general:general.info,trial:trial?.info,...a}));
    });
  });
}

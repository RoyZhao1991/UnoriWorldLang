import test from 'node:test';
import assert from 'node:assert/strict';
import {planPath} from '../src/ray-plan.mjs';
import {build,diagnose,VIEW} from './util.mjs';

const cinema={rayMaterials:true,rayMedia:true,reflectionLayers:2};
const deep={medium:'deep',mask:true},glass={medium:'layer'},solid={...glass,twoSided:true};
const mask={mask:true,twoSided:true},blend={blend:true};
const plan=(items,fields={},facts={})=>planPath({...cinema,...fields},new Map(items.entries()),facts);

test('07.03 ray path decisions follow actual interfaces and preserve dispatch order',()=>{
  const direct=planPath({rayMaterials:true},new Map([[2,{}]]));
  assert.equal(direct.strategy,'direct');
  const spare={rayMediumDepth:2,rayOriginSolids:2,rayOverlap:true,rayScatterSteps:4};
  const idle=plan([{},mask,blend],spare);
  assert.deepEqual([...idle.modes],[[1,2],[2,1]]);
  assert.deepEqual([idle.depth,idle.media,idle.single,idle.seeded,idle.overlap],[0,false,true,false,false]);
  const wet=plan([mask,solid,blend,glass,deep],spare,{solids:[1],scatter:true});
  assert.deepEqual([...wet.modes],[[0,2],[1,4],[2,1],[3,3],[4,3]]);
  assert.deepEqual(wet.masks,[0,4]);
  assert.deepEqual(wet.water,[4]);
  assert.deepEqual([wet.strategy,wet.depth,wet.seeded,wet.overlap,wet.contact,wet.junction],
    ['stack',2,2,true,true,true]);
  assert.ok(wet.porous&&wet.masked&&!wet.single&&wet.scatter);
  // A mask on an ordinary Surface does not make the solid permeable.
  assert.equal(plan([mask,solid],spare,{solids:[1]}).porous,false);
});

test('07.03 direct deep termination requires all reachable layer responses to be terminal',()=>{
  for(const porous of [false,true])for(const gradients of [false,true])for(const layers of [1,16]){
    const water={medium:'deep',mask:porous};
    const opts={reflectionLayers:layers,rayMediumDepth:1,rayOriginSolids:2};
    const items=[{},water,{medium:'deep'}];
    const a=plan(items,opts,{gradients}),b=plan(items,opts,{gradients,terminalDeep:false});
    assert.equal(a.strategy,'terminal');
    assert.equal(b.strategy,'general');
    assert.deepEqual({...a,strategy:'general'},b);
    for(const extra of [glass,blend,mask])for(const order of [[extra,...items],[...items,extra]])
      assert.equal(plan(order,opts,{gradients}).strategy,'general');
    assert.equal(plan([...items,solid],opts,{gradients,solids:[3]}).strategy,'stack');
    assert.equal(plan(items,{...opts,rayCloud:true},{gradients}).strategy,'general');
    assert.equal(plan(items,{...opts,reflectionBounces:2},{gradients}).strategy,'split');
    assert.equal(plan(items,{...opts,rayRoughSamples:2},{gradients}).strategy,'stack');
  }
});

test('07.03 continuations, stacks, delayed illumination and coincident exits are independent',()=>{
  for(const reflectionBounces of [2,8])for(const reflectionBranches of [1,128]){
    const opts={reflectionBounces,reflectionBranches,rayMediumDepth:2,reflectionLayers:1};
    const dry=plan([mask,{}],opts);
    assert.equal(dry.strategy,'general');
    assert.ok(dry.lazy&&!dry.single&&!dry.retain);
    assert.equal(plan([mask,{}],opts,{gradients:true}).lazy,false);
    const pane=plan([glass],opts);
    assert.equal(pane.strategy,'branches');
    assert.equal(pane.oneFork,reflectionBounces===2);
    assert.equal(plan([glass],opts,{forkMode:'inline'}).strategy,reflectionBounces===2?'split':'branches');
    assert.equal(plan([glass],{...opts,reflectionLayers:2}).strategy,'branches');
    assert.ok(!pane.contact&&!pane.junction&&!pane.lazy);
    const sheet=plan([glass,blend],opts);
    assert.ok(sheet.contact&&!sheet.junction);
    const water=plan([glass,deep],opts);
    assert.ok(water.contact&&water.junction&&water.retain);
    const rough=plan([glass],{...opts,rayRoughSamples:64});
    assert.equal(rough.strategy,'stack');
    assert.equal(rough.depth,0);
    const nested=plan([solid],opts,{solids:[0]});
    assert.equal(nested.strategy,'stack');
    assert.equal(nested.depth,2);
  }
});

const source=(materials,placements,extra='',decl='')=>`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:3${extra}}
${decl}
${materials}
world {
  place s.Panel with Card at Transform{}
  ${placements}
}
material Card {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.tint.xyz}}}`;
const pane='material Film medium {surface(f){return Medium{normal:f.normal,ior:1.5,thickness:0.5,rough:0.0}}}';
const use='place s.Panel with Film at Transform{}';
const override=use+' radiance vec3(0.1)';

test('07.03 the cloud signature and every caller agree, even with media reserved but bypassed',()=>{
  for(const release of [false,true])for(const branches of ['',',reflectionBranches:2']){
    const opts=',rayCloud:true,reflectionBounces:3'+branches;
    const compile=placements=>build(source(pane,placements,opts,'cloud {count:3}'),{portable:true,release}).meta;
    const dry=compile(override);
    assert.equal(dry.rayMedia,undefined);
    assert.ok(dry.rayDeferred);
    assert.match(dry.rayShader,/fn cloudSegment\(.*eye:CloudLens\)/);
    assert.match(dry.rayShader,/let fogHit=cloudSegment\(p,d,after,cloudStop,lens\);/);
    assert.doesNotMatch(dry.rayShader,/fn cloudTurn|fn rayMedium\(/);
    for(const placements of [use,use+'\n'+override,override+'\n'+use]){
      const wet=compile(placements);
      assert.ok(wet.rayMedia&&!wet.rayDeferred);
      assert.match(wet.rayShader,/fn cloudSegment\(.*eye:CloudLens,loss:vec3f,travelled:f32\)/);
      const calls=wet.rayShader.match(/let fogHit=cloudSegment\(.*?\);/g);
      assert.equal(calls.length,branches?1:2);
      for(const line of calls)assert.match(line,/lens,loss,travelled\);/);
    }
  }
});

test('07.03 shared closures retain particle lighting and exactly one phase kernel when a solid scatters',()=>{
  const materials=`fn mist(f:Fragment)->Medium {
  let fog=if f.tint.w>0.5 {vec3(0.0)} else {vec3(0.2)}
  return Medium{normal:f.normal,boundary:true,scattering:fog,phase:0.1,rough:0.0}
}
material Film medium two_sided {surface(f){return mist(f)}}
fn mote(f:Fragment)->Surface {
  return Surface{normal:f.normal,particle:true,phase:0.3,albedo:f.tint.xyz,opacity:0.5}
}
material Dust blend {surface(f){return mote(f)}}`;
  const opts=',rayMediumDepth:2,rayScatterSteps:4';
  const program=source(materials,use+'\n  place s.Panel with Dust at Transform{}',opts);
  for(const [code,scatter,particle] of [
    [program,true,true],
    [program.replace('vec3(0.2)','vec3(0.0)'),false,true],
    [program.replace(use,override),false,true],
    [program.replace('with Dust at Transform{}','with Dust at Transform{} radiance vec3(0.0)'),true,false]
  ]){
    const {meta,report}=build(code,{portable:true});
    assert.equal(!!meta.rayParticle,particle);
    assert.equal(!!report.rayUnlit,!particle);
    assert.equal(meta.rayShader.includes('fn rayScatter('),scatter);
    assert.equal(meta.rayShader.match(/fn phase_k\(/g).length,1);
  }
});

test('07.03 a helper used by both displacement and shading retains stage-local resources',()=>{
  const materials=`storage heightSamples:[f32;2]
storage palette:[vec4;2]
fn delta(i:i32)->f32{return heightSamples[i]}
fn tintAt(i:i32)->vec4{return palette[i]}
mesh Tile {
  displaced(1.0,1.0)
  let n=vec3(0.0,0.0,1.0)
  let a=vert_full(vec3(0.0),n,vec2(0.0))
  let b=vert_full(vec3(1.0,0.0,0.0),n,vec2(1.0,0.0))
  let c=vert_full(vec3(0.0,1.0,0.0),n,vec2(0.0,1.0))
  tri(a,b,c)
}
material Grid {
  displace(v){return vec3(0.0,0.0,delta(0))}
  varying(v){return tintAt(1)}
  surface(f){return Surface{normal:f.normal,albedo:f.attr.xyz,glow:vec3(delta(1)+f.pixelSpan)}}
}`;
  const place='place Tile with Grid at Transform{}';
  const program=source(materials,place,',reflectionBounces:2');
  for(const release of [true,false]){
    const {meta:m}=build(program,{portable:true,release});
    const names=slots=>slots.map(i=>m.cells[i].name);
    assert.deepEqual(names(m.rayDeform.positionCells),['heightSamples']);
    assert.deepEqual(names(m.rayDeform.cells).sort(),['heightSamples','palette']);
    assert.deepEqual(names(m.rayCells),['heightSamples']);
    assert.ok(m.rayGradients&&!m.rayDeferred);
    assert.match(m.rayShader,/fn rayNeedsOffsets.*return false;/);
    assert.throws(()=>build(program.replace(place,place+' radiance vec3(0.0)')),/E0266.*displacement/);
    const {meta:q}=build(program.replace(place,''),{portable:true,release});
    assert.ok(q.rayDeferred&&!q.rayGradients&&!q.rayDeform&&!q.rayCells);
  }
});

test('07.03 invalid contracts and missing data diagnose instead of selecting a lossy fallback',()=>{
  for(const [extra,match] of [
    [',rayHitCache:true',/one reflection segment/],
    [',reflectionBranches:1',/reflectionBounces/],
    [',rayScatterSteps:4',/requires rayMediumDepth/],
    [',rayCloudGaps:true',/requires rayCloud/]
  ]){
    const ds=diagnose(source(pane,use,extra)+VIEW);
    assert.ok(ds.some(d=>d.code==='E0260'&&match.test(d.message)),JSON.stringify(ds));
  }
  const closed=pane.replace('ior:1.5','boundary:true,ior:1.5');
  assert.throws(()=>build(source(closed,use,',rayMediumDepth:1')),/E0266.*two_sided/);
  const missing=pane.replace('1.5','f.attr.x');
  assert.throws(()=>build(source(missing,use)),/E0266.*unbound attributes/);
  const thin=pane.replace('rough:0.0','rough:0.35,scattering:vec3(0.1)');
  const warnings=build(source(thin,use,',rayMediumDepth:1,rayScatterSteps:4')).diags.json()
    .filter(d=>d.code==='W0307').map(d=>d.message);
  assert.ok(warnings.some(s=>s.includes('rough')));
  assert.ok(warnings.some(s=>s.includes('extinction')));
});

test('07.03 only the proven two-segment fork may enable small area partitions',()=>{
  const scene=source(pane,use,',reflectionBounces:2,reflectionBranches:2')
    .replace('reflectionLayers:3','reflectionLayers:1');
  for(const release of [false,true]){
    const compile=(code,options={})=>build(code,{portable:true,release,...options});
    const candidate=compile(scene),generic=compile(scene,{forkMode:'median'});
    assert.ok(candidate.meta.rayForkArea&&candidate.report.rayPlan.areaPartition);
    assert.equal(candidate.report.rayPlan.strategy,'branches');
    assert.equal(candidate.meta.rayShader,generic.meta.rayShader);
    assert.deepEqual(candidate.meta.cinema,generic.meta.cinema);
    assert.ok(!generic.meta.rayForkArea);
    const varying=scene.replace('material Card {','material Card {varying(v){return v.tint} ');
    const controls=[varying,scene.replace('Layers:1','Layers:2'),scene.replace('Bounces:2','Bounces:3'),
      scene.replace('Branches:2','Branches:2,rayRoughSamples:4'),
      scene.replace('medium {','medium two_sided {').replace('ior:1.5','boundary:true,ior:1.5')
        .replace('Branches:2','Branches:2,rayMediumDepth:2')];
    for(const code of controls){
      const c=compile(code);
      assert.ok(!c.meta.rayForkArea&&!c.report.rayPlan.areaPartition);
    }
  }
});

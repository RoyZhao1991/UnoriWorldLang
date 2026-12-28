import test from 'node:test';
import assert from 'node:assert/strict';
import {rasterSurface,surfaceModules} from '../src/surface-optics.mjs';
import {renderTemplate,render} from '../src/render-functions.mjs';
import {lightShader} from '../src/light.mjs';
import {catalog} from '../src/catalog.mjs';
import {toolchain,read,digest} from './architecture-build.mjs';

test('the primary material library binds exactly one copy of every surface module',()=>{
  const module=rasterSurface(renderTemplate);
  assert.equal(digest(module),'f66161cf095f583fa292023c79ba410e0ce7914fe306621d612004b457bc50d9');
  for(const key of Object.keys(surfaceModules('raster'))){
    const slot='/*@surface '+key+'*/';
    assert.throws(()=>rasterSurface(renderTemplate.replace(slot,'')),/Missing surface/);
    assert.throws(()=>rasterSurface(renderTemplate+'\n'+slot+'\n'),/Unexpected surface/);
  }
  assert.throws(()=>rasterSurface(renderTemplate+'\n/*@surface missing*/\n'),/Unexpected surface/);
  assert.throws(()=>surfaceModules('film'),/Unknown surface/);
  assert.throws(()=>render('unregistered'),/Unknown render/);
});
test('only the camera stage publishes screen-space weights or uses quad derivatives',()=>{
  const direct=surfaceModules('raster'),hit=surfaceModules('ray');
  for(const name of ['environment','distribution','response'])assert.equal(direct[name],hit[name]);
  assert.doesNotMatch(Object.values(hit).join('\n'),/\b(?:dpdx|dpdy|rayData|rayWeight|SCREEN_RAYS)\b|\bo\./);
  assert.match(direct.indirect,/SCREEN_RAYS/);
  assert.match(direct.tangent,/dpdx\(uv\)/);
  assert.match(hit.tangent,/rayGradient\(0u,uv\)/);
  assert.match(hit.heightGradient,/rayHeightX-h/);
  for(const k of ['indirect','setup','tangent','heightGradient']){
    assert.notEqual(direct[k],hit[k]);
  }
});
test('the same irradiance sample and bounce weights use explicit resource bindings',()=>{
  for(const transport of [undefined,{disks:[{},{}]}]){
    const light={origin:[0,1,2],size:[4,4,4],step:.125,transport};
    const camera=lightShader(light),ray=lightShader(light,'ray');
    assert.match(camera,/@group\(1\) @binding\(6\) var radiance:/);
    assert.match(ray,/@group\(0\) @binding\(21\) var rayGrid:/);
    assert.equal(ray.includes('@binding(22) var rayWeights:'),!!transport);
    assert.equal(ray.includes('lamps.bounce[1]'),!!transport);
    assert.equal(ray.replaceAll('rayGrid','radiance').replaceAll('rayWeights','transport')
      .replaceAll('@group(0)','@group(1)').replace('@binding(21)','@binding(6)').replace('@binding(22)','@binding(7)'),camera);
  }
  assert.throws(()=>lightShader(null,'unknown'),/Unknown irradiance/);
});
test('inspection separates inferred dependencies from explicit limits without modifying the program',async()=>{
  const {build}=await toolchain();
  const [entry]=catalog('场景反射');
  assert.equal(entry.id,'cinema.reflection');
  assert.deepEqual(catalog('reflection:"scene"'),[entry]);
  const a=build(entry.example),b=build('examples/breakwater/main.wl');
  assert.deepEqual(b.info,read('compiled').records['examples/breakwater/main.wl'].debug);
  const plan=a.c.report.rayPlan;
  assert.deepEqual(plan.derived,{rayMaterials:true,rayMedia:true});
  assert.deepEqual(plan.budgets,{reflectionLayers:2,rayTriangles:13200});
  assert.equal(plan.reflection,'scene');
  assert.equal(plan.strategy,'general');
  assert.ok(plan.features.deep&&plan.features.displacement&&plan.materials.includes('Flare'));
  assert.equal(plan.resources.fieldSources,1);
  assert.deepEqual(b.c.report.rayPlan,{...plan,reflection:1,derived:{}});
  assert.equal(a.c.meta.rayPlan,undefined);
  assert.equal(a.info.page,b.info.page);
  const card='acceptance/07/mirror-deep.wl';
  assert.equal(build(card).c.report.rayPlan.strategy,'terminal');
  assert.equal(build(card,false,{terminalDeep:false}).c.report.rayPlan.strategy,'general');
});

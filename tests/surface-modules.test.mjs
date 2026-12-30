import test from 'node:test';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {instantiate} from '../wl.mjs';
import {rasterSurface,surfaceModules} from '../src/surface-optics.mjs';
import {renderTemplate,render} from '../src/render-functions.mjs';
import {lightShader} from '../src/light.mjs';
import {catalog} from '../src/catalog.mjs';
import {toolchain,read,digest} from './architecture-build.mjs';
import {withBaseline} from './relief-cost/archive.mjs';

test('the primary material library binds exactly one copy of every surface module',()=>{
  assert.doesNotMatch(rasterSurface(renderTemplate),/@surface/);
  for(const key of Object.keys(surfaceModules('raster'))){
    const slot='/*@surface '+key+'*/';
    assert.throws(()=>rasterSurface(renderTemplate.replace(slot,'')),/Missing surface/);
    assert.throws(()=>rasterSurface(renderTemplate+'\n'+slot+'\n'),/Unexpected surface/);
  }
  assert.throws(()=>rasterSurface(renderTemplate+'\n/*@surface missing*/\n'),/Unexpected surface/);
  assert.throws(()=>surfaceModules('film'),/Unknown surface/);
  assert.throws(()=>render('unregistered'),/Unknown render/);
});
test('point and spot variants preserve both camera libraries byte for byte',()=>{
  // Digests of the old linker's outputs after resolving the spot sections.
  // Exercise the two real variants, including the particle lighting site.
  for(const [spots,primary,secondary] of [
    [false,'d42e22da174701113072a5a424c58a1953656430f0d20c3ae6f1952e2c99a6d5',
      '817c63dcd479384c07b04601e023bfa14e6791201fe9ef225f519f879bc18f98'],
    [true,'3d75a067f1e6dd7572ebb65d5c231491ed0425dae2766d20f3701a91af143b22',
      '8c4f2d81f4ee8fb1eee3d3a77ce159a5cae2faaf4544054ab6b989a18ae85534']
  ]){
    const raster=rasterSurface(renderTemplate,{spots}),ray=surfaceModules('ray',{spots});
    assert.equal(digest(raster),primary);
    assert.equal(digest(ray.lamps),secondary);
    assert.equal(raster.split('cone_gain(').length-1,spots?3:0);
    assert.equal(ray.lamps.includes('fn cone_gain('),spots);
    assert.ok(raster.includes(surfaceModules('raster',{spots}).lamps));
  }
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
const breakwater='examples/breakwater/main.wl';
function compareIntent(build,release=false,options={}){
  const [entry]=catalog('场景反射');
  assert.equal(entry.id,'cinema.reflection');
  assert.deepEqual(catalog('reflection:"scene"'),[entry]);
  const a=build(entry.example,release,options),b=build(breakwater,release,options);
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
  assert.equal(a.info.wasm,b.info.wasm);
  return b;
}

test('historical reflection intent reproduces the frozen debug and release programs',async()=>{
  const expected=read('compiled').records[breakwater];
  const packaging=read('packaging').pages[breakwater];
  // Prepared independently from the development tree at a7e98f4.
  // Compare both historical packagers to their own records above and
  // the current optimizer to the source revision exported for this build.
  const snapshot=JSON.parse(readFileSync(new URL('fixtures/breakwater-a7e98f4.json',import.meta.url)));
  const {build}=await toolchain();
  const projects=['examples/breakwater','examples/breakwater-intent','examples/shared'];
  for(const packed of [false,true])await withBaseline(async ({src})=>{
    // The historical optical interface uses a module-local Symbol.
    const copy=await import(pathToFileURL(src+'/tests/architecture-build.mjs'));
    const old=await copy.toolchain();
    for(const release of [false,true]){
      const key=release?'release':'debug';
      assert.deepEqual(Object.keys(packaging[key]).sort(),['bytes','page']);
      assert.deepEqual(compareIntent(old.build,release).info,
        packed?{...expected[key],...packaging[key]}:expected[key]);
    }
  },projects,packed);
  for(const release of [false,true]){
    const current=compareIntent(build,release),key=release?'release':'debug';
    const {page,bytes}=current.info;
    assert.equal(page,digest(current.page));
    assert.equal(bytes,Buffer.byteLength(current.page));
    assert.equal(snapshot[key].source,expected[key].source);
    assert.deepEqual(current.info,snapshot[key]);
    assert.equal(current.page.match(/function gpuPrograms\(/g)?.length,1);
    assert.doesNotMatch(current.page,/^import |GPUDevice\.prototype/m);
  }
});

test('inspection separates inferred dependencies from explicit limits without modifying the program',async()=>{
  const {build}=await toolchain(undefined,{historical:false});
  for(const release of [false,true]){
    const current=compareIntent(build,release);
    // The artwork changes strength through exp on the CPU. Exercise the
    // real Wasm control against a separate reference, not an old page hash.
    const p=instantiate(current.c);
    p.init();
    const delta=Math.fround(0.025);
    p.pointer(3,0,0,0,delta,0);
    const reference=Math.exp(Math.fround(Math.fround(-0.14)*delta));
    assert.ok(Math.abs(p.state('main.strength')-reference)<=2**-24);
  }
  const card='acceptance/07/mirror-deep.wl';
  assert.equal(build(card).c.report.rayPlan.strategy,'terminal');
  assert.equal(build(card,false,{terminalDeep:false}).c.report.rayPlan.strategy,'general');
});

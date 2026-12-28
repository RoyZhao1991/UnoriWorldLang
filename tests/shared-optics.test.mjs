import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {wgslFunctions} from '../src/wgsl-functions.mjs';
import {render,renderTemplate} from '../src/render-functions.mjs';
import {interfaceWGSL} from './archive-optics.mjs';
import {dielectric,mediumOptics,rasterMedium} from '../src/medium-optics.mjs';
import {deepWGSL} from '../src/ray-deep.mjs';
import {readFileSync} from 'node:fs';
import {bundleCloud} from '../src/web.mjs';
import {cloudRecord,cloudProjection,projectionBody,primary,secondary} from '../runtime/cloud-kernels.js';
import {cloudRays} from '../src/ray-cloud.mjs';

// Each digest covers an ordered JSON array of complete generated modules.
// The reference is 4660205, before the optical model was moved. These are
// compatibility checks, independent of the browser tests' physical oracles.
const digest=values=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
const flags=(i,n)=>Array.from({length:n},(_,b)=>Boolean(i&(1<<b)));

test('both views link the declared render functions from the same raster library',()=>{
  for(const name of ['phase_k','phase_gain','integrated','horizon_visibility','probe_uv','filtered_width'])
    assert.ok(renderTemplate.includes(render(name)));
  assert.throws(()=>render('unlisted'),/Unknown render function/);
  const ray=deepWGSL({},false);
  assert.ok(ray.includes(render('integrated',{bind:{envSmp:'smp'}})));
  assert.ok(ray.includes(render('phase_gain',{as:'deepPhaseGain'})));
});

test('shared optical equations feed both camera adapters with separate resources',()=>{
  const raster=mediumOptics('raster',{spots:true});
  const ray=mediumOptics('ray',{spots:true,environment:true});
  const primary=rasterMedium({spots:true,emitters:true});
  const secondary=deepWGSL({rayEnvironment:true,reflectionLayers:2},true);
  for(const name of ['rayType','shading','glint','scatter']){
    assert.equal(raster[name],ray[name]);
    assert.ok(primary.includes(raster[name])&&secondary.includes(ray[name]));
  }
  for(const name of ['incident','lamp','travel']){
    assert.notEqual(raster[name],ray[name]);
    assert.ok(primary.includes(raster[name])&&secondary.includes(ray[name]));
  }
  assert.match(raster.travel,/normal_variance\(n\)/);
  assert.match(ray.travel,/select\(variance,s\.pixel_variance_,s\.pixel_variance_>=0\.\)/);
  assert.match(raster.incident,/shadow_at\(/);
  assert.match(ray.incident,/deepVisibility\(x,sun,/);
  assert.match(ray.lamp,/deepVisibility\(x,delta\/reach,reach\)/);
  assert.doesNotMatch(secondary,/\bo\.|dpdx|dpdy|shadow_at|mirrorMap|backdrop/);
  assert.throws(()=>mediumOptics('unknown'),/Unknown optical view/);
});

test('replaying the historical interface reproduces the 4660205 shader bytes',()=>{
  const primary=[],secondary=[];
  for(let i=0;i<32;i++){
    const [spots,emitters,planar,background,display]=flags(i,5);
    const features={spots,emitters,planar,background,display};
    const code=rasterMedium({...features,interfaceWGSL});
    const now=rasterMedium(features);
    assert.ok(now.includes(dielectric)&&!now.includes(interfaceWGSL));
    assert.deepEqual(now.split(dielectric),code.split(interfaceWGSL));
    assert.equal(code.includes('cone_gain('),spots&&emitters);
    assert.equal(code.includes('let scatterWeight='),emitters);
    assert.equal(code.includes('textureDimensions(mirrorMap)'),planar);
    assert.equal(code.includes('var backdrop:'),background);
    assert.equal(code.includes('var behindDisplay:'),background&&display);
    assert.doesNotMatch(code,/\/\*@|undefined/);
    primary.push(code);
  }
  for(let i=0;i<16;i++){
    const [spots,rayEnvironment,table,layer]=flags(i,4);
    const features={lights:table?'lights':undefined,reflectionLayers:layer?2:0,rayEnvironment};
    const code=deepWGSL(features,spots,interfaceWGSL);
    const now=deepWGSL(features,spots);
    assert.ok(now.includes(dielectric)&&!now.includes(interfaceWGSL));
    assert.deepEqual(now.split(dielectric),code.split(interfaceWGSL));
    assert.equal(code.includes('textureSampleLevel(ggxTable,smp,'),!rayEnvironment);
    assert.equal(code.includes('irradiance(x,ng)'),rayEnvironment);
    assert.equal(code.includes('rayTransmission('),layer);
    assert.equal(code.includes('extra.items['),table);
    assert.equal(code.includes('cone_gain('),spots);
    secondary.push(code);
  }
  assert.equal(digest(primary),'46521f44412ba5267c9137fb6c42271d26b294f36aa0f51e4dddf0fbc218d754');
  assert.equal(digest(secondary),'9504b895c2d4124c5bf95f334f8d4093cfc2336e6449fa8a0e1e1dd32a8f2ec9');
});

test('coverage and LOD sampling link into point, gap, trail and mesh variants',()=>{
  const modes=[{},{},{trail:1},{trail:1,segments:3},{mesh:Array(9).fill(0)},{mesh:Array(18).fill(0)}];
  const modules=[];
  for(let i=0;i<16;i++){
    const [lod,additive,rayMedia,oit]=flags(i,4);
    for(const [j,mode] of modes.entries()){
      const code=cloudRays({...mode,count:257,lodFar:lod?14:0,additive},{rayMedia,oit,rayCloudGaps:j===1});
      assert.equal(code.includes('fn cloudHash('),lod);
      assert.equal(code.includes('fn cloudCoverage('),!mode.mesh);
      assert.equal(code.includes('cloudTree[1].y'),!mode.mesh);
      assert.doesNotMatch(code,/F\[7\]\.y|undefined/);
      modules.push(code);
    }
  }
  assert.equal(digest(modules),'e1d9bac25a6458aca439a297ff23eef4d8a14723ae14398e6f96930f8058081b');
});

test('linking ignores comments, nested braces, neighbouring functions and declaration order',()=>{
  const source=`// /* fn selected() -> bool { }
/* fn selected(x:i32)->f32 { nested /* } */ // } */
fn unrelated()->u32 {return 1u;}
fn  selected /* } */ (x : f32) -> f32 {
  // } F[7].y /*
  if(x>0.){ /* // */ return F [ 7 ] . y; }
  return x;
}
fn later()->u32 {return 2u;}`;
  const link=s=>wgslFunctions(s)('selected',['f32'],'f32',{as:'probe',bind:{'F[7].y':'history[1].y'}});
  const code=link(source);
  assert.match(code,/fn  probe/);
  assert.match(code,/return history\[1\]\.y;/);
  assert.ok(code.includes('// } F[7].y /*'));
  assert.doesNotMatch(code,/unrelated|later/);
  assert.equal(link(source.replace('later','renamed')),code);
  assert.equal(link(source.replaceAll('\n','\r\n')).replaceAll('\r',''),code);
});

test('incompatible shader imports fail before a GPU pipeline is created',()=>{
  const original='fn k(a:f32)->f32{return a+F[7].y;}';
  const link=code=>wgslFunctions(code)('k',['f32'],'f32',{bind:{'F[7].y':'table[1].y'}});
  assert.throws(()=>link(''),/Expected one/);
  assert.throws(()=>link(original+original),/found 2/);
  assert.throws(()=>link(original.replace('a:f32','a:vec3f')),/signature mismatch/);
  assert.throws(()=>link(original.replace('->f32','->u32')),/signature mismatch/);
  assert.throws(()=>link(original.replace('F[7].y','1.')),/Missing resource/);
  assert.throws(()=>link(original.replace('F[7].y','F[7].y+F[7].w')),/Unexpected use/);
  assert.throws(()=>link(original.replace('a:f32','F:f32')),/Shadowed resource/);
  assert.throws(()=>link(original.replace('return','let F=1.;return')),/Shadowed resource/);
  assert.throws(()=>link(original.replace('return','let table=1.;return')),/Shadowed resource/);
  for(const name of ['F','table']){
    const declaration='var< /* local */ function > '+name+':array<vec4f,8>;';
    assert.throws(()=>link(original.replace('return',declaration+'return')),/Shadowed resource F/);
  }
  const valid=original.replace('return','var<function> local:f32=a;return');
  assert.match(link(valid),/return a\+table\[1\]\.y;/);
  assert.throws(()=>link(original.replace('return','var<function local:f32;return')),/Unclosed WGSL variable qualifier/);
  assert.throws(()=>link(original.slice(0,-1)),/Unclosed WGSL function/);
  assert.throws(()=>link(original+'/* /* */'),/Unclosed WGSL comment/);
});

test('standalone and native particle kernels agree, unexpected imports fail at build time',()=>{
  const app=readFileSync(new URL('../runtime/cloud.js',import.meta.url),'utf8');
  const code=bundleCloud(app);
  assert.equal(cloudProjection,cloudRecord+projectionBody);
  for(const part of [primary.random,primary.coverage]){
    assert.equal(cloudProjection.split(part).length,2);
    assert.equal(code.split(part).length,2);
  }
  for(const part of [secondary.random,secondary.coverage])assert.ok(!code.includes(part));
  const record="import {cloudRecord} from './cloud-kernels.js';";
  assert.throws(()=>bundleCloud(app.replace(record,'')),/cloud import/);
  assert.throws(()=>bundleCloud(app+'\n'+record),/cloud import/);
  assert.throws(()=>bundleCloud(app.replace(record,record.replace('cloudRecord','unknown'))),/cloud import/);
  assert.throws(()=>bundleCloud(app.replace(record,'')+'\n'+record),/cloud import/);
});

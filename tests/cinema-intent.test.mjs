import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {build,diagnose,overlay,ROOT,VIEW} from './util.mjs';

const scene='reflection:"scene"';
const pane='place s.Panel with Pane at Transform{}';
const proxy=pane+' radiance vec3(0.5)';
const sample=(fields,extra='')=>`use s from "std/stock"
cinema {${fields}}
material Tile {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
material Pane medium {surface(f){return Medium{normal:f.normal,ior:1.5,thickness:0.2}}}
fn dormant(){draw s.Panel with Pane at Transform{}}
world{
  place s.Panel with Tile at Transform{}
  ${extra}
}`;

function reject(fields,span,message,extra=''){
  const code=sample(fields,extra)+VIEW;
  const errors=diagnose(code).filter(d=>d.severity==='error');
  assert.equal(errors.length,1,JSON.stringify(errors));
  const [d]=errors;
  assert.equal(d.code,'E0260');
  assert.match(d.message,message);
  assert.equal(code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1),span);
}

test('numeric reflection keeps strength and all previous opt-ins',()=>{
  for(const value of [0,.375,1]){
    const legacy=build(sample('reflection:'+value));
    assert.deepEqual(legacy.meta.cinema,{reflection:value});
    assert.equal(legacy.meta.rayShader,undefined);
    const explicit=build(sample('reflection:'+value+',rayMaterials:true'));
    assert.deepEqual(explicit.meta.cinema,{reflection:value,rayMaterials:true});
  }
  reject('reflection:1.0,reflectionLayers:4','4',/requires rayMaterials/);
  const legacy=diagnose(sample('reflection:1.0,rayMaterials:true,reflectionLayers:1',pane)+VIEW);
  assert.ok(legacy.some(d=>d.code==='E0266'&&d.message.includes('rayMedia')));
});

test('the scene intent follows reachable placement and draw sites, including mixed batches',()=>{
  for(const extra of ['',proxy]){
    const {meta}=build(sample(scene,extra));
    assert.deepEqual(meta.cinema,{reflection:1,rayMaterials:true});
    assert.ok(meta.rayShader);
    assert.equal(meta.rayMedia,undefined);
  }
  const fields=scene+',reflectionLayers:2';
  const options={reflection:1,rayMaterials:true,rayMedia:true,reflectionLayers:2};
  for(const extra of [pane,proxy+'\n'+pane,pane+'\n'+proxy]){
    const {meta}=build(sample(fields,extra));
    assert.deepEqual(meta.cinema,options);
    assert.equal(meta.rayMedia,true);
  }
  const dynamic=sample(fields,proxy)+'\non view(a){dormant()}';
  assert.deepEqual(diagnose(dynamic).filter(d=>d.severity==='error'),[]);
  reject(scene,'"scene"',/reflectionLayers.*Pane/,pane);
  const code=dynamic.replace(fields,scene);
  assert.ok(diagnose(code).some(d=>d.code==='E0260'&&d.message.includes('Pane')));
});

test('the scene intent keeps environment, point visibility and all budgets explicit',()=>{
  const cloud='\ncloud {count:12,life:0}';
  for(const fields of [scene,scene+',reflectionLayers:2',scene+',rayMedia:false']){
    const {meta}=build(sample(fields)+cloud);
    assert.equal(meta.cinema.rayCloud,undefined);
    assert.equal(meta.cinema.rayEnvironment,undefined);
    assert.equal(meta.cinema.rayTriangles,undefined);
    assert.equal(meta.cinema.rayMedia,fields.includes('rayMedia')?false:undefined);
  }
  const manual=scene+',rayMaterials:true,rayMedia:true,reflectionLayers:3,rayCloud:true,rayEnvironment:true,rayTriangles:16';
  const {meta}=build(sample(manual,pane)+cloud);
  assert.deepEqual(meta.cinema,{reflection:1,rayMaterials:true,rayMedia:true,reflectionLayers:3,
    rayCloud:true,rayEnvironment:true,rayTriangles:16});
  const budgets=scene+',rayMediumDepth:2,reflectionBranches:3,reflectionBounces:2,reflectionLayers:4';
  assert.deepEqual(build(sample(budgets)).meta.cinema,{reflection:1,rayMaterials:true,rayMedia:true,
    rayMediumDepth:2,reflectionBranches:3,reflectionBounces:2,reflectionLayers:4});
  reject(scene+',rayMaterials:false','false',/rayMaterials cannot be false/);
  reject(scene+',rayMedia:false,reflectionLayers:3','false',/rayMedia cannot be false.*Pane/,pane);
  reject(scene+',rayMediumDepth:1','"scene"',/reflectionLayers/);
  reject(scene+',rayCloud:true','true',/cloud declaration/);
  reject(scene+',rayCloudGaps:true','true',/requires rayCloud/);
  reject(scene+',rayTriangles:0','0',/must be positive/);
  reject(scene+',reflectionLayers:2.0','2.0',/integer literal/,pane);
  reject(scene+',rayRoughSamples:4','4',/reflectionBounces/);
  reject(scene+',reflectionLayers:2,rayHitCache:true','true',/one reflection segment/);
});

function ticks(c){
  const p=instantiate(c);
  p.init();
  for(let i=0;i<4;i++){p.tick();p.view(0,1920,1080);}
  return Buffer.from(p.i32.buffer);
}

test('field order does not change shaders, bindings, resource use or four frames of Wasm execution',()=>{
  const first=scene+',reflectionLayers:4,rayTriangles:14,curve:"aces"';
  const last='curve:"aces",rayTriangles:14,reflectionLayers:4,'+scene;
  const a=build(sample(first,pane)),b=build(sample(last,pane));
  assert.deepEqual(a.meta,b.meta);
  assert.equal(a.wgsl,b.wgsl);
  assert.equal(a.report.memoryBytes,b.report.memoryBytes);
  assert.equal(a.report.codeBytes,b.report.codeBytes);
  assert.ok(ticks(a).equals(ticks(b)));
});

for(const name of ['breakwater','lattice','orbits','veil','lantern']){
  test(name+' preserves complete portable debug and release artifacts with scene reflection',()=>{
    const path=join(ROOT,'examples',name,'main.wl');
    const original=readFileSync(path,'utf8');
    const compact=original.replace(/reflection:1\.0,rayMaterials:true,(?:rayMedia:true,)?/,scene+',');
    assert.notEqual(compact,original);
    const entry=name==='breakwater'?join(ROOT,'examples/breakwater-intent/main.wl'):path;
    if(entry!==path)assert.equal(readFileSync(entry,'utf8'),compact);
    for(const release of [false,true]){
      const options={portable:true,release,verify:validate};
      const a=compile(path,options);
      const b=compile(entry,entry===path?{...options,readFile:overlay({[entry]:compact})}:options);
      assert.ok(a.proof.ok&&b.proof.ok);
      assert.deepEqual(b.diags.json(),[]);
      assert.deepEqual(a.meta,b.meta);
      assert.equal(a.wgsl,b.wgsl);
      assert.ok(Buffer.from(a.wasm).equals(b.wasm),'Wasm must match byte for byte');
      assert.ok(webPage(a)===webPage(b),'standalone HTML must match byte for byte');
      assert.ok(ticks(a).equals(ticks(b)),'different execution after four ticks');
      assert.equal(a.report.memoryBytes,b.report.memoryBytes);
      if(name==='breakwater')assert.equal(b.meta.rayDeep,true);
      if(name==='orbits')assert.equal(b.meta.cinema.rayCloud,true);
    }
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {build,diagnose,ROOT,VIEW} from './util.mjs';

const opaque='rayMaterials:true,reflectionBounces:2';
const glass='rayMaterials:true,reflectionLayers:2,rayMedia:true';
const config=fields=>'cinema {'+fields+'}';
const check=fields=>diagnose(config(fields)+VIEW);
function invalid(fields,value,message){
  const ds=check(fields);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.deepEqual([d.code,d.severity,d.line,d.endLine],['E0260','error',1,1]);
  assert.equal(config(fields).slice(d.col-1,d.endCol-1),value);
  assert.match(d.message,message);
}

test('07.03 rayRoughSamples requires a unitless integer literal from 2 to 64',()=>{
  const prefix=opaque+',rayRoughSamples:';
  for(const value of ['2','3','16','64','0x40'])assert.deepEqual(check(prefix+value),[]);
  for(const value of ['-1','0','1','65','2.0','3.5','2e0','2m','4s','8hz','2000ms','null','true','"2"','[2]','{}'])
    invalid(prefix+value,value,/rayRoughSamples expects an integer literal in 2\.\.64/);
  assert.match(check(prefix+'samples')[0].message,/expected a literal/);
});

test('07.03 either a second segment or a layer budget enables rough sampling with material rays',()=>{
  const samples='rayRoughSamples:6';
  for(const suffix of ['',',rayMaterials:true',',rayMaterials:true,reflectionBounces:1',',rayMaterials:true,rayEnvironment:true'])
    invalid(samples+suffix,'6',/requires rayMaterials:true.*reflectionBounces.*reflectionLayers/);
  for(const fields of [opaque,'rayMaterials:true,reflectionLayers:1',glass,glass+',reflectionBounces:1',
    glass+',reflectionBounces:8,rayMediumDepth:8,reflectionBranches:128,rayEnvironment:true']){
    assert.deepEqual(check(samples+','+fields),[]);
    assert.deepEqual(check(fields+','+samples),[]);
  }
  for(const option of ['reflectionBounces:2','reflectionLayers:2']){
    for(const materials of ['',',rayMaterials:false'])
      invalid(samples+','+option+materials,'2',/requires rayMaterials:true/);
  }
  const opts=samples+',rayMaterials:true,';
  invalid(opts+'reflectionBounces:1.0','1.0',/reflectionBounces expects/);
  invalid(opts+'reflectionLayers:17','17',/reflectionLayers expects/);
  invalid(opts+'reflectionLayers:0,reflectionBounces:2','0',/reflectionLayers expects/);
  invalid(opts+'reflectionLayers:1,rayTriangles:0','0',/rayTriangles must be positive/);
  invalid(opts+'reflectionBounces:2,rayMedia:true','true',/rayMedia requires .*reflectionLayers/);
  invalid(opts+'reflectionLayers:2,rayMediumDepth:3','3',/rayMediumDepth requires rayMedia:true/);
});

test('07.03 rough sampling budgets are opt-in and survive both portable build modes',()=>{
  const scene=fields=>`use s from "std/stock"
${config(fields)}
material Metal {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.28}}}
world {place s.Panel with Metal at Transform{}}`;
  for(const release of [false,true]){
    const options={portable:true,release,opt:release};
    const original=build(scene(opaque),options);
    assert.equal(Object.hasOwn(original.meta.cinema,'rayRoughSamples'),false);
    for(const n of [2,64]){
      const c=build(scene(opaque+',rayRoughSamples:'+n),options);
      const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
      const meta=JSON.parse(new TextDecoder().decode(section));
      assert.deepEqual(meta.cinema,{rayMaterials:true,reflectionBounces:2,rayRoughSamples:n});
      assert.deepEqual(meta.cinema,c.meta.cinema);
      assert.equal(meta.rayShader,c.meta.rayShader);
      assert.ok(meta.rayShader);
    }
  }
});

test('07.03 enabling rough refraction removes only the Medium.rough warning',()=>{
  const warnings=fields=>{
    const source=`use s from "std/stock"
${config(fields)}
material Pane medium {surface(f){return Medium{normal:f.normal,rough:f.tint.x,ior:1.5,abbe:45.0,scattering:f.tint.xyz}}}
world {place s.Panel with Pane at Transform{}}${VIEW}`;
    return diagnose(source).map(d=>{
      assert.equal(d.code,'W0307',d.message);
      assert.equal(d.severity,'warning');
      return source.split('\n')[d.line-1].slice(d.col-1,d.endCol-1);
    }).sort();
  };
  assert.deepEqual(warnings(glass),['abbe','rough','scattering']);
  assert.deepEqual(warnings(glass+',rayRoughSamples:8'),['abbe','scattering']);
});

test('07.03 rough reflection and refraction help links a runnable WL example',()=>{
  const [entry]=catalog('cinema.rayRoughSamples');
  assert.equal(entry.id,'cinema.rayRoughSamples');
  for(const query of ['rayRoughSamples','rough reflection','rough refraction','frosted glass','粗糙反射','粗糙折射','磨砂玻璃'])
    assert.deepEqual(catalog(query),[entry]);
  const {type,minimum,maximum,default:def,help}=entry.fields.rayRoughSamples;
  assert.deepEqual([type,minimum,maximum,def],['i32',2,64,'omitted']);
  assert.match(help,/Surface\.rough.*Medium\.rough/);
  assert.match(catalog('rayMedia')[0].fields.rayMedia.help,/rayRoughSamples/);
  for(const key of ['Medium','Surface'])assert.match(catalog(key)[0].description,/rayRoughSamples/);
  assert.ok(catalog('cinema')[0].exports.some(row=>row.signature===entry.use));
  assert.deepEqual(diagnose(entry.use+VIEW),[]);
  assert.equal(entry.example,'acceptance/07/mirror-frost.wl');
  const c=compile(join(ROOT,entry.example),{portable:true,release:true});
  assert.ok(c.meta.cinema.rayRoughSamples>=2);
  assert.equal(c.meta.rayMedia,true);
  const world=instantiate(c);
  world.init();world.tick();world.view(0,320,180);
  assert.ok(c.meta.nStatic+world.i32[c.meta.layout.n_dyn.addr>>2]>0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {ROOT,VIEW,diagnose,overlay} from './util.mjs';

const scene='reflection:"scene",reflectionLayers:2,rayMediumDepth:1';
const explicit='reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayMediumDepth:1';
const program=options=>'cinema {'+options+'}'+VIEW;
const check=options=>diagnose(program(options));
function reject(options,span,message){
  const ds=check(options);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.deepEqual([d.code,d.severity,d.line,d.endLine],['E0260','error',1,1]);
  assert.equal(program(options).slice(d.col-1,d.endCol-1),span);
  assert.match(d.message,message);
}

test('07.03 raySunPaths counts unitless integer attempts, including the center, from 1 to 16',()=>{
  const prefix=scene+',raySunPaths:';
  for(const value of ['1','2','9','16','0x10'])assert.deepEqual(check(prefix+value),[]);
  for(const value of ['0','-1','17','0x11','1.0','1.5','2e0','2s','2m','2000ms','2hz','true','false','null','"2"','[2]','{}'])
    reject(prefix+value,value,/raySunPaths expects an integer literal in 1\.\.16/);
  assert.match(check(prefix+'attempts')[0].message,/expected a literal/);
  reject('raySunPaths:0','0',/raySunPaths expects/);
});

test('07.03 solar search requires explicit depth and two interfaces without creating extra path budgets',()=>{
  const paths='raySunPaths:5';
  reject(paths,'5',/raySunPaths requires rayMediumDepth in 1\.\.8 and reflectionLayers in 2\.\.16/);
  for(const options of [scene,explicit]){
    const args=paths+','+options;
    assert.deepEqual(check(args),[]);
    assert.deepEqual(check(args.replace('reflectionLayers:2','reflectionLayers:16')
      .replace('rayMediumDepth:1','rayMediumDepth:8')+',reflectionBounces:2,reflectionBranches:3,rayScatterSteps:2'),[]);
    reject(args.replace(',rayMediumDepth:1',''),'5',/raySunPaths requires rayMediumDepth in 1\.\.8/);
    reject(args.replace(',reflectionLayers:2',''),'5',/raySunPaths requires reflectionLayers in 2\.\.16/);
    reject(args.replace('reflectionLayers:2','reflectionLayers:1'),'5',/raySunPaths requires reflectionLayers in 2\.\.16/);
    for(const bad of ['0','9','2.0','2m','false'])
      reject(args.replace('rayMediumDepth:1','rayMediumDepth:'+bad),bad,/rayMediumDepth expects/);
    for(const bad of ['0','17','1.0','1m','false'])
      reject(args.replace('reflectionLayers:2','reflectionLayers:'+bad),bad,/reflectionLayers expects/);
    reject(args+',rayTriangles:0','0',/rayTriangles must be positive/);
  }
  reject(explicit.replace('rayMedia:true','rayMedia:false')+','+paths,'1',/rayMediumDepth requires rayMedia:true/);
  reject(explicit.replace('rayMaterials:true','rayMaterials:false')+','+paths,'2',/reflectionLayers requires rayMaterials:true/);
  assert.deepEqual(check(scene.replace('reflectionLayers:2','reflectionLayers:1')),[]);
});

test('07.03 catalog distinguishes bounded search from the medium’s optical strength',()=>{
  const [entry]=catalog('cinema.raySunPaths');
  assert.equal(entry.id,'cinema.raySunPaths');
  for(const term of ['raySunPaths','sun paths','solar caustics','折射焦散','镜中焦散','日光路径预算'])
    assert.deepEqual(catalog(term),[entry]);
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===entry.use));
  assert.deepEqual(diagnose(entry.use+VIEW),[]);
  const {type,default:def,minimum,maximum,help}=entry.fields.raySunPaths;
  assert.deepEqual([type,def,minimum,maximum],['i32',1,1,16]);
  assert.match(entry.description,/rayMediumDepth in 1\.\.8.*reflectionLayers in 2\.\.16/);
  assert.match(help,/center.*Medium\.caustics.*closed.*miss valid paths/);
  assert.match(catalog('rayMediumDepth')[0].fields.rayMediumDepth.help,/raySunPaths/);
  const [strength]=catalog('Medium.caustics');
  assert.deepEqual(strength.fields.caustics,catalog('Medium')[0].fields.caustics);
  assert.match(strength.description,/cinema\.raySunPaths/);
  assert.equal(entry.example,'acceptance/07/mirror-fold.wl');
  const c=compile(resolve(ROOT,entry.example),{portable:true});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.meta.cinema.raySunPaths>1&&c.report.rayPlan.features.solarCaustics);
});

test('07.03 authored solar budgets survive portable builds, omission and inactive media preserve legacy shaders',()=>{
  const file=resolve(ROOT,'acceptance/07/mirror-focus.wl');
  function publish(count,release,inactive=false){
    const readFile=overlay({[file]:text=>{
      if(count!==undefined)text=text.replace('rayMediumDepth:1','rayMediumDepth:1,raySunPaths:'+count);
      return inactive?text.replace(',caustics:f.tint.z',''):text;
    }});
    const c=compile(file,{portable:true,readFile,release,opt:release});
    assert.deepEqual(c.diags.json(),[]);
    const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
    const {cinema}=JSON.parse(new TextDecoder().decode(section));
    assert.deepEqual(cinema,c.meta.cinema);
    assert.equal(Object.hasOwn(cinema,'raySunPaths'),count!==undefined);
    assert.equal(cinema.raySunPaths,count);
    assert.deepEqual(c.report.rayPlan.budgets,{
      rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,...(count===undefined?{}:{raySunPaths:count})
    });
    assert.deepEqual(c.report.rayPlan.derived,{rayMaterials:true,rayMedia:true});
    assert.equal(!!c.report.rayPlan.features.solarCaustics,!inactive);
    return c.meta.rayShader;
  }
  for(const release of [false,true]){
    assert.equal(publish(undefined,release),publish(1,release));
    assert.equal(publish(undefined,release,true),publish(16,release,true));
    publish(16,release);
  }
});

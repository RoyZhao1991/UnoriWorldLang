import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname,resolve} from 'node:path';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {solarLowering} from '../src/ray-focus.mjs';
import {ROOT,build,mem,overlay} from './util.mjs';
import {helpers} from './normal-reference/oracle.mjs';

// Exercise the full compiler and inspect report. No shader parsing or GPU.
const scene=`use s from "std/stock"
use optics from "./optics.wl"
cinema {reflection:"scene",rayTriangles:16,reflectionLayers:2,rayMediumDepth:1}
material Water medium two_sided {surface(f){return optics.lens(f)}}
material Screen {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
world {
  place s.Block with Water at Transform{}
  place s.Panel with Screen at Transform{}
}`;
const optics=resolve(dirname(mem),'optics.wl');
function inspect(lib){
  const c=build(scene,{},{[optics]:lib});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.report.rayPlan.features.solarCaustics,true);
  return c.report.rayPlan;
}
function lens(fn,{normal='f.normal',ior='1.5',boundary='true'}={}){
  return `${fn}
pub fn lens(f:Fragment)->Medium{
  return Medium{normal:${normal},rough:0.0,caustics:0.7,
    ior:${ior},boundary:${boundary}}
}`;
}
function fallback(lib,reason,scope,expression){
  const {features,solarFallbacks}=inspect(lib);
  assert.equal(features.solarDifferentials,undefined);
  assert.equal(features.solarHelperCalls,undefined);
  assert.equal(solarFallbacks.length,1);
  const [{path,line,col,...actual}]=solarFallbacks;
  assert.deepEqual(actual,{material:'Water',reason,scope});
  assert.equal(resolve(path),optics);
  const lines=lib.split('\n');
  assert.equal(line,lines.findLastIndex(row=>row.includes(expression))+1);
  assert.equal(col,lines[line-1].indexOf(expression)+1);
}

test('07.03 the bilingual catalog points to an inspectable multi-material helper example',()=>{
  const [entry]=catalog('solarDifferentials');
  assert.equal(entry.id,'rayPlan.features.solarDifferentials');
  assert.equal(entry.stage,'compiler');
  for(const key of ['solarHelperCalls','solarFallbacks','normal derivative','法线求导','焦散求导']){
    assert.deepEqual(catalog(key),[entry]);
  }
  for(const term of ['wl inspect','solarHelperCalls','solarFallbacks'])assert.ok(entry.description.includes(term));
  const sample=inspect(lens(entry.use,{normal:'tilt(f.world)'}));
  assert.equal(sample.features.solarHelperCalls,2);
  const c=compile(resolve(ROOT,entry.example));
  assert.deepEqual(c.diags.json(),[]);
  const {features,solarFallbacks}=c.report.rayPlan;
  assert.equal(features.solarDifferentials,true);
  assert.equal(features.solarHelperCalls,3);
  assert.equal(solarFallbacks,undefined);
});

test('07.03 one failing imported operation identifies every affected material and preserves the probe payload',()=>{
  const main=resolve(ROOT,'acceptance/07/functions/triptych/main.wl');
  const wave=resolve(dirname(main),'../shared/wave.wl');
  const lib=`fn cap(z:f32)->f32 {
  return abs(z)
}
pub fn normal(x:f32,y:f32,t:f32,gain:f32)->vec3 {
  return normalize(vec3(cap(x),y+t,gain))
}`;
  const readFile=overlay({[wave]:lib});
  const c=compile(main,{readFile});
  assert.deepEqual(c.diags.json(),[]);
  const {features,solarFallbacks}=c.report.rayPlan;
  assert.equal(features.solarCaustics,true);
  assert.equal(features.solarDifferentials,undefined);
  assert.equal(features.solarHelperCalls,undefined);
  assert.deepEqual(solarFallbacks.map(d=>d.material).sort(),['Amber','Cobalt','Jade']);
  for(const {path,scope,reason,line,col} of solarFallbacks){
    assert.equal(resolve(path),wave);
    assert.deepEqual({scope,reason,line,col},{scope:'cap',reason:'unsupported-intrinsic',line:2,col:10});
  }
  // Disabling the derivative pass should change only the inspection data.
  const probes=compile(main,{readFile,[solarLowering]:{scalar:true,groups:true}});
  assert.equal(probes.report.rayPlan.solarFallbacks,undefined);
  assert.deepEqual(c.meta,probes.meta);
  assert.deepEqual(c.wasm,probes.wasm);
});

test('07.03 aliases and literal arguments survive a chain of complete Medium returns',()=>{
  const lib=`${helpers}
fn enclosed(b:bool)->bool{return b}
fn selectTilt(g:Fragment,mode:i32)->vec3{
  let p=g
  return if mode==1 {ripple(p.world,p.normal,p.tint)} else {p.normal}
}
fn optical(g:Fragment,closed:bool)->Medium{
  return Medium{normal:selectTilt(g,1),boundary:closed,rough:0.0,caustics:0.7}
}
pub fn lens(f:Fragment)->Medium{
  let alias=f
  return optical(alias,enclosed(true))
}`;
  const {features,solarFallbacks}=inspect(lib);
  assert.equal(features.solarDifferentials,true);
  // lens, enclosed, optical, selectTilt, ripple and two curlWave calls.
  assert.equal(features.solarHelperCalls,7);
  assert.equal(solarFallbacks,undefined);
});

test('07.03 report distinguishes rejected helper operations from unproved Medium fields',()=>{
  const tilt=fn=>lens(fn,{normal:'tilt(f.world)'});
  fallback(tilt('fn tilt(p:vec3)->vec3{return if p.y>0.0 {p} else {-p}}'),
    'spatial-control','tilt','p.y>0.0');
  fallback(tilt('fn tilt(p:vec3)->vec3{var n=p;n.x=p.y;return n}'),
    'unsupported-statement','tilt','n.x=p.y');
  fallback(tilt('fn tilt(p:vec3)->vec3{if p.y>0.0{return p} else {return -p}}'),
    'nonterminal-return','tilt','if p.y');
  fallback(tilt('fn tilt(p:vec3)->vec3{return p/p.z}'),
    'unsupported-expression','tilt','p/p.z');
  fallback(lens('fn read(g:Fragment)->vec3{let alias=g;return alias.view}',{normal:'read(f)'}),
    'fragment-field','read','alias.view');
  // These helpers are valid, but the values at their use sites violate
  // the fixed-index and closed-boundary requirements of this path.
  fallback(lens('fn index(p:vec3)->f32{return 1.5+p.y}',{ior:'index(f.world)'}),
    'varying-index','lens','index(f.world)');
  fallback(lens('fn index(p:vec3)->f32{var i=1.5;if p.y>0.0 {i=1.4};return i}',{ior:'index(f.normal)'}),
    'varying-index','lens','index(f.normal)');
  fallback(lens('fn closed(t:f32)->bool{return t>0.0}',{boundary:'closed(f.tint.x)'}),
    'unproved-boundary','lens','closed(f.tint.x)');
});

test('07.03 derivative depth includes the delegated medium and locates the first unexpanded call',()=>{
  function chain(n){
    const fns=Array.from({length:n},(_,i)=>
      'fn step'+i+'(v:vec3)->vec3{return '+(i?'step'+(i-1)+'(v)':'v')+'}');
    return lens(fns.join('\n'),{normal:'step'+(n-1)+'(f.world)'});
  }
  assert.equal(inspect(chain(15)).features.solarHelperCalls,16);
  fallback(chain(16),'expansion-limit','step1','step0(v)');
});

test('07.03 a shallow call tree can exhaust the expression budget independently of call count',()=>{
  // relay costs 64 visited expressions including call and argument. Its
  // aliases share one computed value, keeping the actual shader small.
  const aliases=Array.from({length:58},(_,i)=>'  let a'+(i+1)+'=a'+i);
  function repeated(count){
    const values=Array.from({length:count},(_,i)=>
      '  let p'+i+'=relay('+(i?'p'+(i-1):'f.world')+')');
    return `fn relay(v:vec3)->vec3{
  let a0=v*1.0
${aliases.join('\n')}
  return a58
}
pub fn lens(f:Fragment)->Medium{
${values.join('\n')}
  return Medium{normal:p${count-1},rough:0.0,caustics:0.7,boundary:true}
}`;
  }
  assert.equal(inspect(repeated(63)).features.solarHelperCalls,64);
  // The Fragment argument of lens consumes the first of 4096 visits.
  fallback(repeated(64),'expansion-limit','relay','a58');
});

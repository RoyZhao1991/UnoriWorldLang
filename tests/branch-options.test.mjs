import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {build,diagnose,VIEW} from './util.mjs';

const media='rayMaterials:true,rayMedia:true,reflectionLayers:3';
const base=media+',reflectionBounces:4,reflection:1.0';
const config=n=>'cinema {'+base+(n===undefined?'':',reflectionBranches:'+n)+'}';
const program=(cinema,override=false)=>`use s from "std/stock"
${cinema}
material Glass medium {surface(f){return Medium{normal:f.normal,ior:1.5,thickness:0.2}}}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.1}}}
world{
  place s.Panel with Mirror at Transform{}
  place s.Panel with Glass at Transform{pos:vec3(0.0,0.0,1.0)}${override?' radiance vec3(0.2)':''}
}`;

function reject(fields,span,message){
  const code='cinema {'+fields+'}'+VIEW;
  const ds=diagnose(code);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.equal(d.code,'E0260');
  assert.equal(d.severity,'error');
  assert.match(d.message,message);
  assert.equal(d.line,d.endLine);
  assert.equal(code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1),span);
}

test('07.03 reflectionBranches accepts exactly unitless integer literals from 1 to 128',()=>{
  for(const n of ['1','0x2','64','128'])assert.deepEqual(diagnose(config(n)+VIEW),[]);
  for(const value of ['-1','0','129','1.0','1.25','2e0','1s','2m','1hz','2000ms','true','null','"2"','[1]','{}'])
    reject(base+',reflectionBranches:'+value,value,/reflectionBranches expects an integer literal in 1\.\.128/);
  assert.match(diagnose(config('count')+VIEW)[0].message,/expected a literal/);
});

test('07.03 reflectionBranches requires media and a second segment and keeps media prerequisites',()=>{
  const branch='reflectionBranches:12';
  for(const fields of [branch,media+','+branch,media+',reflectionBounces:1,'+branch,
    'rayMaterials:true,reflectionBounces:2,'+branch,base.replace('rayMedia:true','rayMedia:false')+','+branch])
    reject(fields,'12',/reflectionBranches requires rayMedia:true and reflectionBounces in 2\.\.8/);
  const opts=branch+','+base;
  assert.deepEqual(diagnose('cinema {'+opts+'}'+VIEW),[]);
  reject(opts.replace('reflectionLayers:3,',''),'true',/rayMedia requires .*reflectionLayers/);
  reject(opts.replace('reflectionLayers:3','reflectionLayers:0'),'0',/reflectionLayers expects/);
  reject(opts.replace('reflectionBounces:4','reflectionBounces:1.0'),'1.0',/reflectionBounces expects/);
  reject(opts.replace('rayMedia:true','rayMedia:1'),'1',/rayMedia expects boolean/);
  reject(opts+',rayTriangles:0','0',/rayTriangles must be positive/);
  const ds=diagnose('cinema {'+opts.replace('rayMaterials:true','rayMaterials:false')+'}'+VIEW);
  assert.ok(ds.length>0&&ds.every(d=>d.code==='E0260'&&/requires rayMaterials:true/.test(d.message)));
});

test('07.03 branch help explains ordering, shared limits, exhaustion and omission in a usable declaration',()=>{
  const [entry]=catalog('cinema.reflectionBranches');
  assert.equal(entry.id,'cinema.reflectionBranches');
  for(const key of ['reflectionBranches','reflection branches','多重分光','镜中分光','反射分支','分光预算'])
    assert.deepEqual(catalog(key),[entry]);
  const {type,minimum,maximum,default:def,help}=entry.fields.reflectionBranches;
  assert.deepEqual([type,minimum,maximum,def],['i32',1,128,'omitted']);
  assert.match(entry.description,/per pixel/);
  assert.match(help,/depth first.*transmission.*continues alone.*main path/i);
  assert.equal(entry.example,'acceptance/07/mirror-branches.wl');
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===entry.use));
  assert.match(catalog('rayMedia')[0].fields.rayMedia.help,/reflectionBranches/);
  assert.deepEqual(diagnose(program(entry.use)+VIEW),[]);
});

function compiled(limit,release,override=false){
  const c=build(program(config(limit),override),{portable:true,opt:release,release});
  const section=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
  assert.equal(section.length,1);
  const meta=JSON.parse(new TextDecoder().decode(section[0]));
  assert.deepEqual(meta.cinema,c.meta.cinema);
  assert.equal(meta.rayShader,c.meta.rayShader);
  assert.ok(meta.rayShader);
  assert.equal(meta.cinema.reflectionBranches,limit);
  assert.equal(Object.hasOwn(meta.cinema,'reflectionBranches'),limit!==undefined);
  assert.equal(meta.rayMedia,override?undefined:true);
  return meta;
}

test('07.03 reachable glass specializes branch budgets and preserves omitted settings in portable Wasm',()=>{
  for(const release of [false,true]){
    const prior=compiled(undefined,release);
    const one=compiled(1,release);
    const many=compiled(128,release);
    assert.ok(one.rayShader!==many.rayShader,'different per-pixel branch limits must change secondary code');
    assert.ok(prior.rayShader!==many.rayShader,'omission retains the original splitting policy');
    const old=compiled(undefined,release,true);
    const unused=compiled(128,release,true);
    assert.equal(unused.rayShader,old.rayShader,'explicit radiance bypasses glass branching');
  }
});

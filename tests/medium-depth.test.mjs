import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {instanceRays} from '../runtime/ray-geometry.js';
import {instantiate} from '../wl.mjs';
import {diagnose,mem,src,VIEW} from './util.mjs';

const media='rayMaterials:true,rayMedia:true,reflectionLayers:4';
const cinema=options=>'cinema {'+options+'}';
const check=options=>diagnose(cinema(options)+VIEW);
function reject(options,span,message){
  const ds=check(options);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.equal(d.code,'E0260');
  assert.equal(d.severity,'error');
  assert.equal(d.line,1);
  assert.equal(d.endLine,1);
  assert.equal(cinema(options).slice(d.col-1,d.endCol-1),span);
  assert.match(d.message,message);
}

test('07.03 rayMediumDepth accepts only unitless integer literals in 1..8',()=>{
  const prefix=media+',rayMediumDepth:';
  for(const literal of ['1','2','8','0x8'])assert.deepEqual(check(prefix+literal),[]);
  for(const value of ['-1','0','9','2.0','1.5','2e0','2s','2m','2000ms','2hz','true','null','"2"','[2]','{}'])
    reject(prefix+value,value,/rayMediumDepth expects an integer literal in 1\.\.8/);
  assert.match(check(prefix+'depth')[0].message,/expected a literal/);
});

test('07.03 depth requires rayMedia and retains its dependencies independently of split and segment counts',()=>{
  const depth='rayMediumDepth:3';
  for(const opts of [depth,depth+',rayMaterials:true,reflectionLayers:4',media.replace('rayMedia:true','rayMedia:false')+','+depth])
    reject(opts,'3',/rayMediumDepth requires rayMedia:true/);
  const options=depth+','+media;
  reject(options.replace('rayMedia:true','rayMedia:1'),'1',/rayMedia expects boolean/);
  reject(options.replace(',reflectionLayers:4',''),'true',/rayMedia requires .*reflectionLayers/);
  reject(options.replace('reflectionLayers:4','reflectionLayers:0'),'0',/reflectionLayers expects/);
  reject(options.replace('rayMaterials:true','rayMaterials:false'),'4',/requires rayMaterials:true/);
  reject(options+',rayTriangles:0','0',/rayTriangles must be positive/);
  reject(options+',reflectionBranches:1','1',/reflectionBranches requires .*reflectionBounces/);
  for(const opts of [options,options+',reflectionBounces:1,rayTriangles:1',
      options+',reflectionBounces:3,reflectionBranches:2',media+',rayMediumDepth:8'])
    assert.deepEqual(check(opts),[]);
});

function publish(code,release=true){
  const c=compile(mem,{...src(code),portable:true,release,opt:release});
  const mod=new WebAssembly.Module(c.wasm);
  const section=name=>WebAssembly.Module.customSections(mod,'world.'+name)[0];
  const meta=JSON.parse(new TextDecoder().decode(section('meta')));
  assert.deepEqual(meta.cinema,c.meta.cinema);
  assert.equal(meta.rayShader,c.meta.rayShader);
  return {c,meta,section};
}

test('07.03 nested media help links a runnable WL scene with distinct two-sided volumes',()=>{
  const [entry]=catalog('cinema.rayMediumDepth');
  assert.equal(entry.id,'cinema.rayMediumDepth');
  for(const key of ['rayMediumDepth','nested media','solid glass','total internal reflection','嵌套介质','实体玻璃','介质深度','全内反射'])
    assert.deepEqual(catalog(key),[entry]);
  const {type,default:def,minimum,maximum}=entry.fields.rayMediumDepth;
  assert.deepEqual([type,def,minimum,maximum],['i32','omitted',1,8]);
  assert.ok(catalog('cinema')[0].exports.some(row=>row.signature===entry.use));
  assert.match(catalog('rayMedia')[0].fields.rayMedia.help,/rayMediumDepth/);
  assert.match(catalog('Medium')[0].description,/rayMediumDepth/);
  assert.deepEqual(diagnose(entry.use+VIEW),[]);
  assert.equal(entry.example,'acceptance/07/mirror-volumes.wl');
  const code=readFileSync(new URL('../'+entry.example,import.meta.url),'utf8');
  const {c,meta,section}=publish(code);
  assert.equal(meta.cinema.rayMediumDepth,2);
  assert.equal(meta.rayMedia,true);
  const p=instantiate(c);p.init();p.tick();p.view(0,320,180);
  const count=meta.nStatic+p.i32[meta.layout.n_dyn.addr>>2];
  const mesh={vertices:section('vertices'),indices:section('indices')};
  const glasses=instanceRays(meta,mesh,p.f32,p.i32,count).filter(r=>meta.materials[r.material]?.medium==='layer');
  assert.equal(glasses.length,2);
  assert.ok(glasses.every(r=>meta.materials[r.material].twoSided));
  assert.notEqual(glasses[0].tint[3],glasses[1].tint[3]);
});

test('07.03 explicit depth survives portable builds and radiance keeps glass out of the automatic path',()=>{
  const scene=(depth,force)=>`use s from "std/stock"
${cinema(media+(depth?',rayMediumDepth:'+depth:''))}
material Glass medium two_sided {surface(f){return Medium{normal:f.normal,boundary:true,ior:1.5}}}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0}}}
world{
  place s.Panel with Mirror at Transform{}
  place s.Block with Glass at Transform{pos:vec3(0.0,0.0,5.0)}${force?' radiance vec3(0.5)':''}
}${VIEW}`;
  for(const [depth,release] of [[1,false],[8,true]]){
    const {meta}=publish(scene(depth,false),release);
    assert.equal(meta.cinema.rayMediumDepth,depth);
    assert.equal(meta.cinema.reflectionBranches,undefined);
    assert.equal(meta.cinema.reflectionBounces,undefined);
    assert.equal(meta.rayMedia,true);
  }
  const previous=publish(scene(undefined,true)).meta;
  const override=publish(scene(8,true)).meta;
  assert.equal(Object.hasOwn(previous.cinema,'rayMediumDepth'),false);
  assert.equal(override.rayMedia,undefined);
  assert.ok(previous.rayShader);
  assert.equal(override.rayShader,previous.rayShader);
});

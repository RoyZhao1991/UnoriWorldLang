import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {build,diagnose,VIEW} from './util.mjs';

const scene=declaration=>`use s from "std/stock"
${declaration}
material Card {surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}
world{place s.Panel with Card at Transform{}}`;
const source=opts=>scene('cinema {'+opts+'}');
const errors=opts=>diagnose(source(opts)+VIEW).filter(x=>x.severity==='error');

test('cinema keeps implicit one-segment rendering and carries independent limits into portable builds',()=>{
  const old=build(source('reflection:1.0'));
  assert.deepEqual(old.meta.cinema,{reflection:1});
  assert.equal(old.meta.rayShader,undefined);
  const one=build(source('reflectionBounces:1,rayTriangles:0,reflection:1.0'));
  assert.equal(one.meta.cinema.reflectionBounces,1);
  assert.equal(one.meta.rayShader,undefined);
  assert.equal(one.report.codeBytes,old.report.codeBytes);
  assert.ok(one.wgsl===old.wgsl);
  for(const opt of [false,true]){
    const cfg={opt,release:opt,portable:true};
    const base=build(source('rayMaterials:true,reflection:0.0'),cfg);
    assert.deepEqual(base.meta.cinema,{rayMaterials:true,reflection:0});
    if(!opt)assert.doesNotMatch(base.meta.rayShader,/fn reflectedPath/);
    const both=build(source('reflectionBounces:8,reflectionLayers:16,rayMaterials:true,reflection:0.0,rayTriangles:2'),cfg);
    assert.deepEqual(both.meta.cinema,{reflectionBounces:8,reflectionLayers:16,rayMaterials:true,reflection:0,rayTriangles:2});
    const section=WebAssembly.Module.customSections(new WebAssembly.Module(both.wasm),'world.meta')[0];
    assert.deepEqual(JSON.parse(new TextDecoder().decode(section)).cinema,both.meta.cinema);
    assert.ok(both.meta.rayShader);
    if(!opt)assert.match(both.meta.rayShader,/fn reflectedPath/);
    const layers=build(source('rayMaterials:true,reflectionLayers:1'),cfg);
    assert.deepEqual(layers.meta.cinema,{rayMaterials:true,reflectionLayers:1});
  }
});

test('mirror counts require unitless integer literals and report the complete invalid value span',()=>{
  for(const [field,limit] of [['reflectionBounces',8],['reflectionLayers',16]]){
    for(const value of ['-2','0',String(limit+1),'2.5','2.0','2e0','2s','2000ms','2m','2hz','true','null','"2"','[2]','{}']){
      const opts='rayMaterials:true,'+field+':'+value;
      const ds=errors(opts);
      assert.equal(ds.length,1,opts);
      const [d]=ds;
      assert.equal(d.code,'E0260');
      assert.equal(d.message,'cinema.'+field+' expects an integer literal in 1..'+limit);
      assert.equal(d.line,2);
      assert.equal(d.endLine,d.line);
      assert.equal(source(opts).split('\n')[d.line-1].slice(d.col-1,d.endCol-1),value);
    }
    for(const value of ['1','0x2',String(limit)])
      assert.deepEqual(errors('rayMaterials:true,'+field+':'+value),[]);
    assert.match(errors('rayMaterials:true,'+field+':count')[0].message,/expected a literal/);
  }
});

test('extra reflections and every explicit layer budget require material rays with geometry capacity',()=>{
  for(const pair of ['reflectionBounces:2','reflectionLayers:1','reflectionLayers:16']){
    for(const prefix of ['','rayMaterials:false,']){
      const [d]=errors(prefix+pair);
      assert.equal(d.code,'E0260');
      assert.match(d.message,/requires rayMaterials:true/);
    }
    const [d]=errors(pair+',rayMaterials:true,rayTriangles:0');
    assert.equal(d.code,'E0260');
    assert.match(d.message,/rayTriangles must be positive/);
    assert.deepEqual(errors(pair+',rayMaterials:true'),[]);
  }
});

test('author help names each mirror limit, default and usable declaration',()=>{
  for(const [term,alias,max,def] of [['reflectionBounces','镜中镜',8,1],['reflectionLayers','镜中透明层',16,'omitted']]){
    const [entry]=catalog(term);
    assert.equal(entry.id,'cinema.'+term);
    assert.deepEqual(catalog(alias),catalog(entry.id));
    assert.equal(entry.fields[term].default,def);
    assert.equal(entry.fields[term].minimum,1);
    assert.equal(entry.fields[term].maximum,max);
    assert.deepEqual(diagnose(scene(entry.use)+VIEW).filter(x=>x.severity==='error'),[]);
    assert.ok(catalog('cinema')[0].exports.some(row=>row.signature.includes(term)));
  }
});

test('reflection layer opt-in admits thin sheets and keeps unsupported surfaces out of secondary shading',()=>{
  const opts='rayMaterials:true,reflection:1.0';
  const sheet=(cfg,kind='blend',field='opacity:0.25')=>source(cfg)
    .replace('material Card {','material Card '+kind+' {')
    .replace('normal:f.normal','normal:f.normal,'+field)+VIEW;
  const issues=code=>diagnose(code).filter(d=>d.severity==='error');
  const [d]=issues(sheet(opts+',reflectionBounces:2'));
  assert.equal(d.code,'E0266');
  assert.match(d.help,/reflectionLayers/);
  assert.deepEqual(issues(sheet(opts).replace('at Transform{}','at Transform{} radiance vec3(0.0)')),[]);
  const cfg=opts+',reflectionLayers:2';
  for(const kind of ['blend','blend two_sided','two_sided'])
    assert.deepEqual(issues(sheet(cfg,kind)),[]);
  assert.deepEqual(issues(sheet(cfg,'blend','particle:true')),[]);
  for(const invalid of [sheet(cfg,''),sheet(cfg,'blend','opacity:f.attr.w')])
    assert.ok(issues(invalid).some(d=>d.code==='E0266'));
});

test('fixed quality is discoverable without a player flag, including from Chinese queries',()=>{
  for(const key of ['adaptive','universe.adaptive','自适应','固定分辨率']){
    const [option]=catalog(key);
    assert.equal(option.id,'universe.adaptive');
    assert.equal(option.fields.adaptive.default,false);
    const c=build(option.use+'\n'+source('reflection:1.0,rayMaterials:true'));
    assert.equal(c.meta.universe.adaptive,false);
  }
  assert.ok(diagnose('universe {adaptive:"false"}'+VIEW).some(d=>d.code==='E0260'));
});

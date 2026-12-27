import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {catalog} from '../src/catalog.mjs';

const head='use s from "std/stock"\ncinema {rayMaterials:true,gi:1.0}\n';
const pure='material Card{surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}\n';
const draw='world{place s.Panel with Card at Transform{}}';
test('secondary ray type, reachability and explicit override are checked before emission',()=>{
  assert.throws(()=>build(head.replace('true','1')+pure+draw),/E0260/);
  assert.throws(()=>build(head.replace('true','true,rayTriangles:0')+pure+draw),/E0260/);
  for(const expr of ['f.worldDx','f.worldDy','vec3(f.pixelSpan)']){
    const c=build(head+pure.replace('f.tint.xyz',expr)+draw);
    assert.equal(c.meta.rayGradients,true);
    assert.match(c.meta.rayShader,/fn rayNeedsOffsets.*return false;/);
  }
  for(const expr of ['f.attr.xyz']){
    const code=head+pure.replace('f.tint.xyz',expr);
    assert.throws(()=>build(code+draw),/E0266.*opaque procedural/);
    const override=build(code+draw.replace('Transform{}','Transform{} radiance vec3(1.0)'));
    assert.equal(override.meta.rayShader,undefined);
    assert.ok(override.meta.layout.ray_colors);
  }
  const unmarked=build(head.replace('true','false')+pure+draw);
  assert.ok(!unmarked.meta.rayShader&&!unmarked.meta.layout.ray_colors);
  assert.match(build(head+pure+draw).meta.rayShader,/fn rayMaterial/);
  assert.equal(catalog('离屏材质')[0].id,'cinema.rayMaterials');
});

test('static and dynamic WL draws carry automatic material tags under both compilation modes',()=>{
  for(const name of ['relay-indirect','surface-reflection'])for(const opt of [true,false]){
    const c=compile(new URL('../acceptance/07/'+name+'.wl',import.meta.url).pathname,{opt,verify:validate});
    if(opt)assert.ok(c.proof.ok);
    const p=instantiate(c);p.init();p.view(0,320,180);
    const L=c.meta.layout,slots=p.i32[L.n_dyn.addr>>2]+c.meta.nStatic;
    assert.equal(slots,name==='relay-indirect'?13:2);
    for(let i=0;i<slots;i++)assert.equal(p.f32[(L.ray_colors.addr>>2)+4*i+3],2);
    assert.ok(!c.meta.rayShader.includes('surface_Brushed'));
  }
});

test('secondary stages recognize built-ins by symbol and include reachable particle shading',()=>{
  const helper='fn map_normal(color:vec3)->vec3{return color}\n';
  const c=build(head+helper+pure.replace('f.tint.xyz','map_normal(f.tint.xyz)')+draw);
  assert.equal(c.meta.rayGradients,undefined);
  assert.doesNotMatch(c.meta.rayShader,/fn map_normal\(/);
  assert.equal(c.meta.rayParticle,undefined);
  const mote=build(head+pure.replace('normal:f.normal','normal:f.normal,particle:true')+draw);
  assert.ok(mote.meta.rayParticle);
  assert.match(mote.meta.rayShader,/fn rayParticle/);
});

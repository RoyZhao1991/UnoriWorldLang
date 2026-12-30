import test from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {rasterUniformSlots} from '../src/wgsl.mjs';
import {webPage} from '../src/web.mjs';
import {build,ROOT} from './util.mjs';
import {panel,prepare,audit,compare} from './optimization-24h/raster-uniforms/audit.mjs';

test('host readouts, vertex updates and forced submissions retain all visible values',async()=>{
  const data=await audit();
  assert.deepEqual(data.records.map(r=>r.live.bytes),[76,76,76,48,80,80]);
  const dynamic=panel.replace('world{place s.Panel with Screen at translate(vec3(0.0))}','')
    .replace('print("{counter}")','print("{counter}")\n draw s.Panel with Screen at translate(vec3(f32(counter)*0.001,0.0,0.0))');
  const c=prepare(dynamic);
  assert.deepEqual(c.meta.rasterUniforms,[2]);
  const [,live]=await compare(c,{steps:16});
  assert.deepEqual(live.stats,{submissions:16,writes:2,bytes:52});
});

test('release keeps the proof, legacy and opt-out retain full upload behavior',async()=>{
  assert.equal(prepare(panel,{opt:false}).meta.rasterUniforms,undefined);
  const full=panel.replace('vec3(visual)','vec3(visual,f32(stage),f32(counter))');
  assert.equal(prepare(full).meta.rasterUniforms,undefined);
  const direct=panel.replace('material Screen {','material Screen display {')
    .replace('albedo:vec3(0.0),unlit:true,glow:shade()','albedo:shade()');
  const c=prepare(direct,{release:true});
  assert.equal(c.meta.output,'direct');
  assert.deepEqual(c.meta.rasterUniforms,[2]);
  const bytes=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta')[0];
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes)).rasterUniforms,[2]);
  assert.match(webPage(c),/rasterUniforms/);
  const [base,live]=await compare(c,{steps:16,force:true});
  assert.equal(base.stats.writes,16);
  assert.equal(live.stats.writes,2);
});

test('negative zero, NaN payloads and holes between live slots preserve raw word identity',async()=>{
  const c=prepare(panel);
  const raw=[0,0x80000000,0x7fc00001,0x7fc00002,0x7fc00002];
  const [,live]=await compare(c,{steps:raw.length,inject(i,cpu){cpu[8]=raw[i];}});
  assert.deepEqual(live.submitted,[0,1,2,3]);
  assert.deepEqual(live.updates,[[0,48],[32,4],[32,4],[32,4]]);
  const both=prepare(panel.replace('vec3(visual)','vec3(visual,f32(counter),0.0)'));
  assert.deepEqual(both.meta.rasterUniforms,[0,2]);
  const [,mixed]=await compare(both,{steps:10});
  assert.deepEqual(mixed.updates[8],[0,36]);
  assert.deepEqual(mixed.updates[9],[0,4]);
});

test('nested displacement, surface, sky and reflection readers stay live together',async()=>{
  const c=build(`use form from "std/form"
  uniform host:i32=0
  uniform pigment:f32=0.0
  uniform height:f32=0.0
  uniform dusk:f32=0.0
  fn offset(n:vec3)->vec3{return n*height}
  fn tint()->vec3{return vec3(pigment)}
  fn horizon()->vec3{return vec3(dusk)}
  sky(d){return horizon()}
  mesh Q {form.box(vec3(0.0),vec3(1.0),NO_ROTATION); displaced(0.3,0.1)}
  material Paint {
    displace(v){return offset(v.normal)}
    surface(f){return Surface{normal:f.normal,albedo:tint()}}
  }
  world{place Q with Paint at translate(vec3(0.0))}
  on view(a){reflection{height:-0.25}}`,{portable:true,noLod:true});
  assert.ok(c.meta.reflection);
  assert.deepEqual(c.meta.rasterUniforms,[1,2,3]);
  assert.deepEqual(c.meta.skySlots,[3]);
  assert.deepEqual(c.meta.motion.slots,[2]);
  const [,live]=await compare(c,{steps:5,inject(i,cpu){cpu[0]=i;for(let j=1;j<4;j++)cpu[j*4]=i>=j?0x3d800000:0;}});
  assert.deepEqual(live.submitted,[0,1,2,3]);
  assert.deepEqual(live.updates,[[0,64],[16,4],[32,4],[48,4]]);
});

test('GPU jobs and storage mirrors keep the original full uniform binding',()=>{
  const c=prepare(panel.replace('fn shade()',`storage gain:[f32;1] from visual
  storage results:[f32;16]
  compute mul(i) frame -> results {return gain[0]*f32(i)}
  fn shade()`));
  assert.ok(c.meta.compute);
  assert.equal(c.meta.rasterUniforms,undefined);
});

test('untracked, indirect, missing and secondary shader reads disable pruning',()=>{
  const prog={uniforms:[{slot:0},{slot:1}]};
  const decl='@group(0) @binding(2) var<uniform> U: array<vec4f, 2>;';
  const mod={code:decl+'let x=U[0].x;',uniformReads:new Set([0])};
  assert.deepEqual(rasterUniformSlots(mod,prog),[0]);
  for(const extra of ['U[1]','U[i]','U [0]','let a=U;','U[0u]',decl])
    assert.equal(rasterUniformSlots({...mod,code:mod.code+extra},prog),undefined);
  for(const code of ['U[0]',decl.replace(', 2>',', 1>')])
    assert.equal(rasterUniformSlots({...mod,code},prog),undefined);
  for(const key of ['rayDeform','rayShader','jobs','cells','interfaceWGSL'])
    assert.equal(rasterUniformSlots({...mod,[key]:true},prog),undefined);
  for(const extra of [{cinema:{}},{storage:[{}]},{uniforms:[{slot:1},{slot:0}]}])
    assert.equal(rasterUniformSlots(mod,{...prog,...extra}),undefined);
});

test('standalone release bundle refreshes a live surface independently of host-only ticks',()=>{
  execFileSync(process.execPath,['--no-warnings','--experimental-vm-modules','--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {record} from './tests/optimization-24h/mask-depth/record.mjs';
    import {panel,prepare} from './tests/optimization-24h/raster-uniforms/audit.mjs';
    import {webPage} from './src/web.mjs';
    for(const live of [true,false]){
      const c=prepare(live?panel:panel.replace('vec3(visual)','vec3(0.1)'),{release:true});
      const r=await record(webPage(c),{release:true});
      assert.equal(r.archive.length,1);
      for(let i=0;i<16;i++)await r.visit();
      assert.equal(r.archive.length,live?3:1);
    }
  `],{cwd:ROOT});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {build,ROOT} from './util.mjs';

const prism=join(ROOT,'acceptance/07/mirror-prism.wl');
const base='Surface{normal:f.normal,albedo:vec3(0.5),glow:f.tint.xyz';
const glow=base+',unlit:true}',lit=base+'}';
const emit='return '+glow;
const first='place s.Panel with A at Transform{}';
const second='place s.Panel with B at translate(vec3(0.0,0.0,4.0))';
const both=first+'\n'+second;
const override=' radiance vec3(0.25)';
function scene(a=emit,b=emit,placements=both,extra=''){
  return `use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2}
${extra}
material A {surface(f){${a}}}
material B {surface(f){${b}}}
world{${placements}}`;
}

function embeddedProgram(page){
  const block=page.match(/id="program">([A-Za-z0-9+/=]+)<\/script>/);
  assert.ok(block);
  const bytes=Buffer.from(block[1],'base64');
  return bytes[0]===0x1f&&bytes[1]===0x8b?gunzipSync(bytes):bytes;
}

function dispatch(page){
  assert.doesNotMatch(page,/\/\*lit:(?:start|end)\*\//);
  const start=page.indexOf('fn sampleRay('),end=page.indexOf('fn returnedLight(');
  assert.ok(start>0&&end>start);
  return page.slice(start,end);
}

function verify(c,expected){
  assert.equal(c.report.rayUnlit===true,expected);
  const before=Buffer.from(c.wasm);
  const normal=webPage(c,undefined,{specializeRays:false});
  const output=webPage(c);
  assert.ok(before.equals(c.wasm));
  for(const page of [normal,output])assert.ok(embeddedProgram(page).equals(before));
  assert.equal(output!==normal,expected);
  const full=dispatch(normal),actual=dispatch(output);
  for(const branch of ['if(s.unlit_)','rayDirect(','rayLamps(']){
    assert.ok(full.includes(branch),branch);
    assert.equal(actual.includes(branch),!expected,branch);
  }
  // The unconditional early return still needs the glow clamp, transparent
  // sheet weight and the explicit-radiance override before dispatch.
  for(const expression of ['clamp(s.glow_','return RaySample(glow,','sheetAlpha','return RaySample(tag.xyz,'])
    assert.ok(actual.includes(expression),expression);
}

test('07.03 the real two-emitter prism specializes the embedded renderer without changing either Wasm build',()=>{
  // The camera mirror is explicitly tagged with radiance. Its lit
  // material and the independent Medium must not block the two emitters.
  for(const release of [false,true])for(const opt of [false,true]){
    const c=compile(prism,{portable:true,release,opt});
    assert.equal(c.meta.rayMedia,true);
    assert.ok(c.meta.rayShader);
    verify(c,opt);
  }
});

test('07.03 a missing or non-boolean specialization proof always keeps the general dispatch',()=>{
  const c=build(scene(),{portable:true});
  verify(c,true);
  const normal=webPage(c,undefined,{specializeRays:false});
  for(const report of [undefined,{},...['false','true',1,{},false,null].map(rayUnlit=>({rayUnlit}))])
    assert.ok(webPage({...c,report})===normal);
});

test('07.03 every exit of every reachable automatic Surface must opt out of lighting',()=>{
  const early='if f.tint.x>0.5{return '+glow+'}\n';
  const loop='for i in 0..2 {if f.uv.x>f32(i){return '+glow+'}}\n';
  const fallthrough='return '+lit;
  verify(build(scene(early+emit,loop+emit)),true);
  for(const body of [early+fallthrough,early.replace(glow,lit)+emit,loop.replace(glow,lit)+emit,loop+fallthrough]){
    for(const [a,b] of [[body,emit],[emit,body]])verify(build(scene(a,b)),false);
  }
});

test('07.03 computed and indirect Surface results never masquerade as literal unlit returns',()=>{
  for(const body of [
    'return '+lit,
    'return '+base+',unlit:false}',
    'return '+base+',unlit:f.tint.x>0.0}',
    'return '+base+',unlit:if f.uv.y>0.5 {true} else {false}}',
    'let flag=true\nreturn '+base+',unlit:flag}',
    'let result='+glow+'\nreturn result',
    'var result='+glow+'\nresult.unlit=false\nreturn result',
    'return makeEmitter(f)'
  ]){
    const helper='fn makeEmitter(f:Fragment)->Surface{'+emit+'}';
    verify(build(scene(emit,body,both,helper)),false);
  }
});

test('07.03 one automatic use of a lit batch prevents specialization regardless of placement order',()=>{
  const explicit=second+override;
  for(const placements of [first,first+'\n'+explicit])verify(build(scene(emit,'return '+lit,placements)),true);
  for(const placements of [both+'\n'+explicit,explicit+'\n'+both])
    verify(build(scene(emit,'return '+lit,placements)),false);
});

test('07.03 media alone and entirely explicit radiance give no proof about Surface dispatch',()=>{
  const medium=`use s from "std/stock"
cinema {rayMaterials:true,rayMedia:true,reflectionLayers:2}
material Pane medium {surface(f){return Medium{normal:f.normal,ior:1.5,thickness:1.0}}}
world {place s.Panel with Pane at Transform{}}`;
  const c=build(medium);
  assert.equal(c.meta.rayMedia,true);
  verify(c,false);
  const explicit=build(scene(emit,emit,first+override+'\n'+second+override));
  assert.equal(explicit.report.rayUnlit,undefined);
  assert.ok(webPage(explicit)===webPage(explicit,undefined,{specializeRays:false}));
});

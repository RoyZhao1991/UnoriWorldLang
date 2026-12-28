import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {compile} from '../src/compile.mjs';
import {generalSolarPath} from '../src/ray-focus.mjs';
import {build,diagnose,overlay,ROOT,VIEW} from './util.mjs';

const entry=resolve(ROOT,'acceptance/07/mirror-focus.wl');
const options='reflection:"scene",rayTriangles:128,reflectionLayers:2,rayMediumDepth:1';
const lens='material Lens medium two_sided {surface(f){return Medium{normal:f.normal,boundary:true,rough:0.0,caustics:f.tint.x}}}';
const glass='place s.Block with Lens at Transform{}';
const receiver='place s.Panel with Card at Transform{}';
const scene=`use s from "std/stock"
cinema {${options}}
material Card {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
${lens}
world {
  ${glass}
  ${receiver}
}`;
const plan=c=>c.report.rayPlan;
const focused=c=>!!plan(c).features.solarCaustics;
const replaceFocus=value=>scene.replace(',caustics:f.tint.x',value?',caustics:'+value:'');

test('07.03 the authored focus example and explicit reflection dependencies generate identical programs',()=>{
  const readFile=overlay({[entry]:s=>s.replace('reflection:"scene"','reflection:1.0,rayMaterials:true,rayMedia:true')});
  for(const release of [false,true]){
    const opts={release,portable:true};
    const a=compile(entry,opts),b=compile(entry,{...opts,readFile});
    assert.deepEqual(a.diags.json(),[]);
    assert.equal(plan(a).strategy,'stack');
    assert.deepEqual(plan(a).derived,{rayMaterials:true,rayMedia:true});
    assert.deepEqual(plan(b).derived,{});
    assert.ok(focused(a)&&focused(b)&&WebAssembly.validate(a.wasm));
    assert.deepEqual(plan(a).budgets,{rayTriangles:18,reflectionLayers:2,rayMediumDepth:1});
    assert.deepEqual(a.meta,b.meta);
    assert.deepEqual(a.wasm,b.wasm);
  }
});

test('07.03 forcing general solar probes changes only the secondary shader and its inspection flag',()=>{
  for(const layers of [2,3,4,16]){
    const code=scene.replace('reflectionLayers:2','reflectionLayers:'+layers);
    const a=build(code),b=build(code,{[generalSolarPath]:true});
    assert.ok(focused(a)&&focused(b));
    assert.equal(plan(a).features.pairedProbes,layers===2);
    assert.equal(plan(b).features.pairedProbes,false);
    assert.deepEqual(plan(a),{...plan(b),features:{...plan(b).features,pairedProbes:layers===2}});
    const {rayShader:paired,...ma}=a.meta,{rayShader:general,...mb}=b.meta;
    assert.deepEqual(ma,mb);
    assert.equal(a.wgsl,b.wgsl);
    assert.equal(paired===general,layers!==2);
  }
  const invalid=diagnose(scene.replace(options,options+',pairedProbes:true')+VIEW);
  assert.ok(invalid.some(d=>d.code==='E0260'&&d.message.includes('pairedProbes')));
});

test('07.03 disabled caustics stay out of the shader, including aliases and constant conditions',()=>{
  for(const release of [false,true]){
    const a=build(replaceFocus(''),{release}),b=build(replaceFocus('0.0'),{release});
    assert.ok(!focused(a)&&!focused(b));
    assert.deepEqual(a.meta,b.meta);
    assert.deepEqual(a.wasm,b.wasm);
  }
  const zero=replaceFocus('if false {f.tint.x} else {off}')
    .replace('material Lens','const disabled:f32=0.0\nmaterial Lens')
    .replace('return Medium','let off=disabled;return Medium');
  assert.deepEqual(diagnose(zero+VIEW),[]);
  assert.ok(!focused(build(zero)));
  assert.ok(focused(build(zero.replace('if false','if f.tint.y>0.0'))));
  const [range]=diagnose(replaceFocus('1.01')+VIEW);
  assert.equal(range.code,'W0303');
  assert.match(range.message,/Medium\.caustics/);
});

function warnings(code,names){
  const c=build(code,{portable:true,release:true});
  const ds=c.diags.json();
  assert.deepEqual(ds,diagnose(code+VIEW));
  assert.deepEqual(ds.map(d=>{
    assert.equal(d.code,'W0307');
    assert.equal(d.severity,'warning');
    const field=code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1);
    assert.ok(d.message.includes('Medium.'+field));
    return field;
  }).sort(),names);
  return c;
}

test('07.03 sheets, deep water, incomplete boundaries and missing receivers keep diagnostic source spans',()=>{
  const sheet=scene.replace('boundary:true,','');
  for(const code of [sheet,sheet.replace('medium two_sided','medium deep'),
    scene.replace('boundary:true','boundary:false'),
    scene.replace('boundary:true','boundary:true,coverage:f.tint.y'),
    scene.replace('reflectionLayers:2','reflectionLayers:1'),
    scene.replace(receiver,receiver+' radiance vec3(0.0)'),
    scene.replace('albedo:f.tint.xyz','albedo:f.tint.xyz,unlit:true')]){
    assert.ok(!focused(warnings(code,['caustics'])));
  }
  assert.ok(!focused(warnings(scene.replace(',rayMediumDepth:1',''),['boundary','caustics'])));
  assert.ok(focused(warnings(scene.replace('boundary:true','boundary:true,coverage:1.0'),[])));
  assert.ok(focused(warnings(scene.replace('boundary:true','boundary:true,focus_normal:f.normal'),['focus_normal'])));
  const [error]=diagnose(scene.replace('two_sided','')+VIEW);
  assert.equal(error.code,'E0266');
  assert.match(error.message,/two_sided/);
});

test('07.03 shared dynamic field assignments distinguish full, partial and overridden consumers',()=>{
  const common=scene.replace(lens,`fn interfaceFor(f:Fragment)->Medium {
  var m=Medium{normal:f.normal,rough:0.0}
  m.caustics=f.tint.x
  return m
}
material Lens medium two_sided {surface(f){var m=interfaceFor(f);m.boundary=true;return m}}
material Film medium {surface(f){return interfaceFor(f)}}`);
  const film='place s.Panel with Film at Transform{}';
  const opaque=' radiance vec3(0.0)';
  assert.ok(focused(warnings(common,[])));
  assert.ok(!focused(warnings(common.replace(glass,glass+opaque),[])));
  assert.ok(!focused(warnings(common.replace(glass,film),['caustics'])));
  for(const items of [[glass,film],[film,glass]]){
    const mixed=common.replace(glass,items.join('\n  '));
    const c=warnings(mixed,['caustics']);
    assert.ok(focused(c));
    assert.match(c.diags.json()[0].message,/only.*closed/);
    assert.ok(focused(warnings(mixed.replace(film,film+opaque),[])));
  }
});

test('07.03 the compiler can prune the connection only if every receiver skips surface lighting',()=>{
  const card='return Surface{normal:f.normal,albedo:f.tint.xyz}';
  const dust='return Surface{normal:f.normal,albedo:f.tint.xyz,particle:true,opacity:0.5}';
  const glow='return Surface{normal:f.normal,albedo:f.tint.xyz,unlit:true}';
  const variant=(a,b)=>scene.replace('material Card {','material Card blend {')
    .replace(card,'if f.tint.w>0.5 {'+a+'}\n  '+b);
  for(const [a,b] of [[dust,glow],[glow,dust],[dust,dust]]){
    const c=warnings(variant(a,b),['caustics']);
    assert.ok(!focused(c)&&plan(c).features.particle);
  }
  for(const [a,b] of [[dust,card],[card,dust],[dust.replace('particle:true','particle:f.tint.x>0.0'),glow]]){
    const c=warnings(variant(a,b),[]);
    assert.ok(focused(c)&&plan(c).features.particle);
  }
});

test('07.03 a smooth lens coexists with rough porous media, deep water, particles, clouds and scattering',()=>{
  const code=scene.replace('rayMediumDepth:1',
    'rayMediumDepth:2,rayOverlap:true,rayOriginSolids:3,reflectionBounces:2,reflectionBranches:3,'+
    'rayRoughSamples:2,rayScatterSteps:4,rayCloud:true,rayEnvironment:true')
    .replace('rough:0.0','rough:0.0,scattering:vec3(0.02+f.pixelSpan),phase:0.2')
    .replace('world {',`cloud {count:3}
material Tide medium deep {surface(f){return Medium{normal:f.normal}}}
material Shell medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,coverage:f.tint.x,rough:0.25}}
}
material Dust blend {
  surface(f){return Surface{normal:f.normal,particle:true,opacity:0.5,albedo:f.tint.xyz}}
}
world {
  place s.Panel with Tide at Transform{}
  place s.Block with Shell at Transform{}
  place s.Panel with Dust at Transform{}`);
  const a=warnings(code,[]),b=warnings(code.replace('caustics:f.tint.x','caustics:0.0'),[]);
  assert.ok(focused(a)&&!focused(b));
  assert.equal(plan(a).strategy,'stack');
  for(const key of ['media','deep','particle','cloud','scatter','gradients']){
    assert.equal(plan(a).features[key],true,key);
    assert.equal(plan(b).features[key],true,key);
  }
  assert.deepEqual(plan(a).resources,plan(b).resources);
  assert.deepEqual(plan(a).budgets,plan(b).budgets);
});

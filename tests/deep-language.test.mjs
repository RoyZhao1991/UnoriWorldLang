import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/catalog.mjs';
import {webPage} from '../src/web.mjs';
import {build,VIEW,diagnose} from './util.mjs';
import {validate} from '../verify/index.mjs';

const program=(body,extra='',settings='')=>`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2${settings}}
${extra}
material Tide medium deep {
  surface(f){${body}}
}
world {place s.Panel with Tide at Transform{}}`;
const medium='Medium{normal:f.normal,pixel_variance:0.0}';
const sample='return '+medium;
const release={portable:true,release:true,verify:validate,inferVariance:true};
test('07.03 deep material is discoverable, typed and generated only on the reachable automatic path',()=>{
  for(const term of ['medium deep','deep medium','镜中深水','深介质','深水反射']){
    const [row]=catalog(term);
    assert.equal(row.id,'medium deep');
    assert.equal(row.example,'acceptance/07/mirror-deep.wl');
  }
  for(const opt of [true,false]){
    const s=program(sample),c=build(s,{...release,opt});
    if(opt)assert.ok(c.proof.ok);
    assert.ok(c.meta.rayDeep&&c.meta.rayMedia);
    assert.match(c.meta.rayShader,/fn rayDeep\(/);
    assert.match(webPage(c),/fn rayDeepAt/);
    const p=build(s.replace('at Transform{}','at Transform{} radiance vec3(1.0)'),{...release,opt});
    assert.ok(!p.meta.rayDeep&&!p.meta.rayMedia&&!p.meta.rayShader);
    assert.doesNotMatch(webPage(p),/rayDeepAt|deepNormal|rayIsDeep/);
    const f=build(s.replace('medium deep','medium'),{...release,opt});
    assert.ok(f.meta.rayMedia&&!f.meta.rayDeep);
    assert.doesNotMatch(webPage(f),/rayDeepAt|deepNormal|rayIsDeep/);
  }
});

test('07.03 prove explicit nonnegative variances, retaining neighbours for unknowns and writes',()=>{
  const cases=[
    [sample,false],
    ['return Medium{normal:f.normal}',true],
    ['return Medium{normal:f.normal,pixel_variance:-1.0}',true],
    [sample.replace('0.0','HALF*0.5'),false],
    [sample.replace('0.0','f.tint.x'),true],
    ['var m='+medium+'\n m.pixel_variance=-1.0\n return m',true],
    ['var m='+medium+'\n m.pixel_variance-=1.0\n return m',true],
    ['var m='+medium+'\n m.pixel_variance=0.001\n return m',false],
    ['if f.tint.w>0.5 {return Medium{normal:f.normal}}\n'+sample,true],
    ['return shade(f)',true],
    ['return alter('+medium+')',true]
  ];
  const extra=`const HALF:f32=0.5
fn shade(f:Fragment)->Medium{return Medium{normal:f.normal}}
fn alter(w:Medium)->Medium{var m=w
  m.pixel_variance-=0.5
  return m}`;
  for(const [code,auto] of cases){
    const c=build(program(code,extra),release);
    assert.equal(!!c.meta.rayGradients,auto,code);
    assert.equal(c.meta.rayShader.includes('fn rayNeedsOffsets'),auto,code);
    assert.equal(build(program(code,extra),{...release,inferVariance:false}).meta.rayGradients,true,code);
  }
  const source=readFileSync(new URL('../acceptance/07/mirror-deep.wl',import.meta.url),'utf8');
  assert.ok(!diagnose(source).length);
  const f=build(program(sample.replace('f.normal','normalize(f.normal+f.worldDx)')),release);
  assert.ok(f.meta.rayGradients);
  assert.match(f.meta.rayShader,/fn rayNeedsOffsets.*return false;/);
});

test('07.03 deep GGX texture is counted once, both with and without a sky probe',()=>{
  for(const env of [false,true])for(const slots of [16,17]){
    const n=slots-8-(env?2:1);
    const text=Array.from({length:n},(_,i)=>'texture T'+i+'[2,2] mipmap {rect(vec2(0.0),vec2(2.0),vec4(1.0),0.0)}').join('\n');
    const expr=Array.from({length:n},(_,i)=>'sample2d(T'+i+',f.uv).xyz').join('+');
    const code=program(sample.replace('f.normal','f.normal,absorption:'+expr),text,env?',rayEnvironment:true':'');
    const {meta:m,diags}=build(code,release);
    assert.ok(m.rayGradients);
    assert.match(m.rayShader,/fn rayNeedsOffsets.*return id==/);
    assert.equal(m.rayImages.ids.length,n);
    const dfg=[...m.rayShader.matchAll(/@binding\((\d+)\)\s*var ggxTable/g)];
    assert.deepEqual(dfg.map(a=>+a[1]),[env?20:18]);
    assert.equal(m.requiredLimits?.maxSampledTexturesPerShaderStage,slots===17?17:undefined);
    assert.equal(diags.json().filter(d=>d.code==='W0305').length,Number(slots===17));
  }
});

test('07.03 a shared helper keeps separate finite and deep diagnostics',()=>{
  const extra=`fn mixin(f:Fragment)->Medium{return Medium{normal:f.normal,rough:0.2,
    scattering:vec3(0.3),phase:0.5,foam:0.5,boundary:true}}
material Film medium {surface(f){return mixin(f)}}`;
  const code=program('return mixin(f)',extra);
  const warnings=s=>diagnose(s+VIEW).filter(d=>d.code==='W0307').map(d=>d.message);
  const water=warnings(code);
  assert.equal(water.length,1);
  assert.match(water[0],/boundary.*deep/);
  const both=warnings(code.replace('world {','world {place s.Panel with Film at Transform{}\n'));
  for(const name of ['rough','scattering','phase','foam'])assert.ok(both.some(x=>x.includes('Medium.'+name)),name);
  assert.ok(both.includes(water[0]));
});

test('07.03 choose the direct deep path only for a single segment without other layer types',()=>{
  const current=program(sample),code=s=>build(s,release).meta.rayShader;
  assert.match(code(current),/fn reflectedPath\(p:vec3f/);
  assert.doesNotMatch(code(current),/var exitAt=/);
  const reserved=code(program(sample,'',',rayMediumDepth:2,rayOriginSolids:4'));
  assert.match(reserved,/fn rayOriginEligible\(/);
  assert.match(reserved,/fn rayOriginKeep\(/);
  assert.match(code(current.replace('pixel_variance:0.0','coverage:f.tint.w')),/fn reflectedRank\(p:vec3f/);
  for(const s of [
    current.replace('reflection:1.0','reflection:1.0,reflectionBounces:2'),
    current.replace('reflection:1.0','reflection:1.0,rayRoughSamples:2'),
    current.replace('world {','cloud {count:3}\nworld {').replace('rayMedia:true','rayMedia:true,rayCloud:true'),
    ...['medium {surface(f){return Medium{normal:f.normal}}}',
      'blend {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),opacity:0.5}}}',
      'two_sided {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),opacity:0.5}}}']
      .map(m=>current.replace('world {','material Pane '+m+'\nworld {place s.Panel with Pane at Transform{}\n'))
  ])assert.match(code(s),/var exitAt=/,s);
  const reference=build(current,{...release,terminalDeep:false});
  assert.match(reference.meta.rayShader,/var exitAt=/);
  assert.equal(build(current).meta.rayGradients,true);
});

test('07.03 diagnose the unlit mirror in the first WL draft at the literal return only',()=>{
  const warnings=code=>{
    const ds=diagnose(code);
    assert.ok(!ds.some(d=>d.severity==='error'),JSON.stringify(ds));
    return ds.filter(d=>d.code==='W0310');
  };
  const draft=readFileSync(new URL('../evidence/deep/art/first.wl',import.meta.url),'utf8');
  const [d,...rest]=warnings(draft);
  assert.ok(d&&!rest.length);
  assert.match(d.message,/Mirror.*Surface\.metal/);
  assert.match(d.help,/remove unlit:true/);
  assert.equal(draft.split('\n')[d.line-1].slice(d.col-1,d.endCol-1),'unlit');
  assert.deepEqual(warnings(draft.replace('unlit:true,','')),[]);
  const finished=readFileSync(new URL('../examples/breakwater/main.wl',import.meta.url),'utf8');
  assert.deepEqual(warnings(finished),[]);
  const section=`use s from "std/stock"
cinema {reflection:1.0}
material Metal {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),scene_reflection:1.0,unlit:true}}}
world{place s.Panel with Metal at Transform{}
place s.Block with Metal at Transform{}}${VIEW}`;
  assert.equal(warnings(section).length,1);
  for(const code of [section.replace('unlit:true','unlit:f.tint.w>0.5'),
    section.replace('reflection:1.0','reflection:0.0'),
    section.replace('scene_reflection:1.0','metal:0.0'),
    section.replace(/world\{[^]*?\}\}\n/,''),
    section.replace('material Metal {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),scene_reflection:1.0,unlit:true}}}',
      'fn draft(f:Fragment)->Surface{return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,unlit:true}}\nmaterial Metal {surface(f){var s=draft(f)\n s.unlit=false\n return s}}')
  ])assert.deepEqual(warnings(code),[]);
});

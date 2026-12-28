import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW} from './util.mjs';

const first='material First medium two_sided {surface(f){return FOG[0]}}';
const shell='material Shell medium two_sided {surface(f){return FOG[0]}}';
const program=`use s from "std/stock"
cinema {rayMaterials:true,rayMedia:true,rayMediumDepth:2,rayScatterSteps:4,reflectionLayers:4}
const FOG:[Medium;1]=[Medium{normal:vec3(0.0,0.0,1.0),boundary:true,scattering:vec3(0.1)};1]
${first}
${shell}
world {place s.Block with Shell at Transform{}}`;

test('07.03 each material inherits shared medium properties independently of declaration order',()=>{
  for(const scene of [program,program.replace(first,''),program.replace(first+'\n'+shell,shell+'\n'+first)]){
    const {meta,diags}=build(scene);
    assert.deepEqual(diags.json(),[]);
    assert.match(meta.rayShader,/struct RayStack /);
    assert.match(meta.rayShader,/fn rayScatter\(/);
    assert.equal(meta.rayShader.match(/var<private> c_\d+_FOG:/g).length,1);
    assert.doesNotMatch(meta.rayShader,/init_c_\d+_FOG/);
  }
  // No other reads or writes in the first material may leak into the second.
  const unrelated=program.replace(first,first.replace('return FOG[0]',
    'var m=FOG[0];m.coverage=0.1;m.phase=0.7;return m')).replace('scattering:vec3(0.1)','scattering:vec3(0.0)');
  assert.deepEqual(diagnose(unrelated+VIEW),[]);
  assert.doesNotMatch(build(unrelated).meta.rayShader,/fn rayScatter\(/);
});

test('07.03 nested and repeated constant reads flow through helper functions',()=>{
  const nested=program.replace(shell,`struct Sample {value:Medium}
const A:[Sample;2]=[Sample{value:FOG[0]};2]
const B:[Medium;2]=[A[1].value,A[0].value]
fn lookup(i:i32)->Medium {return B[i]}
material Shell medium two_sided {surface(f){return lookup(0)}}`);
  for(const release of [false,true]){
    const {meta,diags}=build(nested,{release,portable:true});
    assert.deepEqual(diags.json(),[]);
    assert.match(meta.rayShader,/fn rayScatter\(/);
    for(const name of ['A','FOG'])assert.match(meta.rayShader,new RegExp('const init_c_\\d+_'+name+'\\b'));
    assert.doesNotMatch(meta.rayShader,/=[^;]*\bc_\d+_(?:FOG|A)\[/);
  }
});

test('07.03 cached Medium declarations keep coverage checks and diagnostics on their own fields',()=>{
  const issue=source=>diagnose(source+VIEW).map(d=>[d.code,d.message]);
  const [sided]=issue(program.replace(shell,shell.replace('two_sided','')));
  assert.equal(sided[0],'E0266');
  assert.match(sided[1],/two_sided/);
  const partial=program.replace('boundary:true','boundary:true,coverage:0.35');
  assert.deepEqual(issue(partial),[]);
  const {meta}=build(partial);
  assert.match(meta.rayShader,/fn rayAdmits\(/);
  assert.match(meta.rayShader,/fn rayTransmissionRank\(/);
  assert.doesNotMatch(build(program).meta.rayShader,/fn rayAdmits|fn rayTransmissionRank/);
  const warnings=diagnose(program.replace('rayScatterSteps:4,','')+VIEW);
  assert.equal(warnings.length,1);
  assert.equal(warnings[0].code,'W0307');
  assert.match(warnings[0].message,/Medium.scattering/);
  assert.equal(warnings[0].line,3);
});

test('cached Surface arrays retain relief and cutout flags in later readers',()=>{
  const scene=program.replaceAll(' medium two_sided',' two_sided').replaceAll('Medium{','Surface{')
    .replace('[Medium;','[Surface;').replace('boundary:true,scattering:vec3(0.1)','albedo:vec3(0.6),height:0.1');
  const {meta}=build(scene);
  for(const name of ['First','Shell'])assert.equal(meta.materials.find(m=>m.name===name).bump,true);
  const cut=scene.replace('height:0.1','opacity:0.5');
  assert.match(build(cut).meta.rayShader,/fn rayCutout/);
  const [error]=diagnose(cut.replace(/cinema .*/, 'cinema {rayMaterials:true}')+VIEW);
  assert.equal(error.code,'E0266');
  assert.match(error.message,/cutout/);
  assert.match(error.help,/reflectionLayers/);
});

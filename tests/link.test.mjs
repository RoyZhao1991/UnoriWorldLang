import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,VIEW} from './util.mjs';
import {checkSymbols} from '../src/link.mjs';

const shared = `struct Sample { power:f32 }
fn surface_Glass(x:f32)->Sample {return Sample{power:x}}
material Glass { surface(f) {return Surface{normal:f.normal,albedo:vec3(surface_Glass(0.2).power)}} }`;
const src = `use a from "./a/my-file.wl"
use b from "./b/my-file.wl"`;
const files = {'a/my-file.wl':shared,'b/my-file.wl':shared};

test('same module basename, struct, material and helper names have distinct final shader symbols',()=>{
  assert.deepEqual(diagnose(src+VIEW,files).filter(x=>x.severity==='error'),[]);
  const c=build(src,{},files);
  const mats=c.meta.materials;
  assert.equal(mats.length,2);
  assert.notEqual(mats[0].surface,mats[1].surface);
  const names=mats.flatMap(m=>Object.values(m.entry));
  assert.notEqual(mats[0].entry.fs,mats[1].entry.fs);
  assert.equal(mats[0].entry.sh,mats[1].entry.sh);
  assert.equal(mats[0].entry.vs,mats[1].entry.vs);
  assert.equal(new Set(names).size,4);
  assert.equal(checkSymbols(c.wgsl,names),undefined);
  assert.doesNotMatch(c.wgsl,/my-file|U_COUNT|undefined/);
  assert.equal(new TextDecoder().decode(WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.wgsl')[0]),c.wgsl);
});
test('a duplicate, or a missing linked stage is rejected without loading the page',()=>{
  assert.match(checkSymbols('fn fs_Glass() {}\nfn fs_Glass() {}',[]),/duplicate.*fs_Glass/);
  assert.match(checkSymbols('fn vs_1() {} // fn fs_1()', ['vs_1','fs_1']),/missing.*fs_1/);
});

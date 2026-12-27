import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,diagnose,VIEW} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {solvePose} from '../runtime/rig.js';

const rigid = {format:'wlrig-1',pad:2,
  positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],
  normals:[0,0,1,0,0,1,0,0,1],uv:[0,0,1,0,0,1],
  joints:[{name:'base',parent:-1,pivot:[0,0,0]},{name:'fin',parent:0,pivot:[1,0,0]}],
  weights:[[[0,1]],[[0,.3],[1,.7]],[[1,1]]],
  targets:[{name:'curl',deltas:[[2,.35,0,0,0,0,0]]}]};
const program='state axis:[vec3;2]=[vec3(0.0);2]\nstate blend:[f32;1]=[0.0;1]\nmesh Flap from "fin.wlrig" pose axis morph blend';
const files=patch=>({'fin.wlrig':JSON.stringify({...rigid,...patch})});
test('rest-space transforms compose through a moving parent and a twist follower',()=>{
  const pose=Float32Array.of(0,0,Math.PI/2, Math.PI/2,0,0);
  const m=new Float32Array(37);
  solvePose({...rigid,base:0,twists:[{follow:1,driver:1,axis:[1,0,0],gain:-.5}]},pose,[.75],m);
  function point(i,x,y,z){return [0,4,8].map(q=>{const k=i*12+q;return m[k]*x+m[k+1]*y+m[k+2]*z+m[k+3]})}
  const near=(p,q)=>assert.ok(p.every((v,i)=>Math.abs(v-q[i])<1e-6));
  near(point(1,1,0,0),[0,1,0]);near(point(1,1,1,0),[0,1,1]);
  near(point(2,1,1,0),[-Math.SQRT1_2,1,Math.SQRT1_2]);assert.equal(m[36],.75);
});
test('invalid pose, weights, delta index and cycles fail before page creation',()=>{
  for(const change of [
    {weights:[[[0,.7]],[[1,1]],[[0,1]]]}, {joints:[{name:'tip',parent:0,pivot:[0,0,0]}]},
    {weights:[[[3,1]],[[1,1]],[[0,1]]]}, {targets:[{name:'curl',deltas:[[3,0,0,1,0,0,0]]}]},
    {indices:[0,1,5]}, {pad:0},
  ]) assert.ok(diagnose(program+VIEW,files(change)).some(d=>d.severity==='error'));
  assert.ok(diagnose(program.replace('pose axis','pose unknown')+VIEW,files({})).some(d=>d.severity==='error'));
  const plain=build('');
  assert.ok(!plain.wgsl.includes('fn deform('));
  assert.ok(!webPage(plain).includes('function solvePose('));
});
test('asset notices are data in both targets, including markup and repeated text',()=>{
  const note='asset </template><img src=x> & interface';
  const emit=portable=>build(program,{assetNotices:[note],portable},files({notices:[note]}));
  const result=emit(true);
  assert.equal(result.meta.rigs.length,1);
  const html=webPage(result);
  assert.ok(html.includes('asset &lt;/template>&lt;img src=x> &amp; interface'));
  assert.ok(!html.includes('<img src=x>'));
  assert.deepEqual(WebAssembly.Module.customSections(new WebAssembly.Module(result.wasm),'world.notices'),[]);
  const {wasm}=emit(false);
  {
    const [raw]=WebAssembly.Module.customSections(new WebAssembly.Module(wasm),'world.notices');
    const notices=new TextDecoder().decode(raw);
    assert.equal(notices.split(note).length,2);
    for(const name of ['LICENSE','NOTICE'])assert.ok(notices.includes(readFileSync(new URL('../'+name,import.meta.url),'utf8')));
  }
});

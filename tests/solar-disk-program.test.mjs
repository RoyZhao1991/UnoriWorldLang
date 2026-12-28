import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ROOT} from './util.mjs';
import {entry,rotations} from './focus-roots-reference.mjs';

function build(path,t){
  const source=readFileSync(path,'utf8');
  t.diagnostic(JSON.stringify({file:path.slice(ROOT.length+1),bytes:Buffer.byteLength(source),
    lines:source.trimEnd().split('\n').length}));
  const c=compile(path,{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  const mod=new WebAssembly.Module(c.wasm);
  const mesh=['vertices','indices'].map(key=>{
    const data=WebAssembly.Module.customSections(mod,'world.'+key);
    assert.equal(data.length,1);
    assert.ok(data[0].byteLength>0);
    return new Uint8Array(data[0]);
  });
  const p=instantiate(c);
  p.init();
  return {p,mesh};
}

function words(p,k){
  const {addr,words}=p.meta.layout[k];
  return p.i32.subarray(addr/4,addr/4+words);
}
const angleWord=4*25; // F[25].x carries tan(angular diameter / 2).
const bits=x=>new Int32Array(Float32Array.of(x).buffer)[0];

test('07.03 solar diameter changes only the angular input across rotations and stops',t=>{
  const {p:point,mesh}=build(entry,t);
  const {p:disk,mesh:other}=build(join(ROOT,'acceptance/07/mirror-disk.wl'),t);
  assert.deepEqual(other,mesh);
  for(const key of ['cinema','materials','meshes','batches','indexFormat','nStatic'])
    assert.deepEqual(disk.meta[key],point.meta[key],key);
  const press=(p,k)=>{assert.ok(Object.hasOwn(p.meta.keys,k));p.key(k,1);p.key(k,0);};
  const both=k=>{press(point,k);press(disk,k);};
  function compare(degrees){
    for(const p of [point,disk]){p.tick();p.view(0,320,180);}
    const diameter=Math.fround(degrees*Math.PI/180);
    assert.equal(disk.state('mirror-disk.diameter'),diameter);
    const frame=words(disk,'frame'),ref=words(point,'frame');
    assert.equal(ref[angleWord],0);
    if(!degrees)assert.deepEqual(frame,ref);
    else{
      // The two positive diameters may incur one f32 ULP in the WL tangent.
      assert.ok(Math.abs(frame[angleWord]-bits(Math.tan(diameter/2)))<=1);
      assert.deepEqual(frame.subarray(0,angleWord),ref.subarray(0,angleWord));
      assert.deepEqual(frame.subarray(angleWord+1),ref.subarray(angleWord+1));
    }
    // Compare the actual Wasm view inputs, including transforms and ray tags.
    for(const k of ['insts','uniforms','ray_colors','lights','cam','n_dyn','visible','first','count','morph'])
      assert.deepEqual(words(disk,k),words(point,k),k);
    return frame[angleWord];
  }
  const initial=compare(.53);
  for(const [key,angle] of Object.entries(rotations)){
    both(key);
    for(const [i,x] of [0,3.648,4.248,4.848].entries()){
      both('Digit'+i);
      for(const [code,value] of [['KeyP',0],['KeyF',2],['KeyS',.53]]){
        press(disk,code);
        const tangent=compare(value);
        if(code==='KeyS')assert.equal(tangent,initial);
        assert.equal(disk.state('mirror-disk.angle'),Math.fround(angle*Math.PI/180));
        assert.equal(disk.state('mirror-disk.stopX'),Math.fround(x));
        assert.equal(words(disk,'n_dyn')[0],x?2:1);
      }
    }
  }
});

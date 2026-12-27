import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {identityOrder} from '../runtime/render.js';
import {WordSpan} from '../runtime/vector.js';
import {mem,src} from './util.mjs';
import {cards} from './identity-direct-scenes.mjs';

const build=(code,options={})=>compile(mem,{...src(code),portable:true,...options});

test('identity variant changes only the instance index expression',()=>{
  const normal=build(cards()),optIn=build(cards(),{identityDirect:true});
  assert.deepEqual(normal.wasm,build(cards(),{identityDirect:false}).wasm);
  assert.equal(normal.report.direct.identityDirect,undefined);
  assert.equal(optIn.report.direct.identityDirect,true);
  assert.deepEqual(normal.meta.layout,optIn.meta.layout);
  let canonical=optIn.wgsl;
  for(const {entry} of optIn.meta.materials){
    const vertex=name=>optIn.wgsl.match(new RegExp('@vertex fn '+name+'[(][^}]+}'))[0];
    const standard=vertex(entry.vs),fast=vertex(entry.identity);
    assert.match(standard,/let base=visible\[id\]\*/);
    assert.equal(fast,standard.replace(entry.vs,entry.identity).replace('visible[id]','id'));
    canonical=canonical.replace('\n'+fast,'');
  }
  assert.equal(canonical,normal.wgsl);
  const released=build(cards(),{identityDirect:true,release:true});
  const mod=new WebAssembly.Module(released.wasm);
  const payload=k=>new TextDecoder().decode(WebAssembly.Module.customSections(mod,'world.'+k)[0]);
  for(const {entry} of JSON.parse(payload('meta')).materials){
    assert.ok(payload('wgsl').includes('@vertex fn '+entry.identity+'('));
    assert.ok(payload('wgsl').includes('@vertex fn '+entry.vs+'('));
  }
});

test('disabled optimization, unpacked, varying and mixed static/dynamic worlds keep the original path',()=>{
  for(const [code,opts] of [[cards(),{packStatic:false}],[cards(),{opt:false}],
    [cards().replace('albedo:#d85619','albedo:abs(f.normal)'),{}],
    [cards().replace('shift=0.1*a','shift=0.1*a\n  draw Card with Paper at translate(vec3(a,0.0,0.0))'),{}]]){
    const c=build(code,{...opts,identityDirect:true});
    assert.equal(c.report.direct.identityDirect,undefined);
    assert.equal(c.meta.layout.staticFields,undefined);
    assert.doesNotMatch(c.wgsl,/solid_identity_vs_/);
  }
});

test('identity requires the whole current list, including the middle and second batch',()=>{
  const p=instantiate(build(cards(true),{identityDirect:true}));
  p.init();p.view(0,320,192);
  const {layout:L,nStatic}=p.meta;
  const span=new WordSpan();
  span.update(p.i32,L.visible.addr>>2,p.i32[L.n_visible.addr>>2]);
  assert.deepEqual([...span.data],[0,2,1,3]);
  assert.equal(identityOrder(span,nStatic),false);
  span.update(Int32Array.of(0,1,2,3),0,4);
  assert.equal(identityOrder(span,nStatic),true);
  span.update(Int32Array.of(0,1,2,0),0,4);
  assert.equal(identityOrder(span,nStatic),false);
});

test('visibility changes invalidate identity even at equal counts, while uniform-only updates reuse it',()=>{
  const p=instantiate(build(cards(),{identityDirect:true}));
  p.init();
  const {layout:L,lodLevels,nStatic}=p.meta;
  const read=(name,j=0)=>p.i32[(L[name].addr>>2)+j];
  const visible=new WordSpan();
  let revision,identity,scans=0;
  function frame(a,expected,w=320,cull=1){
    p.f32[(L.opts.addr>>2)+1]=cull;
    p.view(a,w,192);
    const r=read('visibility_revision');
    if(revision!==r){
      scans++;revision=r;
      visible.update(p.i32,L.visible.addr>>2,read('n_visible'));
      identity=identityOrder(visible,nStatic);
    }
    assert.deepEqual([...visible.data.subarray(0,visible.words)],expected);
    assert.equal(identity,expected.length===nStatic);
    const selected=[];
    for(let b=0;b<p.meta.batches.length;b++){
      const slot=b*lodLevels;
      for(let j=0;j<read('count',slot);j++){
        const id=read('first',slot)+j;
        selected.push(identity?id:visible.data[id]);
      }
    }
    assert.deepEqual(selected,expected);
  }
  const all=[0,1,2,3];
  frame(0,all);
  assert.equal(read('first',lodLevels),2);
  frame(0.2,all);
  assert.equal(scans,1);
  frame(0.2,[1,2],96);
  frame(0.4,[2,3]);
  frame(0.4,all,320,0);
  frame(0.4,[2,3]);
  frame(0.7,[0,1]);
  frame(0.99,[]);
  frame(0,all);
  assert.equal(scans,8);
});

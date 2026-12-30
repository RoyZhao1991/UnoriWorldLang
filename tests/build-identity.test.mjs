import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {buildIdentity} from '../src/build-identity.mjs';
import {headless} from '../src/contracts.mjs';
import {mountFixture} from './optimization-24h/resource-pool/snapshot-fixture.mjs';

function compile(mode=false,release=false){
  const c=build(`program "Same title" {tick_rate:60hz}
universe {adaptive:false}
input action:i32=0
input gain:f32=1.0
output value:f32=0.0
${mode?'state count:i32=2':'state scale:f32=1.25'}
state keep:bool=false
state load:bool=false
checkpoint when keep restore when load
on tick(_dt){
  value+=gain*${mode?'f32(count)':'scale'}
  keep=action==1
  load=action==2
}`,{release});
  assert.deepEqual(c.diags.json(),[]);
  return c;
}
function unchanged(instance,restore){
  const before=instance.mem.slice(),n=instance.restores();
  assert.throws(restore,/another world|Invalid saved checkpoint|Incompatible snapshot/);
  assert.deepEqual(instance.mem,before);
  assert.equal(instance.restores(),n);
}
test('full byte range and unambiguous live inverse sources identify a snapshot build',()=>{
  const bytes=Uint8Array.of(3,4,7,9),part=bytes.subarray(1,3);
  const key=buildIdentity(part);
  assert.match(key,/^[0-9a-f]{64}$/);
  assert.equal(key,buildIdentity(part.slice().buffer,[]));
  assert.equal(key,buildIdentity(Buffer.from(part)));
  assert.notEqual(key,buildIdentity(bytes));
  assert.notEqual(key,buildIdentity(part,['x','yz']));
  assert.notEqual(buildIdentity(part,['x','yz']),buildIdentity(part,['xy','z']));
  assert.notEqual(buildIdentity(part,['甲']),buildIdentity(part,['乙']));
  assert.throws(()=>buildIdentity(new Uint8Array()));
  assert.throws(()=>buildIdentity(part,[null]));
});
for(const release of [false,true]){
  test('world accepts the same build across instances and remount, preserves a real language checkpoint, release='+release,async t=>{
    const c=compile(false,release),mod=new WebAssembly.Module(c.wasm);
    const a=await mountFixture(t,c,{mod}),b=await mountFixture(t,c,{mod});
    const other=await mountFixture(t,c);
    assert.notEqual(a.prog.mem.buffer,b.prog.mem.buffer);
    a.prog.inputs.api.write({action:1,gain:3});assert.equal(a.tick(),3.75);await a.pending;
    a.prog.inputs.api.write({action:0,gain:2});assert.equal(a.tick(),6.25);
    const s=await a.api.snapshot();
    const key=buildIdentity(c.wasm,c.inversePrograms);
    for(const part of [s,s.clock,s.checkpoint,s.checkpoint.clock])assert.equal(part.buildIdentity,key);
    assert.equal(b.tick(),1.25);
    for(const dest of [b,other]){
      dest.api.restore(structuredClone(s));assert.deepEqual(dest.mem,a.mem);
      assert.equal(dest.tick(),8.75);
      dest.prog.inputs.api.write({action:2});assert.equal(dest.tick(),3.75);
      dest.prog.inputs.api.write({action:0});assert.equal(dest.tick(),7.5);
      await dest.remount();
      dest.api.restore(structuredClone(s));assert.deepEqual(dest.mem,a.mem);
      assert.equal(dest.tick(),8.75);
    }
    assert.equal(a.tick(),8.75);assert.deepEqual(a.mem,b.mem);assert.deepEqual(a.mem,other.mem);
  });
  test('raw private restore rejects wrong builds before any writes but explicit public input transfer still works, release='+release,async t=>{
    const a=await mountFixture(t,compile(false,release)),b=await mountFixture(t,compile(true,release));
    a.prog.inputs.api.write({gain:3,action:1});a.tick();await a.pending;
    a.prog.inputs.api.write({action:0});
    const sa=await a.api.snapshot(),sb=await b.api.snapshot();
    assert.equal(sa.schema,sb.schema);
    assert.equal(a.prog.inputs.layout,b.prog.inputs.layout);
    assert.notEqual(sa.buildIdentity,sb.buildIdentity);
    for(const s of [sa,{...sb,buildIdentity:undefined},{...sb,clock:sa.clock},
      {...sb,checkpoint:sa.checkpoint},{...sb,checkpoint:{...sb,clock:sa.clock}},
      {...sb,checkpoint:{...sb,checkpoint:sb}}])unchanged(b,()=>b.api.restore(s));
    assert.equal(b.tick(),2);
    b.prog.inputs.api.write({gain:a.prog.inputs.inputs().gain});
    assert.equal(b.tick(),8);
  });
  test('story bookmark and nested checkpoint cannot import another machine of the same public layout, release='+release,async t=>{
    const c=compile(false,release);
    const a=await mountFixture(t,c,{withStory:true}),b=await mountFixture(t,compile(true,release),{withStory:true});
    const copy=await mountFixture(t,c,{withStory:true});
    a.tick();b.tick();
    const sa=await a.api.snapshot(),sb=await b.api.snapshot();
    const story=sa.story;
    assert.equal(story.buildIdentity,sa.buildIdentity);
    assert.equal(story.machine.buildIdentity,sa.buildIdentity);
    copy.prog.story.load(structuredClone(story));assert.deepEqual(copy.mem,a.mem);
    copy.api.restore(structuredClone(sa));assert.deepEqual(copy.mem,a.mem);
    for(const wrong of [story,{...sb.story,buildIdentity:undefined},{...sb.story,machine:story.machine},
      {...sb.story,layout:'other'},{...sb.story,version:2}]){
      unchanged(b,()=>b.prog.story.load(wrong));
      unchanged(b,()=>b.api.restore({...sb,story:wrong}));
      unchanged(b,()=>b.api.restore({...sb,checkpoint:{...sb,story:wrong}}));
    }
    unchanged(b,()=>b.api.restore({...sb,story:undefined}));
    assert.equal(b.tick(),4);
  });
}
test('legacy untagged hosts remain isolated from tagged sessions in both directions',async t=>{
  const c=compile();
  const active=await mountFixture(t,c,{withStory:true}),old=await mountFixture(t,c,{legacy:true,withStory:true});
  active.tick();old.tick();
  const a=await active.api.snapshot(),b=await old.api.snapshot();
  assert.equal('buildIdentity' in b,false);
  assert.equal('buildIdentity' in b.story,false);
  old.tick();old.api.restore(structuredClone(b));assert.deepEqual(old.mem,active.mem);
  unchanged(active,()=>active.api.restore(b));
  unchanged(old,()=>old.api.restore(a));
  unchanged(active,()=>active.prog.story.load(b.story));
  unchanged(old,()=>old.prog.story.load(a.story));
  await assert.rejects(mountFixture(t,c,{identity:''}),/identity/);
  await assert.rejects(mountFixture(t,c,{identity:null,withStory:true}),/identity/);
});
test('headless bookmarks are portable between identical builds, separate from browser snapshots',async t=>{
  const make=value=>build(`presentation {chapters:[{id:"sample",title:"Same"}]}
output reading:f32=0.0
state increment:f32=${value}
on tick(_dt){reading+=increment}`);
  const c=make('1.0'),a=headless(c),copy=headless(c),other=headless(make('2.0'));
  t.after(()=>{for(const x of [a,copy,other])x.story.destroy();});
  a.step(4);copy.step(1);other.step(1);
  const saved=structuredClone(a.story.capture());
  assert.equal(saved.machine.snapshotFormat,'headless-v1');
  assert.equal(saved.buildIdentity,buildIdentity(c.wasm));
  copy.story.load(saved);copy.step(1);
  assert.equal(copy.story.api.state().outputs.reading,5);
  assert.throws(()=>other.story.load(saved),/Incompatible snapshot/);
  other.step(1);assert.equal(other.story.api.state().outputs.reading,4);
  const wrong=structuredClone(saved);delete wrong.machine.snapshotFormat;
  assert.throws(()=>a.story.load(wrong),/Incompatible snapshot/);
  const s=compile();
  const browser=await mountFixture(t,s,{withStory:true});
  const bookmark=browser.prog.story.capture();
  unchanged(browser,()=>browser.prog.story.load({...bookmark,machine:{...bookmark.machine,snapshotFormat:'headless-v1'}}));
});

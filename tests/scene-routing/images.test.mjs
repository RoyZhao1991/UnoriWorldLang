import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';
import {unsupportedScene} from '../../runtime/scene-plan.js';

async function open(options,stream=false,onDevice){
  const c=fixture(options);
  const {pages,html}=pack(c,stream);
  const p=await player(html,{manual:!options.release,onDevice});
  p.context.crypto=webcrypto;
  p.context.fetch=async name=>{
    assert.ok(pages.has(name));return new Response(pages.get(name));
  };
  const report=()=>p.wl.scenes.report();
  const enter=async code=>{
    p.dispatch('keyup',{code,preventDefault(){}});p.key(code);
    if(options.release)await p.step();else await p.wl.step(1);
    await p.wl.scenes.settled();
    return report();
  };
  const uploads=()=>p.opened.at(-1).uploaded.filter(x=>x.texture.width===(options.w??7)&&x.texture.height===(options.h??5));
  return {p,c,report,enter,uploads};
}

assert.equal(fixture({proof:true}).errors.length,0);
assert.ok(!pack(fixture({rootMap:false,childMap:false})).html.includes('function populate(requests'));
for(const kind of ['external','paint']){
  const unsupported=unsupportedScene({batches:[{}],textures:[{kind}]});
  assert.ok(unsupported.includes('textures'));
}
const dynamic=fixture({proof:true,patch:(s,child)=>child?s.replace(/texture Other from .*/, 'texture Other[7,5] nearest { }'):s});
assert.ok(dynamic.errors.some(e=>e.code==='E0495'&&e.msg.includes('textures')),JSON.stringify(dynamic.errors));

for(const release of [false,true])for(const stream of [false,true]){
  const {p,c,enter,uploads,report}=await open({release},stream);
  assert.deepEqual(c.meta.scenes.rows.map(x=>x.images),[[0],[0]]);
  assert.equal(uploads().length,1);
  const src=uploads()[0].texture;
  const initial=report().device;
  for(const code of ['Digit1','Digit0','Digit1','Digit0']){
    const r=await enter(code);
    assert.equal(r.current,Number(code.at(-1)),JSON.stringify(r.lastError));
    assert.equal(r.device.errorCount+r.device.retiring+r.device.programs.failures,0);
    assert.equal(uploads().length,1);
    assert.ok(src.alive);
    if(!r.current){
      assert.equal(r.device.bytes,initial.bytes);
      assert.equal(r.device.refs,initial.refs);
    }
    if(!release){
      const t=Object.values(p.wl.textures.stats)[0];
      assert.equal(t.reused,true);assert.equal(t.uploadedBytes+t.uploads,0);
      assert.equal(t.bytes,(7*5+3*2+1)*4);
      p.wl.frame(0);
    }
  }
  if(!release){
    const mem=p.wl.prog.mem;
    p.opened[0].dev.destroy();
    for(let i=0;i<1000&&!p.wl.recovered;i++)await turn();
    assert.equal(p.wl.recovered,1);
    assert.equal(p.wl.prog.mem,mem);
    assert.ok(p.wl.frame(0));await turn();
    assert.notEqual(uploads()[0].texture,src);
    assert.equal(uploads().length,1);
    assert.equal(p.wl.textures.stats.Spectrum.uploads,1);
    await enter('Digit1');
    assert.equal(p.wl.textures.stats.Other.reused,true);
    assert.equal(uploads().length,1);
  }
  p.dispatch('pagehide',{persisted:false});
  for(let i=0;i<500&&report().device.state!=='closed';i++)await turn();
  assert.equal(report().device.bytes,0);
  assert.equal(report().device.scenes,0);
  assert.ok(!uploads()[0].texture.alive);
}
for(const opt of [{space:'linear'},{filter:'nearest'},{alter:1},{rootMap:false},{childMap:false},{w:1,h:1}]){
  const {p,enter,uploads,c,report}=await open(opt,true);
  const src=uploads()[0]?.texture,same=opt.w===1;
  assert.equal(!!c.meta.scenes.rows[0].images,same);
  const old=report().device.bytes;
  const r=await enter('Digit1');
  assert.equal(r.current,1,JSON.stringify(r.lastError));
  assert.equal(uploads().length,same||opt.rootMap===false||opt.childMap===false?1:2);
  if(src)assert.equal(src.alive,same);
  if(!same&&opt.childMap!==false)assert.equal(p.wl.textures.stats.Other.uploads,1);
  assert.equal((await enter('Digit0')).current,0);
  assert.equal(report().device.bytes,old);
  assert.equal(report().device.retiring,0);
  assert.equal(report().device.idle,0);
}

// A one-byte difference at the last pixel is enough to miss. A failure
// in a new candidate must not retire the active device, bindings, or map.
for(const kind of ['allocation','upload','validation']){
  const {p,enter,uploads,report}=await open({alter:1});
  const dev=p.opened[0].dev,original=uploads()[0].texture;
  const old=report().device,visible=p.wl.renderer;
  const target=kind==='allocation'?dev:dev.queue;
  const method=kind==='allocation'?'createTexture':'writeTexture',submit=target[method];
  let triggered=false;
  target[method]=function(d,...rest){
    const width=kind==='allocation'?d.size[0]:d.texture.width;
    if(width===7){
      triggered=true;
      if(kind==='validation')dev.gate=Promise.resolve(Error('map validation'));
      else throw Error('map '+kind);
    }
    return submit.call(this,d,...rest);
  };
  const r=await enter('Digit1');
  assert.ok(triggered);
  assert.equal(r.current,0);assert.equal(r.rejected,1);
  assert.equal(p.wl.renderer,visible);assert.ok(visible.alive&&original.alive);
  assert.equal(r.device.bytes,old.bytes);assert.equal(r.device.refs,old.refs);
  assert.equal(r.device.scenes,1);assert.equal(r.device.retiring,0);
  target[method]=submit;
  await enter('KeyR');
  assert.equal((await enter('Digit1')).current,1);
  assert.ok(!original.alive);
}
// The active world may already own the image. A new world still has to
// fit its own cap. Budget for every mip, not just the base RGBA buffer.
for(const rootMap of [false,true]){
  const {report,enter,uploads}=await open({w:513,h:257,rootMap,
    patch:(s,child)=>child?s.replace('adaptive:false','adaptive:false,budgetMB:50'):s});
  const initial=report().device;
  const r=await enter('Digit1');
  assert.equal(r.current,0);assert.equal(r.lastError.code,'WORLD_BUDGET');
  const gap=r.lastError.details;
  let bytes=0;
  for(let i=0;i<10;i++)bytes+=4*Math.max(1,513>>i)*Math.max(1,257>>i);
  // The joint budget is ample. Independent planes must still be
  // charged before the image. Derive the non-image cost from
  // the same program with a single 1x1 RGBA image and no extra levels.
  const reference=await open({w:1,h:1,rootMap,
    patch:(s,child)=>child?s.replace('adaptive:false','adaptive:false,budgetMB:50'):s});
  assert.equal((await reference.enter('Digit1')).current,1);
  const fixed=reference.p.wl.renderer.viewport().worldCharged-4;
  assert.equal(gap.worldCharged,fixed);
  assert.equal(gap.shortfall,gap.worldCharged+bytes-50*1048576);
  for(const k of ['bytes','refs','promised','host','retiring'])assert.equal(r.device[k],initial[k],k);
  assert.equal(uploads().length,Number(rootMap));
}
// Different samplers can read one immutable image. Multiple declarations
// in the same view also share the first upload and the mip computation.
{
  const patch=(s,child)=>child?s:s.replace('material Finish',
    'texture Alias from "other.png" srgb mipmap repeat\nmaterial Finish')
    .replace('sample2d(Spectrum,f.uv).xyz','(sample2d(Spectrum,f.uv)+sample2d(Alias,f.uv)).xyz*0.5');
  const {c,p,uploads,enter}=await open({patch});
  assert.deepEqual(c.meta.scenes.rows[0].images,[0,0]);
  assert.equal(uploads().length,1);
  const stats=Object.values(p.wl.textures.stats);
  assert.equal(stats.length,2);
  assert.equal(stats.filter(x=>x.reused).length,1);
  for(const key of ['Digit1','Digit0'])await enter(key);
  assert.equal(uploads().length,1);
  assert.ok(uploads()[0].texture.alive);
}
// A page is a binding limit, not an ownership boundary. Sorting by
// material and using different samplers must preserve logical slots.
{
  const ids=Array.from({length:20},(_,i)=>i);
  const patch=(s,child)=>child?s:s.replace('world {',ids.map(i=>
    'texture T'+i+' from "tile.png" srgb mipmap '+(i%2?'repeat':'clamp')+'\n'+
    'material M'+i+' {surface(f){return Surface{normal:f.normal,albedo:sample2d(T'+i+',f.uv).xyz}}}'
  ).join('\n')+'\nworld {\n'+ids.map(i=>
    'place asset.Block with M'+i+' at transform(vec3(-1.9+'+i+'.0*0.2,0.3,0.0),NO_ROTATION,vec3(0.08))'
  ).join('\n'));
  const {c,p,uploads,enter}=await open({patch});
  assert.equal(c.meta.texturePages.length,2);
  assert.equal(c.meta.scenes.rows[0].images.length,21);
  assert.equal(uploads().length,1);
  assert.equal(Object.keys(p.wl.textures.stats).length,21);
  assert.equal((await enter('Digit1')).current,1);
  assert.equal((await enter('Digit0')).current,0);
  assert.equal(uploads().length,1);
}
// Compare packed PBR pixels. A convention change alters the normal
// channels only. Color and its packed occlusion should still be shared.
for(const flip of [false,true]){
  const patch=(s,child)=>s.replace(/texture (\w+) from "(.*?)" srgb mipmap/,
    'texture $1 from "$2" '+(flip&&child?'normal_gl':'normal_dx')+' "n.png" orm "orm.png" srgb mipmap')
    .replace(/sample2d\((\w+),f.uv\).xyz/,'sample_pbr($1,f,f.uv,1.0).albedo');
  const {p,c,enter,uploads}=await open({patch},true);
  assert.equal(c.meta.textures.length,2);
  assert.ok(c.meta.textures[1].moments);
  assert.equal(uploads().length,2);
  const [a,b]=c.meta.scenes.rows.map(row=>row.images);
  assert.equal(a[0],b[0]);
  if(flip){assert.equal(a[1],null);assert.equal(b[1],null);}
  else assert.equal(a[1],b[1]);
  assert.equal((await enter('Digit1')).current,1);
  assert.ok(p.wl.textures.stats.Other.reused);
  assert.equal(uploads().length,flip?3:2);
  assert.equal((await enter('Digit0')).current,0);
  assert.equal(uploads().length,flip?4:2);
}
// Invisible declarations need no pixels until first use. A newly
// visible upload remains reusable, including after it is hidden again.
{
  const patch=(s,child)=>child?s:s.replace('place asset.Block with Finish','place asset.Block with asset.Brushed')
    .replace('for k in 0..5 {','if localKeys==1 { for k in 0..5 {').trimEnd()+'\n}';
  const {p,uploads,enter}=await open({patch});
  assert.equal(uploads().length,0);
  assert.equal(p.wl.textures.stats.Spectrum.visible,false);
  await enter('Space');
  assert.ok(p.wl.frame(0));
  assert.equal(uploads().length,1);
  assert.ok(p.wl.textures.stats.Spectrum.visible);
  await enter('Space');
  assert.ok(p.wl.frame(0));
  assert.equal(p.wl.textures.stats.Spectrum.visible,false);
  assert.equal((await enter('Digit1')).current,1);
  assert.equal(uploads().length,1);
  assert.ok(p.wl.textures.stats.Other.reused);
  const old=uploads()[0].texture;
  assert.equal((await enter('Digit0')).current,0);
  assert.ok(!old.alive);
  await enter('Space');
  assert.ok(p.wl.frame(0));
  assert.equal(uploads().length,2);
}
// A new visible image may exceed the cap after a successful first
// publication. A refusal here must leave the view and input loop alive.
// A transition back to invisible must become drawable without a reload.
{
  const patch=(s,child)=>child?s:s.replace('adaptive:false','adaptive:false,budgetMB:50')
    .replace('place asset.Block with Finish','place asset.Block with asset.Brushed')
    .replace('for k in 0..5 {','if localKeys==1 { for k in 0..5 {').trimEnd()+'\n}';
  const {p,enter,report,uploads}=await open({patch,w:513,h:257});
  const initial=report().device,old=p.wl.renderer;
  assert.equal(uploads().length,0);
  await enter('Space');
  assert.equal(p.wl.frame(0),false);
  assert.ok(p.wl.renderer===old&&old.alive);
  assert.equal(report().lastError.code,'WORLD_BUDGET');
  assert.equal(report().rejected,1);
  assert.equal(p.wl.frame(0),false);
  assert.equal(report().rejected,1);
  assert.equal(uploads().length,0);
  await enter('Space');
  assert.ok(p.wl.frame(0));
  assert.equal(report().device.bytes,initial.bytes);
  assert.equal(report().device.refs,initial.refs);
  assert.equal((await enter('Digit1')).current,1);
  assert.equal(uploads().length,1);
}
console.log('linked immutable images: release, streams, misses, loss and failure passed');

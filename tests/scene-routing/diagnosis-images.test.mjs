// Immutable texture id 0 in two scenes can refer to different bytes.
// A true hit consumes no upload or decode. Keep the image allocation size
// (including mips) separate from submitted base-level texel bytes.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';
for(const release of [false,true])for(const alter of [0,1]){
  const {html,pages}=pack(fixture({release,alter}),release);
  const page=await player(html,{manual:!release,diagnostics:true});
  const {wl}=page;
  page.context.crypto=webcrypto;
  page.context.fetch=async name=>{
    assert.ok(pages.has(name));
    return new Response(pages.get(name));
  };
  const report=()=>wl.diagnostics();
  const enter=async code=>{
    page.key(code);
    if(release)await page.step();else wl.step(1);
    await wl.scenes.settled();
    assert.equal(report().scenes.current,Number(code.at(-1)));
  };
  await enter('Digit1');await enter('Digit0');
  const {devices,textures,programs}=report();
  assert.equal(devices.length,1);
  assert.ok(textures.every(t=>t.generation===1));
  const g=devices[0];
  assert.equal(g.pipelines.length,programs.compute+programs.render);
  assert.equal(g.modules.length,programs.modules);
  assert.ok(g.pipelines.every(p=>p.scene!==null&&p.visit!==null));
  const down=g.pipelines.filter(p=>p.compute?.entry==='downsample');
  assert.deepEqual(Array.from(down,p=>[p.generation,p.scene,p.visit]),[[1,0,1],[1,1,2],[1,0,3]]);
  assert.deepEqual(Array.from(textures,t=>[t.id,t.scene,t.visit]),[[0,0,1],[0,1,2],[0,0,3]]);
  const upload=t=>{
    assert.equal(t.decode.bytes,140);
    assert.equal(t.upload.bytes,140);
    assert.equal(t.reuse,undefined);
  };
  const hit=t=>{
    assert.equal(t.decode,undefined);
    assert.equal(t.upload,undefined);
    assert.equal(t.reuse.bytes,168);
    assert.equal(t.reuse.ms,null);
    assert.equal(t.reuse.calls,1);
  };
  upload(textures[0]);
  if(alter)upload(textures[1]);else hit(textures[1]);
  // Retired images have no idle cache entry after the last release.
  if(alter)upload(textures[2]);else hit(textures[2]);
}

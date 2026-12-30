// The first newly visible image can be refused while a second renderer
// still owns its resources. Retrying equal inputs must update every pass,
// even though the density, model and instance writes have already run.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';

async function sample(release,packed,budget,expectRetry=false){
  const patch=(s,child)=>child?s:s.replace('scenes:{','scenes:{budgetMB:'+budget+',')
    .replace('place asset.Block with Finish','place asset.Block with asset.Brushed')
    .replace('phase+=dt*drive','phase=f32(localKeys)')
    .replace('for k in 0..5 {','if localKeys==1 { for k in 0..5 {').trimEnd()+'\n}';
  const {html}=pack(fixture({w:768,h:384,childMap:false,patch,release}));
  const page=await player(html,{manual:!release,packed});
  const {wl,opened:[d]}=page;
  const report=()=>wl.scenes.report();
  const gate=Promise.withResolvers();
  let held=false;
  d.dev.queue.onSubmittedWorkDone=()=>{held=true;return gate.promise;};
  async function input(code){
    page.key(code);
    if(release)await page.step();else wl.step(1);
  }
  await input('Digit1');
  for(let i=0;i<1000&&!held;i++)await turn();
  assert.ok(held);
  assert.equal(report().current,0);
  assert.equal(report().device.scenes,2);
  const start=d.trace.length,writes=d.writes.length,draws=d.counts.draws;
  await input('Space');
  if(!release)wl.frame(0);
  if(expectRetry){
    assert.equal(report().lastError.code,'BUDGET');
    assert.equal(d.trace.length,start);
    assert.ok(d.writes.length>writes);
    gate.resolve();
    await wl.scenes.settled();
    assert.equal(report().device.scenes,1);
    if(release)await page.step();else assert.ok(wl.frame(0));
  }else assert.equal(report().rejected,0);
  const trace=structuredClone(d.trace.slice(start));
  const result={trace,writes:d.writes.slice(writes),draws:d.counts.draws-draws,
    state:structuredClone(wl.io.read()),uploads:d.uploaded.filter(t=>t.texture.width===768).length};
  if(!expectRetry){
    await input('Digit0');
    gate.resolve();await wl.scenes.settled();
  }
  assert.equal(report().current,0);
  assert.equal(report().device.scenes,1);
  assert.equal(report().device.retiring,0);
  assert.equal(result.uploads,1);
  return result;
}

for(const release of [false,true])for(const packed of [false,true]){
  const direct=await sample(release,packed,120);
  // At the original threshold the packed swap now fits, while the larger
  // format still needs a retry. Separately reproduce the exact original
  // headroom by removing the saving of the three four-sample planes.
  const original=await sample(release,packed,100,!packed);
  const saved=(packed?12:16)*128*72*4;
  const retry=await sample(release,packed,100-saved/1048576,true);
  const cascades=f=>f.trace.filter(([op,colors,depth])=>op==='begin'&&!colors.length&&depth).length;
  assert.equal(cascades(direct),3);
  assert.deepEqual(original,direct);
  assert.equal(cascades(retry),cascades(direct));
  assert.deepEqual(retry,direct);
}

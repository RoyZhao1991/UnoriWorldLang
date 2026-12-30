import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
import {runtimeDiagnostics} from '../../runtime/diagnostics.js';
const root=fileURLToPath(new URL('root.wl',import.meta.url));
const html=webPage(compile(root,{portable:true}));
const {wl,dispatch,document,key}=await player(html,{diagnostics:true});
const sample=()=>wl.diagnostics();
const initial=sample();
assert.equal(initial.interaction.readyAt,initial.timingsMs.ready);
assert.equal(initial.interaction.startupSubmitReturnedAt,initial.timingsMs.firstSubmit);
assert.equal(initial.interaction.startupQueueDoneAt,initial.timingsMs.firstComplete);
assert.equal(initial.interaction.firstBatch,null);
dispatch('keydown',{code:'Space',isTrusted:true,preventDefault(){}});
assert.equal(sample().interaction.firstBatch,null);
wl.step(1);
const delivery=sample().interaction;
assert.equal(delivery.firstBatch.kind,'key');assert.equal(delivery.firstAccepted.kind,'key');assert.ok(delivery.firstAccepted.at<=delivery.firstAccepted.deliveryStartedAt);
assert.equal(delivery.firstBatch.count,1);
assert.ok(delivery.firstBatch.deliveredAt>=delivery.firstBatch.deliveryStartedAt);
assert.equal(delivery.afterBatchSubmitReturnedAt,null);
assert.equal(wl.frame(0),true);
const {interaction}=sample();
assert.ok(interaction.afterBatchSubmitReturnedAt>=interaction.firstBatch.deliveredAt);
assert.equal(interaction.afterBatchQueueDoneAt,null);
assert.equal(interaction.firstPresentedAt,null);
assert.equal(interaction.ttiMs,null);
wl.step(2);wl.frame(0);
assert.deepEqual(sample().interaction,interaction);
document.hidden=true;dispatch('visibilitychange');dispatch('freeze');
dispatch('pagehide',{persisted:true});dispatch('pageshow',{persisted:true});
dispatch('resume');document.hidden=false;dispatch('visibilitychange');
const after=sample();
assert.equal(after.viewport.hidden,false);
assert.equal(after.browser.mobile,null);
assert.equal(after.browser.maxTouchPoints,null);
assert.equal(after.lifecycle.length,6);
assert.equal(after.lifecycle[3].away,false);
assert.equal(after.lifecycle[3].hidden,true);
assert.equal(after.lifecycle[3].persisted,true);
for(const mode of ['vector','skipped']){
  const d=runtimeDiagnostics(()=>10);
  Object.assign(d.stages,{firstSubmit:2,firstComplete:3});
  d.ready(mode);
  assert.equal(d.report().interaction.startupSubmitReturnedAt,null);
  assert.equal(d.report().interaction.startupQueueDoneAt,null);
}
const replacement=await player(html,{diagnostics:true});
replacement.dispatch('keydown',{code:'Digit1',isTrusted:true,preventDefault(){}});replacement.wl.step(1);await replacement.wl.scenes.settled();
replacement.wl.step(2);replacement.wl.frame(0);
assert.equal(replacement.wl.diagnostics().interaction.afterBatchSubmitReturnedAt,null);
assert.ok(replacement.wl.diagnostics().interaction.firstAccepted.deliveredAt);

const mixed=await player(html,{diagnostics:true});
mixed.key('Space');mixed.wl.step(1);mixed.wl.frame(0);
const simulated=mixed.wl.diagnostics().interaction;
assert.equal(simulated.firstBatch.kind,'key');
assert.equal(simulated.firstAccepted,null);
assert.equal(simulated.afterBatchSubmitReturnedAt,null);
mixed.nodes.gpu.send('pointerdown',{isTrusted:true,pointerType:'touch',pointerId:3,button:0,clientX:5,clientY:9});
mixed.wl.step(1);
const gesture=mixed.wl.diagnostics().interaction;
assert.ok(gesture.firstAccepted.deliveredAt>=gesture.firstAccepted.at);
assert.equal(gesture.firstAccepted.kind,'pointer');
assert.deepEqual(gesture.firstBatch,simulated.firstBatch);
assert.equal(gesture.afterBatchSubmitReturnedAt,null);

// A rejected handler can have a real accepted event but cannot have
// successful delivery or a matching drawn frame.
const source=(await import('node:fs')).readFileSync;
const trap=webPage(compile(root,{portable:true,readFile(p){
  const s=source(p,'utf8');
  return p===root?s.replace('output localKeys','input divisor:i32=0\noutput localKeys')
    .replace('localKeys+=1','localKeys+=1/divisor'):s;
}}));
const failed=await player(trap,{diagnostics:true});
failed.dispatch('keydown',{code:'Space',isTrusted:true,preventDefault(){}});
failed.wl.step(1);
assert.ok(failed.wl.trap);
const rejected=failed.wl.diagnostics();
assert.equal(rejected.failures.at(-1).context.stage,'author');
assert.equal(rejected.interaction.firstAccepted.kind,'key');
assert.equal(rejected.interaction.firstAccepted.deliveredAt,null);
assert.equal(rejected.interaction.firstBatch,null);
assert.equal(rejected.interaction.afterBatchSubmitReturnedAt,null);

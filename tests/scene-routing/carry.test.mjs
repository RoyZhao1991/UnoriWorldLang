import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {setImmediate as turn} from 'node:timers/promises';
import {checkOnly,createCheckSession} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {player} from './player.mjs';
import {root,pack,fixture} from './maps.mjs';
import {build,carryOptions,names} from './carry.mjs';

const errors=alter=>checkOnly(root,carryOptions({alter})).errors;
assert.deepEqual(errors(),[]);
for(const [bad,reason] of [[[],/nonempty/],['spot',/array/],[[false],/output name/],
  [['note','note'],/duplicate/],[['route'],/selector/],[['hint'],/preload/],
  [['drive'],/ordinary/],[['unknown'],/ordinary/],[['coords'],/ordinary/]]){
  const out=errors(s=>s.replace(JSON.stringify(names),JSON.stringify(bad)));
  assert.ok(out.some(e=>reason.test(e.msg)),JSON.stringify(out));
}
for(const [from,to,reason] of [
  ['output turns:','state turns:',/ordinary/],
  ['output flags:[bool]=[enabled:true,extra:false]','output enabled:i32=1',/has type i32, expected bool/],
  ['output flags:[bool]=[enabled:true,extra:false]','input enabled:bool=true',/ordinary/],
  ['output flags:[bool]=[enabled:true,extra:false]','output enabled2:bool=true',/ordinary/],
  ['output flags:[bool]=[enabled:true,extra:false]','@choices("Off","On") output enabled:bool=true',/ordinary/],
]){
  const out=errors((s,child)=>child?s.replace(from,to):s);
  assert.ok(out.some(e=>reason.test(e.msg)),JSON.stringify(out));
}
// Change only a child port. An unchanged root must not reuse the old contract.
let changed=false;
const options=carryOptions({alter:(s,child)=>changed&&child?s.replace('output flags:[bool]=[enabled:true,extra:false]','output enabled:f32=1.0'):s});
const check=createCheckSession(root,{...options,semantic:true});
assert.equal(check().errors.length,0);
changed=true;
assert.ok(check().errors.some(e=>e.code==='E0493'&&/expected bool/.test(e.msg)));
changed=false;
assert.equal(check().errors.length,0);

const plain=fixture({rootMap:false,childMap:false});
assert.equal(plain.meta.sceneCarry,undefined);
assert.ok(!pack(plain).html.includes('function bindCarry'));
async function open({release=false,stream=false,images=false,alter}={}){
  const c=build({release,images,alter},{verify:validate});
  assert.ok(c.proof.ok,JSON.stringify(c.proof.errors));
  assert.equal(c.meta.sceneCarry.addr,c.meta.stateRange[1]);
  assert.equal(c.meta.sceneCarry.words,8);
  assert.deepEqual(c.report.scenes.carry.map(x=>x.name),names);
  const {html,pages}=pack(c,stream);
  const playerPage=await player(html,{manual:!release,diagnostics:true});
  const {context,wl}=playerPage;
  context.crypto=webcrypto;
  context.fetch=async name=>{
    assert.ok(pages.has(name));
    return new Response(pages.get(name));
  };
  const read=()=>structuredClone(wl.io.read()),report=()=>wl.scenes.report();
  const tap=async code=>{
    playerPage.key(code);playerPage.dispatch('keyup',{code,preventDefault(){}});
    if(release)await playerPage.step();else wl.step(1);
  };
  const settle=async id=>{
    await wl.scenes.settled();assert.equal(report().current,id,JSON.stringify(report().lastError));
    if(!release){
      const {i32,meta:{sceneCarry:{addr,words}}}=wl.prog;
      assert.ok(i32.subarray(addr/4,addr/4+words).every(n=>n===0));
    }
  };
  assert.deepEqual(Array.from(report().carry,f=>f.name),names);
  report().carry[0].name='other';
  assert.equal(report().carry[0].name,names[0]);
  return {...playerPage,read,report,tap,settle};
}
async function until(fn){
  for(let i=0;i<3000;i++){if(fn())return;await turn();}
  assert.fail('Unresolved entry');
}
for(const release of [false,true])for(const stream of [false,true]){
  const {wl,read,report,tap,settle,opened}=await open({release,stream,images:stream});
  const gate=Promise.withResolvers();
  const old=wl.io;
  await tap('KeyP');
  await tap('KeyT');
  await tap('Space');
  opened[0].dev.pipelineGate=gate.promise;
  await tap('Digit1');
  const start=read();
  await until(()=>report().device.scenes===2);
  await tap('KeyT');await tap('Space');
  assert.notEqual(old.read().turns,start.turns);
  gate.resolve();await settle(1);
  const entry=read();
  assert.equal(entry.observed,2000000010);
  assert.equal(entry.turns,2000000011);
  // Automatic playback may advance several steps in one animation frame.
  assert.equal(entry.started,start.recorded);
  assert.ok(entry.started>0&&entry.started<=start.phase);
  assert.equal(entry.note,4.25);
  assert.equal(entry.localKeys,0);
  assert.deepEqual(entry.idle,[99,99,99]);
  assert.deepEqual(entry.spot,[4,-0,9]);
  assert.equal(entry.enabled,false);
  assert.equal(entry.route,-1);
  const snapshot=await wl.world.snapshot();
  await tap('KeyC');
  assert.equal(read().observed,-10);
  assert.equal(read().turns,-9);
  assert.equal(read().enabled,true);
  assert.equal(read().note,10);
  wl.world.restore(structuredClone(snapshot));
  assert.equal(read().turns,entry.turns);
  await tap('KeyT');
  await tap('Digit0');
  await settle(0);
  const back=read();
  assert.equal(back.turns,2000000018);
  assert.deepEqual(back.spot,[8,9,10]);
  assert.deepEqual(back.idle,[2,7,8]);
  assert.equal(back.enabled,false);
  assert.equal(back.localKeys,0);
  assert.equal(report().changes,2);
  assert.equal(report().rejected,0);
  await tap('KeyC');
  assert.equal(read().turns,2000000001);
  assert.equal(read().note,2.5);
  assert.equal(read().enabled,true);
}
// A cancelled payload must never seed the next click. A replacement device
// keeps authored state but may not resurrect the withdrawn request.
{
  const {wl,opened,report,read,tap,settle}=await open();
  const gate=Promise.withResolvers();
  opened[0].dev.pipelineGate=gate.promise;
  await tap('Digit1');await until(()=>report().device.scenes===2);
  await tap('KeyR');gate.resolve();await settle(0);
  await tap('KeyT');
  opened[0].dev.destroy();await until(()=>wl.recovered===1);
  await settle(0);assert.equal(report().changes,0);
  await tap('Digit1');await settle(1);
  assert.equal(read().observed,2000000010);
}
// A guest trap in on start rejects the transfer atomically.
{
  const {report,read,tap,settle}=await open({alter:(s,child)=>child?s.replace('observed=turns',
    'observed=turns/(turns-2000000010)'):s});
  await tap('KeyT');await tap('Digit1');await settle(0);
  assert.equal(report().lastError.code,'SCENE_TRAP');
  assert.equal(read().turns,2000000010);
  await tap('KeyT');await tap('KeyR');await tap('Digit1');await settle(1);
  assert.equal(read().turns,2000000020);
}

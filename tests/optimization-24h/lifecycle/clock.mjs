// Node with --experimental-vm-modules. The clock and platform events are
// simulated, but both the emitted player and the Wasm program are real.
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {offline} from '../../touch-dom.mjs';
import {compile} from '../../../src/compile.mjs';
import {validate} from '../../../verify/index.mjs';
const historical=process.argv[2];
const {webPage}=historical?await import(pathToFileURL(resolve(historical,'src/web.mjs'))):await import('../../../src/web.mjs');
const source=fileURLToPath(new URL('clock.wl',import.meta.url));
const page=release=>webPage(compile(source,{portable:true,release,verify:validate}));
const html=page(false);
const status=w=>['steps','presses','releases','earned','drags','cancelled','clicks'].map(n=>w.state('clock.'+n));
const key=(w,down=true)=>w.emit(down?'keydown':'keyup',{code:'KeyW'});
const change=(doc,hidden)=>{doc.hidden=hidden;doc.emit('visibilitychange');};

async function gap(mode,release=false){
  const {doc,win,wl,canvas,send,elapse,advance,scheduled}=await offline(release?page(true):html,{manual:false});
  key(win);send('pointerdown',1);
  await advance(27);
  if(!release)assert.deepEqual(status(wl),[1,1,0,1,1,0,0]);
  if(mode==='hidden')change(doc,true);
  if(mode==='cached')win.emit('pagehide',{persisted:true});
  if(mode==='frozen')doc.emit('freeze');
  if(mode==='overlap'){
    change(doc,true);win.emit('pagehide',{persisted:true});doc.emit('freeze');win.emit('blur');
    win.emit('pageshow',{persisted:true});doc.emit('resume');
  }
  const inBackground=scheduled(),held=canvas.held.size;
  elapse(90000);
  if(mode==='hidden'||mode==='overlap')change(doc,false);
  if(mode==='cached')win.emit('pageshow',{persisted:true});
  if(mode==='frozen')doc.emit('resume');
  // Repeated resume notifications must not schedule a second animation.
  change(doc,false);win.emit('pageshow');doc.emit('resume');
  assert.equal(scheduled(),1);
  await advance(7);
  const snapshot=release?Object.values(wl.io.read()).filter(Number.isInteger):status(wl);
  if(historical)return {inBackground,held,snapshot};
  assert.deepEqual({inBackground,held},{inBackground:0,held:0});
  if(release){
    for(const [k,v] of Object.entries({steps:2,releases:1,earned:1,cancelled:1,clicks:0}))assert.equal(wl.io.read()[k],v,k);
    return;
  }
  assert.deepEqual(snapshot,[2,1,1,1,1,1,0]);
  send('lostpointercapture',1);send('pointerup',1);key(win,false);
  send('pointerdown',1);send('pointerup',1);
  await advance(17);
  assert.deepEqual(status(wl),[3,1,1,1,2,1,1]);
  assert.equal(scheduled(),1);
}

for(const type of ['hidden','cached','frozen','overlap']){
  const result=await gap(type);
  if(historical){
    console.log(type,result);
    assert.equal(result.snapshot[0],7);
  }else await gap(type,true);
}
if(!historical){
  for(const manual of [true,false]){
    const {doc,win,advance,wl,scheduled}=await offline(html,{manual,hidden:true});
    assert.equal(scheduled(),0);
    await advance(30000);
    change(doc,false);
    assert.equal(scheduled(),Number(!manual));
    if(!manual)wl.stop();
    change(doc,true);wl.start();wl.start();win.emit('pagehide');
    change(doc,false);assert.equal(scheduled(),0);
    wl.stop();win.emit('pageshow');assert.equal(scheduled(),0);
    wl.start();await advance(17);
    assert.deepEqual(status(wl),[1,0,0,0,0,0,0]);
  }
  console.log('Verified automatic clocks, held input, manual controls and release pages.');
}

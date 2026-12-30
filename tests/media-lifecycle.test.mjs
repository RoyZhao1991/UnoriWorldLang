// No browser, audio output or real-time waits. A native play promise can
// complete before or after the document returns, regardless of event order.
import test from 'node:test';
import assert from 'node:assert/strict';
import {storyMedia} from '../runtime/media.js';

class Events{
  handlers=new Map();
  addEventListener(type,fn){if(!this.handlers.has(type))this.handlers.set(type,new Set());this.handlers.get(type).add(fn);}
  removeEventListener(type,fn){this.handlers.get(type)?.delete(fn);}
  emit(type,props={}){for(const f of this.handlers.get(type)??[])f({type,isTrusted:true,...props});}
  empty(){for(const list of this.handlers.values())assert.equal(list.size,0);}
}
function setup(initialActivity){
  const doc=new Events(),view=doc.defaultView=new Events(),nodes=[];
  doc.hidden=false;
  doc.createElement=()=>({style:{},textContent:'',setAttribute(){},remove(){}});
  const clock={time:0,paused:false};
  const track={kind:'voice',id:'voice',src:'fixture',text:'字幕',start:0,end:30};
  const story={clock:()=>clock,rate:1,spec:{media:[track]}};
  const audio={paused:true,duration:30,currentTime:0,pauses:0,calls:[],
    play(){this.paused=false;const p=Promise.withResolvers();this.calls.push(p);return p.promise;},
    pause(){this.paused=true;this.pauses++;},removeAttribute(){},load(){}};
  const original=globalThis.Audio;
  globalThis.Audio=class {constructor(){return audio;}};
  let m;
  try{m=storyMedia({ownerDocument:doc,append:n=>nodes.push(n)},story,initialActivity);}
  finally{if(original===undefined)delete globalThis.Audio;else globalThis.Audio=original;}
  m.frame();
  const read=()=>m.api.media(),state=()=>read().tracks[0];
  const hide=(name,value)=>{
    if(name==='hidden'){doc.hidden=value;doc.emit('visibilitychange');}
    if(name==='away')view.emit(value?'pagehide':'pageshow',{persisted:true});
    if(name==='frozen')doc.emit(value?'freeze':'resume');
  };
  async function deny(){
    audio.paused=true;
    audio.calls.at(-1).reject(Error('permission pending'));await Promise.resolve();
    assert.equal(state().blocked,true);
  }
  function close(){m.destroy();doc.empty();view.empty();assert.ok(audio.paused);}
  return {m,doc,audio,clock,read,state,hide,deny,close,retry:nodes[1]};
}

test('media inherits independent page blockers when presentation mounts late',()=>{
  for(const order of [['frozen','away'],['away','frozen']]){
    const {audio,hide,read,close}=setup({away:true,frozen:true});
    assert.ok(read().suspended&&audio.paused);
    hide(order[0],false);hide(order[0],false);
    assert.equal(audio.calls.length,0);
    hide(order[1],false);hide(order[1],false);
    assert.equal(audio.calls.length,1);close();
  }
});

test('media waits for every lifecycle blocker in all orders, including duplicate signals',async()=>{
  const keys=['hidden','away','frozen'];
  const orders=keys.flatMap(a=>keys.filter(b=>b!==a).map(b=>[a,b,keys.find(x=>x!==a&&x!==b)]));
  for(const enter of orders)for(const exit of orders){
    const {m,audio,clock,read,state,hide,close}=setup();
    for(const k of enter){hide(k,true);hide(k,true);}
    assert.ok(read().suspended&&audio.paused&&!state().pending);
    assert.equal(audio.pauses,1);
    clock.time=4;
    for(const k of exit){
      hide(k,false);hide(k,false);m.frame();
      const done=k===exit[2];
      assert.equal(read().suspended,!done,enter+' / '+exit);
      assert.equal(audio.calls.length,done?2:1);
    }
    assert.equal(audio.currentTime,4);
    audio.calls[0].reject(Error('retired play'));await Promise.resolve();
    assert.ok(state().pending&&!state().blocked);
    audio.calls[1].resolve();await Promise.resolve();
    assert.ok(!state().pending&&!audio.paused);
    assert.deepEqual(read().events,[{event:'start',id:'voice',time:0}]);
    close();
  }
});

test('a blocked touch or pen release from an earlier page lifetime cannot unlock audio',async()=>{
  for(const type of ['touch','pen']){
    const {doc,hide,audio,deny,retry,close}=setup();
    const pointer=(kind,id,control=false)=>doc.emit(kind,{pointerId:id,pointerType:type,
      detail:1,target:control?{closest:()=>retry}:null});
    await deny();
    pointer('pointerdown',3);
    hide('away',true);
    pointer('pointerdown',4,true);pointer('pointerup',4,true);
    pointer('pointerdown',5);hide('away',true);
    hide('away',false);
    pointer('pointerup',3);pointer('click',4,true);pointer('pointerup',5);
    pointer('pointerdown',6);pointer('pointercancel',6);pointer('pointerup',6);
    assert.equal(audio.calls.length,1);
    pointer('pointerdown',3);pointer('pointerup',3);
    assert.equal(audio.calls.length,2);
    await deny();
    pointer('pointerdown',7,true);pointer('pointerup',7,true);pointer('click',7,true);
    assert.equal(audio.calls.length,3);
    close();
  }
});

test('freeze blocks activation, preserves user pause and rejects an obsolete late start',async()=>{
  const {m,doc,clock,hide,state,read,audio,deny,retry,close}=setup();
  await deny();hide('frozen',true);
  assert.ok(read().suspended&&retry.hidden);
  doc.emit('keydown',{key:'a'});doc.emit('pointerdown',{pointerType:'mouse'});m.frame();
  assert.equal(audio.calls.length,1);
  hide('frozen',false);assert.ok(!retry.hidden);
  doc.emit('keydown',{key:'a'});assert.equal(audio.calls.length,2);
  hide('frozen',true);assert.ok(audio.paused&&!state().pending);
  audio.paused=false;audio.calls[1].resolve();await Promise.resolve();
  assert.ok(audio.paused);
  clock.paused=true;hide('frozen',false);
  assert.ok(clock.paused&&audio.paused&&!read().suspended);
  assert.equal(audio.calls.length,2);
  clock.paused=false;m.frame();
  assert.equal(audio.calls.length,3);close();
});

test('late success cannot pause a newer pending play after a page is resumed',async()=>{
  const {hide,audio,state,close}=setup();
  hide('hidden',true);hide('hidden',false);
  assert.equal(audio.calls.length,2);
  audio.calls[0].resolve();await Promise.resolve();
  assert.ok(state().pending&&!audio.paused);
  audio.calls[1].resolve();await Promise.resolve();
  assert.ok(!state().pending&&!audio.paused);close();
});

test('a canceled play that starts late cannot revive a hidden, reset or retired track',async()=>{
  for(const reason of ['hidden','reset','retired']){
    const {m,hide,audio,close}=setup();
    if(reason==='hidden')hide('hidden',true);
    if(reason==='reset')m.resetLive();
    if(reason==='retired')close();
    assert.ok(audio.paused);
    // Model an unsolicited native start immediately before the callback.
    audio.paused=false;audio.calls[0].resolve();await Promise.resolve();
    assert.ok(audio.paused,reason);
    if(reason!=='retired')close();
  }
});

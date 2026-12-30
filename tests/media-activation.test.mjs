import test from 'node:test';
import assert from 'node:assert/strict';
import {storyMedia} from '../runtime/media.js';
class Hub{
 listeners=new Map();
 addEventListener(k,fn){if(!this.listeners.has(k))this.listeners.set(k,new Set());this.listeners.get(k).add(fn);}
 removeEventListener(k,fn){this.listeners.get(k)?.delete(fn);}
 emit(type,props={}){for(const f of this.listeners.get(type)??[])f({type,isTrusted:true,target:null,...props});}
 get count(){return Array.from(this.listeners.values()).reduce((a,b)=>a+b.size,0);}
}
function setup({paused=false,hidden=false}={}){
 const view=new Hub(),doc=new Hub();
 doc.hidden=hidden;doc.defaultView=view;
 const nodes=[],sounds=[];
 doc.createElement=type=>({type,style:{},setAttribute(){},textContent:'',remove(){this.removed=true;}});
 const root={ownerDocument:doc,append(node){nodes.push(node);}};
 const clock={time:0,elapsed:0,paused};
 const row={id:'n',text:'字幕',kind:'voice',start:0,end:40,src:'test'};
 const story={spec:{media:[row]},clock:()=>clock,rate:1,chapter:{id:'a'},accepts:()=>true};
 globalThis.Audio=class {
   constructor(src){this.src=src;this.duration=40;this.paused=true;this.calls=[];this.currentTime=0;this.pauseCount=0;sounds.push(this);}
   play(){
     if(this.sync){this.calls.push('sync');throw new DOMException('unavailable','NotSupportedError');}
     const result=Promise.withResolvers();this.calls.push(result);this.paused=false;return result.promise;
   }
   reject(i,name='NotAllowedError',stale=false){if(!stale)this.paused=true;this.calls[i].reject(new DOMException('refused',name));}
   pause(){this.paused=true;this.pauseCount++;}
   removeAttribute(k){delete this[k];}
   load(){this.disposed=true;}
 };
 const m=storyMedia(root,story);
 doc.addEventListener('keydown',key);
 function key(e){if(e.key===' '){clock.paused=!clock.paused;m.frame();}}
 const cleanup=()=>{m.destroy();doc.removeEventListener('keydown',key);assert.equal(doc.count+view.count,0);assert.ok(nodes.every(x=>x.removed));assert.ok(sounds.every(x=>x.paused&&x.disposed));};
 return {view,doc,nodes,sounds,clock,m,s:sounds[0],read:()=>m.api.media(),t:()=>m.api.media().tracks[0],cleanup};
}
const flush=()=>new Promise(ok=>queueMicrotask(ok));
test('media activation, failed attempts, interruption and cleanup in simulated documents',async t=>{
const original=globalThis.Audio;
const report=[];
try{
 for(const [type,e] of [['pointerup',{pointerType:'touch'}],['pointerup',{pointerType:'pen'}],['pointerdown',{pointerType:'mouse'}],['click',{target:{closest:()=>true},detail:1}],['keydown',{key:'k'}]]){
   const {s,doc,m,t,read,nodes,cleanup}=setup();m.frame();m.frame();
   assert.equal(s.calls.length,1);s.reject(0);await flush();
   for(let i=0;i<50;i++)m.frame();
   assert.equal(s.calls.length,1);assert.equal(read().subtitle,'字幕');assert.equal(t().failure.name,'NotAllowedError');
   assert.ok(t().blocked&&!nodes[1].hidden);assert.equal(t().pending,false);
   for(const [name,props] of [['pointerdown',{pointerType:'touch'}],['pointerup',{pointerType:'mouse'}],['keydown',{repeat:true}],['keydown',{ctrlKey:true}],['keydown',{target:{closest:()=>true}}],[type,{...e,isTrusted:false}]])doc.emit(name,props);
   assert.equal(s.calls.length,1);
   doc.emit(type,e);assert.equal(s.calls.length,2);assert.ok(t().pending&&nodes[1].hidden);
   s.reject(1);await flush();assert.ok(t().blocked&&!nodes[1].hidden);
   m.api.mute(true);assert.ok(nodes[1].hidden);m.api.mute(false);assert.ok(!nodes[1].hidden);
   doc.emit(type,e);s.calls[2].resolve();await flush();
   assert.ok(!t().blocked&&!t().pending&&!t().paused);
   assert.deepEqual(read().events,[{event:'start',id:'n',time:0}]);
   cleanup();report.push(type+'-'+(e.pointerType??'trusted'));
 }
 {
   const {doc,s,m,t,view,read,cleanup,clock}=setup({paused:true});m.frame();
   doc.emit('pointerup',{pointerType:'touch'});assert.equal(s.calls.length,0);
   doc.emit('keydown',{key:' '});assert.equal(s.calls.length,1);s.reject(0);await flush();
   doc.emit('keydown',{key:' '});assert.equal(s.calls.length,1);assert.ok(clock.paused&&t().blocked);
   doc.emit('keydown',{key:' '});assert.equal(s.calls.length,2);
   view.emit('pagehide');doc.hidden=true;doc.emit('visibilitychange');assert.ok(read().suspended&&s.paused);
   clock.time=2;doc.hidden=false;doc.emit('visibilitychange');m.frame();assert.equal(s.calls.length,2);
   view.emit('pageshow');assert.equal(s.calls.length,3);assert.equal(s.currentTime,2);
   s.reject(1,'NotAllowedError',true);s.calls[2].resolve();await flush();assert.ok(!t().blocked&&!t().pending&&!t().paused);
   clock.paused=true;m.frame();view.emit('pagehide');view.emit('pageshow');
   assert.ok(clock.paused&&s.paused);assert.equal(s.calls.length,3);cleanup();report.push('paused-resume-stale-hide-show');
 }
 {
   const {doc,m,s,t,cleanup}=setup({hidden:true});m.frame();assert.equal(s.calls.length,0);
   doc.hidden=false;doc.emit('visibilitychange');assert.equal(s.calls.length,1);
   s.reject(0,'AbortError');await flush();m.frame();assert.ok(t().blocked);assert.equal(s.calls.length,1);
   doc.emit('click');assert.equal(s.calls.length,2);
   m.resetLive();m.frame();assert.equal(s.calls.length,3);
   s.reject(1,'NotAllowedError',true);await flush();assert.ok(t().pending&&!t().blocked);
   cleanup();s.reject(2,'NotAllowedError',true);await flush();assert.equal(m.api.media().tracks.length,0);report.push('hidden-cold-reset-destroy-pending');
 }
 {
   const {m,s,sounds,cleanup}=setup();m.frame();
   m.api.feedback({id:'v1',duration:2,src:'data:audio/wav;base64,AA=='});
   m.api.feedback({id:'v2',duration:2,src:'data:audio/wav;base64,AQ=='});
   assert.equal(s.calls.length,1);assert.ok(sounds[1].disposed);
   sounds[1].reject(0,'NotAllowedError',true);await flush();
   const t=m.api.media().tracks.at(-1);assert.ok(t.id==='v2'&&t.pending&&!t.blocked);cleanup();report.push('replace-live-pending');
 }
 {
   const {s,m,t,nodes,cleanup}=setup();s.sync=true;m.frame();
   assert.equal(t().error,'unavailable');assert.ok(nodes[1].hidden);m.frame();assert.equal(s.calls.length,1);
   cleanup();report.push('unsupported-format');
 }
}finally{if(original===undefined)delete globalThis.Audio;else globalThis.Audio=original;}
t.diagnostic(report.join(', '));
});

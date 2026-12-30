// node --experimental-vm-modules tests/multitouch.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {checkOnly,compile} from '../src/compile.mjs';
import {webPage,runtimeSection} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {pathToFileURL} from 'node:url';
import {offline} from './touch-dom.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const entry=resolve('main.wl');
const readFile=source=>file=>file===entry?source:readFileSync(file,'utf8');
const slide='presentation {chapters:[{id:"intro",title:"双手控制",duration:8s}]}\n';
const old=`
event touch(value:i32)
output custom:i32=0
output wheel:f32=0.0
output button:i32=0
state downs:i32=0
state drags:i32=0
state ups:i32=0
on touch(v){custom=v}
on tick(_t){emit touch(19)}
on pointer wheel(d){wheel+=d}
on pointer move(_p,_d){drags+=1}
on pointer down(_p,_b){downs+=1}
on pointer up(_p,b){ups+=1;button=b}
on view(_a){}`;
const phases=`
output last:i32=0
output moved:i32=0
output ended:i32=0
output cancelled:i32=0
output trace:i32=0
state delta:vec2=vec2(0.0)
state pos:vec2=vec2(0.0)
fn note(n:i32){trace=(trace%1000000)*10+n}
on touch down(id,p){last=id;pos=p;note(1)}
on touch move(id,p,d){moved=id;pos=p;delta=d;note(2)}
on touch up(id,p){ended=id;pos=p;note(3)}
on touch cancel(id,p){cancelled=id;pos=p;note(4)}
on key "KeyK" down {note(5)}
on key "KeyR" down {restart()}
state box:[i32;1]=[0;1]
on key "KeyE" down {trace=box[last]}
`;
const load=(source,release=false,build=compile)=>build(entry,{portable:true,release,verify:validate,readFile:readFile(source)});
const cache=new Map();
function bundle(source=old+phases,release=false){
  if(cache.has(source+release))return cache.get(source+release);
  const c=load(source,release);
  assert.ok(c.proof.ok);
  const item={c,html:webPage(c)};
  cache.set(source+release,item);return item;
}
const scene=(source,options={})=>offline(bundle(source,options.release).html,options);
const state=(w,key)=>w.state('main.'+key);
const vec=(w,key)=>Array.from(state(w,key));
test('old event and touch module alias stay valid, handle syntax and types are checked',()=>{
  for(const [src,needle] of [
    ['on touch move(i,p){}','E0221'],
    ['on touch down(i,p){let v:vec2=i}','i32'],
    ['on touch finish(i,p){}','E0110'],
    ['on touch cancel(i,p){let v:i32=p}','vec2']
  ]){
    const diag=checkOnly(entry,{readFile:readFile(old+'\n'+src)});
    assert.ok(diag.errors.length);
    assert.ok(diag.render().includes(needle),diag.render());
  }
  const alias=checkOnly(entry,{readFile:f=>f===entry?'use touch from "./events.wl"\non touch.mark(_v){}\non view(_a){}':f.endsWith('/events.wl')?'pub event mark(v:i32)':readFileSync(f,'utf8')});
  assert.equal(alias.errors.length,0,alias.render());
});
const spatial='use stock from "std/stock"\nuniverse {adaptive:false}\nworld {place stock.Block with stock.Brushed at translate(vec3(0.0))}\n';
if(process.argv[2])test('no touch handler means byte-identical Wasm, WGSL and full HTML',async()=>{
  const root=resolve(process.argv[2]);
  const {compile:before}=await import(pathToFileURL(resolve(root,'src/compile.mjs')));
  const {webPage:prior}=await import(pathToFileURL(resolve(root,'src/web.mjs')));
  for(const path of ['runtime/host.js','runtime/story.js'])
    assert.equal(runtimeSection(readFileSync(path,'utf8'),'touch',false),readFileSync(resolve(root,path),'utf8'));
  for(const src of [old,slide+old,spatial+old])for(const release of [false,true]){
    const a=load(src,release,before),b=bundle(src,release);
    assert.ok(a.proof.ok);
    assert.equal(b.c.meta.touch,undefined);
    assert.equal(hash(a.wasm),hash(b.c.wasm));assert.equal(hash(a.wgsl),hash(b.c.wgsl));
    assert.equal(hash(prior(a)),hash(b.html));
    assert.equal(instantiate(b.c).X.touch,undefined);
    console.log({kind:src===old?'vector':src.startsWith(spatial)?'world':'slide',release,wasm:hash(a.wasm),html:hash(b.html)});
  }
});
test('ordinary user event and legacy presentation pinch coexist without raw touch',async()=>{
  const {c,html}=bundle(slide+old);
  assert.equal(instantiate(c).X.touch,undefined);
  assert.equal(c.meta.touch,undefined);
  assert.doesNotMatch(html,/function touchInput\(|validateTouches/);
  const {wl:w,send}=await scene(slide+old);
  send('pointerdown',6,-1,0);send('pointerdown',2,1,0,{isPrimary:false});send('pointermove',2,1.5,0,{isPrimary:false});
  send('pointerup',6);send('pointerup',2);w.step(1);
  assert.equal(state(w,'custom'),19);assert.equal(state(w,'downs'),1);assert.equal(state(w,'ups'),1);assert.equal(state(w,'button'),-1);
  assert.ok(state(w,'wheel')<0);
});
test('raw touch order, per-ID deltas, unchanged physical wheel, pen, key, same-step playback',async()=>{
  const {wl:w,send,win,canvas}=await scene();
  const replay=instantiate(bundle().c);replay.init();
  const expected=[['touch',1,1,-1,0.25,0,0],['key','KeyK',1],['touch',1,2,0.5,-0.5,0,0],['touch',0,1,1,0.125,2,-0.125],['touch',0,2,-1,0.5,-1.5,1]];
  send('pointerdown',77,-1,0.25);win.emit('keydown',{code:'KeyK'});
  send('pointerdown',77,-2,-1);send('pointerdown',9,0.5,-0.5,{isPrimary:false});
  send('pointermove',77,1,0.125);send('pointermove',9,-1,0.5);
  assert.equal(state(w,'trace'),0);assert.equal(canvas.held.size,2);
  w.step(1);for(const [kind,...args] of expected)replay[kind](...args);replay.tick();
  assert.equal(w.hash(),replay.hash());assert.equal(state(w,'trace'),15122);
  assert.deepEqual(vec(w,'delta'),[-1.5,1]);assert.equal(state(w,'moved'),2);
  assert.equal(state(w,'wheel'),0);assert.equal(state(w,'downs'),0);
  send('pointerup',9,0,0.25);send('pointercancel',77,0,0);send('pointerup',77);
  send('pointerdown',9,-0.125,0.25);canvas.emit('lostpointercapture',{pointerId:9});
  send('pointermove',9,0,0.5);w.step(1);
  assert.equal(state(w,'cancelled'),1);assert.equal(state(w,'ended'),2);
  assert.equal(state(w,'last'),3);assert.equal(state(w,'moved'),3);assert.deepEqual(vec(w,'delta'),[0.125,0.25]);
  send('wheel',0,0,0,{deltaY:50});send('pointerdown',4,0,0,{pointerType:'pen'});send('pointerup',4,0,0,{pointerType:'pen'});w.step(1);
  assert.equal(state(w,'wheel'),0.5);assert.equal(state(w,'downs'),1);assert.equal(state(w,'ups'),1);
});
test('partial handlers do not turn missing cancel into up or invoke legacy pointer events',async()=>{
  const {wl:w,send}=await scene(old+'\non touch up(id,p){button=id}');
  send('pointerdown',8);send('pointermove',8,0,0.5);send('pointercancel',8);w.step(1);
  assert.equal(state(w,'downs'),0);assert.equal(state(w,'drags'),0);assert.equal(state(w,'ups'),0);assert.equal(state(w,'button'),0);
  send('pointerdown',9);send('pointerup',9);w.step(1);assert.equal(state(w,'button'),2);
});
test('terminal events are exact once on blur, resize, rotation, hiding, capture failure, loss, empty box and page hide',async()=>{
  const {wl:w,send,win,doc,canvas}=await scene();
  for(const kind of ['blur','resize','orientationchange','visibilitychange','pagehide','lost','invalid','deny','ignore']){
    await w.restart();
    canvas.deny=kind==='deny';canvas.ignore=kind==='ignore';
    send('pointerdown',1,0.125,-0.5);send('pointerdown',9,0.75,0.25);
    if(kind==='lost'){send('lostpointercapture',1);send('lostpointercapture',9);}
    else if(kind==='invalid'){canvas.box.height=0;send('pointermove',1);send('pointermove',9);canvas.box.height=400;}
    else if(kind==='visibilitychange'){doc.hidden=true;doc.emit(kind);doc.hidden=false;}
    else win.emit(kind);
    assert.equal(canvas.held.size,0,kind);win.emit('blur');
    for(const id of [1,9]){send('pointercancel',id);send('pointerup',id);send('lostpointercapture',id);}
    w.step(1);
    assert.equal(state(w,'trace'),canvas.deny||canvas.ignore?1414:1144,kind);
    assert.deepEqual(vec(w,'pos'),[0.75,0.25]);assert.equal(state(w,'ended'),0);
    canvas.deny=canvas.ignore=false;
    send('pointerdown',1,-0.5,0.25);w.step(1);assert.equal(state(w,'last'),3);
  }
});
test('a language restart or a trap clears native captures with no stale touch',async()=>{
  const {wl:w,send,win,canvas,errors}=await scene();
  send('pointerdown',1);win.emit('keydown',{code:'KeyR'});w.step(1);
  assert.equal(canvas.held.size,0);assert.equal(state(w,'trace'),0);
  send('pointermove',1,0,1);send('pointerup',1);w.step(1);assert.equal(state(w,'trace'),0);
  send('pointerdown',4);w.step(1);assert.equal(state(w,'last'),1);
  win.emit('keydown',{code:'KeyE'});w.step(1);assert.ok(w.trap);assert.equal(errors.length,1);assert.equal(canvas.held.size,0);
  await w.restart();send('pointerup',4);w.step(1);assert.equal(state(w,'trace'),0);
});
test('story bookmarks cancel held contacts once, preserve queued terminals and never synthesize a wheel',async()=>{
  const {wl:w,send,canvas}=await scene(slide+old+phases);
  send('pointerdown',5,-1,0);send('pointerdown',20,1,0,{isPrimary:false});send('pointermove',20,1.5,0);w.step(1);
  const story=w.prog.story;
  assert.equal(state(w,'wheel'),0);assert.equal(state(w,'trace'),112);
  send('pointerup',5);send('pointermove',20,0.625,0.25);
  const snap=story.capture(),bad=structuredClone(snap),initial=w.hash();
  bad.machine.touch.points[0].id=0;
  assert.throws(()=>story.load(bad),/Invalid touch/);
  assert.equal(w.hash(),initial);assert.equal(canvas.held.size,1);
  w.step(1);send('pointerdown',999);story.load(snap);assert.equal(canvas.held.size,0);
  send('pointerup',20);send('pointercancel',999);w.step(1);
  assert.equal(state(w,'trace'),112324);assert.equal(state(w,'cancelled'),2);assert.equal(state(w,'ended'),1);
  const again=w.hash();story.load(snap);w.step(1);assert.equal(w.hash(),again);
  send('pointerdown',5);w.step(1);assert.equal(state(w,'last'),3);
});
test('two-handed WL control ownership survives crossover, third contact, reverse release and branch cancellation',async()=>{
  const src=readFileSync('examples/two-hands/main.wl','utf8');
  const {wl:w,send,ids}=await scene(src);
  const read=()=>Array.from(['amplitude','frequency'],name=>state(w,name));
  for(const reverse of [false,true]){
    await w.restart();const [a0,f0]=read();
    const hands=[[21,-1,0.5],[9,1,-0.5]];
    for(const h of reverse?hands.reverse():hands)send('pointerdown',...h);
    send('pointermove',21,1,-0.5);send('pointermove',9,-1,0.5);send('pointerdown',1,-1,0);send('pointerup',1);
    w.step(1);assert.deepEqual(read(),[0.125,4.5]);w.frame(0);
    const texts=ids.hud.children.filter(el=>el.localName==='text').map(el=>el.textContent);
    assert.deepEqual(texts,['双手示波台','左右两侧上下滑动  ·  时窗 1 秒','振幅 0.13','频率 4.50 Hz']);
    if(reverse){send('pointerup',21,0,-0.5);send('pointercancel',9);}
    else{send('pointerup',9,0,0.5);send('pointercancel',21);}
    w.step(1);assert.deepEqual(read(),reverse?[0.125,f0]:[a0,4.5]);
    assert.equal(state(w,'aid'),0);assert.equal(state(w,'fid'),0);
  }
  const release=await scene(src,{release:true,manual:false});
  assert.equal(release.wl.step,undefined);
  release.send('pointerdown',31,-1,-0.5);release.send('pointerdown',44,1,0.5);await release.advance();
  assert.equal(release.wl.io.read().amplitude,0.125);
  assert.equal(release.wl.io.read().frequency,4.5);
});
test('world and nested story restore preflight and cancel once, paused step and simulated renderer loss',async()=>{
  const {c,html}=bundle('universe {adaptive:false}\n'+slide+old+phases);
  const {wl:w,send,canvas,win}=await offline(html,{stubWorld:c});
  send('pointerdown',250,-0.75,0.5);send('pointerdown',8,1,0.5);w.step(1);
  send('pointerup',8);const snapshot=await w.world.snapshot(),digest=w.hash();
  assert.equal(state(w,'trace'),11);
  for(const mutate of [s=>{s.clock.touch.next=0;},s=>{s.story.machine.touch.points[0].y=Infinity;},
    s=>{s.clock.queue[0][2]=-1;},s=>{s.clock.touch.points.push(s.clock.touch.points[0]);}]){
    const invalid=structuredClone(snapshot);mutate(invalid);
    assert.throws(()=>w.world.restore(invalid),/Invalid .*touch/);
    assert.equal(w.hash(),digest);assert.equal(canvas.held.size,1);
  }
  w.step(1);send('pointerdown',99,1,-0.5);w.world.restore(snapshot);
  assert.equal(canvas.held.size,0);w.step(1);
  assert.equal(state(w,'trace'),1134);
  const prior=w.world.metrics().ticks;w.world.pause();
  send('pointerdown',99,0.25,0.25);assert.equal(state(w,'trace'),1134);
  w.step(1);assert.equal(state(w,'trace'),11341);assert.equal(w.world.metrics().ticks,prior);
  w.world.resume();await win.simulateLoss({reason:'unknown',message:'CPU fixture'});
  assert.equal(canvas.held.size,0);w.step(1);assert.equal(state(w,'trace'),113414);
});
test('mixed contact stream reproduces an independent input order at each of 256 steps',async()=>{
  const {wl:w,send,win}=await scene(),reference=instantiate(bundle().c);
  reference.init();
  const held=new Map();
  let seed=502,serial=0,sent=0;
  function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;}
  function input(...args){reference.touch(...args);sent++;}
  for(let step=0;step<256;step++){
    const n=rnd()>>>29;
    for(let j=0;j<n;j++){
      const pid=(rnd()>>>16)%7,old=held.get(pid);
      const x=((rnd()>>>24)-128)/128,y=((rnd()>>>24)-128)/128||-0;
      if(!old){
        send('pointerdown',pid,x,y,{isPrimary:held.size===0});
        held.set(pid,{id:++serial,x,y});input(1,serial,x,y,0,0);
      }else if((rnd()>>>29)<5){
        send('pointermove',pid,x,y);input(0,old.id,x,y,x-old.x,y-old.y);old.x=x;old.y=y;
      }else{
        const cancel=!!(rnd()&256);
        send(cancel?'pointercancel':'pointerup',pid,x,y);
        input(cancel?3:2,old.id,cancel?old.x:x,cancel?old.y:y,0,0);
        held.delete(pid);
      }
    }
    if(step%19===7){
      win.emit('blur');for(const p of held.values())input(3,p.id,p.x,p.y,0,0);held.clear();
    }
    w.step(1);reference.tick();assert.equal(w.hash(),reference.hash(),'step '+step);
  }
  assert.ok(serial>100&&sent>600);
  console.log({steps:256,contacts:serial,events:sent,hash:w.hash()});
});
test('positive i32 wrap does not reuse the ID of a still held contact',async()=>{
  const {wl:w,send}=await scene(slide+old+phases);
  const story=w.prog.story;
  const s=story.capture();s.machine.touch.next=2147483647;story.load(s);
  send('pointerdown',17);w.step(1);assert.equal(state(w,'last'),2147483647);
  send('pointerdown',9);w.step(1);assert.equal(state(w,'last'),1);
  send('pointercancel',17);send('pointermove',9,0.25,0.25);w.step(1);
  assert.equal(state(w,'moved'),1);assert.equal(state(w,'cancelled'),2147483647);
});

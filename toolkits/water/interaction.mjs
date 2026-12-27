import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const b=await launch({width:1280,height:720,developer:false});
try{
 const p=await b.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1');
 await p.ready(45000);assert(await p.until('!!window.water'));
 const ev=p.ev;
 const click=async sel=>ev('document.querySelector('+JSON.stringify(sel)+').click()');
 const press=async key=>{await p.key(key,true);await p.key(key,false)};
 const step=async n=>ev('wl.step('+n+');wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone().then(()=>water.inspect())');
 const snap=async name=>{await b.wait(180);await p.shot('evidence/'+name+'.png')};
 const touch=async(x,y)=>{
   await p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
   await p.mouse('mouseReleased',x,y,{button:'left',clickCount:1});
 };
 await step(42);await click('[data-shot="9"]');await step(3);
 await touch(703,306);const push=await step(5);
 console.log('click speed',push.boat.speedMps);assert(push.boat.speedMps>.45);
 await click('[data-act=buoy]');await step(8);
 await touch(355,392);const clicked=await step(80);
 assert.equal(clicked.objects,2);assert(clicked.latest.xyz[0]<-2.3);
 await click('[data-act=buoy]');assert.equal(await ev('water.read().physics.tool'),0);
 await ev('document.getElementById("intent").focus()');
 await p.cdp('Input.insertText',{text:'装载 120 公斤'});
 for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,code:'Enter',key:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':''});
 console.log(await ev('({prompt:document.getElementById("intent").value,result:document.getElementById("hint").textContent})'));
 const loaded=await step(90);
 assert.equal(loaded.boat.massKg,270);
 await click('#options');await click('#aa');
 assert(!(await ev('water.read().physics.supersample')));await click('#aa');
 await click('#close');await press('Digit9');await step(1);
 await press('KeyD');await press('Space');const paused=await step(1);
 assert(paused.paused);await click('#demo');
 const start=await step(1);assert(!start.paused&&start.running);assert.equal(start.objects,0);
 const moved=await step(40);assert(moved.boat.speedMps>.1);
 await press('Space');const frozen=await step(15);assert(frozen.paused);
 assert.equal((await step(100)).time,frozen.time);
 await press('Space');await step(1);
 const cargo=await step(73);assert.equal(cargo.boat.massKg,290);
 await step(103);await snap('demo-buoy');
 assert(await ev('water.read().cut<=.23'));
 await press('KeyB');const crate=await step(100);await snap('demo-crate');
 assert.equal(crate.objects,2);
 // Read back both independently rendered halves after three seconds of separate interactions.
 const full=async mode=>{await ev('water.compare("'+mode+'")');return p.pixels()};
 const a=await full('a'),live=await full('b'),both=await full('d');
 const split=Math.round(1280*await ev('water.read().cut'));
 let mismatch=0;
 for(let i=0;i<both.length;i+=4){
    const x=i/4%1280;if(Math.abs(x-split)<2)continue;
    const expected=x<split?a:live;
    for(let c=i;c<i+3;c++)if(Math.abs(both[c]-expected[c])>8){mismatch++;break}
 }
 assert(mismatch<1280*720*.001);
 await ev('water.compare("b")');
 const stone=await step(112);await snap('demo-stone');
 assert.equal(stone.objects,3);
 const end=await step(159);assert(!end.running);assert.equal(end.boat.massKg,150);
 assert.equal(end.water.entries,3);
 await click('#demo');await step(20);await click('#demo');assert(!(await ev('water.inspect().running')));
 assert(await ev('const prior=JSON.stringify(water.read());try{water.run([{at:0,act:"push"},{at:1,act:"木箱",params:{cargo:-500}}])}catch{}JSON.stringify(water.read())===prior'));
 assert.deepEqual(p.errors(),[]);assert.deepEqual(await ev('wl.renderer.errors'),[]);assert.equal(await ev('wl.trap'),null);
 writeFileSync('evidence/interaction.json',JSON.stringify({mismatch,split,push,clicked,loaded,start,moved,frozen,cargo,crate,stone,end},null,2));
 console.log('passed',end.time,end.water);
}finally{await b.close()}

// Run the actual Wasm + WebGPU demo, locked to the simulation clock.
import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const browser=await launch({width:1280,height:720,developer:false});
try{
 const p=await browser.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1');
 await p.ready(45000);assert(await p.until('!!window.water'));
 const ev=p.ev,report={};
 const run=async(name,steps,js='',snap=false)=>{
   const {state:s,baseline:a}=await ev(js+';wl.step('+steps+');water.read()');
   assert.equal(s.seconds,a.seconds);
   assert.equal(a.objects,0);assert.equal(a.wakePower,0);
   assert([...s.hydro,...s.vessel,...s.immersed,...s.balance,...s.waveSample,...s.bodyPosition].every(Number.isFinite));
   if(name){
     report[name]=s;
     console.log(name,...[s.seconds,...s.vessel.slice(0,2),s.hydro[1],s.hydro[3],...s.immersed,...s.bodyPosition,s.localDepth,...s.contacts,s.particleCount,s.wakePower].map(x=>Number(x.toFixed(3))));
   }
   if(snap){
     await ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
     await browser.wait(190);await p.shot('evidence/'+name+'.png');
   }
   return s;
 };
 const empty=await run('empty',360,'water.camera(9);water.set("静水",{wave:0})',true);
 const loaded=await run('loaded',360,'water.act("装载 140 公斤")');
 const pushed=await run('pushed',20,'water.act("推船")',true);
 const back=await run('returned',780);
 await run('salt',360,'water.configure({density:1050})');
 await run('drift',240,'water.configure({currentX:-.35})');
 await run(null,120,'water.configure({density:1000,currentX:0});water.act("reset");water.set("海湾")');
 await run('fall',15,'water.act("浮标",{x:-1.85,z:3.0})');
 await run('splash',24,'',true);
 await run('buoy',300);
 await run('crateSplash',37,'water.act("木箱",{x:-2.15,z:1.6})',true);
 await run('crate',340,'',true);
 await run('stoneSplash',48,'water.act("石块",{x:-2.7,z:2.6,releaseHeight:2.55})',true);
 await run('stone',360);
 await run('coupling',90,'water.act("load");water.compare("d")',true);
 await run('cleared',1,'water.compare("b");water.act("reset")');
 await run('hit',120,'water.act("木箱",{x:-1.15,z:2.12})');
 await run('override',240,'water.act("石块",{x:-2.5,z:1.3,materialDensity:350})');
 await run(null,1,'water.set("长涌");water.configure({density:1025,currentX:.28,currentZ:.18,materialDensity:0})');
 for(let i=0;i<11;i++)await run(null,44,'water.act("'+['stone','buoy','crate'][i%3]+'",{x:-'+(1.9+.3*(i%3))+'})');
 await run('stress',600,'water.act("push")',true);
 const health=await ev('({trap:wl.trap,errors:wl.renderer.errors})');
 assert.deepEqual(p.errors(),[]);assert.equal(health.trap,null);assert.deepEqual(health.errors,[]);
 writeFileSync('evidence/physics.json',JSON.stringify({report,health},null,2));
 const near=(v,x,tolerance)=>assert(Math.abs(v-x)<tolerance,v+' expected '+x+' ±'+tolerance);
 near(empty.hydro[1],150,2);near(loaded.hydro[1],290,2);
 near(loaded.hydro[2],loaded.weightN,25);
 assert(loaded.hydro[0]-empty.hydro[0]>.04);
 assert(pushed.hydro[3]>.25&&pushed.wakePower>.12);
 assert(pushed.vessel[0]<loaded.vessel[0]-.12);
 near(back.vessel[0],-.55,.04);
 near(report.salt.hydro[1],290/1.05,3);
 assert(report.drift.vessel[0]<-.7);
 assert(report.fall.immersed[1]<0&&report.fall.immersed[2]<-1);
 assert(report.splash.contacts[0]===1&&report.splash.contacts[2]>30);
 assert(report.buoy.immersed[1]<0&&report.buoy.immersed[1]>-.2);
 assert(Math.abs(report.crate.immersed[1])<.11);
 assert(report.stone.immersed[1]>.4);near(report.stone.localDepth,.174,.04);
 assert.equal(report.stone.contacts[0],3);assert.equal(report.cleared.objects,0);
 assert(report.hit.contacts[3]>0);
 assert(report.override.immersed[1]<0&&report.override.immersed[1]>-.18);
 assert.equal(report.stress.objects,8);
 assert(Math.abs(report.stress.vessel[0]+.55)<1.5&&Math.abs(report.stress.vessel[1])<.35);
}finally{await browser.close()}

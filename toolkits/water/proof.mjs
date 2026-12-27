import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const browser=await launch({width:1440,height:900,developer:false});
try{
  const p=await browser.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1');
  const ev=p.ev;
  await p.ready(45000);assert(await p.until('!!window.water'));
  const frame=async (n=1)=>{await ev('wl.step('+n+');wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');await browser.wait(75)};
  const snap=async name=>p.shot('evidence/'+name+'.png');
  const click=async sel=>{await ev('document.querySelector('+JSON.stringify(sel)+').click()');await frame()};
  const mode=async m=>click('[data-mode='+m+']');
  const cam=async id=>click('[data-shot="'+id+'"]');
  const read=async()=>ev('water.read()');
  await frame(+process.env.T||88);await click('#play');
  await browser.wait(180);
  const time=(await read()).state.seconds;
  assert((await read()).state.still);
  const stats={};
  for(const [shot,name] of [[6,'bay'],[8,'boat'],[7,'light'],[5,'under'],[0,'sea']]){
    await cam(shot);
    await mode('a');
    const a=await p.pixels();
    const tri=await ev('wl.stats().triangles');
    if(shot===6||shot===8||shot===0)await snap(name+'-a');
    await mode('b');
    const b=await p.pixels();
    const trianglesB=await ev('wl.stats().triangles');
    await snap(name+'-b');
    let changed=0,max=0,landChange=0;
    for(let i=0;i<a.length;i+=4){
      const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
      if(d>7){changed++;if(i<a.length*.22)landChange++}
      max=Math.max(max,d);
    }
    assert.equal((await read()).state.seconds,time);
    stats[name]={trianglesA:tri,trianglesB,changed:changed/(a.length/4),max,top22:landChange/(a.length/4*.22)};
    assert(stats[name].changed>0.004);
    if(shot===6||shot===8||shot===0){
      await mode('d');await snap(name+'-split');
      const both=await p.pixels();
      let error=0,count=0;
      for(let i=0;i<a.length;i+=4){
        const x=(i/4)%1440;if(Math.abs(x-720)<32)continue;
        const ref=x<720?a:b;count++;
        if(Math.max(...[0,1,2].map(j=>Math.abs(both[i+j]-ref[i+j])))>8)error++;
      }
      stats[name].splitError=error/count;
      assert(error/count<0.01,'split mismatch '+error/count);
    }
    console.log(name,stats[name]);
  }
  await cam(6);await mode('b');await click('#options');await browser.wait(220);
  await snap('controls');
  for(const id of ['glass','shoal','swell','inlet']){
    await click('[data-profile="'+id+'"]');assert.equal((await read()).profile.id,id);
    if(id==='swell')await snap('swell');
  }
  await click('#close');await mode('d');
  await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await browser.wait(120);await frame();await snap('mobile');
  await click('#options');await browser.wait(200);await snap('mobile-settings');
  await cam(9);await mode('b');await browser.wait(220);await snap('mobile-interact');
  const metrics=await ev('({gpu:wl.renderer.device.adapterInfo.architecture,errors:wl.renderer.errors,trap:wl.trap})');
  assert.deepEqual(p.errors(),[]);assert(!metrics.trap);assert.deepEqual(metrics.errors,[]);
  writeFileSync('evidence/compare.json',JSON.stringify({time,stats,metrics},null,2));
}finally{await browser.close()}

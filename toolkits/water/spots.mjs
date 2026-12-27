// Regression camera for the isolated colour and foam patches. Pass an older
// offline page to compare it with the current build at exactly the same tick.
import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const width=1180,height=820;
const crop={x:420,y:122,width:726,height:566,scale:1};
const browser=await launch({width,height,developer:false});
const metrics={width,height,crop};
function compare(a,b){
  let changed=0,peak=0;
  for(let y=crop.y;y<crop.y+crop.height;y++){
    for(let x=crop.x;x<crop.x+crop.width;x++){
      const i=(y*width+x)*4;
      const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
      if(d>8)changed++;
      peak=Math.max(peak,d);
    }
  }
  return {changed,peak};
}
async function inspect(file,tag){
  const p=await browser.page(pathToFileURL(resolve(file)).href+'?manual=1');
  try{
    await p.ready(40000);assert(await p.until('!!window.water'));
    const ev=p.ev;
    await ev('water.camera(0);wl.step(88);wl.push("pointer",1,0,0,0,0,0);wl.push("pointer",0,0,.38,0,.38,0);wl.push("pointer",2,0,.38,0,0,0);wl.step(1);document.querySelector("#play").click();wl.step(1);document.querySelector("#hide").click()');
    const seconds=await ev('wl.io.read().seconds');
    const frame=async (profile,patch={})=>{
      await ev('water.set("'+profile+'",'+JSON.stringify(patch)+');wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
      return p.pixels();
    };
    const calm=await frame('inlet');
    await browser.wait(85);
    const {data}=await p.cdp('Page.captureScreenshot',{format:'png',clip:crop});
    writeFileSync('evidence/spots-'+tag+'.png',Buffer.from(data,'base64'));
    const inlet=compare(calm,await frame('inlet',{whitecaps:0}));
    // In the default view, some real crests at the left edge can carry foam.
    // Keep every optical parameter, including the short waves, but flatten
    // the offshore geometry. With no compression or impacts there is no source.
    const flat=compare(await frame('inlet',{wave:0}),await frame('inlet',{wave:0,whitecaps:0}));
    const swell=compare(await frame('swell'),await frame('swell',{whitecaps:0}));
    assert.equal(await ev('wl.io.read().seconds'),seconds);
    assert.deepEqual(p.errors(),[]);assert.deepEqual(await ev('wl.renderer.errors'),[]);
    assert.equal(await ev('wl.trap'),null);
    return {seconds,inlet,flat,swell};
  }finally{await p.close()}
}
try{
  if(process.argv[2])metrics.before=await inspect(process.argv[2],'before');
  metrics.after=await inspect('dist/inlet.html','after');
  console.log(metrics);
  if(metrics.before)assert.equal(metrics.before.seconds,metrics.after.seconds);
  assert(metrics.after.flat.changed<50,'Optical ripples alone generated foam');
  assert(metrics.after.swell.changed>500,'Lost whitecaps in rough water');
  writeFileSync('evidence/spots.json',JSON.stringify(metrics,null,2));
}finally{await browser.close()}

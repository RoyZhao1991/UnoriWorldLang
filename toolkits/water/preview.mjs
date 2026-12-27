// Deterministic, silent preview of the real offline file. Every frame is rendered
// in Chrome by the demo. 2 simulation ticks per encoded frame.
import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const browser=await launch({width:1280,height:720,developer:false});
try{
  const p=await browser.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1');
  await p.ready(45000);assert(await p.until('!!window.water'));
  const ev=p.ev;
  await ev('wl.step(18);water.compare("a")');
  const enc=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-threads','3','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','dist/preview.mp4'],{stdio:['pipe','inherit','inherit']});
  const exited=once(enc,'close');
  const pose=async n=>ev('document.querySelector(\'[data-shot="'+n+'"]\').click()');
  try{
    for(let i=0;i<630;i++){
      if(i===42||i===478){
        await ev('water.compare("d");document.querySelector("#divider").dispatchEvent(new MouseEvent("dblclick"));document.querySelector("#divider").getBoundingClientRect().x');
        await browser.wait(60);
        await p.mouse('mousePressed',640,360,{button:'left',buttons:1,clickCount:1});
      }
      if(i>=42&&i<=117||i>=478&&i<=543){
        const k=i<=117?(i-42)/75:(i-478)/65;
        await p.mouse('mouseMoved',640+Math.round(457*Math.sin(k*Math.PI*1.5)),360,{button:'left',buttons:1});
      }
      if(i===118||i===544){
        assert(Math.abs((await ev('water.read().cut'))-183/1280)<.002,'missed divider');
        await p.mouse('mouseReleased',183,360,{button:'left',clickCount:1});
        await ev('water.compare("b")');
      }
      if(i===153)await pose(9);
      if(i===165)await ev('document.getElementById("demo").click()');
      if(i===435){
        const s=await ev('water.inspect()');
        assert.equal(s.objects,3);assert.equal(s.water.entries,3);
        await pose(8);
      }
      if(i===472)await pose(0);
      if(i===564)await ev('water.set("长涌")');
      await ev('wl.step(2);wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
      const {data}=await p.cdp('Page.captureScreenshot',{format:'jpeg',quality:94,optimizeForSpeed:true});
      if(!enc.stdin.write(Buffer.from(data,'base64')))await once(enc.stdin,'drain');
      if(i%60===0)console.log('frame',i,await ev('water.read().mode'));
    }
  }finally{enc.stdin.end()}
  assert.equal((await exited)[0],0);
  assert.deepEqual(p.errors(),[]);assert.deepEqual(await ev('wl.renderer.errors'),[]);
  assert.equal(await ev('wl.trap'),null);
}finally{await browser.close()}

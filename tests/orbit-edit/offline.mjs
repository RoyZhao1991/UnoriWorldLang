import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {launch} from '../browser.mjs';
import {save,revised} from './common.mjs';
import {pages} from './package.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const dir=mkdtempSync(join(tmpdir(),'wl-offline-'));
let b;
try{
  const result={};
  b=await launch({width:1280,height:720,developer:false});
  for(const [id,page] of Object.entries(pages())){
    const p=await b.page('about:blank');
    const path=join(dir,id+'.html');
    writeFileSync(path,page);
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href});
    try{
      const world=id==='world';
      if(world)await p.ready(40000);
      else assert.ok(await p.until('!!window.start?.app.pose',30000));
      const pose=world?'["phase","k","fifth","live","speed"].map(k=>wl.state("main."+k))':'[0,6,7,4,5].map(i=>start.app.pose[i])';
      const meter='document.querySelector("'+(world?'#hud':'aside')+'").textContent.replaceAll(" ","")';
      const emit=async (code,key)=>{
        for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key,code});
      };
      const verify=async(condition)=>{
        assert.ok(await p.until('(()=>{const [phase,k,fifth,live,speed]='+pose+',label='+meter+';return '+condition+'})()',6000),condition);
        return p.ev(pose);
      };
      await verify('phase>0&&live&&k===.5&&label.includes("运行")');
      await emit('Space',' ');
      const [phase]=await verify('!live&&label.includes("暂停")');
      await emit('KeyM','m');await emit('ArrowUp','ArrowUp');
      const paused=await verify('!live&&fifth&&k===.625&&label.includes("五次")&&label.includes("0.625")');
      assert.equal(phase,paused[0]);
      const shot=await p.shot();
      await emit('KeyR','r');await emit('Digit0','0');
      const reset=await verify('!live&&!fifth&&k===.5&&speed===-1&&label.includes("三次")');
      assert.equal(phase,reset[0]);
      await emit('Space',' ');
      await verify('phase<'+phase+'&&live&&label.includes("运行")');
      assert.deepEqual(await p.ev('globalThis.errs??[]'),[]);
      assert.deepEqual(p.errors(),[]);
      result[id]={bytes:Buffer.byteLength(page),page:sha(page),screenshot:sha(shot),paused,reset,
        liveAfter:true,device:await p.ev('(()=>{const {vendor,architecture,isFallbackAdapter}='+
          (world?'wl.renderer':'start.app')+'.device.adapterInfo;return {vendor,architecture,isFallbackAdapter}})()')};
      assert.equal(result[id].device.isFallbackAdapter,false);
    }catch(e){console.error(id,p.errors().slice(0,2));throw e;}
    finally{await p.close();}
  }
  assert.deepEqual(result.world.device,result.three.device);
  save(revised?'offline-revised':'offline',result);
  console.log(result);
}finally{await b?.close();rmSync(dir,{recursive:true,force:true});}

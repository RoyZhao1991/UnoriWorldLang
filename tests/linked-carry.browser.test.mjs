import test from 'node:test';
import assert from 'node:assert/strict';
import {withManualPage} from '../src/chrome.mjs';
import {build,names} from './scene-routing/carry.mjs';
import {pack} from './scene-routing/maps.mjs';

test('linked state matches a separately initialized child before its first tick',async()=>{
  // Independent constants for the root's two 60 Hz steps. Only the control
  // knows their values at compile time. The other artifact has a typed link.
  const initial=Math.fround(Math.fround(Math.fround(1/60)*Math.fround(0.9))*2);
  const reference=(s,child)=>child?s.replace('spot:vec3=vec3(0.0)','spot:vec3=vec3(4.0,-0.0,9.0)')
    .replace('note:f32=9.0','note:f32=3.25').replace('enabled:true','enabled:false')
    .replace('turns:i32=-10','turns:i32=2000000010')
    .replace('phase:f32=0.0','phase:f32='+initial):s.replace(',carry:'+JSON.stringify(names),'');
  const frames=[];
  for(const [alter,stream] of [[reference,false],[undefined,false],[undefined,true]]){
    const {html,pages}=pack(build({alter,images:true}),stream,true);
    const visits=[];
    await withManualPage(html,async p=>{
      const take=()=>p.ev(`(async()=>{
        const output=wl.io.read(),state=wl.hash(),work=wl.stats();
        const first=await wl.renderer.readRadiance(),display=await wl.pixels(0);
        const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
        return {output,state,work,hdr:await hash(first.bytes),rgba:await hash(display),
          signed:Object.is(output.spot[1],-0),errors:wl.renderer.errors};
      })()`);
      async function tap(key){
        await p.key(key,true);await p.key(key,false);
        await p.ev('(async()=>{await wl.step(1);await wl.scenes.settled()})()');
      }
      await tap('KeyT');await tap('Digit1');
      assert.equal(await p.ev('wl.scenes.report().current'),1);
      const first=await take();
      assert.equal(first.output.started,initial);
      assert.equal(first.output.observed,2000000010);
      assert.equal(first.signed,true);
      assert.deepEqual(first.errors,[]);
      visits.push(first);
      for(let i=0;i<3;i++){
        await p.ev('wl.step(4);wl.frame(0)');
        visits.push(await take());
      }
      await tap('KeyT');await tap('Digit0');
      assert.equal(await p.ev('wl.scenes.report().current'),0);
      assert.equal(await p.ev('wl.io.read().turns'),alter?2000000001:2000000018);
    },{chunks:pages});
    frames.push(visits);
  }
  assert.deepEqual(frames[1],frames[0]);
  assert.deepEqual(frames[2],frames[0]);
});

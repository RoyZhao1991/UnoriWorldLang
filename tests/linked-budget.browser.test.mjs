// Hold the candidate with a page lifecycle signal. Keep the real WebGPU
// device, image upload and shader bindings intact in both runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {launch} from '../src/chrome.mjs';
import {fixture,pack} from './scene-routing/maps.mjs';

test('deferring one visible texture must not lose shadow updates',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'wl-retry-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const w=128,h=72;
  const b=await launch({developer:false,width:w,height:h});
  t.after(()=>b.close());
  const mib=1048576;
  let bound;
  async function sample(budget,retry){
    const file=join(folder,budget+'.html');
    const patch=(s,child)=>child?s:s.replace('scenes:{','scenes:{budgetMB:'+budget+',')
      .replace('place asset.Block with Finish','place asset.Block with asset.Brushed')
      .replace('phase+=dt*drive','phase=f32(localKeys)')
      .replace('for k in 0..5 {','if localKeys==1 { for k in 0..5 {').trimEnd()+'\n}';
    const c=fixture({w:768,h:384,childMap:false,patch});
    writeFileSync(file,pack(c,false,true).html);
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size='+w+'x'+h);
    await p.ready();
    async function tap(code){
      await p.key(code,true);await p.key(code,false);
      await p.ev('wl.step(1)');
    }
    await p.ev("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))");
    await tap('Digit1');
    assert.ok(await p.until("wl.scenes.report().waitingFor==='pagehide' || wl.scenes.report().rejected>0"));
    const before=await p.ev('wl.scenes.report()');
    assert.equal(before.device.scenes,2,JSON.stringify(before.lastError));
    await tap('Space');
    const submitted=await p.ev('wl.frame(0)');
    const after=await p.ev('wl.scenes.report()');
    t.diagnostic(JSON.stringify({budget,submitted,reason:after.lastError?.code,bytes:before.device.bytes,
      peak:after.device.peak,limit:before.device.limit}));
    if(retry){
      assert.equal(before.device.bytes,bound);
      assert.equal(after.lastError?.code,'BUDGET');
      assert.equal(submitted,false);
      await p.ev('wl.scenes.settled()');
      assert.equal(await p.ev('wl.frame(0)'),true);
    }else{
      bound=before.device.bytes;
      assert.equal(after.rejected,0);
      assert.equal(submitted,true);
    }
    const result=await p.ev(`(async()=>{
      const hdr=await wl.renderer.readRadiance(),rgba=await wl.pixels(0);
      return {format:hdr.format,hdr:Array.from(hdr.bytes),rgba:Array.from(rgba),io:wl.io.read(),hash:wl.hash(),
        work:wl.stats(),errors:wl.renderer.errors};
    })()`);
    await tap('KeyR');
    await p.ev('wl.scenes.settled()');
    assert.equal(await p.ev('wl.scenes.report().device.scenes'),1);
    await p.close();
    return result;
  }
  // Use the measured backing format on this adapter. Leave less than one
  // full immutable mip chain above the resident pair, even after rounding.
  const direct=await sample(256,false),retry=await sample(Math.ceil(bound/mib+0.125),true);
  const changes=key=>direct[key].filter((x,i)=>x!==retry[key][i]).length;
  assert.equal(direct.format,retry.format);
  const digest=bytes=>createHash('sha256').update(Buffer.from(bytes)).digest('hex');
  function compare(key){
    const n=direct[key].length/(w*h);
    assert.ok(Number.isInteger(n)&&n>0);
    const pixels=new Set();
    for(const [i,v] of direct[key].entries())if(v!==retry[key][i])pixels.add(Math.floor(i/n));
    return {pixels:pixels.size,bytes:changes(key),direct:digest(direct[key]),retry:digest(retry[key])};
  }
  t.diagnostic(JSON.stringify({w,h,format:direct.format,hdr:compare('hdr'),rgba:compare('rgba'),hash:direct.hash}));
  assert.deepEqual(retry.io,direct.io);
  assert.equal(retry.hash,direct.hash);
  assert.deepEqual(retry.work,direct.work);
  assert.deepEqual(direct.errors,[]);assert.deepEqual(retry.errors,[]);
  for(const key of ['hdr','rgba']){
    assert.equal(retry[key].length,direct[key].length);
    assert.equal(changes(key),0,key);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {withManualPage} from '../src/chrome.mjs';
import {fixture,pack} from './scene-routing/maps.mjs';

test('linked images survive the first owner and preserve exact HDR on return',async()=>{
  for(const options of [{},{alter:1},{space:'linear'}]){
    const c=fixture({w:65,h:33,...options});
    const shared=!options.alter&&!options.space;
    const {pages,html}=pack(c,true,true);
    await withManualPage(html,async p=>{
      const take=()=>p.ev(`(async()=>{
        const w=window.wl,raw=await w.pixels(0),hdr=await w.renderer.readRadiance();
        const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
        return {rgba:await sha(raw),hdr:await sha(hdr.bytes),state:w.hash(),work:w.stats(),
          report:w.scenes.report(),stats:Object.values(w.textures.stats),errors:w.renderer.errors};
      })()`);
      const first=await take();
      assert.equal(first.stats[0].uploads,1);
      for(const id of [1,0]){
        const key='Digit'+id;
        await p.key(key,true);await p.key(key,false);
        await p.ev('(async()=>{await wl.step(1);await wl.scenes.settled()})()');
        const sample=await take();
        const {report,stats}=sample;
        assert.equal(report.current,id);
        assert.equal(report.rejected,0);
        assert.equal(report.device.scenes,1);
        assert.equal(report.device.errorCount,0);
        assert.deepEqual(sample.errors,[]);
        assert.equal(stats.length,1);
        assert.equal(!!stats[0].reused,shared);
        assert.equal(stats[0].uploadedBytes,shared?0:65*33*4);
        if(!id){
          assert.equal(report.device.bytes,first.report.device.bytes);
          for(const field of ['state','work','rgba','hdr'])assert.deepEqual(sample[field],first[field],field);
        }
      }
    },{chunks:pages});
  }
});

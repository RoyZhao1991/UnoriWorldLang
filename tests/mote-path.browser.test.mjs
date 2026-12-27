import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {priorParticle} from './light-words-cost.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {linearFrame} from './ray-linear.mjs';

// Keep the same physical buffers while repeatedly shrinking and growing
// across the one-word, 8-word, and 32-word summary boundaries.
test('07.03 group traversal matches the shipped table after a dynamic count change',async t=>{
  const code=readFileSync(join(ROOT,'acceptance/07/mirror-particle-table.wl'),'utf8');
  const current=compile(mem,{...src(code),portable:true,verify:validate});
  assert.ok(current.proof.ok);
  const pages={shipped:webPage(priorParticle(current)),split:webPage(current)};
  const counts=[4096,0,1,32,33,64,255,256,257,1023,1024,1025,2048,2049,3072,3073,4095,4096,257,255,32,1,0,4096];
  await openPages(320,pages,async open=>{
    const capture=key=>open(key,async p=>{
      const samples=[];
      for(const count of counts){
        await p.ev('wl.io.write({count:'+count+'});wl.step(1)');
        const f=await linearFrame(p,[0,0,320,180]);
        samples.push({count,hdr:digest(new Float32Array(f.hdr)),rgba:digest(f.rgba)});
      }
      assert.equal(await p.ev('wl.world.compute.stats.downloaded'),0);
      return samples;
    });
    const a=await capture('shipped'),b=await capture('split');
    assert.deepEqual(a,b);
    for(const f of ['hdr','rgba']){
      assert.equal(new Set(a.map(r=>r[f])).size,2);
      assert.equal(new Set(a.filter(r=>r.count!==0).map(r=>r[f])).size,1);
    }
    t.diagnostic(JSON.stringify({counts,lit:a[0],dark:a[1]}));
  });
});

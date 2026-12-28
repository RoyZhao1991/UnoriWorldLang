import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {cases,check,lanes,measure,source,wasm} from './oriented-contact-cases.mjs';

test('hardware WebGPU: moving oriented solids, tilted planes and one-ULP separation',async t=>{
  const rows=cases(),cpu=wasm(),run=await harness(t);
  await run(source,async(page,read)=>{
    const info=await page.ev('wl.renderer.info');
    assert.equal(info.fallback,false);
    const gpu=measure(),diff=measure();
    for(let frame=0;frame<rows.length/lanes;frame++){
      const batch=rows.slice(frame*lanes,(frame+1)*lanes);
      const data=batch.flatMap(row=>row.data.flat());
      await page.ev('wl.world.compute.write("poses",'+JSON.stringify(data)+');wl.world.compute.tick(1/60);0');
      const result=await read('observed');
      assert.equal(result.length,lanes*12);
      for(const [i,row] of batch.entries()){
        const v=[0,1,2].flatMap(k=>result.slice(4*(k*lanes+i),4*(k*lanes+i+1)));
        check(gpu,row,v);
        check(diff,{...row,expected:cpu(row.data)},v);
      }
    }
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify({info,frames:rows.length/lanes,lanes,gpu,diff}));
  });
});

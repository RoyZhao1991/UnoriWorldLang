import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';


const area=[148,82,172,98];
for(const draft of [1,2])test('WL trial '+draft+' combines two reflection segments and independently variable red and green sheets',async t=>{
  const entry=new URL('../trials/fold/attempt'+draft+'.wl',import.meta.url);
  const c=compile(entry.pathname,{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  // Preserve the exact first capture. The original metadata check for
  // explicit false failed. The world runtime also has a disabled default.
  assert.equal(c.meta.universe.adaptive,draft===1?undefined:false);
  const m=c.meta.cinema;
  assert.equal(m.reflectionBounces,2);
  assert.ok(m.rayMaterials&&m.reflectionLayers>0&&m.rayTriangles<=20);
  assert.equal(m.curve,'linear');
  const run=await harness(t);
  await run(entry,async p=>{
    const start=await linearFrame(p,area);
    assert.equal(await p.ev('wl.renderScale'),1);
    const check=(image,red,green,closed)=>{
      const expected=[red,(1-red)*green,closed?0:(1-red)*(1-green)];
      checkLinear(t,image,()=>expected,{red,green,closed},1152);
    };
    check(start,.25,.5,false);
    for(const red of [0,.13,.25,.76,1])for(const green of [0,.5,.84,1])for(const closed of [false,true]){
      await p.ev('wl.io.write('+JSON.stringify({red,green,closed})+');wl.step(1)');
      const frame=await linearFrame(p,area);
      check(frame,red,green,closed);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),closed?8:10);
    }
    await p.ev('wl.io.write({red:.25,green:.5,closed:false});wl.step(1)');
    assert.deepEqual(await linearFrame(p,area),start);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
  // A computed colour shortcut would still produce the full blue signal
  // with only one reflection. An actual fold must stop at the black mirror.
  const source=readFileSync(entry,'utf8').replace(/reflectionBounces\s*:\s*2/,'reflectionBounces:1');
  await run({source},async p=>{
    checkLinear(t,await linearFrame(p,area),()=>[.25,0,0],{singleSegment:true},1152);
  });
});

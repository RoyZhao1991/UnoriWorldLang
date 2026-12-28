import assert from 'node:assert/strict';
import test from 'node:test';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';

test('07.03 release mirror reuses hits on recolour and invalidates them on relocation',async t=>{
  const run=await harness(t);
  await run(new URL('../acceptance/07/mirror-cache.wl',import.meta.url),async p=>{
    assert.ok(await p.ev("location.protocol==='file:'&&!wl.step&&!wl.prog"));
    assert.ok(await p.until('wl.world.cinema.stats.rayHitCacheEpoch>0',12000));
    const sample=async(code,cool=false,right=false)=>{
      const before=await p.ev('wl.world.cinema.stats.frames');
      if(code){await p.key(code,true);await p.key(code,false);}
      assert.ok(await p.until('wl.world.cinema.stats.frames>'+before+'+3',12000));
      const s=await p.ev('wl.world.cinema.stats');
      assert.deepEqual([s.rayHitCacheReason,s.rayHitCacheBytes,s.rayTriangles],[null,320*180*32,4]);
      const {rgba,width}=png(await p.shot());
      let count=0,total=0;
      for(let i=0;i<rgba.length;i+=4){
        const chroma=rgba[i]-rgba[i+2];
        if((cool?-chroma:chroma)>75){count++;total+=(i/4)%width;}
      }
      const x=total/count;
      assert.ok(count>2000&&Math.abs(x-(right?220:100))<6,JSON.stringify({count,x}));
      return [s.rayHitCacheEpoch,s.rayBuilds];
    };
    const initial=await sample();
    assert.deepEqual(await sample('KeyC',true),initial);
    const moved=await sample('Space',true,true);
    assert.ok(moved.every((v,i)=>v>initial[i]));
    assert.deepEqual(await sample('KeyC',false,true),moved);
    const reset=await sample('KeyR');
    assert.ok(reset.every((v,i)=>v>moved[i]));
    assert.ok(await p.ev("document.getElementById('trap').hidden"));
  },true);
});

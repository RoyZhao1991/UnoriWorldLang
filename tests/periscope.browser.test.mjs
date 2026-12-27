import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {stats} from './browser.mjs';

test('07.03 moving vanes and three separately controlled scales in a three-fold WL optical instrument',async t=>{
  const run=await harness(t);
  await run(new URL('../examples/periscope/main.wl',import.meta.url),async p=>{
    const key=async name=>p.ev("(()=>{const n=wl.prog.meta.keys."+name+";wl.push('key',n,1);wl.step(1);wl.push('key',n,0);wl.step(1)})()");
    const faces=()=>p.ev('wl.world.cinema.stats.rayTriangles');
    const count=32*23*4*2+36*17*2+4*2+3*2;
    const changed=(a,b)=>{
      let n=0;
      for(let i=0;i<a.length;i+=4)if(Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])))>8)n++;
      return n;
    };
    await key('Space');await key('KeyH');await key('KeyR');
    const all=await p.pixels();
    assert.equal(await faces(),count);
    assert.ok(stats(all).colours>150);
    const changes=[];
    for(const k of ['Digit1','Digit2','Digit3']){
      await key(k);
      const some=await p.pixels();
      assert.equal(await faces(),count-2);
      changes.push(changed(all,some));
      await key(k);
      assert.deepEqual(await p.pixels(),all);
    }
    await key('Space');await p.ev('wl.step(60)');
    const moved=changed(all,await p.pixels());
    t.diagnostic(JSON.stringify({count,changes,moved}));
    assert.ok(changes.every(n=>n>20));
    assert.ok(moved>3000);
    assert.equal(await faces(),count);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});

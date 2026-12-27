import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const file=new URL('../examples/syzygy/main.wl',import.meta.url);
test('Syzygy combines moving geometry, two beam splitters, lighting and independently switchable targets',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const key=async k=>{await p.key(k,true);await p.key(k,false);await p.ev('wl.step(1)');};
    await key('Space');await key('KeyH');await key('KeyR');
    const frame=async()=>{
      const bytes=await p.pixels();
      const [faces,errors]=await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]');
      assert.deepEqual(errors,[]);
      return {bytes,hash:digest(bytes),faces};
    };
    const base=await frame();
    assert.ok(base.faces>=12000&&base.faces<=13200);
    const effects=[];
    for(const code of ['Digit1','Digit2','Digit3','KeyL','ArrowLeft']){
      await key(code);
      const result=await frame();
      let changed=0;
      for(let i=0;i<base.bytes.length;i+=4){
        let diff=0;
        for(let j=0;j<3;j++)diff+=Math.abs(base.bytes[i+j]-result.bytes[i+j]);
        if(diff>5)changed++;
      }
      const data={code,changed,faces:result.faces};
      t.diagnostic(JSON.stringify(data));
      effects.push(result.hash);
      assert.ok(changed>100);
      assert.equal(result.faces,code==='Digit1'?12:base.faces);
      await key('KeyR');
      assert.equal((await frame()).hash,base.hash);
    }
    assert.equal(new Set(effects).size,5);
    await key('Space');
    await p.ev('wl.step(24)');
    assert.notEqual((await frame()).hash,base.hash);
    await key('Space');await key('KeyR');
    assert.equal((await frame()).hash,base.hash);
    t.diagnostic(JSON.stringify({faces:base.faces,hash:base.hash}));
  });
});

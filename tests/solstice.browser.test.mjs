import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';

const digest=a=>createHash('sha256').update(a).digest('hex');
const scene=new URL('../examples/solstice/main.wl',import.meta.url);
test('07.03 Solstice flutes transmit, reflect a side light and restore the exact original pose',async t=>{
  const run=await harness(t);
  await run(scene,async p=>{
    const key=async name=>{await p.key(name,true);await p.key(name,false);await p.ev('wl.step(1)');};
    const pixels=async()=>{
      const image=await p.pixels();
      const state=await p.ev('({faces:wl.world.cinema.stats.rayTriangles,errors:wl.renderer.errors})');
      assert.deepEqual(state.errors,[]);
      return {image,faces:state.faces};
    };
    const changed=(a,b)=>{
      let count=0;
      for(let i=0;i<a.length;i+=4){
        const diff=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
        if(diff>5)count++;
      }
      return count;
    };
    await p.settle();
    await key('Space');await key('KeyH');await key('KeyR');
    const first=await pixels(),hash=digest(first.image);
    assert.ok(first.faces>=868&&first.faces<=870);
    await key('Digit2');const dark=await pixels();
    assert.equal(dark.faces,first.faces-2);
    await key('Digit2');assert.equal(digest((await pixels()).image),hash);
    await key('Digit3');const amber=await pixels();
    assert.equal(amber.faces,first.faces);
    await key('Digit1');const clear=await pixels();
    assert.equal(clear.faces,6);
    // With the only dielectric removed, the side lamp is not directly visible.
    await key('Digit2');assert.equal(digest((await pixels()).image),digest(clear.image));
    await key('KeyR');assert.equal(digest((await pixels()).image),hash);
    await p.mouse('mousePressed',200,92,{button:'left',buttons:1});
    await p.mouse('mouseMoved',238,110,{button:'left',buttons:1});
    await p.mouse('mouseReleased',238,110,{button:'left',buttons:0});
    await p.ev('wl.step(1)');
    const turned=await pixels();
    await key('KeyR');assert.equal(digest((await pixels()).image),hash);
    const differences=[dark,amber,clear,turned].map(x=>changed(x.image,first.image));
    t.diagnostic(JSON.stringify({hash,faces:first.faces,differences}));
    for(const n of differences)assert.ok(n>200&&n<20000,n);
  });
});

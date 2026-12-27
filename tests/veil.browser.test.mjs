import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';

test('Veil: polished glass, moving plate, roughness slider, keyboard and wheel all reset deterministically',async t=>{
  const run=await harness(t);
  const file=new URL('../examples/veil/main.wl',import.meta.url);
  await run(file,async p=>{
    await p.settle();
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    // Redraw the world, then include the separately composited WL HUD.
    const shot=async()=>{
      await p.ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
      return createHash('sha256').update(png(await p.shot()).rgba).digest('hex');
    };
    const state=()=>p.ev('[wl.state("main.finish"),wl.state("main.slide")]');
    const tick=()=>p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>{wl.step(1);r(1)})))');
    const drag=async (x,y,dx)=>{
      await p.mouse('mouseMoved',x,y);
      await p.mouse('mousePressed',x,y,{button:'left',buttons:1});
      await p.mouse('mouseMoved',x+dx,y,{button:'left',buttons:1});
      await p.mouse('mouseReleased',x+dx,y,{button:'left'});
      await tick();
    };
    await key('Space');await key('KeyR');
    const start=await shot(),[finish,slide]=await state();
    assert.ok(Math.abs(finish-.27)<1e-5&&Math.abs(slide-.28)<1e-5);
    const results={};
    for(const code of ['Digit1','Digit2','ArrowRight','ArrowLeft','slider','wheel','drag','KeyH']){
      if(code==='slider')await drag(50,112,24);
      else if(code==='wheel'){await p.mouse('mouseWheel',202,100,{deltaX:0,deltaY:-120});await tick();}
      else if(code==='drag')await drag(185,85,28);
      else await key(code);
      const [r,x]=await state();
      if(code==='slider')assert.ok(r>.44&&r<.50&&x===slide,'slider '+[r,x]);
      if(code==='wheel')assert.ok(r>finish&&x===slide);
      if(code==='drag')assert.ok(x>slide&&r===finish);
      if(code==='Digit2')assert.equal(r,0);
      if(code==='ArrowRight')assert.ok(r>finish);
      if(code==='ArrowLeft')assert.ok(r<finish);
      const hash=await shot();
      const faces=await p.ev('wl.world.cinema.stats.rayTriangles');
      assert.equal(faces,code==='Digit1'?4:144);
      assert.notEqual(hash,start,code);
      results[code]={hash,faces,r,x};
      if(code==='KeyH')await key(code);
      await key('KeyR');assert.equal(await shot(),start);
    }
    assert.equal(new Set(Object.values(results).map(v=>v.hash)).size,8);
    await key('Space');await p.ev('wl.step(17)');
    assert.notEqual(await shot(),start);
    await key('Space');await key('KeyR');
    assert.equal(await shot(),start);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify({start,finish,slide,results}));
  });
});

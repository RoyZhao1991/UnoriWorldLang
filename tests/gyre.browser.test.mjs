import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {png} from '../src/image.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
test('Gyre: nested glass, rotation, index, playback and overlay return to identical states',async t=>{
  const run=await harness(t);
  await run(new URL('../examples/gyre/main.wl',import.meta.url),async p=>{
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    const tick=()=>p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>{wl.step(1);r(1)})))');
    const drag=async (x,y,to)=>{
      await p.mouse('mouseMoved',x,y);
      await p.mouse('mousePressed',x,y,{button:'left',buttons:1});
      await p.mouse('mouseMoved',to,y,{button:'left',buttons:1});
      await p.mouse('mouseReleased',to,y,{button:'left'});
      await tick();
    };
    const read=async()=>{
      await p.ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
      const info=await p.ev('({faces:wl.world.cinema.stats.rayTriangles,number:wl.state("main.number"),clock:wl.state("main.clock"),index:wl.state("main.drag")})');
      const frame=hash(await p.pixels()),screen=hash(png(await p.shot()).rgba);
      return {frame,screen,...info};
    };
    await p.settle();
    await key('Space');await key('KeyR');
    const initial=await read();
    assert.equal(initial.faces,3900);
    assert.ok(Math.abs(initial.number-1.42)<1e-6);
    assert.equal(initial.clock,0);
    const states={};
    for(const code of ['Digit1','Digit2','ArrowLeft','ArrowRight','slider','wheel','rotate','KeyH','run']){
      if(code==='slider')await drag(38,113,65);
      else if(code==='wheel'){await p.mouse('mouseWheel',185,100,{deltaX:0,deltaY:-120});await tick();}
      else if(code==='rotate')await drag(208,85,241);
      else if(code==='run'){await key('Space');await p.ev('wl.step(71)');await key('Space');}
      else await key(code);
      const r=await read();
      assert.equal(r.index,0);
      assert.equal(r.faces,code.startsWith('Digit')?3888:3900);
      if(code==='slider')assert.ok(r.number>1.62&&r.number<1.76);
      if(code==='wheel'||code==='ArrowRight')assert.ok(r.number>initial.number);
      if(code==='ArrowLeft')assert.ok(r.number<initial.number);
      if(code==='rotate')assert.equal(r.number,initial.number);
      if(code==='run')assert.ok(r.clock>1);
      else assert.equal(r.clock,0);
      if(code==='KeyH')assert.equal(r.frame,initial.frame);
      else assert.notEqual(r.frame,initial.frame,code);
      assert.notEqual(r.screen,initial.screen);
      states[code]=r;
      if(code==='KeyH')await key('KeyH');
      await key('KeyR');assert.deepEqual(await read(),initial);
    }
    assert.equal(new Set(Object.values(states).map(r=>r.screen)).size,9);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify({initial,states}));
  });
});

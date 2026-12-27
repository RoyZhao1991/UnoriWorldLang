import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {png} from '../src/image.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const width=320,height=180;

// The two lower fans are clear of the HUD, pendant and source strips.
// Read red on the amber side and green on the jade side independently.
function fans(rgba){
  let amber=0,jade=0,count=0;
  for(let y=90;y<142;y++)for(let x=75;x<122;x++){
    amber+=rgba[(y*width+x)*4];
    jade+=rgba[(y*width+width-1-x)*4+1];
    count++;
  }
  return [amber/count,jade/count];
}

test('Lantern restores both light fans, shutter geometry, rotation, playback and HUD',async t=>{
  const run=await harness(t);
  await run(new URL('../examples/lantern/main.wl',import.meta.url),async p=>{
    const key=async code=>{
      await p.key(code,true);
      await p.key(code,false);
      await p.ev('wl.step(1)');
    };
    const tick=()=>p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>{wl.step(1);r(1)})))');
    async function drag(dx){
      await p.mouse('mouseMoved',160,90);
      await p.mouse('mousePressed',160,90,{button:'left',buttons:1});
      await tick();
      assert.equal(await p.ev('wl.state("main.dragging")'),1);
      await p.mouse('mouseMoved',160+dx,90,{button:'left',buttons:1});
      await p.mouse('mouseReleased',160+dx,90,{button:'left'});
      await tick();
      assert.equal(await p.ev('wl.state("main.dragging")'),0);
      // Hovering after release must not rotate the light rig again.
      await p.mouse('mouseMoved',160,90);
      await tick();
    }
    async function read(){
      await p.ev('wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
      const state=await p.ev(`({
        play:wl.state("main.play"),time:wl.state("main.time_"),turn:wl.state("main.turn"),
        fog:wl.state("main.fogOn"),shutters:wl.state("main.shutters"),
        hud:wl.state("main.hud"),drag:wl.state("main.dragging")
      })`);
      const pixels=await p.pixels(),shot=png(await p.shot());
      assert.equal(pixels.length,width*height*4);
      assert.deepEqual([shot.width,shot.height],[width,height]);
      const faces=await p.ev('wl.world.cinema.stats.rayTriangles');
      assert.equal(faces,state.shutters?42:30);
      return {state,faces,fans:fans(pixels),frame:hash(pixels),screen:hash(shot.rgba)};
    }
    await p.settle();
    await key('KeyR');
    const initial=await read();
    assert.deepEqual(initial.state,{play:1,time:Math.fround(1/60),turn:0,fog:1,shutters:1,hud:1,drag:0});
    await key('Space');
    const paused=await read();
    assert.deepEqual(paused.state,{...initial.state,play:0});
    assert.equal(paused.frame,initial.frame);
    assert.notEqual(paused.screen,initial.screen);
    await p.ev('wl.step(125)');
    assert.deepEqual(await read(),paused);

    const states={};
    for(const [code,change] of [
      ['KeyS',{fog:0}],['KeyB',{shutters:0}],['KeyH',{hud:0}],
      ['ArrowLeft',{turn:-.07}],['ArrowRight',{turn:.07}],
      ['drag',{turn:.2}],['min',{turn:-.47}],['max',{turn:.47}],['run',{}]
    ]){
      const expected={...paused.state,...change};
      if(code==='run'){
        await key('Space');
        await p.ev('wl.step(99)');
        await key('Space');
      }else if(code==='drag'||code==='min'||code==='max'){
        // Horizontal input is normalized to two units per canvas height.
        await drag(code==='drag'?9:code==='min'?-50:50);
      }else await key(code);
      const r=await read();
      if(code==='run'){
        assert.ok(Math.abs(r.state.time-101/60)<1e-5);
        expected.time=r.state.time;
      }
      assert.ok(Math.abs(r.state.turn-expected.turn)<1e-6,code);
      assert.deepEqual(r.state,{...expected,turn:r.state.turn},code);
      if(code==='KeyH')assert.equal(r.frame,paused.frame);
      else assert.notEqual(r.frame,paused.frame,code);
      assert.notEqual(r.screen,paused.screen,code);
      states[code]=r;
      if(code==='KeyS'||code==='KeyB'||code==='KeyH'){
        await key(code);
        assert.deepEqual(await read(),paused,code);
        await key(code);
      }
      await key('KeyR');
      assert.deepEqual(await read(),initial,code);
      await key('Space');
    }
    for(let i=0;i<2;i++){
      assert.ok(paused.fans[i]>states.KeyS.fans[i]+30,'scattering lights both fans');
      assert.ok(states.KeyB.fans[i]>paused.fans[i]+4,'removing the combs brightens both fans');
    }
    assert.equal(new Set(Object.values(states).map(r=>r.screen)).size,9);
    assert.deepEqual(await p.ev('[wl.renderScale,wl.lost,wl.trap,wl.renderer.errors]'),[1,0,null,[]]);
    t.diagnostic(JSON.stringify({initial,paused,states}));
  });
});

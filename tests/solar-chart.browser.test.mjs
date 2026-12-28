import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT} from './util.mjs';
import {focus} from './focus.mjs';
import {webPage} from '../src/web.mjs';
import {press} from './resident-rays.mjs';
import {frame} from './grazing-replay.mjs';
import {openPages} from './scatter-beam.mjs';

const entry=join(ROOT,'acceptance/07/mirror-edge.wl');
const source=readFileSync(entry,'utf8');
const read=(p,n=0)=>p.ev('('+frame+')(0,320,'+n+')',60000);
test('07.03 a nine-seed disk traverses both charts and restores the active chart after GPU loss',async()=>{
  const code=source.replace('curve:', 'raySunPaths:9,curve:');
  const alt=code.replace(/  sun(\{[^\n]+\})/,'  let target=Sun$1\n  set_sun(target)');
  assert.notEqual(code,alt);
  const fast=focus(code,{entry}),general=focus(alt,{entry,general:true,lowering:{analytic:true}});
  for(const c of [fast,general]){
    assert.ok(c.proof.ok);
    assert.equal(c.meta.cinema.raySunPaths,9);
    assert.equal(c.report.rayPlan.features.solarDiskMaxSamples,32);
  }
  assert.ok(fast.report.rayPlan.features.pairedProbes&&!general.report.rayPlan.features.pairedProbes);
  const pages={general:webPage(general,undefined,{fixedSolarFrame:false}),fast:webPage(fast)};
  const keys=[['KeyG','KeyT','Digit6'],['Digit9'],['Digit1'],['Digit2'],['KeyI'],['Digit7'],
    ['KeyP'],['KeyS','KeyI']];
  const baseline=[];
  await openPages(320,pages,async open=>{
    for(const id of ['general','fast'])await open(id,async p=>{
      for(const [i,controls] of keys.entries()){
        await press(p,...controls);
        const shot=await read(p);
        assert.equal(shot.faces,18);
        if(id==='general')baseline.push(shot);
        else assert.deepEqual(shot,baseline[i],controls.join());
      }
      if(id==='fast'){
        const checkpoint=await p.ev(`(async()=>{
          const s=globalThis.savedChart=await wl.world.snapshot();
          return {time:s.clock.clock,dt:wl.prog.meta.tick,ticks:s.ticks};
        })()`);
        assert.equal(checkpoint.ticks,keys.length);
        assert.ok(Math.abs(checkpoint.time-keys.length*checkpoint.dt)<1e-12);
        await p.ev('wl.renderer.device.destroy()');
        assert.ok(await p.until('wl.recovered===1',30000));
        await p.settle();
        // Automatic rebuild keeps the host's simulation clock and Wasm
        // state. The new world's telemetry counts ticks from its mount.
        const recovered=await read(p,1);
        assert.deepEqual(recovered,{...baseline.at(-1),ticks:0});
        const time=()=>p.ev('wl.world.snapshot().then(s=>s.clock.clock)');
        assert.equal(await time(),checkpoint.time);
        let ticks=0;
        for(const [key,i] of [['Digit7',5],['KeyP',6],['KeyS',5],['Digit9',1]]){
          await press(p,key);
          const shot=await read(p,1);
          assert.equal(shot.ticks,++ticks);
          assert.ok(Math.abs(await time()-checkpoint.time-ticks*checkpoint.dt)<1e-12);
          for(const k of ['hdr','rgba'])assert.equal(shot[k],baseline[i][k]);
        }
        // Explicit restore also restores the saved tick count.
        await p.ev('wl.world.restore(savedChart)');
        assert.equal(await time(),checkpoint.time);
        assert.deepEqual(await read(p,1),baseline.at(-1));
      }
    });
  });
  assert.ok(new Set(baseline.map(s=>s.hdr)).size>=6);
});

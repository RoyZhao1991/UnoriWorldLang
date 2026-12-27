import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

const kernels=`
  storage sum:[i32;32768]
  storage pixels:[i32;32768]
  compute seed(i) start -> sum {return i}
  compute advance(i) tick -> sum {return sum[i]+1}
  compute color(i) frame -> pixels {return sum[i]*2}
`;
const observation=`
  observe perf
  output elapsed:vec2=vec2(-1.0)
  output steps:i32=0
  on tick(_dt){
    elapsed=vec2(perf.tick_gpu_ms,perf.frame_gpu_ms)
    steps+=1
  }
`;

test('10.01 observe times completed tick and frame dispatches without changing kernel data or blocking steps',async t=>{
  const check=await harness(t);
  for(const enabled of [false,true]){
    await check(kernels+(enabled?observation:''),async p=>{
      const info=await p.ev(`(()=>{
        const supported=wl.renderer.device.features.has('timestamp-query');
        const a=wl.step(4);
        wl.frame(0);
        return {supported,synchronous:a===undefined};
      })()`);
      assert.equal(info.synchronous,true);
      const measured=enabled&&info.supported;
      if(measured)assert.ok(await p.until('wl.world.compute.stats.tickGpuMs>=0 && wl.world.compute.stats.frameGpuMs>=0'));
      const s=await p.ev('wl.world.metrics()');
      const values=[s.compute.tickGpuMs,s.compute.frameGpuMs];
      t.diagnostic(JSON.stringify({enabled,...info,values,bytes:s.bytes}));
      if(measured)assert.ok(values.every(x=>Number.isFinite(x)&&x>=0));
      else assert.deepEqual(values,[-1,-1]);
      assert.equal(s.compute.timingBytes,measured?80:0);
      assert.equal(s.bytes.timing,s.compute.timingBytes);
      assert.equal(s.compute.bytes,32768*4*2*2);
      assert.equal(s.compute.downloaded,0);
      assert.deepEqual(await p.ev('wl.world.compute.read("pixels",32766,2).then(a=>Array.from(a))'),[65540,65542]);
      const after=await p.ev(`(async()=>{
        const g=wl.world.compute;
        const state=await g.snapshot();g.restore(state);
        return [g.stats.tickGpuMs,g.stats.frameGpuMs,wl.trap,wl.renderer.errors];
      })()`);
      assert.deepEqual(after,[-1,-1,null,[]]);
    });
  }
});

test('10.01 release WL sees two independent durations and a missing frame phase stays unavailable',async t=>{
  const check=await harness(t);
  for(const [scene,key,hasFrame] of [[kernels+observation,'elapsed',true],['10.01','computeTimes',false]]){
    await check(scene,async p=>{
      const timed=await p.ev('wl.world.compute.stats.timingBytes');
      assert.ok(timed===0||timed===(hasFrame?80:48));
      const progress=hasFrame?'wl.io.read().steps>=4':'wl.io.read().times[0]>0';
      const ready=timed?`wl.io.read().${key}[0]>=0${hasFrame?' && wl.io.read().elapsed[1]>=0':''}`:'true';
      assert.ok(await p.until(progress+' && '+ready));
      const values=await p.ev('wl.io.read().'+key);
      t.diagnostic(JSON.stringify({key,timed,values}));
      for(const [i,v] of values.entries()){
        if(timed&&(i===0||hasFrame))assert.ok(Number.isFinite(v)&&v>=0);
        else assert.equal(v,-1);
      }
      assert.equal(await p.ev('wl.world.compute.stats.downloaded'),0);
    },true);
  }
});

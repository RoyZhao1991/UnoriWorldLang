import test from 'node:test';
import assert from 'node:assert/strict';
import {instantiate} from '../wl.mjs';
import {rng} from './util.mjs';
import {sources,worldProgram} from './optimization-24h/phase/pages.mjs';
import {steps,initial,advance,limits,pressure,linear} from './optimization-24h/phase/reference.mjs';

test('phase probe controls stay synchronized at clamps, phase wraps, resets and paused ticks',()=>{
  const {world}=sources();
  const programs=[true,false].map(opt=>{
    const runtime=instantiate(worldProgram(world,{opt}));
    runtime.init();
    return runtime;
  });
  const keys=['','KeyO','KeyP','ArrowUp','ArrowRight','ArrowLeft','ArrowDown','Digit0','Space'];
  const rand=rng(37561);
  const random=Array.from({length:600},()=>[keys[Math.floor(keys.length*rand())],1+Math.floor(5*rand())]);
  let s=initial();
  for(const [key,n] of [...steps,...limits,...random]){
    s=advance(s,key,n);
    for(const p of programs){
      if(key){p.key(key,1);p.key(key,0);}
      for(let j=0;j<n;j++)p.tick();
      const state=Object.fromEntries(Object.keys(s).map(k=>[k,p.state('main.'+k)]));
      state.live=!!state.live;
      assert.deepEqual(state,s);
    }
  }
});

test('ideal phase probes preserve mirror symmetry, central nodes and power over a period',()=>{
  for(const gap of [120,170,240])for(const wave of [36,54,96])for(const shift of [0,1,2,3]){
    const s={...initial(),gap,wave,shift};
    const f=pressure(s,0,110);
    assert.ok(Math.abs(f.power-[1,.5,0,.5][shift])<1e-12);
    for(const [x,y] of [[0,0],[0,-142],[187,49],[-11,-81],[gap/2,0]]){
      let moment=0;
      for(let t=0;t<120;t++){
        s.clockStep=t;
        const {value,power}=pressure(s,x,y);
        const mirror=pressure({...s,shift:-shift,clockStep:t+30*shift},-x,y);
        assert.ok(Math.abs(value-mirror.value)<1e-12);
        assert.ok(Math.abs(power-mirror.power)<1e-12);
        assert.ok(Math.abs(value)<=1&&power>=0&&power<=1);
        if(x===0&&shift===2)assert.ok(Math.abs(value)<1e-15);
        moment+=value**2;
      }
      assert.ok(Math.abs(moment/60-pressure(s,x,y).power)<1e-12);
      assert.ok(linear(s,x,y).every(v=>Number.isFinite(v)&&v>0));
    }
  }
});

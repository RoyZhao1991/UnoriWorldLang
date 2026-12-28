import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT} from './util.mjs';

function create(){
  const c=compile(join(ROOT,'examples/letter-laws/main.wl'),{portable:true,release:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  assert.equal(c.meta.imprints[0].count,4608);
  assert.doesNotMatch(JSON.stringify(c.meta.presentation),/extension/);
  const p=instantiate(c);
  p.init();
  const {api}=ports(p);
  return (scene,i,values={})=>{
    api.write({scene,elapsed:i/60,paused:false,...values});p.tick();
    return api.read();
  };
}
function close(value,exact){
  assert.ok(Math.abs(value-exact)<3e-5,value+' vs '+exact);
}
const gravity=9.81;
const distance=(a,n)=>a*n*(n+1)/(2*60**2);

test('letter guidance is local, ordinary fall is unchanged and the reassembled glyph drops with the bead',()=>{
  const run=create();
  for(let i=1;i<=35;i++){
    const s=run(0,i);
    assert.equal(s.authority,3);assert.equal(s.guidance,3);
    assert.equal(s.vertical,0);assert.equal(s.spread,0);
    close(s.beadHeight,distance(-gravity,i));
  }
  let initial;
  for(let i=1;i<=190;i++){
    const s=run(1,i,{lift:2.4});
    assert.equal(s.authority,2);close(s.vertical,2.4);close(s.normal,-gravity);
    if(i===1)initial=s.speed-2.4/60;
    if(i<=70){
      assert.equal(s.guidance,0);
      close(s.speed,initial+2.4*i/60);
      close(s.height,initial*i/60+distance(2.4,i));
      assert.ok(s.height>0&&s.spread>s.height);
    }
    if(i<=35)close(s.beadHeight,distance(-gravity,i));
    if(i>=170)assert.deepEqual([s.height,s.speed,s.spread,s.guidance],[0,0,0,2]);
  }
  for(let i=1;i<=62;i++){
    const s=run(2,i);
    assert.equal(s.authority,0);assert.equal(s.guidance,0);
    assert.equal(s.height,s.beadHeight);
    close(s.height,Math.max(-3.4,distance(-gravity,i)));
    close(s.vertical,-gravity);
  }
});

test('changing the lift repeats only the glyph experiment and early release preserves momentum',()=>{
  const run=create();
  let prior;
  for(let i=1;i<=204;i++)prior=run(1,i);
  assert.equal(prior.spread,0);
  const v={lift:.8};
  const moving=run(1,205,v);
  assert.ok(moving.height>0&&moving.speed>0);
  assert.equal(moving.beadHeight,prior.beadHeight);
  assert.deepEqual(run(1,205,{...v,paused:true,aspect:.4}),moving);
  const released=run(2,1,v);
  const expected=moving.speed-gravity/60;
  close(released.speed,expected);
  close(released.height,moving.height+expected/60);
  assert.ok(released.speed>0&&released.vertical<0);
  const reset=run(0,1,v);
  assert.deepEqual([reset.authority,reset.guidance,reset.spread],[3,3,0]);
});

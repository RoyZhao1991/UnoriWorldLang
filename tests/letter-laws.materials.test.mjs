import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';

function player(initial){
  const file=join(ROOT,'examples/letter-laws/main.wl');
  const readFile=initial?overlay({[file]:readFileSync(join(ROOT,'tests/letter-laws.initial.wl.txt'),'utf8')}):undefined;
  const c=compile(file,{portable:true,readFile,verify:validate});
  assert.ok(c.proof.ok);
  assert.deepEqual(c.report.dynamicCapacity,{upper:4637,capacity:4637});
  if(!initial){
    assert.equal(c.meta.materials.find(m=>m.name==='Crystal').medium,'layer');
    assert.ok(['Brass','Ripple','Lamp'].every(n=>c.meta.materials.some(m=>m.name===n)));
  }
  const p=instantiate(c);
  p.init();
  const {api}=ports(p);
  function block(key,n){
    const {addr,words}=p.meta.state['main.'+key];
    assert.equal(words,n);
    return Buffer.from(p.i32.buffer,addr,words*4);
  }
  return {cloud:block('cloud',6*4608),bead:block('bead',6),
    advance(values){api.write(values);p.tick();return api.read();}};
}

test('every particle position and velocity and the gold reference match the original program while switching materials',t=>{
  const base=player(true),current=player(false);
  let ticks=0;
  for(const [scene,n] of [[0,47],[1,200],[2,66],[0,12],[1,17],[2,38]]){
    for(let i=1;i<=n;i++){
      const v={scene,elapsed:i/60,lift:1.6,paused:i===11};
      const a=base.advance(v),b=current.advance({...v,finish:ticks++%4});
      assert.deepEqual(b,a);
      assert.ok(base.cloud.equals(current.cloud),'particle state differs at '+ticks);
      assert.ok(base.bead.equals(current.bead),'reference bead differs at '+ticks);
    }
  }
  assert.equal(ticks,380);
  t.diagnostic(JSON.stringify({ticks,wordsPerTick:6*4609,compared:6*4609*ticks}));
});

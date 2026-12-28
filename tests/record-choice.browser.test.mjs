import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {harness} from './compute-harness.mjs';

const source=`
use r from "std/rules"
fn active(x:r.Choice)->bool{return x.mode==r.SET}
fn decide(n:i32)->vec4{
  let even=n%2==0
  let by3=n%3==0
  let by5=n%5==0
  let custom=if even {if by3 {r.replace(f32(n))} else {r.add(4.0)}} else {r.inherit()}
  let last=if by5 {r.disable()} else {r.inherit()}
  let out=r.resolve(7.0,r.replace(-1.0),custom,last)
  let keep=even && active(if by3 {last} else {custom})
  let ignore=by5 || active(if even {custom} else {last})
  return vec4(out.value,f32(out.source),if keep {1.0} else {0.0},if ignore {1.0} else {0.0})
}
storage checks:[vec4;131]
compute policy(i,t,_dt) tick -> checks{return decide(i+t)}
`;

test('record choices on the GPU stay inside nested branches and lazy boolean guards',async t=>{
  const c=build(source,{portable:true});
  assert.deepEqual(c.diags.json(),[]);
  const code=c.meta.compute.jobs[0].code;
  assert.match(code,/var wl_choice_\d+: bool;/);
  assert.match(code,/if \(v_even\) \{\n    var wl_choice_\d+:/);
  assert.match(code,/if \(v_by5\) \{\n    wl_choice_\d+ = true;\n  \} else \{\n    var wl_choice_\d+:/);
  const run=await harness(t);
  await run(source,async(p,read)=>{
    assert.equal(await p.ev('wl.renderer.info.fallback'),false);
    for(let t=0;t<3;t++){
      await p.ev('wl.world.compute.tick(1/60);0');
      const actual=await read('checks');
      for(let i=0;i<131;i++){
        const n=i+t,even=n%2===0,b3=n%3===0,b5=n%5===0;
        assert.deepEqual(actual.slice(4*i,4*i+4),[b5?0:even?(b3?n:3):-1,b5?3:even?2:1,
          +(even&&b3&&b5),+(b5||even&&b3)]);
      }
    }
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {webPage} from '../src/web.mjs';
import {focus,source} from './focus.mjs';
import {buildOpticalProgram} from './optical-programs.mjs';
import {frame} from './grazing-replay.mjs';
import {openPages} from './scatter-beam.mjs';
import {press} from './resident-rays.mjs';

async function compare(pages,keys){
  const reference=[];
  await openPages(320,pages,async open=>{
    for(const id in pages)await open(id,async p=>{
      for(const [i,key] of keys.entries()){
        if(typeof key==='number')await p.ev('wl.step('+key+')');
        else if(key)await press(p,key);
        const row=await p.ev('('+frame+')(0,320)',60000);
        assert.ok(!row.adapter.fallback);
        if(id==='inline')reference.push(row);
        else assert.deepEqual(row,reference[i],id+' at step '+i);
      }
    });
  });
  assert.ok(new Set(reference.map(x=>x.hdr)).size>=3);
}

test('07.03 inline, modular and general rays agree on a paused and reversed three-material wave',async()=>{
  const pages={};
  for(const id of ['inline','current','general'])pages[id]=buildOpticalProgram('triptych',id).page;
  await compare(pages,[null,7,'KeyR','Space','KeyR','Space','KeyR']);
});

test('07.03 runtime i32 overflow, short circuiting and shadowing survive primal and column expansion',async()=>{
  const code=source.replace('material Lens',`fn negative(i:i32)->bool{
  let x=i+1
  return x<0
}
fn keep(n:vec3,i:i32)->vec3{
  let x=i+1
  let ok=x<0 && (x<1 || negative(i))
  return if ok {n} else {-n}
}
material Lens`).replace('normal:n,boundary:true','normal:keep(n,2147483647),boundary:true')
    .replace('caustics:f.tint.z','caustics:if negative(2147483647) {f.tint.z} else {0.0}');
  const c=focus(code);
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.report.rayPlan.features.solarHelperCalls,3);
  assert.match(c.meta.rayShader,/let wl_arg_\d+: i32 = 2147483647i;/);
  assert.match(c.meta.rayShader,/\|\| f_\d+_negative\(wl_arg_/);
  assert.doesNotMatch(c.meta.rayShader,/2147483647i \+ 1i/);
  await compare({inline:webPage(focus()),current:webPage(c)},[null,'Space','Digit5','Digit2','KeyI']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';

const path=new URL('../trials/faces/attempt1.wl',import.meta.url).pathname;
test('AI trial D first submission measures the indexed solid, flat and inverted box',()=>{
  const c=compile(path,{verify:validate});
  assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const port=n=>c.meta.ports.find(r=>r.name===n).key;
  const word=n=>c.meta.state[port(n)].addr/4;
  // Independent index order of the primitive in std/form.
  const faces=[[4,5,7,6],[1,0,2,3],[0,4,6,2],[5,1,3,7],[6,7,3,2],[0,1,5,4]]
    .flatMap(([a,b,c,d])=>[[a,b,c],[a,c,d]]);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<.0001,JSON.stringify({a,b}));
  for(const size of [[1,1,1],[-2,.5,3],[3,-2,-1],[0,1,2],[1,0,0],[0,0,0]]){
    const [x,y,z]=size.map(Math.abs);
    for(const id of [...faces.keys(),-13,-1,12,25,-2147483648,2147483647]){
      p.f32.set(size,word('size'));p.i32[word('face')]=id;
      p.tick();p.view(0,640,360);
      close(p.state(port('area')),8*(x*y+x*z+y*z));
      close(p.state(port('volume')),8*x*y*z);
      const tri=faces[(id%12+12)%12];
      p.state(port('center')).forEach((v,k)=>close(v,tri.reduce((s,j)=>s+size[k]*((j>>k&1)?1:-1),0)/3));
      assert.equal(p.i32[c.meta.layout.n_dyn.addr/4],1);
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';

test('Continuum keeps one ID per source, covers the globe, and only requests data on click',()=>{
  const c=compile(join(ROOT,'examples/continuum/main.wl'),{verify:validate,release:true,portable:true});
  assert.ok(c.proof.ok);assert.deepEqual(c.diags.list,[]);
  assert.equal(c.meta.cloud.count,98304);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  const table=name=>{
    const a=c.meta.compute.buffers.find(v=>v.name===name);
    assert.ok(a.immutable);
    return p.f32.subarray(a.addr>>2,(a.addr>>2)+4*a.count);
  };
  const records=table('links'),a=table('a'),b=table('b'),seen=new Set();
  for(let k=0;k<65536;k++){
    const j=k*4,to=records[j+1];
    assert.equal(records[j],k);
    assert.ok(Number.isInteger(to)&&to>=0&&to<65536);
    seen.add(to);
    assert.equal(records[j+2],1);
    assert.equal(records[j+3],1);
    assert.ok(Math.abs(Math.hypot(b[j],b[j+1],b[j+2])-1.45)<.002);
    // Include the knot's vertical offset and maximum fluted radius.
    const radius=Math.hypot(a[j],a[j+1]+.12,a[j+2]);
    assert.ok(radius>1.28-.49-.264-.002&&radius<2.14);
  }
  assert.equal(seen.size,65536);
  const [read]=c.meta.compute.readbacks;
  assert.equal(read.words,4);
  assert.equal(read.rate,'tick');
  const view=()=>{p.view(0,1280,720);assert.equal(p.drain().hud.length,0);};
  view();
  let angle=[];
  for(let step=1;step<=1080;step++){
    if(step===11)p.pointer(1,0,.68,0,0,0);
    p.tick();
    assert.equal(p.i32[read.flag>>2],+(step===11));
    if(step%90===0){
      view();
      angle.push(p.f32[(c.meta.layout.frame.addr>>2)+16]);
      const expected=Math.min(1,Math.max(0,(.37-.5*Math.cos(step*Math.PI/540))/.74));
      assert.ok(Math.abs(api.read().phase-expected)<.0001);
    }
  }
  assert.ok(Math.max(...angle)-Math.min(...angle)>3);
  assert.equal(api.read().phase,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {run} from './util.mjs';
import {source,defaults,scene,screen} from './picklayers-wl-reference.mjs';

test('09.04 only path data is read back and optical changes invalidate the preview',()=>{
  const c=compile(fileURLToPath(source),{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  assert.equal(c.meta.output,'direct');
  const g=c.meta.compute;
  assert.deepEqual(g.buffers.filter(b=>b.immutable).map(b=>b.count),[36,6]);
  assert.deepEqual(g.jobs.map(j=>[j.rate,j.name]),[['tick','pick'],['tick','picture']]);
  assert.deepEqual(g.readbacks.map(r=>r.words),[48,4,4,4]);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  function update(changes){
    api.write(changes);p.tick();
    return p.state('mesh-layer.params')[11];
  }
  assert.equal(update({}),1);
  assert.equal(update({cursor:[.23,.14],layers:16,cutoff:.5}),0);
  assert.equal(update({core:1.33}),1);
  assert.equal(update({}),0);
  assert.equal(update({through:true}),1);
  assert.equal(update({shutter:-.34}),1);
  assert.equal(update({offset:.5,depth:1}),1);
  assert.equal(update({segments:6}),1);
  assert.equal(update({segments:6}),0);
  p.view(0,320,180);
  const addr=c.meta.layout.stats.addr>>2;
  assert.deepEqual(Array.from(p.i32.subarray(addr,addr+2)),[1,2]);
});

// Run the exact same WL trace in Wasm with the corresponding CPU constants.
// Compare each event to a separate world-space oriented rectangle solution.
function serial(){
  const src=readFileSync(source,'utf8');
  const body=src.slice(0,src.indexOf('compute pick('))
    .replace(/^storage .*$/gm,'')
    .replaceAll('controls[','params[')
    .replaceAll('shells[','solid[')
    .replaceAll('panes[','sheet[')
    .replace('on tick(_dt){','fn prepare(){');
  const p=run(body+`
    on tick(_dt){
      prepare()
      for i in 0..12{
        let path=trace(params[0].xy,i)
        events[i]=path.event
        ids=path.selected
        color=path.rgba
        counts=path.stats
      }
    }
  `,0);
  const {api}=ports(p);
  return changes=>{
    api.write({...defaults,...changes});p.tick();
    return {...api.read(),events:p.state('main.events')};
  };
}

test('09.04 WL paths on CPU cover entry, exit, total reflection, blocker, through, invalid stack and finite budgets',()=>{
  const cast=serial();
  for(const cfg of [
    {},{layers:16},{layers:16,through:true},{through:true},{cutoff:.2},
    {shutter:3},{cursor:screen(172,86)},{cursor:screen(172,86),glass:1,core:1},
    {cursor:screen(120,53)},{cursor:screen(177,68)},{segments:3},{depth:1},
    {offset:1.2,cursor:screen(201,71)},{cursor:screen(12,18)},{cursor:[4,8]},
  ]){
    const r=cast(cfg),e=scene(cfg)();
    assert.deepEqual(r.ids,e.ids);
    assert.deepEqual(r.counts,e.counts);
    assert.equal(r.color[3],e.color[3]);
    for(let k=0;k<3;k++)assert.ok(Math.abs(r.color[k]-e.color[k])<.00001);
    for(let k=0;k<12;k++){
      const h=r.events.slice(4*k,4*k+4),a=e.path[k]??[-1,0,0,0];
      assert.deepEqual([h[0],h[2],h[3]],[a[0],a[2],a[3]]);
      assert.ok(Math.abs(h[1]-a[1])<.0002);
    }
  }
  assert.equal(cast({segments:3}).color[3],1);
  assert.equal(cast({offset:1.2,cursor:screen(201,71)}).color[3],2);
  assert.equal(cast({depth:1}).color[3],3);
  assert.deepEqual(cast({cursor:screen(177,68)}).counts,[12,2,9,1]);
});

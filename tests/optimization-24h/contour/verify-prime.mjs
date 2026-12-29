import {read} from '../glyph/pack.mjs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const dir=process.argv[2],gated=new URL('../../../evidence/optimization-24h/contour/gated/',import.meta.url);
const guard=process.argv.includes('--guard');
for(const key of ['scene','varied']){
  const a=read(new URL(key+'.json.gz',gated)),b=read(join(dir,key+'.json.gz'));
  assert.deepEqual(b.differences??[],[]);
  assert.equal(b.runs.length,6);
  for(const run of b.runs){
    const prev=a.runs.find(v=>v.width===run.width&&v.mode==='next');
    if(key==='scene'){
      const ref=a.runs.find(v=>v.width===run.width&&v.mode==='base');
      assert.equal(b.wasm,a.wasm);assert.equal(b.source,a.source);assert.deepEqual(b.fonts,a.fonts);
      if(run.mode==='base')assert.equal(run.html,prev.html);
      assert.deepEqual(run.types,ref.types);
      assert.deepEqual(run.rows.map(v=>v.row),ref.rows.map(v=>v.row));
    }else{
      assert.ok(b.images);
      for(const k of ['wasm','source','fonts','actions','words'])assert.deepEqual(b.meta[k],a.meta[k]);
      assert.equal(b.meta.files.base,a.meta.files.next);
      assert.deepEqual(run.rows,prev.rows);
    }
  }
}
const traces=read(join(dir,'stages.json.gz'));
const quality=read(join(dir,'scene.json.gz'));
assert.equal(traces.runs.length,8*traces.rounds);
const probes=[];
for(const {mode,events,width,states,idle,started}of traces.runs){
  assert.equal(quality.runs.find(t=>t.width===width&&t.mode===mode).html,traces.pages[mode].sha);
  assert.deepEqual(states.map(t=>t.drawn),[false,true,true,true]);
  const find=k=>events.findIndex(e=>e[0]===k);
  const start=find('begin'),worker=find('worker'),dispatch=find('send'),end=find('rendered');
  assert.ok(start>=0&&end>start&&worker>=0&&dispatch>=worker);
  if(!guard&&mode==='next')assert.ok(dispatch<start,'the prediction did not run before visible sampling');
  else assert.ok(dispatch>end,'idle scheduling control changed');
  const elapsed=k=>find(k)<0?null:+(events[find(k)][1]-events[worker][1]).toFixed(1);
  probes.push({mode,width,idle,ready:elapsed('ready'),message:elapsed('arrive'),
    firstChange:elapsed('second'),used:started[1][0]});
}
if(process.argv.includes('--show'))console.table(probes);
console.log('Both sizes match the captured engine including the disabled-worker fallback.',
  guard?'Negative control retained idle dispatch.':'Dispatch order verified.');

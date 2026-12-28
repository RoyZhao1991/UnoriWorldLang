import assert from 'node:assert/strict';
import {ids,versions} from './build.mjs';
import {digest} from '../scatter-beam.mjs';

export function audit(data,b){
  const {w,h,phases}=b.header;
  const {world}=data.results;
  const groups=b.spec.programs.filter(j=>j.rate==='frame').map(j=>[j.groups,1,1]);
  for(const id of ids){
    const {setup,frames}=data.results[id];
    assert.deepEqual(setup.device,world.setup.device);
    assert.equal(setup.device.isFallbackAdapter,false);
    assert.equal(setup.device.width,w);assert.equal(setup.device.height,h);
    assert.equal(setup.version,versions[id]);
    assert.equal(setup.pool.workers,world.setup.pool.workers);
    assert.ok(setup.pool.workers>0&&setup.pool.unavailable===0);
    assert.ok(setup.bytes.complete&&setup.bytes.liveBytes>0);
    assert.equal(frames.length,phases.length);
    for(const [i,{trace,output}] of frames.entries()){
      assert.deepEqual(trace.dispatches,groups);
      assert.deepEqual(trace.draws,[[3,1],[3,1]]);
      assert.equal(output.input,phases[i]);assert.equal(output.state,phases[i]);
      assert.equal(output.msaa,4);
      assert.equal(output.image.hdrFormat,'rg11b10ufloat');
      assert.equal(output.image.coverage,w*h);
      assert.deepEqual(output.issues,[]);
      assert.deepEqual(output,world.frames[i].output,id+' frame '+i);
      const atlas=t=>t.writes.filter(a=>a.bytes>1000000);
      assert.equal(atlas(trace).length,1);
      assert.deepEqual(atlas(trace),atlas(world.frames[i].trace));
    }
  }
  return {w,h,frames:phases.length,quality:digest(JSON.stringify(world.frames.map(f=>f.output)))};
}

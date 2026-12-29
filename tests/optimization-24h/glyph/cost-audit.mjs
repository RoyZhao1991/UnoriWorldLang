import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read} from './pack.mjs';
const dir=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/history/',import.meta.url)));
const digits=process.argv.includes('--digits');
const data=read(join(dir,'cost.json.gz'));
const quality=read(join(dir,'quality.json.gz'));
for(const name of ['source','wasm','fonts'])assert.deepEqual(data.meta[name],quality.meta[name]);
if(!process.argv.includes('--recorded')){
  assert.ok(process.env.WL_GLYPH_DIR);
  const {build}=await import('./tools.mjs'),{costTrace}=await import('./cost-trace.mjs');
  const {measureDigits}=await import('./digit-trace.mjs');
  assert.deepEqual((await build(digits?measureDigits:costTrace)).meta.files,data.meta.files);
}
const sum=a=>Number(a.reduce((x,y)=>x+y,0).toFixed(2));
assert.equal(data.runs.length,4);
console.table(data.runs.map(r=>{
  assert.equal(r.info.agent,quality.runs[0].info.agent);
  assert.deepEqual(r.info.adapter,quality.runs[0].info.adapter);
  assert.deepEqual(r.issues,[]);assert.deepEqual(r.errors,[]);assert.equal(r.lost,0);
  assert.deepEqual(r.changes,data.runs[0].changes);
  assert.equal(r.changes.length,30);
  assert.ok(r.worker.length>0&&r.samples.length>=10);
  assert.ok(r.worker.every(([before,after])=>before>=0&&after>=0));
  const [elapsed,cpu]=r.samples.at(-1);
  assert.ok(elapsed>0&&cpu>0);
  let extra={};
  if(digits){
    assert.ok(r.backing.length>20&&r.backing.every(x=>Number.isFinite(x)&&x>0));
    assert.equal(r.storage.length,r.worker.length);
    assert.ok(r.storage.every(([spare,total])=>total>spare&&(spare===0||spare===16*768**2)));
    assert.ok(r.worker.every(row=>row[4]>16*768**2));
    const calls=r.map??[];
    if(r.id==='next'){
      assert.equal(calls.length,29);
      assert.deepEqual(calls.map(c=>c[1]),r.changes.slice(1).map(row=>row[1]));
      assert.ok(calls.every(row=>!row[4]||row[2]));
    }
    const mb=x=>+(x/1048576).toFixed(2);
    extra={
      reused:r.storage.filter(row=>row[0]).length,
      sentMiB:mb(sum(r.storage.map(row=>row[1]))),gotMiB:mb(sum(r.worker.map(row=>row[4]))),
      certified:r.worker.filter(row=>row[3]).length,
      forward:calls.filter(row=>row[4]&&!row[3]).length,reverse:calls.filter(row=>row[4]&&row[3]).length,
      peakBackingMiB:mb(Math.max(...r.backing,r.heap.backingStorageSize)),endBackingMiB:mb(r.heap.backingStorageSize)
    };
  }
  return {width:r.width,id:r.id,worker:r.worker.length,...extra,idleMs:sum(r.idle),
    fieldMs:sum(r.worker.map(x=>x[0])),matchMs:sum(r.worker.map(x=>x[1])),
    elapsedMs:Math.round(elapsed),chromeCpuS:Number(cpu.toFixed(2)),
    mainTaskS:Number((r.end.TaskDuration-r.start.TaskDuration).toFixed(3)),
    sampledRssMiB:Math.round(Math.max(...r.samples.map(r=>r[2]))/2**20)};
}));

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {editions} from './editions.mjs';

const field=process.env.WL_FIELD==='1';
const dir=process.argv[2]??join(ROOT,'evidence/projection',field?'field':'');
const load=name=>JSON.parse(readFileSync(join(dir,name+'.json')));
const {info}=await editions();
const sum=a=>a.reduce((v,x)=>v+x,0);
const median=a=>{const b=a.toSorted((a,b)=>a-b);return (b[(b.length-1)>>1]+b[b.length>>1])/2;};
const fmt=n=>+n.toFixed(3);
const quality=load('quality');
assert.deepEqual(quality.info,info);
const modes=['trace','projected'];
const frames=quality.rows.filter(r=>r.k==='trace');
assert.equal(frames.length,52);
for(const row of quality.rows){
  const other=frames.find(r=>r.w===row.w&&r.t===row.t);
  for(const name of ['ticks','state','adapter','faces','wasm'])assert.deepEqual(row[name],other[name]);
  assert.equal(row.t,row.ticks);
  assert.ok(!row.adapter.fallback&&row.faces===40);
  assert.match(row.hdr,/^[0-9a-f]{64}$/);
  assert.match(row.rgba,/^[0-9a-f]{64}$/);
  assert.ok(Number.isFinite(row.peak)&&row.peak>0);
}
const expected=JSON.parse(readFileSync(join(ROOT,'evidence/continuation/forward.json'))).rows
  .concat(JSON.parse(readFileSync(join(ROOT,'evidence/projection/certificate.json'))).points.map(r=>({...r,kind:'hidden'})));
for(const k of modes){
  const a=quality.rows.filter(r=>r.k===k);
  assert.equal(new Set(a.map(r=>[r.w,r.t].join('/'))).size,52);
  const table={},errors={};
  let count=0;
  for(const row of a){
    for(const [name,n] of Object.entries(row.errors??{}))errors[name]=(errors[name]??0)+n;
    const rest=expected.filter(p=>p.w===row.w&&p.t===row.t);
    assert.equal(row.points.length,rest.length);
    for(const [i,p] of row.points.entries()){
      const {kind,x,y,rgb}=rest[i];
      assert.deepEqual([p.kind,p.x,p.y,p.expected],[kind,x,y,rgb]);
      const err=Math.abs(sum(p.rgb)/sum(rgb)-1);
      assert.ok(Number.isFinite(err));
      const entry=table[p.kind]??={n:0,within1Percent:0,max:0};
      entry.n++;entry.within1Percent+=+(err<=.01);
      entry.max=Math.max(entry.max,err);
      count++;
    }
  }
  assert.equal(count,164);
  assert.equal(errors.n,1403517);
  const witness=a.find(r=>r.w===1920&&r.t===0).points.find(p=>p.x===842&&p.y===177);
  console.log(k,JSON.stringify({errors,table,witness}));
}
for(const w of [1920,3840,320]){
  const timed=load('cost-'+w);
  assert.deepEqual(timed.info,info);
  assert.deepEqual(timed.rows.map(r=>r.k),['trace','projected','projected','trace']);
  const metrics=[];
  for(const k of modes){
    const pair=timed.rows.filter(r=>r.k===k);
    for(const {run,before,after} of pair){
      assert.equal(before.ticks,0);
      assert.equal(after.ticks,run.frames+1);
      assert.equal(run.frames,run.latency.length+2*run.batch);
      assert.equal(run.projections,k==='trace'?0:run.frames);
      assert.equal(after.state,timed.rows[0].after.state);
      for(const key of ['hdr','rgba','state','bytes']){
        assert.equal(before[key],pair[0].before[key]);
        assert.equal(after[key],pair[0].after[key]);
      }
      assert.equal(before.hdr,quality.rows.find(r=>r.k===k&&r.w===w&&r.t===0).hdr);
      if(k==='projected')assert.equal(after.bytes-timed.rows[0].after.bytes,w*w*9/16*17+(field?run.extra:0));
    }
    const latency=pair.flatMap(r=>r.run.latency).sort((a,b)=>a-b);
    const p=t=>fmt(latency[Math.ceil(latency.length*t)-1]);
    const blocks=pair.flatMap(r=>r.run.blocks);
    const n=sum(pair.map(r=>2*r.run.batch));
    assert.equal(n,latency.length);
    const fps=1000*n/sum(blocks);
    metrics.push({k,n,fps:fmt(fps),median:fmt(median(latency)),p95:p(.95),p99:p(.99),
      ready:pair.map(r=>fmt(r.readyMs)),bytes:pair[0].after.bytes+(!field?pair[0].run.extra:0)});
  }
  console.log(w,JSON.stringify(metrics));
}
if(field)for(const w of [1920,3840]){
  const record=load('steady-'+w);
  assert.deepEqual(record.info,info);
  assert.equal(record.rows.length,1);
  const [{run,before,after,k}]=record.rows;
  assert.equal(k,'projected');
  assert.equal(before.hdr,quality.rows.find(r=>r.w===w&&r.k===k&&r.t===0).hdr);
  assert.equal(run.projections,256);
  assert.equal(run.frames,256);
  assert.equal(after.ticks,257);
  assert.equal(run.batch,64);
  assert.equal(run.latency.length,128);
  const a=run.latency.toSorted((a,b)=>a-b);
  console.log(w,'field only',JSON.stringify({n:a.length,median:fmt(median(a)),p95:fmt(a[121]),p99:fmt(a[126]),
    fps:fmt(128000/sum(run.blocks))}));
}
// Separate quality gate, never mix the cross-engine run into the optical timings.
for(const w of [1920,3840]){
  const file=join(ROOT,'evidence/projection/kinetic/difference-'+w+'.json');
  const {frames,version,prime}=JSON.parse(readFileSync(file));
  assert.equal(version,'8.30.0');
  assert.equal(frames.length,16);
  assert.deepEqual(prime,[]);
  for(const [i,{world,babylon,diff}] of frames.entries()){
    assert.equal(world.hdr,babylon.hdr);
    assert.deepEqual(world.state,babylon.state);
    const mismatch=w===1920&&i===0;
    assert.equal(world.rgba!==babylon.rgba,mismatch);
    assert.equal(diff.rgba.pixels,mismatch?2:0);
    assert.equal(diff.rgba.peak,mismatch?1:0);
  }
}

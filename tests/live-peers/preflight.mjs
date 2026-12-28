import assert from 'node:assert/strict';
import {visit} from './runner.mjs';
import {physics,auditPhysics} from './physics.mjs';
import {compare} from './compare.mjs';

export function consistent(fixture,record,device){
  assert.deepEqual(record.errors,[]);
  assert.deepEqual(record.device,device);
  assert.equal(record.device.isFallbackAdapter,false);
  assert.equal(record.version,record.id==='three'?'180':fixture.base.versions[record.id]);
  assert.ok(record.first>0&&record.warmup>0&&record.navigation>=record.first+record.warmup);
}

export function validate(fixture,checks){
  const {base,expected}=fixture;
  assert.deepEqual(checks.map(c=>c.id),Object.keys(base.versions));
  const frames=checks[0].trace.frames;
  assert.equal(frames.length,expected.length);
  for(const c of checks){
    consistent(fixture,c,checks[0].device);
    assert.ok(c.trace.allocations.complete);
    const bytes=base.output.count*32+base.inputs.reduce((sum,b)=>sum+b.count*16,0);
    assert.ok(c.trace.allocations.liveBytes>=bytes);
    assert.deepEqual(c.trace.frames,frames);
  }
  for(const [i,row] of frames.entries()){
    const {t,rawBytes,targets}=expected[i];
    for(const key of ['raw','table','output'])assert.match(row[key],/^[0-9a-f]{64}$/);
    const uploads=base.inputs.map(({count},i)=>({offset:0,bytes:count*16,size:count*16,hash:i?targets:row.table}));
    assert.deepEqual(row,{t,rawBytes,raw:row.raw,table:row.table,targets,output:row.output,
      uploads,dispatches:[[base.groups,1,1]]});
  }
  return frames;
}

export function auditProbe(fixture,data){
  const frames=validate(fixture,data.checks);
  assert.equal(data.physics.length,frames.length);
  assert.equal(data.comparison.length,frames.length);
  for(const [i,row] of frames.entries()){
    const d=data.comparison[i],prior=fixture.expected[i];
    assert.equal(d.t,row.t);
    assert.equal(d.words*4,row.rawBytes);
    assert.equal(d.node,prior.raw);assert.equal(d.browser,row.raw);assert.equal(d.padded,row.table);
    assert.equal(d.changed,Object.values(d.counts).reduce((a,b)=>a+b,0));
    assert.equal(d.changed===0,d.browser===d.node);
    assert.ok(d.changed>=d.nearZero&&d.peak>=d.mean&&d.mean>=0);
    assert.equal(d.counts.index,0);
    auditPhysics(row,data.physics[i]);
  }
  return frames;
}

export async function probe(fixture){
  const checks=[],comparison=[],results=[];
  const tableSize=fixture.base.inputs[0].count*16;
  await visit(fixture,Object.keys(fixture.base.versions),true,
    (i,bytes)=>comparison[i]=compare(fixture.expected[i],bytes,tableSize),
    record=>checks.push(record),(i,bytes)=>results[i]=bytes);
  const frames=validate(fixture,checks);
  const rows=frames.map((frame,i)=>{
    const record=physics(frame,results[i]);
    results[i]=null;
    console.log(JSON.stringify({t:frame.t,verified:record.summary.verified,
      paths:record.summary.paths,energy:record.summary.energy.maxBound,
      residual:record.summary.maxResidual,table:comparison[i]}));
    return record;
  });
  return {utc:new Date().toISOString(),checks,physics:rows,comparison};
}

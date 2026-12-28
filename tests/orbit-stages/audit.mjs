// The two begin/end intervals can overlap one another and other frames.
// Do not turn their sum or the queue-normalized span into a throughput.
import assert from 'node:assert/strict';
import {hash,ids} from './build.mjs';
export const orders=ids.flatMap(a=>{
  const [b,c]=ids.filter(v=>v!==a);
  return [[a,b,c],[a,c,b]];
});

function ranges(ns,n){
  assert.equal(ns.length,4*n);
  assert.equal(ns[0],0);
  assert.ok(ns.every(t=>Number.isSafeInteger(t)&&t>=0));
  const rows=[];
  for(let i=0;i<n;i++){
    const [a,b,c,d]=ns.slice(4*i,4*i+4);
    assert.ok(a<=b&&c<=d&&d>a,'Invalid timestamp range');
    // Beginning timestamps need not coincide with completion of preceding
    // work. Only a queue fence between batches enforces that dependency.
    if(i>=16&&i%8===0)assert.ok(Math.min(a,c)>=Math.max(ns[4*i-3],ns[4*i-1]));
    const overlap=Math.max(0,Math.min(b,d)-Math.max(a,c));
    const gap=Math.max(0,Math.max(a,c)-Math.min(b,d));
    const span=Math.max(b,d)-Math.min(a,c);
    assert.equal(span,b-a+d-c-overlap+gap);
    rows.push({hdr:b-a,display:d-c,overlap,gap,span,tail:d-b});
  }
  return rows;
}
export function audit(f,data,quality){
  const validating=!quality;
  const order=validating?ids:orders.flat();
  assert.deepEqual(data.header,f.header);
  assert.deepEqual(data.runs.map(r=>r.id),order);
  if(!validating){
    assert.equal(data.quality,hash(quality));
    assert.ok(Date.parse(data.utc)>Date.parse(quality.utc));
  }
  const reference=f.world.frames;
  return data.runs.map((r,i)=>{
    const {id,work,request,features}=r;
    const prior=f.setup[id];
    assert.deepEqual(r.device,f.world.device);
    assert.deepEqual(request.requiredFeatures,Array.from(new Set([...request.requested,'timestamp-query'])));
    assert.ok(request.requiredFeatures.includes('timestamp-query'));
    const expected=new Set([...prior.features.enabled,'timestamp-query']);
    assert.deepEqual(features.enabled.toSorted(),[...expected].sort());
    assert.equal(features.interval,prior.features.interval);
    assert.equal(features.timing,prior.features.timing??null);
    assert.equal(features.revision,prior.features.revision??null);
    assert.equal(r.states,hash(reference.map(x=>x.state)));
    assert.equal(r.frames,hash(validating?reference:[]));
    assert.equal(r.rendered,reference.length);
    assert.equal(r.submits.length,reference.length);
    assert.ok(r.submits.every(v=>Number.isSafeInteger(v)&&v>0));
    assert.equal(work.submits,r.submits[0]);
    assert.deepEqual(work.passes,f.world.passes);
    assert.equal(work.attachments.length,work.passes.length);
    for(const [pass,a] of work.attachments.entries()){
      assert.ok(['store','discard'].includes(a.color[0][1]));
      if(pass===1)assert.equal(a.color[0][1],'store');
      if(a.depth)assert.deepEqual(a.depth.slice(1),[f.w,f.header.h,1]);
    }
    if(!validating){
      const q=quality.runs.find(t=>t.id===id);
      assert.deepEqual(work,q.work);
      assert.deepEqual(request,q.request);
      assert.deepEqual(r.submits,q.submits);
    }
    const all=ranges(r.ns,reference.length);
    const batches=[];
    for(let j=16;j<reference.length;j+=8){
      const stamps=r.ns.slice(j*4,(j+8)*4);
      const span=(Math.max(...stamps)-Math.min(...stamps))/8;
      assert.ok(span>0);
      batches.push(span);
    }
    return {id,round:Math.floor(i/3)+1,frames:all.slice(16),batches};
  });
}
function ms(ns){
  const v=ns.toSorted((a,b)=>a-b),n=v.length;
  return {n,mean:v.reduce((a,b)=>a+b,0)/n/1e6,
    median:(v[(n-1)>>1]+v[n>>1])/2e6,p95:v[Math.ceil(n*.95)-1]/1e6,p99:v[Math.ceil(n*.99)-1]/1e6};
}
export function report(f,data,quality){
  const rows=audit(f,data,quality);
  const results={};
  for(const id of ids){
    const runs=rows.filter(row=>row.id===id);
    const frames=runs.flatMap(r=>r.frames),batches=runs.flatMap(r=>r.batches);
    const summarize=list=>Object.fromEntries(Object.keys(list[0]).map(key=>[key,ms(list.map(r=>r[key]))]));
    const afterFence=summarize(frames.filter((_,i)=>i%8===0));
    const rounds=runs.map(r=>({round:r.round,position:orders[r.round-1].indexOf(id)+1,
      batchSpanPerFrame:ms(r.batches).median,hdr:ms(r.frames.map(t=>t.hdr)).median,
      display:ms(r.frames.map(t=>t.display)).median,span:ms(r.frames.map(t=>t.span)).median}));
    results[id]={...summarize(frames),afterFence,batchSpanPerFrame:ms(batches),rounds,
      overlapCount:frames.filter(t=>t.overlap>0).length,
      quantizedZeroCount:frames.filter(t=>t.display===0||t.hdr===0).length};
  }
  return {width:f.w,height:f.header.h,units:'ms',results};
}

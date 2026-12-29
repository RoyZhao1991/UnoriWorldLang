import assert from 'node:assert/strict';

export function stats(a){
  if(!a.length)return null;
  const v=a.toSorted((a,b)=>a-b),n=v.length;
  assert.ok(v.every(Number.isFinite));
  return {n,mean:v.reduce((x,y)=>x+y,0)/n,median:(v[(n-1)>>1]+v[n>>1])/2,
    p95:v[Math.ceil(.95*n)-1],p99:v[Math.ceil(.99*n)-1],max:v.at(-1)};
}
const group=rows=>Object.fromEntries([...new Set(rows.flatMap(x=>Object.keys(x)))]
  .map(k=>[k,stats(rows.map(row=>row[k]).filter(x=>x!==undefined))]));
const us=(x,y)=>1000*(x-y);

export function validate(r,cfg,gate,id,key){
  const ref=gate.data.engines[id];
  assert.deepEqual(r.states,ref.frames.map(f=>f.state));
  assert.equal(r.samples.length,112);
  assert.equal(r.groups.length,112/(cfg.batch??1));
  assert.deepEqual(r.errors,[]);
  assert.equal(r.contracts,1);
  assert.deepEqual(r.device,ref.device);
  const expected=new Set(ref.features.enabled);
  if(cfg.feature)expected.add('timestamp-query');
  assert.deepEqual(r.features.enabled.toSorted(),[...expected].sort());
  assert.equal(r.output.format,ref.device.format);
  if(id==='world'){
    assert.equal(r.features.interval,64);
    assert.equal(r.output.alphaMode,key==='test'?'premultiplied':'opaque');
  }
  if(!cfg.telemetry)assert.equal(r.before,r.after);
  for(const [i,s] of r.samples.entries()){
    assert.equal(i,s.i);
    assert.ok(s.sent>=s.begin&&s.stateEnd>=s.stateStart&&s.stateStart>=s.sent);
    if((i+1)%(cfg.batch??1)===0){
      assert.ok(s.end>=s.fenceSent&&s.fenceSent>=s.fenceStart&&s.fenceStart>=s.sent);
      if(!cfg.early)assert.ok(s.stateStart>=s.end);
    }else assert.equal(s.end,undefined);
    if(cfg.stamps||cfg.observe){
      assert.equal(s.submitCount,id==='three'?4:1);
      assert.equal(s.passes,ref.work.length);
      assert.ok(s.firstSubmit>=s.begin&&s.returned<=s.sent&&s.returned>=s.firstSubmit);
      if(cfg.stamps)assert.ok(r.stamps[s.query+r.step-1]>=r.stamps[s.query]);
    }
  }
  assert.equal(r.controls.length,cfg.stamps?(cfg.pre?64:32):0);
  if(cfg.stamps){
    assert.equal(r.stamps.length,2*r.controls.length+r.step*r.samples.length);
    assert.ok(r.stamps.every(Number.isSafeInteger));
    if(!cfg.depth)for(const g of r.groups)assert.ok(r.samples[g.last].end>=r.samples[g.start].begin);
  }
  return analyze(r,cfg);
}
export function analyze(r,cfg){
  const {stamps:t,samples:s,controls}=r;
  const g0=row=>t[row.query]/1000;
  const g1=row=>t[row.query+(row.phase?1:r.step-1)]/1000;
  const issue=row=>g0(row)-1000*row.firstSubmit;
  const returnToHost=row=>1000*row.end-g1(row);
  const invalidEnds=controls.filter(c=>g1(c)<g0(c)).length;
  if(invalidEnds){
    assert.equal(invalidEnds,controls.length);
    assert.equal(new Set(controls.map(g1)).size,1);
  }
  const stopTime=c=>invalidEnds?g0(c):g1(c);
  const markers=phase=>{
    const a=controls.filter(c=>c.phase===phase);
    if(!a.length)return;
    return {issue:stats(a.map(issue)).median,ret:stats(a.map(c=>c.end*1000-stopTime(c))).median,
      round:stats(a.map(c=>us(c.end,c.firstSubmit)-(stopTime(c)-g0(c))))};
  };
  const start=markers('pre'),stop=markers('post');
  const baseline=stop?stop.issue+stop.ret:undefined;
  const calibration=stop?{baseline,round:stop.round,invalidEnds,basis:invalidEnds?'start-only':'both'}:null;
  if(start)Object.assign(calibration,{preRound:start.round,issueDrift:stop.issue-start.issue,callbackDrift:stop.ret-start.ret});
  const rows=[];
  for(const [i,x] of s.entries()){
    const y=s[i+1];
    const row={draw:us(x.sent,x.begin),state:us(x.stateEnd,x.stateStart)};
    if(x.end!==undefined){
      row.wait=us(x.end,x.sent);
      row.fenceCall=us(x.fenceSent,x.fenceStart);
      if(!cfg.batch)row.whole=us(x.end,x.begin);
    }
    if(cfg.trace){
      Object.assign(row,{writes:x.writes,bytes:x.bytes,writeTime:1000*x.writeTime,
        submitTime:1000*x.submitTime,canvasTime:1000*x.canvasTime,canvasCount:x.canvasCount,
        createPipelines:(x.createRenderPipeline??0)+(x.createRenderPipelineAsync??0),
        createResources:(x.createBuffer??0)+(x.createTexture??0)+(x.createBindGroup??0)});
    }
    if(cfg.stamps){
      row.gpuSpan=g1(x)-g0(x);
      if(y){
        row.gap=g0(y)-g1(x);
        // Whole-gap identity per paired observation. Same relative GPU
        // timestamps in this page, no absolute CPU/GPU clock conversion.
        if(x.end!==undefined&&!cfg.depth){
          row.host=us(y.firstSubmit,x.end);
          row.readInsideGap=cfg.early?0:row.state;
          row.toFirstSubmit=us(y.firstSubmit,y.begin);
          row.hostOther=row.host-row.readInsideGap-row.toFirstSubmit;
          row.issueExcess=issue(y)-stop.issue;
          row.callbackExcess=returnToHost(x)-stop.ret;
          row.baseline=baseline;
          row.queueTotal=row.gap-row.host;
          const total=row.host+row.issueExcess+row.callbackExcess+baseline;
          assert.ok(Math.abs(total-row.gap)<1e-4);
          row.fencedGap=row.gap;
        }else row.inFlightGap=row.gap;
      }
    }
    rows.push(row);
  }
  const calls=r.groups.map(({start,last})=>us(s[last].end,s[start].begin));
  const seen=new Set(),first=[],repeat=[];
  rows.forEach((row,i)=>{
    const k=JSON.stringify(r.states[i]);(seen.has(k)?repeat:first).push(row);seen.add(k);
  });
  const total=us(s.at(-1).end,s[0].begin);
  return {calibration,roundTrip:stats(calls),wallMs:total/1000,
    all:group(rows),cold16:group(rows.slice(0,16)),later:group(rows.slice(16)),firstState:group(first),repeatState:group(repeat)};
}

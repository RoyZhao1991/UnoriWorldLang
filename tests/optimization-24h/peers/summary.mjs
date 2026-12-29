// Both timing methods measure the interval through GPUQueue completion.
// They differ in warmup and session lifetime, so pool only within a pair.
import assert from 'node:assert/strict';
const eq=assert.deepStrictEqual;
const sum=a=>a.reduce((s,n)=>s+n,0);
function stats(a){
  assert.ok(a.length&&a.every(x=>Number.isFinite(x)&&x>=0));
  const s=a.toSorted((x,y)=>x-y),n=a.length;
  const q=t=>s[Math.ceil(t*n)-1];
  return {n,p50:(s[(n-1)>>1]+s[n>>1])/2,p95:q(.95),p99:q(.99),max:s.at(-1)};
}
export function measure(all,id,quality,orbit){
  const visits=all.filter(r=>r.id===id);
  const rows=(rs,batch)=>rs.flatMap(r=>(r.samples??r.blocks).filter(s=>(s.batch??s.n)===batch).flatMap(s=>s.rows));
  const frame=rows(visits,1),batches=rows(visits,8),n=orbit?8:6;
  eq([visits.length,frame.length,batches.length],[n,n*(orbit?32:48),n*8]);
  const rate=a=>a.length*8000/sum(a.map(r=>r[1]));
  const perFrame=fn=>sum(batches.map(fn))/(8*batches.length);
  const rounds=Array.from({length:n/2},(_,i)=>rate(rows(visits.slice(i*2,i*2+2),8)));
  // Orbit sessions are ABBA and BAAB. Relief creates a browser per visit.
  const first=all.filter((r,i)=>r.id===id&&(!orbit||i%4===0));
  eq(first.length,orbit?2:6);
  const {bufferBytes,textureBytes,liveBytes,peakBytes,tileOnlyBytes,complete}=quality.bytes;
  assert.ok(complete);
  eq(bufferBytes+textureBytes,liveBytes);
  return {fps:rate(batches),rounds,cpuMs:perFrame(r=>r[0]),waitMs:perFrame(r=>r[1]-r[0]),
    singleMs:stats(frame.map(r=>r[1])),submitMs:stats(frame.map(r=>r[0])),
    bootMs:stats(visits.map(r=>r.boot)),freshPageMs:stats(first.map(r=>r.boot)),
    ...(!orbit&&{firstInputMs:stats(first.map(r=>r.blocks[0].rows[0][1]))}),
    liveBytes,peakBytes,tileOnlyBytes,bufferBytes,textureBytes};
}
export function compare(world,other){
  const ratios=world.rounds.map((f,i)=>f/other.rounds[i]);
  const totalDeltaMs=1000/world.fps-1000/other.fps;
  const cpuDeltaMs=world.cpuMs-other.cpuMs,waitDeltaMs=world.waitMs-other.waitMs;
  assert.ok(Math.abs(totalDeltaMs-cpuDeltaMs-waitDeltaMs)<1e-8);
  return {ratio:world.fps/other.fps,wins:ratios.filter(r=>r>1).length,ratios,cpuDeltaMs,waitDeltaMs,totalDeltaMs};
}
export function analyze(read){
  const pairs=[],native=[];
  const peers=['three','babylon'];
  const host=read('relief/round-1-1920').host;
  const check=(w,quality,ids,isOrbit)=>{
    const ref=quality.world;
    for(const id of ['world',...ids]){
      const q=quality[id],d=q.device;
      eq([d.width,d.height,d.isFallbackAdapter,d.format,d.packed],[w,w*9/16,false,'bgra8unorm',true]);
      eq(d,ref.device);
      eq(q.frames.length,112);
      eq(q.frames,ref.frames);
      eq(q.errors,[]);
      if(isOrbit)eq(q.samples,4);
      for(const f of q.frames){
        eq([f.hdrFormat,f.canvasFormat,f.coverage,f.state.length],['rg11b10ufloat','bgra8unorm',w*w*9/16,11]);
        assert.ok(f.state.every(Number.isFinite)&&f.peak>1);
      }
    }
  };
  for(const w of [1920,3840]){
    let prior;
    for(const id of peers){
      const get=k=>read('orbit/'+id+'/'+k+'-'+w);
      const q=get('quality'),sets=[get('times'),get('repeat')];
      check(w,q,[id],true);
      const stamp=[q.keys,q.world.frames,q.world.device,sets.map(x=>x.header.info.world)];
      if(prior)eq(stamp,prior);else prior=stamp;
      const runs=sets.flatMap(x=>x.runs);
      const world=measure(runs,'world',q.world,true),other=measure(runs,id,q[id],true);
      pairs.push({scene:'orbit',w,id,world,other,compileMs:sets.map(s=>s.compileMs),...compare(world,other)});
    }
    const q=read('relief/quality-resolved-'+w);
    check(w,q.engines,peers,false);
    // Keep native differences separate. A diagnostic-only lighting match
    // must not produce a throughput result for the stock material path.
    const stock=read('native/quality-ordinal-'+w);
    eq(stock.header.sequence,q.header.sequence);
    const ns=stock.engines,wt=ns.world.frames,replayed=new Map(),mismatches=[];
    for(const id of ['world',...peers]){
      const x=ns[id];
      eq(x.device,q.engines[id].device);
      eq(x.frames.map(f=>f.state),q.engines[id].frames.map(f=>f.state));
      eq(x.errors,[]);
      const seen=new Map(),changed=[];
      for(const [i,f] of x.frames.entries()){
        const state=JSON.stringify(f.state),prev=seen.get(state);
        if(prev&&(prev.f.hdr!==f.hdr||prev.f.rgba!==f.rgba))changed.push([prev.index+1,i+1]);
        if(!prev)seen.set(state,{f,index:i});
        if(id==='world'){
          const a=ns.three.frames[i],b=ns.babylon.frames[i];
          if(a.hdr!==b.hdr||a.rgba!==b.rgba)mismatches.push(i+1);
        }
      }
      replayed.set(id,changed);
    }
    const diffs={};
    for(const id of peers)for(const field of ['hdr','rgba']){
      const x=ns[id],rows=new Map(x.delta.map(r=>[r.i,r[field]]));
      const stat={frames:0,pixels:0,max:0};
      for(const [i,f] of x.frames.entries()){
        const d=rows.get(i);
        eq(!!d?.pixels,f[field]!==wt[i][field]);
        if(d?.pixels){
          stat.frames++;stat.pixels+=d.pixels;
          if(d.max>stat.max)Object.assign(stat,{max:d.max,frame:i+1,x:d.at%w,y:Math.floor(d.at/w)});
        }
      }
      (diffs[id]??={})[field]=stat;
    }
    native.push({w,peerMismatch:mismatches,repeat: Object.fromEntries(replayed),diffs});
    eq(q.engines.world.device,prior[2]);
    eq(q.header.sequence,prior[0]);
    const sets=[1,2,3].map(i=>read('relief/round-'+i+'-'+w));
    const all=sets.flatMap(x=>x.runs);
    for(const s of sets)eq(s.host,host);
    const world=measure(all,'world',q.engines.world,false);
    for(const id of peers){
      const other=measure(all,id,q.engines[id],false);
      pairs.push({scene:'relief',w,id,world,other,compileMs:sets.map(s=>s.compileAndEmitMs),...compare(world,other)});
    }
  }
  return {host,pairs,native};
}

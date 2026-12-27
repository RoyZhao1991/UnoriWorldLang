// Real HTTP and offline detail transport. Hold only .wlp responses for a
// repeatable network delay. No host code controls residency or moves the camera.
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';
import {buildRoute,routeServer,sample} from './resident-wl-fixture.mjs';

const config={width:640,height:360,hz:60,steps:96,rounds:2,delayMs:35};
async function journey({steps,hz}){
  const r=wl.renderer,g=r.geometry,{i32,meta}=wl.prog,counts=meta.layout.count.addr>>2;
  const queue=r.device.queue;
  const ms=performance.now.bind(performance);
  const cpu=[],miss=[],entry=[],arrival=[];
  const requested=new Map(),visible=new Set([0]);
  let peakActive=g.active,peakCapacity=g.capacity,peakPages=0;
  const uploaded=g.uploaded,begin=ms();
  for(let k=1;k<=steps;k++){
    const t=ms();
    wl.step(1);
    wl.frame(0);
    cpu.push(ms()-t);
    const s=wl.state('resident.status'),want=wl.state('resident.want');
    let waiting=false;
    for(let i=0;i<meta.batches.length;i++){
      const id=meta.batches[i].mesh;
      if(want[id]&&!requested.has(id))requested.set(id,k);
      if(!want[id])requested.delete(id);
      const shown=i32[counts+i*meta.lodLevels]>0;
      if(shown&&!visible.has(id)){
        entry.push({k,id,lead:k-requested.get(id),ready:s[id]===2});
        visible.add(id);
      }
      if(!shown)visible.delete(id);
      if(shown&&s[id]!==2)waiting=true;
    }
    if(!visible.size)throw Error('No visible district at '+k);
    if(waiting)miss.push(k);
    if(k===1||s.some((v,i)=>v!==arrival.at(-1).status[i]))arrival.push({k,status:s});
    peakActive=Math.max(peakActive,g.active);
    peakCapacity=Math.max(peakCapacity,g.capacity);
    peakPages=Math.max(peakPages,wl.prog.sections.detail.stats.ready);
    const remaining=1000/hz-(ms()-t);
    if(remaining>0)await new Promise(ok=>setTimeout(ok,remaining));
  }
  await queue.onSubmittedWorkDone();
  const wall=ms()-begin;
  cpu.sort((a,b)=>a-b);
  return {wall,cpuMedian:cpu[Math.floor(.5*steps)],cpuP95:cpu[Math.ceil(.95*steps)-1],
    peakActive,peakCapacity,peakPages,uploaded:g.uploaded-uploaded,evictions:g.evictions,
    denied:g.denied,detail:wl.prog.sections.detail.stats,entry,fallbackFrames:miss.length,
    miss,arrival,trap:wl.trap,errors:r.errors};
}

const programs={
  onDemand:buildRoute(s=>s.replace('LEAD:f32=4.0/60.0','LEAD:f32=0.0')),
  predicted:buildRoute()
};
const servers={},runs=[];
const b=await launch({width:config.width,height:config.height,developer:false});
try{
  for(const [key,c] of Object.entries(programs))servers[key]=await routeServer(c,config.delayMs);
  let digest,adapter;
  for(let i=0;i<config.rounds;i++)for(const mode of ['http','offline']){
    const order=Object.keys(programs);
    if(i%2)order.reverse();
    for(const policy of order){
      const server=servers[policy],a=server.requests.length;
      const p=await server.open(b,mode);
      try{
        const first=await sample(p);
        assert.deepEqual(first.status,[2,0,0]);
        adapter??=await p.ev('wl.world.metrics().adapter');
        await p.settle();
        const s=await p.ev('('+journey.toString()+')('+JSON.stringify(config)+')');
        assert.equal(s.trap,null);
        assert.deepEqual([...s.errors,...p.errors()],[]);
        assert.equal(s.detail.failed,0);
        assert.equal(s.denied,0);
        assert.ok(s.peakCapacity<=programs[policy].meta.universe.geometryBytes);
        assert.equal(s.entry.length,4);
        assert.ok(s.entry.every(x=>x.lead===(policy==='predicted'?4:0)));
        await p.settle();
        const hash=await p.ev('wl.pixels().then(a=>crypto.subtle.digest("SHA-256",a)).then(h=>Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,"0")).join(""))');
        digest??=hash;
        assert.equal(hash,digest);
        const loads=server.requests.slice(a);
        assert.deepEqual(loads,mode==='http'?[0,1,2,1,0]:[]);
        const sizes=[...server.files.values()].map(f=>f.bytes.length);
        runs.push({round:i+1,mode,policy,...s,httpBytes:loads.reduce((n,j)=>n+sizes[j],0)});
      }finally{await p.close();}
    }
  }
  const summary=[];
  for(const mode of ['http','offline'])for(const policy of Object.keys(programs)){
    const xs=runs.filter(x=>x.mode===mode&&x.policy===policy);
    const sum=f=>xs.reduce((a,x)=>a+f(x),0);
    summary.push({mode,policy,frames:xs.length*config.steps,
      fallbackFrames:sum(x=>x.fallbackFrames),readyEntries:sum(x=>x.entry.filter(e=>e.ready).length),
      entries:sum(x=>x.entry.length),peakCapacity:Math.max(...xs.map(x=>x.peakCapacity)),
      uploaded:sum(x=>x.uploaded),httpBytes:sum(x=>x.httpBytes)});
  }
  console.log(JSON.stringify({config,adapter,finalImageSHA256:digest,summary,runs},null,2));
}finally{
  for(const server of Object.values(servers))server.close();
  await b.close();
}

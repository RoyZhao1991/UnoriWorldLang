// Same offline build, fixed viewport, no changes to scene code or renderer.
// Capture and compare are separate so reports can be moved between machines.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir,cpus} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync,gunzipSync,inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff,stats} from './browser.mjs';
import {ROOT} from './util.mjs';
import {reference} from './budget-wl-reference.mjs';
import {width,height,marks,warmup,image,summary,compare,audit} from './budget-wl-audit.mjs';
import {auditSoak,offsets,period,start} from './budget-wl-soak-audit.mjs';
export {summary,compare};

// One simulation tick, drawing and waiting for the submitted GPU work.
// No pixel readback or browser protocol round-trip inside a sample.
async function measure(p,count){
  const rows=[];
  for(let k=-warmup;k<count;k+=60){
    const n=Math.min(60,count-k);
    const part=await p.ev(`(async()=>{
      const results=[];
      for(let i=0;i<${n};i++){
        const begin=performance.now();
        await wl.step(1);
        if(!wl.frame(0))throw Error('10.05 timed frame was not drawn');
        await wl.renderer.device.queue.onSubmittedWorkDone();
        results.push(performance.now()-begin);
      }
      return results;
    })()`,90000);
    rows.push(...part.slice(Math.max(0,-k)));
  }
  assert.equal(rows.length,count);
  return rows;
}
export async function capture(label,exercise=false,frames=0){
  assert.ok(Number.isInteger(frames)&&(frames===0||(frames>=60&&frames<=100000)));
  const dir=mkdtempSync(join(tmpdir(),'wl-budget-'));
  let b;
  const report={version:2,label,width,height,requestedFrames:frames,processor:cpus()[0]?.model,platform:process.platform,arch:process.arch,frames:[]};
  async function scene(id,manual=true){
    const file=join(dir,id+'.html');
    const page=webPage(compile(join(ROOT,'acceptance','10',id+'.wl'),{portable:true}));
    if(id==='10.05')report.program=createHash('sha256').update(page).digest('hex');
    writeFileSync(file,page);
    const p=await b.page(pathToFileURL(file).href+'?size=320x180&quality=native'+(manual?'&manual=1':''));
    await p.ready(40000);
    if(manual)await p.settle();
    return p;
  }
  async function finish(p){
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost]'),[null,[],0]);
    assert.deepEqual(p.errors(),[]);
    await p.close();
  }
  try{
    b=await launch({width,height,developer:false});
    if(exercise){
      const q=await scene('10.02');
      async function apply(pool){
        const output=await q.ev('wl.io.write({pool:'+pool+'});wl.step(1);wl.io.read()');
        const pixels=await q.pixels();
        assert.equal(await q.ev('wl.stats().dynamic'),96+output.built);
        return {output,pixels};
      }
      const idle=await apply(0),busy=await apply(6400);
      const change=diff(idle.pixels,busy.pixels);
      assert.ok(change.pctOver16>1&&busy.output.lit===24&&idle.output.lit===0);
      report.quotas={idle:idle.output,busy:busy.output,change};
      await finish(q);
      const h=await scene('10.03',false);
      await h.ev('wl.io.write({enabled:true,targetMs:1});true');
      assert.ok(await h.until('wl.io.read().level>=1',10000));
      const reduced=await h.ev('[wl.io.read(),wl.stats().dynamic]');
      assert.equal(reduced[0].samples,reduced[1]);
      await h.ev('wl.io.write({enabled:false});true');
      assert.ok(await h.until('wl.io.read().level===0&&wl.stats().dynamic===512'));
      report.adaptation={reduced,restored:await h.ev('wl.io.read()')};
      await finish(h);
    }
    const p=await scene('10.05');
    report.adapter=await p.ev('wl.world.metrics().adapter');
    async function record(delta,step){
      const data=await p.ev(`(async()=>{
        await wl.step(${delta});
        return {position:wl.state("10.05.position"),speed:wl.state("10.05.speed"),totals:wl.io.read()};
      })()`,90000);
      assert.deepEqual(data,reference(step));
      const pixels=await p.pixels();
      const visual=stats(pixels);
      assert.ok(visual.std>5);
      return {output:data.totals,position:data.position,speed:data.speed,visual,rgba:deflateSync(pixels).toString('base64')};
    }
    for(let repeat=0;repeat<2;repeat++){
      if(repeat){await p.key('KeyR',true);await p.key('KeyR',false);}
      let last=0;
      for(const [i,step] of marks.entries()){
        const frame=await record(step-last,step);
        last=step;
        if(repeat){
          const original=report.frames[i];
          original.repeated=frame;
          original.replay=diff(image(original),image(frame));
        }else report.frames.push(frame);
      }
    }
    if(frames){
      // Save the complete world at the last checked frame. After the run,
      // restore that state and re-simulate to the endpoint without timing it.
      const at=marks.at(-1),end=at+warmup+frames;
      await p.ev('wl.world.snapshot().then(s=>{window.__savedWorld=s;})');
      report.measurements=await measure(p,frames);
      report.timing=summary(report.measurements);
      const final=await record(0,end);
      await p.ev('wl.world.restore(window.__savedWorld);delete window.__savedWorld');
      const restored=await record(0,at);
      const replayed=await record(warmup+frames,end);
      report.recovery={warmup,final,restored,replayed};
    }
    audit(report);
    await finish(p);
    return report;
  }finally{
    try{await b?.close();}
    finally{rmSync(dir,{recursive:true,force:true});}
  }
}

// Final reports only. The committed 100-period run is split by capture
// checkpoint, not by host. Rebuild it in memory and verify the original
// digest before comparing. Never interpret a live journal as a final file.
const json=file=>JSON.parse(readFileSync(file,'utf8'));
function readSoak(file){
  if(file!=='@hundred')return json(file);
  const archive=name=>gunzipSync(readFileSync(join(ROOT,'evidence',name+'.gz'))).toString();
  const parts=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail',
    'scatter/soak-tail','beam/soak-tail','storage/soak-tail','masks/soak-tail','particle/soak-tail'];
  const lines=parts.map(p=>archive(p+'.ndjson')).join('').split('\n');
  assert.equal(lines.pop(),'','unfinished journal');
  const report=JSON.parse(lines[0]),points=offsets(report.frames);
  assert.equal(lines.length,points.length,'incomplete journal');
  for(let i=1;i<lines.length;i++){
    const row=JSON.parse(lines[i]);
    assert.equal(row.frame,points[i],'wrong journal offset');
    report.windows.push(...row.windows);
    report.checkpoints.push(row.checkpoint);
  }
  const {sha256,restored,replayed}=JSON.parse(archive('particle/soak-end.json'));
  Object.assign(report,{restored,replayed});
  assert.equal(createHash('sha256').update(JSON.stringify(report)).digest('hex'),sha256,'wrong archive digest');
  return report;
}

// Rolling 20x20 sums catch a defect straddling four of the original
// fixed tiles. Apply thresholds before rounding any error for display.
function drift(left,right){
  const a=image(left),b=image(right),stride=width+1;
  const sum=new Uint32Array(stride*(height+1));
  let over=0,worst=0,corner;
  for(let y=1;y<=height;y++)for(let x=1;x<=width;x++){
    const k=4*((y-1)*width+x-1),i=y*stride+x;
    const d=Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
    if(d>16)over++;
    sum[i]=d+sum[i-1]+sum[i-stride]-sum[i-stride-1];
    if(x>=20&&y>=20){
      const area=sum[i]-sum[i-20]-sum[i-20*stride]+sum[i-20*stride-20];
      if(area>worst){worst=area;corner=[x-20,y-20];}
    }
  }
  const n=width*height;
  return {step:left.output.steps,meanAbs:sum.at(-1)/n,pctOver16:100*over/n,
    peakTile:worst/400,corner:corner??null};
}

function clean(value){
  if(typeof value!=='string')return '';
  const s=value.trim().toLowerCase().replace(/\s+/g,' ');
  return /^(unknown|generic|unavailable|n\/a|none|null|undefined|unspecified|redacted)$/.test(s)?'':s;
}
function profile(r){
  const {vendor,architecture,description}=r.adapter??{};
  return {processor:clean(r.processor),vendor:clean(vendor),architecture:clean(architecture),description:clean(description)};
}
function continuous(r){
  const {stalls,checkpoints,...stats}=auditSoak(r);
  // Compression options can change even when all measured times are
  // identical. Compare the decoded microseconds and the clock separately.
  const trace=createHash('sha256'),clock=createHash('sha256');
  for(const w of r.windows){
    trace.update(inflateSync(Buffer.from(w.us,'base64'),{maxOutputLength:4*w.count}));
    clock.update(w.begin+','+w.end+';');
  }
  return {...stats,processor:r.processor,checkpoints:checkpoints.length,stalls:stalls.length,
    longestStallFrames:stalls.reduce((n,s)=>Math.max(n,s.last-s.first+1),0),
    trace:trace.digest('hex'),clock:clock.digest('hex')};
}
function review(reasons){
  return {hardwareReview:{eligible:!reasons.length,reasons},physicalDevicesVerified:false,
    physicalDevices:'Manual review of the actual machines and conditions is required. Reports cannot establish physical device identity.'};
}
function visualReasons(rows){
  const reasons=[];
  if(rows.some(d=>d.meanAbs>2||d.pctOver16>2))reasons.push('cross-report image drift');
  if(rows.some(d=>d.peakTile>16))reasons.push('localized image drift');
  return reasons;
}

// Only these poses of 10.05 have measured motion between every pair.
// Other phases may project to the same image even with different cells.
// The paired test verifies this set against the original GPU captures.
const moving=new Set([...marks,start,start+Math.floor(period/2),start+12000]);
function checkMotion(frames){
  const seen=new Map();
  for(const frame of frames){
    const phase=frame.output.steps%period;
    if(!moving.has(phase)||seen.has(phase))continue;
    const pixels=image(frame);
    for(const [other,prior] of seen)
      assert.ok(diff(prior,pixels).pctOver16>5,'frozen 10.05 phases '+other+' and '+phase);
    seen.set(phase,pixels);
  }
}

export function compareSoaks(a,b){
  assert.equal(a.program,b.program,'different continuous builds');
  assert.equal(a.frames,b.frames,'different continuous frame counts');
  const runs=[a,b].map(continuous);
  const reasons=[];
  const page=webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}));
  if(a.program!==createHash('sha256').update(page).digest('hex'))reasons.push('different local WL build');
  const [x,y]=[a,b].map(profile);
  if(!x.processor||!y.processor||x.processor===y.processor)
    reasons.push('processor models do not establish distinct host profiles');
  if([x,y].some(p=>!p.vendor||!p.architecture))reasons.push('missing GPU profile');
  if(runs[0].trace===runs[1].trace)reasons.push('duplicate continuous timing trace');
  // Keep the original absolute-clock digests for report compatibility.
  // A different performance.now origin alone does not change the timeline.
  const offset=b.windows[0].begin-a.windows[0].begin;
  if(a.windows.every((w,i)=>b.windows[i].begin-w.begin===offset&&b.windows[i].end-w.end===offset))
    reasons.push('duplicate continuous clock timeline');
  for(const r of [a,b])checkMotion(r.checkpoints);
  // auditSoak has checked all integer cells, same-phase RGBA, recovery
  // and replay on each host. Compare each distinct phase just once.
  const phases=new Map();
  for(const [i,left] of a.checkpoints.entries()){
    const phase=(left.output.steps-start)%period;
    if(!phases.has(phase))phases.set(phase,drift(left,b.checkpoints[i]));
  }
  const differences=[...phases.values()];
  reasons.push(...visualReasons(differences));
  return {runs,differences,...review(reasons)};
}

export function compareDevices(shortA,soakA,shortB,soakB){
  for(const [s,r] of [[shortA,soakA],[shortB,soakB]]){
    assert.equal(s.program,r.program,'different short and continuous builds');
    assert.deepEqual(profile(s),profile(r),'different short and continuous hardware profiles');
  }
  const short=compare(shortA,shortB),soak=compareSoaks(soakA,soakB);
  const frames=r=>r.recovery?[...r.frames,r.recovery.final]:r.frames;
  // If either run sampled the same pose twice, the static camera and
  // integer period require exact replay on that host, even across runs.
  for(const [s,r] of [[shortA,soakA],[shortB,soakB]]){
    const byPhase=new Map(r.checkpoints.map(f=>[f.output.steps%period,f]));
    for(const f of frames(s)){
      const peer=byPhase.get(f.output.steps%period);
      if(peer)assert.ok(image(f).equals(image(peer)),'same-host short and continuous RGBA mismatch');
    }
    checkMotion([...byPhase.values(),...frames(s)]);
  }
  const b=frames(shortB),differences=[];
  for(const [i,a] of frames(shortA).entries()){
    if(a.output.steps===b[i]?.output.steps)differences.push(drift(a,b[i]));
  }
  const reasons=[...short.hardwareReview.reasons,...soak.hardwareReview.reasons,...visualReasons(differences)];
  return {short,soak,shortDifferences:differences,...review([...new Set(reasons)])};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,a,b,c,d]=process.argv.slice(2);
  if(mode==='soak-cross'||mode==='pair'){
    assert.equal(process.argv.length,mode==='pair'?7:5,
      'Use soak-cross SOAK_A SOAK_B or pair SHORT_A SOAK_A SHORT_B SOAK_B');
    const result=mode==='pair'?compareDevices(json(a),readSoak(b),json(c),readSoak(d)):
      compareSoaks(readSoak(a),readSoak(b));
    console.log(JSON.stringify(result,null,2));
    if(!result.hardwareReview.eligible)process.exitCode=1;
  }else if((mode==='compare'||mode==='cross')&&a&&b){
    const result=compare(...[a,b].map(path=>JSON.parse(readFileSync(path,'utf8'))));
    console.log(JSON.stringify(result,null,2));
    if(!result.visualPass||(mode==='cross'&&!result.hardwareReview.eligible))process.exitCode=1;
  }else if(mode==='capture'&&a){
    console.log(JSON.stringify(await capture(a,b==='--exercise',Number(process.env.FRAMES??0)),null,2));
  }else throw Error('Use capture LABEL [--exercise], compare|cross FIRST.json SECOND.json, soak-cross SOAK_A SOAK_B or pair SHORT_A SOAK_A SHORT_B SOAK_B');
}

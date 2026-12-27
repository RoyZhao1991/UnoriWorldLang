// Offline verification for continuous 10.05 runs. No Chrome or device access.
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {width,height,warmup,marks,image} from './budget-wl-audit.mjs';
import {reference} from './budget-wl-reference.mjs';
import {stats,diff} from './browser.mjs';

export const period=65521,minimum=2*period,start=marks.at(-1)+warmup,chunk=600;
export function offsets(n){
  assert.ok(Number.isSafeInteger(n)&&n>=60&&n<=10000000,'expected 60..10000000 frames');
  const out=[0];
  for(let i=0;i<n;i+=period){
    const span=Math.min(period,n-i);
    if(span>=60)out.push(i+Math.floor(span/2));
    out.push(i+span);
  }
  return out;
}
function picture(frame,step){
  const {position,speed,totals}=reference(step);
  assert.equal(frame.output.steps,step,'wrong checkpoint step');
  assert.deepEqual(frame.position,position,'position differs at '+step);
  assert.deepEqual(frame.speed,speed,'velocity differs at '+step);
  assert.deepEqual(frame.output,totals,'totals differ at '+step);
  const rgba=image(frame);
  for(let i=3;i<rgba.length;i+=4)if(rgba[i]!==255)assert.fail('non-opaque checkpoint');
  assert.ok(stats(rgba).std>5,'blank checkpoint');
  return rgba;
}
function quantiles(rows){
  const sorted=rows.slice().sort();
  const q=f=>sorted[Math.ceil(f*sorted.length)-1]/1000;
  return {medianMs:q(.5),p95Ms:q(.95),p99Ms:q(.99),p999Ms:q(.999),maxMs:q(1)};
}
const memory=['wasmBytes','gpuKnownBytes','geometryHostBytes','jsHeapBytes'];
export function auditSoak(r,{allowShort=false}={}){
  return verify(r,allowShort,false);
}
// A journal has the starting state and complete half-periods only. Missing
// replay and restore are never waived for a final result.
export function auditJournal(text){
  const rows=text.split('\n');
  rows.pop(); // Skip a write in progress. A complete record ends with LF.
  assert.ok(rows.length>=2,'waiting for first complete checkpoint');
  const r=JSON.parse(rows[0]),points=offsets(r.frames);
  assert.ok(r.windows.length===0&&r.checkpoints.length===1&&rows.length<=points.length);
  for(let i=1;i<rows.length;i++){
    const chunk=JSON.parse(rows[i]);
    assert.equal(chunk.frame,points[i],'unexpected checkpoint position');
    r.windows.push(...chunk.windows);
    r.checkpoints.push(chunk.checkpoint);
  }
  return verify(r,true,true);
}
function verify(r,allowShort,partial){
  assert.equal(r.format,'10.05-soak-1');
  assert.equal(r.width,width);assert.equal(r.height,height);
  assert.match(r.program,/^[a-f0-9]{64}$/);
  assert.equal(r.adapter.fallback,false,'hardware adapter required');
  const {vendor,architecture,description}=r.adapter;
  for(const key of [vendor,architecture])assert.ok(typeof key==='string'&&
    !/^(?:|unknown|generic|unavailable|n\/a|none)$/i.test(key.trim()),'missing adapter profile');
  assert.doesNotMatch([vendor,architecture,description].join(' '),
    /swiftshader|llvmpipe|lavapipe|software|basic render|\bwarp\b/i,'software adapter');
  const expected=offsets(r.frames);
  const points=partial?expected.slice(0,r.checkpoints.length):expected,n=points.at(-1);
  if(!allowShort)assert.ok(n>=minimum,'need two full periods');
  assert.equal(r.checkpoints.length,points.length,'missing checkpoint');
  const pixels=new Map();
  for(const [i,at] of points.entries()){
    const rgba=picture(r.checkpoints[i],start+at),phase=at%period;
    if(pixels.has(phase))assert.ok(rgba.equals(pixels.get(phase)),'cross-period RGBA mismatch');
    else pixels.set(phase,rgba);
    if(i%2===1&&at!==r.frames)assert.ok(diff(pixels.get(0),rgba).pctOver16>5,'frozen image');
  }
  if(!partial){
    assert.ok(picture(r.restored,start).equals(pixels.get(0)),'restored RGBA mismatch');
    assert.ok(picture(r.replayed,start+n).equals(pixels.get(n%period)),'replayed RGBA mismatch');
  }

  const rows=new Uint32Array(n),stalls=[],resources={};
  let frame=0,active=0,index=0,last=0,longestGap=0,run;
  for(const end of points.slice(1))while(frame<end){
    const w=r.windows[index++],size=Math.min(chunk,end-frame);
    assert.ok(w&&w.frame===frame&&w.count===size,'missing or reordered window');
    assert.ok(Number.isSafeInteger(w.begin)&&Number.isSafeInteger(w.end)&&w.begin>=last&&w.end>w.begin,'invalid monotonic clock');
    if(frame)longestGap=Math.max(longestGap,w.begin-last);
    last=w.end;
    assert.equal(w.step,start+frame+size,'discontinuous simulation');
    assert.equal(w.dynamic,576);assert.equal(w.scale,1);
    assert.equal(w.lost,0,'GPU lost');assert.equal(w.recovered,0,'GPU restarted');
    assert.equal(w.errors,0,'renderer errors');
    assert.equal(w.sameDevice,true,'device changed');
    for(const key of memory){
      const v=w[key];
      if(key==='jsHeapBytes'&&v===null)continue;
      assert.ok(Number.isSafeInteger(v)&&v>=0,'invalid '+key);
      if(key==='wasmBytes'||key==='gpuKnownBytes')assert.ok(v>0,'missing '+key);
      const m=resources[key]??={first:v,peak:v};
      m.peak=Math.max(m.peak,v);m.last=v;m.delta=v-m.first;
    }
    assert.ok(typeof w.us==='string'&&w.us.length<=chunk*8);
    const raw=inflateSync(Buffer.from(w.us,'base64'),{maxOutputLength:size*4});
    assert.equal(raw.length,size*4,'incomplete timing window');
    let elapsed=0;
    for(let i=0;i<size;i++){
      const us=raw.readUInt32LE(i*4);
      assert.ok(us>0,'invalid frame time');
      rows[frame++]=us;elapsed+=us;
      if(us<=16667){run=null;continue;}
      if(!run){run={first:frame,last:frame,peakMs:0};stalls.push(run);}
      run.last=frame;run.peakMs=Math.max(run.peakMs,us/1000);
    }
    assert.ok(elapsed<=w.end-w.begin,'frame costs exceed wall time');
    active+=elapsed;
  }
  assert.equal(index,r.windows.length,'extra window');
  const wall=last-r.windows[0].begin;
  const k=Math.max(60,Math.floor(n/10));
  return {program:r.program,adapter:r.adapter,frames:n,periods:Math.floor(n/period),full:!partial&&n>=minimum,
    ...(partial?{partial:true,requested:r.frames,restoreAndReplay:'pending'}:{}),
    checkpoints:points.map(t=>t+start),wallMs:wall/1000,activeMs:active/1000,
    outsideSamplesMs:(wall-active)/1000,longestWindowGapMs:longestGap/1000,
    ...quantiles(rows),first:quantiles(rows.subarray(0,k)),last:quantiles(rows.subarray(n-k)),
    overBudget:stalls.reduce((s,r)=>s+r.last-r.first+1,0),stalls,resources};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [file,mode]=process.argv.slice(2);
  const text=readFileSync(file,'utf8');
  console.log(JSON.stringify(mode==='--journal'?auditJournal(text):
    auditSoak(JSON.parse(text),{allowShort:mode==='--short'}),null,2));
}

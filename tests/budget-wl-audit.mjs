// Offline checks. No browser launch, machine identifiers or network calls.
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {stats,diff} from './browser.mjs';
import {reference} from './budget-wl-reference.mjs';

export const width=320,height=180,marks=[1,60,1200,12000],warmup=12;
const pixelBytes=width*height*4;
export function image(frame){
  assert.ok(typeof frame.rgba==='string'&&frame.rgba.length<=2*pixelBytes,'invalid image payload');
  const pixels=inflateSync(Buffer.from(frame.rgba,'base64'),{maxOutputLength:pixelBytes});
  assert.equal(pixels.length,pixelBytes);
  return pixels;
}
export function summary(rows){
  assert.ok(Array.isArray(rows)&&rows.length>=60&&rows.length<=100000&&
    rows.every(v=>Number.isFinite(v)&&v>0),'need 60–100000 positive finite frame times');
  const ordered=rows.slice().sort((a,b)=>a-b);
  const percentile=q=>ordered[Math.ceil(q*rows.length)-1];
  return {frames:rows.length,medianMs:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99)};
}
function checkFrame(frame,step){
  const ref=reference(step);
  assert.deepEqual(frame.output,ref.totals);
  assert.deepEqual(frame.position,ref.position);
  assert.deepEqual(frame.speed,ref.speed);
  const pixels=image(frame),visual=stats(pixels);
  // 10.05 renders an opaque scene. RGB-only summaries cannot reveal a
  // transparent capture even if both copies carry the same bad alpha.
  for(let i=3;i<pixels.length;i+=4)
    if(pixels[i]!==255)assert.fail('non-opaque alpha at step '+step);
  assert.ok(visual.std>5,'blank frame at step '+step);
  assert.deepEqual(frame.visual,visual,'visual summary differs at step '+step);
  return pixels;
}
function checkReplay(frame,step,original){
  assert.ok(frame,'missing raw replay at step '+step);
  const pixels=checkFrame(frame,step);
  assert.ok(pixels.equals(original),'RGBA replay differs at step '+step);
}
export function audit(r){
  assert.ok(r.version===1||r.version===2,'unknown budget report version');
  assert.match(r.program,/^[0-9a-f]{64}$/);
  assert.equal(r.width,width);assert.equal(r.height,height);
  assert.deepEqual(r.frames.map(f=>f.output.steps),marks);
  const images=[];
  for(const [i,f] of r.frames.entries()){
    const pixels=checkFrame(f,marks[i]);
    for(const previous of images)
      assert.ok(diff(previous,pixels).pctOver16>5,'frozen or repeated checkpoint at step '+marks[i]);
    images.push(pixels);
    assert.deepEqual(f.replay,{meanAbs:0,pctOver16:0,max:0,psnr:null},'reported replay mismatch');
    if(r.version===2)checkReplay(f.repeated,marks[i],pixels);
  }
  let timing=null,post=null,profile=null;
  if(r.measurements!==undefined){
    const rows=r.measurements;
    timing=summary(rows);
    assert.deepEqual(r.timing,timing,'timing summary differs from the samples');
    const chunk=Math.max(60,Math.floor(rows.length/10));
    profile={sampleMs:rows.reduce((n,v)=>n+v,0),first:summary(rows.slice(0,chunk)),
      last:summary(rows.slice(-chunk)),overBudget:rows.filter(v=>v>16.667).length};
    if(r.version===2){
      const step=marks.at(-1)+warmup+rows.length;
      assert.ok(r.recovery,'missing post-run snapshot recovery');
      assert.equal(r.recovery.warmup,warmup);
      post=checkFrame(r.recovery.final,step);
      checkReplay(r.recovery.restored,marks.at(-1),images.at(-1));
      checkReplay(r.recovery.replayed,step,post);
      // 65521 is the scene's exact integer period. A run may end at
      // the saved pose, so only compare images at unequal phase offsets.
      const phase=marks.findIndex(t=>(step-t)%65521===0);
      if(phase>=0)assert.ok(post.equals(images[phase]),'periodic frame failed to repeat');
      else for(const previous of images)
        assert.ok(diff(previous,post).pctOver16>5,'frozen post-run image');
    }
  }else{
    assert.equal(r.timing,undefined,'missing raw timing samples');
    assert.equal(r.recovery,undefined,'recovery without timed run');
  }
  if(r.version===2)assert.equal(r.requestedFrames,timing?.frames??0,'incomplete timed run');
  return {images,timing,profile,post};
}

// Device model strings are only useful for ruling out ambiguous evidence.
// A new OS, user label, browser version or renderer cannot certify a new host.
function normalize(s){
  if(typeof s!=='string')return '';
  const value=s.trim().toLowerCase().replace(/\s+/g,' ');
  return /^(unknown|generic|unavailable|n\/a|none)$/.test(value)?'':value;
}
function hardware(r){
  const a=r.adapter;
  const gpu=[a?.vendor,a?.architecture,a?.description].map(normalize).join(' ');
  return a?.fallback===false&&!!normalize(a.vendor)&&!!normalize(a.architecture)&&
    !/swiftshader|llvmpipe|lavapipe|software|basic render|\bwarp\b/.test(gpu);
}
function difference(step,a,b){
  const d=diff(a,b);
  // A localized defect can be invisible in the whole-frame mean. Record
  // the largest mean maximum-channel error among the 16 x 9 equal tiles.
  let peakTile=0;
  for(let y=0;y<height;y+=20)for(let x=0;x<width;x+=20){
    let sum=0;
    for(let j=y;j<y+20;j++)for(let i=x;i<x+20;i++){
      const k=4*(j*width+i);
      sum+=Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
    }
    peakTile=Math.max(peakTile,sum/400);
  }
  return {step,...d,peakTile};
}
export function compare(a,b){
  const x=audit(a),y=audit(b);
  assert.equal(a.program,b.program,'different builds');
  const differences=marks.map((step,i)=>difference(step,x.images[i],y.images[i]));
  if(x.post&&y.post&&x.timing.frames===y.timing.frames)
    differences.push(difference(marks.at(-1)+warmup+x.timing.frames,x.post,y.post));
  const visualPass=differences.every(d=>d.meanAbs<=2&&d.pctOver16<=2);
  const reasons=[];
  if(!visualPass)reasons.push('cross-report image drift');
  if(differences.some(d=>d.peakTile>16))reasons.push('localized image drift');
  if(a.version!==2||b.version!==2)reasons.push('legacy report lacks raw replay evidence');
  if(!hardware(a)||!hardware(b))reasons.push('missing hardware adapter or software fallback');
  if(!normalize(a.processor)||!normalize(b.processor)||normalize(a.processor)===normalize(b.processor))
    reasons.push('processor models do not establish distinct host profiles');
  if(!x.timing||!y.timing||x.timing.frames!==y.timing.frames||x.timing.frames<12000)
    reasons.push('need equal runs of at least 12000 timed frames');
  // Captures store floating-point milliseconds. A round trip through the
  // continuous recorder's integer microseconds is still the same trace.
  if(x.timing&&y.timing&&x.timing.frames===y.timing.frames&&
     a.measurements.every((v,i)=>Math.round(v*1000)===Math.round(b.measurements[i]*1000)))
    reasons.push('duplicate timing trace');
  return {labels:[a.label,b.label],adapters:[a.adapter,b.adapter],processors:[a.processor,b.processor],
    differences,timings:[x.timing,y.timing],profiles:[x.profile,y.profile],visualPass,
    hardwareReview:{eligible:!reasons.length,reasons},
    physicalDevices:'Requires independent confirmation of the machines used'};
}

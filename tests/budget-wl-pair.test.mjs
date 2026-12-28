// In-memory fixtures exercise acceptance rules. None is machine evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync,inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {diff,stats} from './browser.mjs';
import {reference} from './budget-wl-reference.mjs';
import {marks,width,height,warmup,summary,image} from './budget-wl-audit.mjs';
import {start,period,minimum,chunk,offsets} from './budget-wl-soak-audit.mjs';
import {compareDevices,compareSoaks} from './budget-wl-device.mjs';

const page=webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}));
const program=createHash('sha256').update(page).digest('hex');
const hardware=id=>({processor:'fixture '+id,adapter:{vendor:'test',architecture:'test-'+id,fallback:false}});
function frame(step,level){
  const {position,speed,totals:output}=reference(step);
  const pixels=Buffer.alloc(width*height*4);
  for(let i=0;i<pixels.length;i+=4){
    pixels.fill(level+(i&4?47:0),i,i+3);
    pixels[i+3]=255;
  }
  return {position,speed,output,rgba:deflateSync(pixels).toString('base64'),visual:stats(pixels)};
}
function short(id,n=12000){
  const measurements=Array(n).fill(id);
  const frames=marks.map((s,i)=>{
    const f=frame(s,40+32*i);
    return {...f,repeated:f,replay:{meanAbs:0,pctOver16:0,max:0,psnr:null}};
  });
  const final=frame(start+measurements.length,168);
  return {...hardware(id),version:2,width,height,program,frames,measurements,
    requestedFrames:measurements.length,timing:summary(measurements),
    recovery:{warmup,final,replayed:final,restored:frames.at(-1)}};
}
function soak(id,n=minimum){
  // Distinct times and distinct poses, including a possible partial cycle.
  const levels=new Map([[0,194],[Math.floor(period/2),8],[12000,168]]);
  const level=t=>levels.get(t%period)??40;
  const windows=[],checkpoints=offsets(n).map(t=>frame(start+t,level(t)));
  const stride=3000+id;
  let cursor=0;
  for(const end of offsets(n).slice(1))while(cursor<end){
    const count=Math.min(end-cursor,chunk);
    const raw=Buffer.alloc(count*4);
    for(let i=0;i<count;i++)raw.writeUInt32LE(id*1000,4*i);
    windows.push({frame:cursor,step:start+cursor+count,count,us:deflateSync(raw).toString('base64'),
      begin:id+cursor*stride,end:id+(cursor+count)*stride,dynamic:576,scale:1,
      lost:0,recovered:0,sameDevice:true,errors:0,wasmBytes:512,geometryHostBytes:42,gpuKnownBytes:4096,jsHeapBytes:null});
    cursor+=count;
  }
  return {...hardware(id),format:'10.05-soak-1',width,height,program,frames:n,
    windows,checkpoints,restored:checkpoints[0],replayed:checkpoints.at(-1)};
}
const first=short(1),second=short(2),a=soak(1),b=soak(2);
const reasons=r=>r.hardwareReview.reasons;
test('10.05 candidate evidence never proves physical identity or promotes a change of browser to a second machine',()=>{
  const result=compareDevices(first,a,second,b);
  assert.deepEqual(reasons(result),[]);
  assert.equal(result.physicalDevicesVerified,false);
  assert.equal(result.soak.physicalDevicesVerified,false);
  assert.deepEqual(result.soak.runs.map(r=>[r.frames,r.checkpoints,r.periods,r.p99Ms]),[[minimum,5,2,1],[minimum,5,2,2]]);
  assert.deepEqual(result.soak.differences.map(d=>d.step),[start,start+32760]);
  assert.deepEqual(result.shortDifferences.map(d=>d.step),[...marks,start+12000]);
  for(const processor of [' FiXTURE  1 ','unknown',null]){
    const named={...b,processor,label:'other',browser:'different',platform:'different'};
    assert.ok(reasons(compareSoaks(a,named)).some(s=>s.includes('processor')));
  }
  const stale={program:'f'.repeat(64)};
  assert.ok(reasons(compareSoaks({...a,...stale},{...b,...stale})).includes('different local WL build'));
});
test('10.05 compression, timestamps and hardware strings cannot disguise a duplicated run',()=>{
  const copied=structuredClone(a);
  Object.assign(copied,hardware(2));
  for(const w of copied.windows){
    w.begin+=42;w.end+=42;
    w.us=deflateSync(inflateSync(Buffer.from(w.us,'base64')),{level:0}).toString('base64');
  }
  assert.notEqual(a.windows[0].us,copied.windows[0].us);
  assert.deepEqual(reasons(compareSoaks(a,copied)),['duplicate continuous timing trace','duplicate continuous clock timeline']);
  for(const offset of [0,3124000]){
    const timeline=structuredClone(b);
    for(const [i,w] of timeline.windows.entries()){
      w.begin=a.windows[i].begin+offset;
      w.end=a.windows[i].end+offset;
    }
    assert.deepEqual(reasons(compareSoaks(a,timeline)),['duplicate continuous clock timeline']);
  }
  // Timestamp origins may differ. One changed internal gap makes these
  // two timelines distinct even though they share their start and end.
  const shifted=structuredClone(b);
  for(const [i,w] of shifted.windows.entries()){
    w.begin=a.windows[i].begin+100;
    w.end=a.windows[i].end+100;
  }
  shifted.windows[2].end--;
  assert.deepEqual(reasons(compareSoaks(a,shifted)),[]);
  const clonedShort={...first,...hardware(2)};
  assert.ok(reasons(compareDevices(first,a,clonedShort,b)).includes('duplicate timing trace'));
});
const evidence=file=>JSON.parse(readFileSync(join(ROOT,'evidence',file),'utf8'));
test('10.05 short timings remain duplicates after a microsecond round trip',()=>{
  const s=evidence('sunpath/m4.json'),r=evidence('branch/soak.json');
  const measurements=s.measurements.map(ms=>Math.round(ms*1000)/1000);
  assert.notDeepEqual(s.measurements,measurements);
  const rounded={...s,measurements,timing:summary(measurements)};
  assert.ok(reasons(compareDevices(s,r,rounded,r)).includes('duplicate timing trace'));
  measurements[1]+=.001;
  assert.ok(!reasons(compareDevices(s,r,{...rounded,timing:summary(measurements)},r)).includes('duplicate timing trace'));
});
test('10.05 measured phases cannot reuse a frozen short image at a different continuous checkpoint',()=>{
  const s=evidence('sunpath/m4.json'),r=evidence('branch/soak.json');
  const poses=[...s.frames,s.recovery.final,...r.checkpoints.slice(0,2)];
  assert.deepEqual(poses.map(f=>f.output.steps),[...marks,start+12000,start,start+Math.floor(period/2)]);
  for(const [i,f] of poses.entries())for(const prior of poses.slice(0,i))
    assert.ok(diff(image(f),image(prior)).pctOver16>5);
  // Both machines would report perfect cross-device agreement, replay
  // and periodicity despite a frozen image. The integers remain correct.
  for(const source of [...s.frames,s.recovery.final]){
    const pixels=image(source);
    pixels[0]^=255;
    const stale=deflateSync(pixels).toString('base64');
    const bad=structuredClone(r);
    for(const frame of [bad.checkpoints[0],bad.checkpoints[2],bad.checkpoints[4],bad.restored,bad.replayed])
      frame.rgba=stale;
    assert.throws(()=>compareDevices(s,bad,s,bad),/frozen.*phase/);
  }
});
test('10.05 partial cycle endpoint must move at the known phase and agree with its matching short sample',()=>{
  const x=soak(1,minimum+12000),y=soak(2,minimum+12000);
  assert.deepEqual(reasons(compareDevices(first,x,second,y)),[]);
  for(const r of [x,y])r.checkpoints.at(-1).rgba=r.checkpoints[1].rgba;
  assert.throws(()=>compareSoaks(x,y),/frozen.*phase/);
});
test('10.05 motion threshold does not generalize to an unmeasured endpoint',()=>{
  const x=soak(1,minimum+1),y=soak(2,minimum+1);
  // A one-tick tail carries a distinct state. Only a small fraction of
  // this synthetic image changes compared with the first short pose.
  for(const r of [x,y])alter(r.checkpoints.at(-1),(x,y)=>x<12?20:0);
  const delta=diff(image(first.frames[0]),image(x.checkpoints.at(-1))).pctOver16;
  assert.ok(delta>0&&delta<5);
  assert.deepEqual(reasons(compareDevices(first,x,second,y)),[]);
});
function alter(f,edit){
  const p=image(f);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)p[4*(width*y+x)]+=edit(x,y);
  f.rgba=deflateSync(p).toString('base64');
  f.visual=stats(p);
}
test('10.05 sliding windows catch defects across four fixed tiles in both capture types',()=>{
  const spot=(x,y)=>x>=10&&x<30&&y>=10&&y<30?24:0;
  const s=structuredClone(second),r=structuredClone(b);
  for(const f of [s.frames[1],s.frames[1].repeated,r.checkpoints[1],r.checkpoints[3]])alter(f,spot);
  const result=compareDevices(first,a,s,r);
  assert.equal(result.short.hardwareReview.eligible,true);
  for(const d of [result.shortDifferences[1],result.soak.differences[1]]){
    assert.ok(d.meanAbs<2&&d.pctOver16<2);
    assert.deepEqual(d.corner,[10,10]);
    assert.equal(d.peakTile,24);
  }
  assert.deepEqual(reasons(result),['localized image drift']);
  assert.deepEqual(reasons(compareDevices(first,a,s,b)),['localized image drift']);
});
test('10.05 image threshold uses exact sums, including a one-code excess over the allowed mean',()=>{
  const r=structuredClone(b);
  for(const f of [r.checkpoints[1],r.checkpoints[3]])alter(f,(x,y)=>x+y===0?3:2);
  assert.deepEqual(reasons(compareSoaks(a,r)),['cross-report image drift']);
});
test('10.05 pair rejects incompatible captures, software adapters and incomplete replay before screening',()=>{
  const other={program:'a'.repeat(64)};
  assert.throws(()=>compareDevices(first,a,{...second,...other},b),/short and continuous builds/);
  assert.throws(()=>compareDevices(first,a,{...second,...hardware(1)},b),/hardware profiles/);
  assert.throws(()=>compareSoaks(a,{...b,...other}),/continuous builds/);
  assert.throws(()=>compareSoaks(a,{...b,frames:b.frames-1}),/frame counts/);
  assert.throws(()=>compareSoaks(a,{...b,adapter:{...b.adapter,architecture:'swiftshader'}}),/software adapter/);
  assert.throws(()=>compareSoaks(a,{...b,replayed:b.checkpoints[1]}),/wrong checkpoint/);
  assert.throws(()=>compareSoaks(a,{...b,windows:b.windows.slice(1)}),/missing or reordered/);
  assert.throws(()=>compareDevices(first,a,{...second,recovery:null},b),/snapshot recovery/);
  // A 32,760-frame short run ends at the first continuous checkpoint.
  const sameStep=short(1,32760);
  assert.throws(()=>compareDevices(sameStep,a,short(2,32760),b),/same-host short and continuous RGBA/);
});
test('10.05 paired CLI rejects a double submission even when the images match',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-pair-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=join(dir,'short.json'),r=join(dir,'continuous.json');
  writeFileSync(s,JSON.stringify(first));
  writeFileSync(r,JSON.stringify(a));
  for(const args of [['soak-cross',r,r],['pair',s,r,s,r]]){
    const c=spawnSync(process.execPath,[join(ROOT,'tests/budget-wl-device.mjs'),...args],{encoding:'utf8'});
    assert.equal(c.status,1,c.stderr);
    const result=JSON.parse(c.stdout);
    assert.equal(result.physicalDevicesVerified,false);
    assert.ok(reasons(result).includes('duplicate continuous timing trace'));
  }
});

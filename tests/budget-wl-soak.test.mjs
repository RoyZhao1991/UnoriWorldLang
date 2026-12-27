// Synthetic reports exercise the offline checker only. Never use as evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {width,height} from './budget-wl-audit.mjs';
import {reference} from './budget-wl-reference.mjs';
import {auditJournal,auditSoak,minimum,period,start,chunk,offsets} from './budget-wl-soak-audit.mjs';

const pack=bytes=>deflateSync(bytes).toString('base64');
function frame(t){
  const {position,speed,totals}=reference(start+t);
  const data=Buffer.alloc(width*height*4);
  for(let i=0;i<data.length;i+=4){
    data[i]=((i/4)%2?100:0)+(t%period===0?0:120);
    data[i+3]=255;
  }
  return {position,speed,output:totals,rgba:pack(data)};
}
function report(n){
  const checkpoints=offsets(n).map(frame),windows=[];
  let current=0;
  for(const end of offsets(n).slice(1))while(current<end){
    const count=Math.min(chunk,end-current),raw=Buffer.alloc(4*count);
    for(let i=0;i<count;i++)raw.writeUInt32LE([29,30].includes(current+i)?18000:1000,4*i);
    windows.push({frame:current,count,step:start+current+count,begin:current*20000,end:(current+count)*20000,
      dynamic:576,scale:1,errors:0,lost:0,recovered:0,sameDevice:true,
      wasmBytes:100,gpuKnownBytes:300,geometryHostBytes:0,jsHeapBytes:null,us:pack(raw)});
    current+=count;
  }
  return {format:'10.05-soak-1',program:'1'.repeat(64),width,height,
    adapter:{vendor:'fixture',architecture:'synthetic',fallback:false},frames:n,
    windows,checkpoints,restored:frame(0),replayed:frame(n)};
}
test('10.05 continuous checks require two complete periods and preserve slow runs across windows',()=>{
  const r=report(60);
  assert.throws(()=>auditSoak(r),/two full periods/);
  const s=auditSoak(r,{allowShort:true});
  assert.equal(s.full,false);
  assert.equal(s.activeMs,94);assert.equal(s.wallMs,1200);
  assert.equal(s.p999Ms,18);assert.equal(s.maxMs,18);
  assert.deepEqual(s.stalls,[{first:30,last:31,peakMs:18}]);
  assert.equal(s.resources.gpuKnownBytes.delta,0);
});
test('10.05 periodic RGBA, recovered state and timing windows cannot be skipped or relabeled',()=>{
  const r=report(minimum);
  const s=auditSoak(r);
  assert.equal(s.full,true);assert.equal(s.periods,2);
  assert.equal(s.p999Ms,1);assert.equal(s.maxMs,18);
  assert.deepEqual(s.checkpoints,[start,start+32760,start+period,start+period+32760,start+minimum]);
  for(const [modify,pattern] of [
    [a=>a.checkpoints[2].speed[4]++,/velocity differs/],
    [a=>a.checkpoints[1].rgba=a.checkpoints[0].rgba,/frozen image/],
    [a=>a.checkpoints[3].rgba=a.checkpoints[2].rgba,/cross-period RGBA/],
    [a=>a.checkpoints[4]=a.checkpoints[0],/wrong checkpoint step/],
    [a=>a.replayed.rgba=a.checkpoints[1].rgba,/replayed RGBA/],
    [a=>a.restored.position[8]++,/position differs/],
    [a=>a.windows.splice(2,1),/missing or reordered/],
    [a=>a.windows[2].begin=0,/monotonic/],
    [a=>a.windows[3].step++,/discontinuous/],
    [a=>a.windows[1].us=pack(Buffer.alloc(4*chunk)),/invalid frame time/],
    [a=>a.windows[0].sameDevice=false,/device changed/],
    [a=>a.windows[8].lost++,/GPU lost/],
    [a=>a.windows[2].gpuKnownBytes=0,/missing gpuKnownBytes/],
    [a=>a.windows[4].us=pack(Buffer.alloc(4*chunk-4)),/incomplete timing/],
    [a=>a.windows[1].end=a.windows[1].begin+2,/exceed wall time/],
    [a=>a.adapter.architecture='swiftshader',/software adapter/],
    [a=>a.adapter.vendor='',/missing adapter profile/],
  ]){
    const bad=structuredClone(r);modify(bad);assert.throws(()=>auditSoak(bad),pattern);
  }
});

test('10.05 live journal checks exact checkpoint boundaries, never certifies incomplete replays',()=>{
  const r=report(minimum),steps=offsets(r.frames);
  const first={...r,windows:[],checkpoints:[r.checkpoints[0]],restored:undefined,replayed:undefined};
  const rows=[JSON.stringify(first)];
  assert.throws(()=>auditJournal(rows[0]+'\n'),/waiting/);
  for(const [i,frame] of steps.entries()){
    if(!i)continue;
    const windows=r.windows.filter(w=>w.frame>=steps[i-1]&&w.frame<frame);
    rows.push(JSON.stringify({windows,frame,checkpoint:r.checkpoints[i]}));
    const a=auditJournal(rows.join('\n')+'\n{"frame":');
    assert.equal(a.frames,frame);
    assert.ok(!a.full&&a.partial&&a.requested===minimum);
    assert.equal(a.restoreAndReplay,'pending');
  }
  assert.throws(()=>auditJournal([rows[0],rows[2],''].join('\n')),/unexpected checkpoint/);
  assert.throws(()=>auditSoak(first),/missing checkpoint/);
});

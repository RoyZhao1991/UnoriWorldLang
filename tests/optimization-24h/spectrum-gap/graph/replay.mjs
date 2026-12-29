import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {logs,source} from './ref/tests/optimization-24h/trials/records.mjs';
import {schedule,reference,verifyState} from './ref/tests/optimization-24h/trials/oracle.mjs';
import {verifyExtra,drafts,sha,digest} from './ref/tests/optimization-24h/trials/replay.mjs';
import {common,extra} from './ref/tests/optimization-24h/trials/visual-checks.mjs';
const id='04',A=drafts(logs()).filter(x=>x.id===id);
assert.deepEqual(A.map(x=>x.side),['world','three']);
const [world,three]=A.map(x=>{
 const path='./ref/evidence/optimization-24h/trials/webgpu/'+id+'-'+x.side+'-first.json.gz';
 const raw=readFileSync(path),r=JSON.parse(gunzipSync(raw));
 assert.equal(r.sourceSHA256,x.sourceSHA256);
 assert.equal(x.submitted,true);assert.deepEqual(r.errors,[]);
 return {...r,archive:sha(raw)};
});
const seq=schedule(id);
assert.equal(world.frames.length,seq.length);
assert.equal(three.frames.length,seq.length);
assert.equal(A[1].files['gallery.wgsl'],readFileSync('./ref/tests/equation-orbit/shared.wgsl','utf8'));
const oracle=reference(id),counts={steps:0,keys:{},live:0,reverse:0,pausedWithKey:0,samples:0,windowSlide:0,updates:{},textNumericMismatch:[],textRunCounts:{},textBoxArea:{},distinct:{}};
const text=v=>v.runs.map(x=>x.s).join(' ').replace(/\s+/gu,'');
const reading=v=>{const t=v.runs.map(x=>x.s.replace(/\s+/gu,'')).join('|');return [/k=([+-]?[\d.]+)/,/θ=([+-]?[\d.]+)/,/传动比([+-]?[\d.]+)/].map(re=>t.match(re)[1])};
const history=([buf,j,n])=>Array.from({length:n},(_,i)=>buf[(j+16-n+i)%16]);
const time=[world,three].map(r=>[r.startedUTC,r.finishedUTC]),sides=[world,three];
for(const [i,key] of seq.entries()){
 const r=oracle(key);
 const a=world.frames[i],b=three.frames[i];
 for(const x of sides){
   const v=x.frames[i];
   verifyState(v.state,r);verifyExtra(id,v.state,v.extra,r,x.side);
   common(id,v,i,key);extra(id,v,x.side,r);
 }
 for(const field of ['state','hdr','rgba','width','height','coverage','peak','hdrFormat','canvasFormat'])
   assert.deepEqual(a[field],b[field],field+' '+i);
 assert.deepEqual(history(a.extra),b.extra[0]);
 if(digest(reading(a))!==digest(reading(b)))counts.textNumericMismatch.push({i,world:reading(a),three:reading(b)});
 counts.steps++;
 if(key)counts.keys[key]=(counts.keys[key]??0)+1;
 if(a.state[4]){
   counts.live++;if(a.state[5]<0)counts.reverse++;
   if(counts.live%6===0){counts.samples++;if(counts.samples>16)counts.windowSlide++;}
 }else if(key)counts.pausedWithKey++;
}
for(const x of sides){
 let t=0,area=0;
 const values={state:v=>v.state,hdr:v=>v.hdr,rgba:v=>v.rgba,chart:v=>v.chart,visibleText:text,readings:reading};
 for(const [field,get] of Object.entries(values)){
   const signatures=x.frames.map(v=>JSON.stringify(get(v)));
   counts.distinct[x.side+'-'+field]=new Set(signatures).size;
   counts.updates[x.side+'-'+field]=signatures.filter((s,i,a)=>i>0&&a[i-1]!==s).length;
 }
 for(const v of x.frames) for(const r of v.runs){
    t++;for(const [, , w,h]of r.boxes)area+=w*h;
 }
 counts.textRunCounts[x.side]=t;
 counts.textBoxArea[x.side]=area/x.frames.length;
}
console.log(JSON.stringify({archives:sides.map(x=>x.archive),device:world.device,time,
 seq:digest(seq),...counts},null,2));

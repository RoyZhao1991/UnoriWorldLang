// The journal has no sample-index input. Compare unordered multisets within
// each pixel, keeping duplicates. Never assign an overdraw record to a
// particular final sample by nearest depth or iteration order.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidence,quant} from './physical.mjs';
const groups=['raw','same','swapped','redundant','concrete'];
const participants={raw:['world','three','babylon'],same:['world'],swapped:['world'],redundant:['three','babylon'],concrete:['three','babylon']};
const counters={};
function frame(row){
 const f=[...new Float32Array(new Uint32Array(row).buffer)];
 assert.ok(f.every(Number.isFinite));assert.equal(f.length,28);
 // Eye.w differs by design, ignored by both lighting functions. Capture
 // all position, normal, UV, identifier and control inputs bit for bit.
 const inputs=[...row.slice(0,15),...row.slice(16,20),row[23],row[27]];
 assert.deepEqual(row.slice(20,23),row.slice(24,27));
 return {inputs,raw:row.slice(20,23),rgb:f.slice(20,23),x:Math.floor(f[0]),y:Math.floor(f[1])};
}
function sort(list){return list.map(v=>JSON.stringify(v)).sort();}
const summary={};
for(const w of [1920,3840]){
 const input=evidence('relief-cold/samples-opaque-'+w);
 const {header:{x,y,at},runs}=input;
 const archive=evidence('relief-cold/quality-opaque-'+w).engines;
 assert.equal(at,2);
 const visits={};
 for(const g of groups)for(const id of participants[g]){
  const data=JSON.parse(readFileSync([g,id,w].join('-')+'.json'));
  assert.deepEqual(data.errors,[]);
  assert.equal(data.frames.length,3);
  const ref=archive[g==='swapped'?'three':id];
  assert.equal(data.header.at,2);assert.equal(data.header.key,id);
  const totals=counters[g]??={hdr:0,rgba:0,n:0};
  for(const [i,r]of data.frames.entries()){
    assert.deepEqual(r.frame.state,ref.frames[i].state);
    assert.equal(r.frame.hdr,ref.frames[i].hdr);
    totals.hdr+=+(r.frame.hdr===ref.frames[i].hdr);
    totals.rgba+=+(r.frame.rgba===ref.frames[i].rgba);
    totals.n++;
  }
  const list=data.frames[at].raw.map(frame);
  visits[g+'-'+id]=list;
  assert.equal(list.length,w===1920?21:36);
  assert.ok(list.every(p=>Math.abs(p.x-x)<=1&&Math.abs(p.y-y)<=1));
 }
 const world=visits['raw-world'],peers=visits['raw-three'];
 const signature=rows=>sort(rows.map(p=>[p.inputs,p.raw]));
 const distinct=rows=>new Set(rows.map(p=>JSON.stringify(p.inputs))).size;
 const candidates=rows=>sort(rows.map(p=>p.inputs));
 const delta={};
 for(const [name,data] of Object.entries(visits)){
   assert.deepEqual(candidates(data),candidates(world));
   const base=['raw-world','same-world'].includes(name)?world:peers;
   assert.deepEqual(signature(data),signature(base));
   const toRGB=new Map(data.map(p=>[JSON.stringify(p.inputs),JSON.stringify(p.raw)]));
   assert.ok(data.every(p=>toRGB.get(JSON.stringify(p.inputs))===JSON.stringify(p.raw)));
   delta[name]=world.filter(p=>toRGB.get(JSON.stringify(p.inputs))!==JSON.stringify(p.raw)).length;
 }
 const bucket={};
 for(const [name,rows]of [['world',world],['three',peers]]){
   const originals=runs[name].frames[0].native;
   const score={n:0,lowerMatches:0,nearestMatches:0};
   for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
     const slot=4*((j+1)*3+k+1);
     const saved=originals.slice(slot,slot+4).filter(v=>v[4]>0);
     const raw=rows.filter(p=>p.x===x+k&&p.y===y+j);
     assert.equal(saved.length,raw.length);
     for(let c=0;c<3;c++){
       const values=sort(saved.map(v=>v[c]));
       for(const [prop,target]of [['lo','lowerMatches'],['nearest','nearestMatches']]){
         const predictions=sort(raw.map(v=>quant(v.rgb[c],c===2?5:6)[prop]));
         for(const t of values){
           const found=predictions.indexOf(t);
           if(found>=0){score[target]++;predictions.splice(found,1);}
         }
       }
       score.n+=raw.length;
     }
   }
   bucket[name]={...score,centralBlue:rows.filter(p=>p.x===x&&p.y===y).map(p=>p.rgb[2]).toSorted()};
 }
 summary[w]={deltas:delta,records:world.length,distinctInputs:distinct(world),bucket};
}
console.log(JSON.stringify({summary,counters},null,2));

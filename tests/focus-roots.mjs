// Save only two small regions of interest and complete frame hashes.
// The independent CPU reference integrates distinct transmitted branches.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {focus} from './focus.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {webPage} from '../src/web.mjs';
import {frame} from './grazing-replay.mjs';
import {displayed} from './ray-linear.mjs';
import {press} from './resident-rays.mjs';
import {entry,crop,singleCrop,rotations,reference,paths} from './focus-roots-reference.mjs';

const [action='check',file=join(ROOT,'evidence/sunpath/roots.json')]=process.argv.slice(2);
assert.ok(['check','run'].includes(action));
const code=readFileSync(entry,'utf8'),pages={};
const record={source:digest(code),builds:{},frames:[]};
const field=[148,78,172,102],regions=[field,singleCrop];
for(const key of ['single','general','paired']){
  const text=key==='single'?code.replace('raySunPaths:9','raySunPaths:1'):code;
  const general=key==='general',c=focus(text,{legacyStore:true,entry,general,lowering:general?{analytic:true}:undefined});
  const {features,budgets}=c.report.rayPlan;
  assert.ok(c.proof.ok&&features.solarDifferentials);
  assert.equal(features.pairedProbes,!general);
  assert.equal(budgets.raySunPaths,key==='single'?1:9);
  pages[key]=webPage(c,undefined,{uniformRayNodes:false});
  record.builds[key]=digest(pages[key]);
}
function sample(regions){
  let bytes='';
  for(const [x0,y0,x1,y1] of regions)
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=y*320+x;
      bytes+=String.fromCharCode(...capture.hdr.subarray(i*8,i*8+6),...capture.rgba.subarray(i*4,i*4+3));
    }
  return btoa(bytes);
}
function half(word){
  const e=word>>10;
  assert.ok(e<31);
  return e?(1+(word&1023)/1024)*2**(e-15):word*2**-24;
}
const steps=Object.entries(rotations).flatMap(([rot,angle])=>[0,1,2,3].map(stop=>({rot,angle,stop})));
if(action==='run'){
  await openPages(320,pages,async open=>{
    for(const key in pages)await open(key,async p=>{
      for(const [i,{rot,angle,stop}] of steps.entries()){
        const row=record.frames[i]??={rot,angle,stop};
        await press(p,rot,'Digit'+stop);
        row[key]=await p.ev('('+frame+')(0,320)');
        if(key!=='general')row[key+'Samples']=await p.ev('('+sample+')('+JSON.stringify(regions)+')');
      }
    });
  });
}else{
  const saved=JSON.parse(readFileSync(file));
  record.frames=saved.frames;
  assert.deepEqual(record,saved);
}
function summary(){return {n:0,max:0,mean:0,over:0,codes:0,relative:0};}
function add(s,want,value,codes,at){
  const err=Math.abs(value-want);
  s.n++;s.mean+=err;
  if(err>s.max){s.max=err;s.worst={...at,want,value};}
  if(err>.002)s.over++;
  s.codes=Math.max(s.codes,Math.abs(codes));
  if(want>0)s.relative=Math.max(s.relative,err/want);
  else assert.equal(value,0);
}
const result={oneStart:summary(),regular:summary(),oneRoot:summary(),wide:summary()};
assert.equal(record.frames.length,steps.length);
for(const [i,row] of record.frames.entries()){
  const {single,general,paired,rot,angle,stop}=row;
  assert.deepEqual({rot,angle,stop},steps[i]);
  assert.deepEqual(general,paired);
  assert.equal(paired.faces,stop?18:16);
  assert.equal(paired.ticks,i+1);
  assert.ok(!paired.adapter.fallback);
  for(const k of ['faces','ticks','state','adapter','bytes','wasm'])assert.deepEqual(single[k],paired[k]);
  for(const r of [paired,single])for(const k of ['hdr','rgba'])assert.match(r[k],/^[a-f0-9]{64}$/);
  const old=Buffer.from(row.singleSamples,'base64'),newer=Buffer.from(row.pairedSamples,'base64');
  let at=0;
  for(const rect of regions){
    const [x0,y0,x1,y1]=rect;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++,at+=9){
      const target=reference(x,y,row);
      const centre=x>=crop[0]&&y>=crop[1]&&x<crop[2]&&y<crop[3];
      if(centre||rect===singleCrop)assert.equal(paths(x,y,row).length,centre?3:1);
      for(let k=0;k<3;k++){
        const pos={angle,stop,x,y,k},want=target[k],q=displayed(x,y,want);
        const v=half(newer.readUInt16LE(at+2*k)),gap=newer[at+6+k]-q;
        add(rect===singleCrop?result.oneRoot:result.wide,want,v,gap,pos);
        if(centre){
          add(result.regular,want,v,gap,pos);
          add(result.oneStart,want,half(old.readUInt16LE(at+2*k)),old[at+6+k]-q,pos);
        }
      }
    }
  }
  assert.equal(at,newer.length);assert.equal(at,old.length);
}
for(const s of Object.values(result))s.mean/=s.n;
console.log(JSON.stringify(result,null,2));
assert.equal(new Set(record.frames.map(r=>r.paired.hdr)).size,12);
assert.ok(result.oneStart.max>.3);
for(const s of [result.regular,result.oneRoot])assert.ok(s.max<.002&&s.mean<.0005&&s.codes<=1);
assert.ok(result.wide.mean<.0005&&result.wide.codes<=1&&result.wide.relative<.005);
if(action==='run')writeFileSync(file,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
